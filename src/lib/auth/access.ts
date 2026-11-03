import "server-only";
import { randomInt } from "node:crypto";
import { and, desc, eq, gt, isNull, lt, or, sql } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { sha256 } from "@/lib/crypto";
import { env, isAdminEmail } from "@/lib/env";
import { upsertUserTx } from "@/lib/auth/session";

/**
 * Access codes gate who can create a work account. Codes are 60 random bits in
 * Crockford base32 (no I, L, O or U), shown as FOLIO-XXXX-XXXX-XXXX. Only the
 * sha256 of the normalized code is stored.
 */

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const CODE_CHARS = 12;

export function generateAccessCode(): string {
  let raw = "";
  for (let i = 0; i < CODE_CHARS; i++) raw += ALPHABET[randomInt(ALPHABET.length)];
  return `FOLIO-${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8)}`;
}

/** Forgiving about case, spaces, dashes, the FOLIO- prefix and look-alike letters. */
export function normalizeAccessCode(input: string): string | null {
  let s = input.toUpperCase().replace(/[\s-]/g, "");
  if (s.startsWith("FOLIO")) s = s.slice(5);
  s = s.replace(/O/g, "0").replace(/[IL]/g, "1");
  if (s.length !== CODE_CHARS || [...s].some((c) => !ALPHABET.includes(c))) return null;
  return s;
}

export const hashAccessCode = (normalized: string) => sha256(`folio-access:${normalized}`);

export type CodeStatus = "active" | "used_up" | "expired" | "revoked";

export function codeStatus(c: { uses: number; maxUses: number; expiresAt: string | null; revokedAt: string | null }, now = new Date()): CodeStatus {
  if (c.revokedAt) return "revoked";
  if (c.expiresAt && new Date(c.expiresAt) <= now) return "expired";
  if (c.uses >= c.maxUses) return "used_up";
  return "active";
}

const usable = (codeHash: string) =>
  and(
    eq(t.accessCodes.codeHash, codeHash),
    isNull(t.accessCodes.revokedAt),
    or(isNull(t.accessCodes.expiresAt), gt(t.accessCodes.expiresAt, sql`now()`)),
    lt(t.accessCodes.uses, t.accessCodes.maxUses),
  );

/** Checked before sending someone to Google, so a typo fails fast. Doesn't consume a use. */
export async function isUsableAccessCode(input: string): Promise<boolean> {
  const normalized = normalizeAccessCode(input);
  if (!normalized) return false;
  const [row] = await getDb().select({ h: t.accessCodes.codeHash }).from(t.accessCodes).where(usable(hashAccessCode(normalized))).limit(1);
  return !!row;
}

export type AdmitResult = { ok: true; userId: string; workspaceId: string; newUser: boolean } | { ok: false; error: string };

export const INVITE_ONLY_MESSAGE = "work is invite-only. Enter the access code you were given, then continue with Google.";
export const BAD_CODE_MESSAGE = "That access code isn't valid. It may be mistyped, used up, expired or revoked.";

/**
 * Sign-in gate. Existing users and admins get in. Anyone else needs a usable
 * code when REQUIRE_ACCESS_CODE=true; redeeming it and creating the account
 * happen in one transaction, so a code can't be over-used by parallel sign-ins.
 */
export async function admitUser(email: string, name: string, code: string | undefined): Promise<AdmitResult> {
  const normalizedEmail = email.trim().toLowerCase();
  const db = getDb();
  return db.transaction(async (tx) => {
    const [existing] = await tx.select({ id: t.users.id }).from(t.users).where(eq(t.users.email, normalizedEmail)).limit(1);
    let codeHash: string | null = null;
    if (!existing && env.requireAccessCode && !isAdminEmail(normalizedEmail)) {
      const normalized = code ? normalizeAccessCode(code) : null;
      if (!code) return { ok: false, error: INVITE_ONLY_MESSAGE };
      if (!normalized) return { ok: false, error: BAD_CODE_MESSAGE };
      const [redeemed] = await tx
        .update(t.accessCodes)
        .set({ uses: sql`${t.accessCodes.uses} + 1` })
        .where(usable(hashAccessCode(normalized)))
        .returning({ codeHash: t.accessCodes.codeHash });
      if (!redeemed) return { ok: false, error: BAD_CODE_MESSAGE };
      codeHash = redeemed.codeHash;
    }
    const { userId, workspaceId } = await upsertUserTx(tx, normalizedEmail, name);
    if (codeHash) await tx.insert(t.accessCodeRedemptions).values({ codeHash, userId, email: normalizedEmail });
    return { ok: true, userId, workspaceId, newUser: !existing };
  });
}

// ---- Admin operations -------------------------------------------------------

export interface AccessCodeView {
  id: string; // the hash; safe to show, useless for signing in
  hint: string;
  label: string;
  createdBy: string;
  maxUses: number;
  uses: number;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  status: CodeStatus;
  redeemedBy: { email: string; at: string }[];
}

export async function listAccessCodes(): Promise<AccessCodeView[]> {
  const db = getDb();
  const [codes, redemptions] = await Promise.all([
    db.select().from(t.accessCodes).orderBy(desc(t.accessCodes.createdAt)).limit(200),
    db.select().from(t.accessCodeRedemptions).orderBy(desc(t.accessCodeRedemptions.redeemedAt)).limit(1000),
  ]);
  return codes.map((c) => ({
    id: c.codeHash,
    hint: c.hint,
    label: c.label,
    createdBy: c.createdBy,
    maxUses: c.maxUses,
    uses: c.uses,
    expiresAt: c.expiresAt,
    revokedAt: c.revokedAt,
    createdAt: c.createdAt,
    status: codeStatus(c),
    redeemedBy: redemptions.filter((r) => r.codeHash === c.codeHash).map((r) => ({ email: r.email, at: r.redeemedAt })),
  }));
}

export async function createAccessCode(opts: { label: string; maxUses: number; expiresInDays: number | null; createdBy: string }): Promise<{ code: string }> {
  const code = generateAccessCode();
  const normalized = normalizeAccessCode(code)!;
  await getDb()
    .insert(t.accessCodes)
    .values({
      codeHash: hashAccessCode(normalized),
      hint: normalized.slice(-4),
      label: opts.label,
      createdBy: opts.createdBy,
      maxUses: opts.maxUses,
      expiresAt: opts.expiresInDays ? new Date(Date.now() + opts.expiresInDays * 86_400_000).toISOString() : null,
    });
  return { code };
}

/** Returns the code's label, or null if it didn't exist or was already revoked. */
export async function revokeAccessCode(id: string): Promise<string | null> {
  const rows = await getDb()
    .update(t.accessCodes)
    .set({ revokedAt: sql`now()` })
    .where(and(eq(t.accessCodes.codeHash, id), isNull(t.accessCodes.revokedAt)))
    .returning({ label: t.accessCodes.label });
  return rows[0]?.label ?? null;
}
