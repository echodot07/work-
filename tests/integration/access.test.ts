/**
 * Invite-only sign-up against a real database. Skipped when DATABASE_URL is unset.
 */
import { config } from "dotenv";
config({ path: ".env.local" });

import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";

const hasDb = !!process.env.DATABASE_URL;
const suffix = randomUUID().slice(0, 8);
const ADMIN = `admin-${suffix}@test.local`;
// env.ts reads these when it's first imported, so set them before importing.
process.env.REQUIRE_ACCESS_CODE = "true";
process.env.ADMIN_EMAILS = `someone-else@test.local, ${ADMIN.toUpperCase()}`;

describe.skipIf(!hasDb)("access codes", async () => {
  const { closeDb, getDb } = await import("@/lib/db/client");
  const { sql } = await import("drizzle-orm");
  const access = await import("@/lib/auth/access");
  const created: string[] = [];

  async function newCode(maxUses = 1, expiresInDays: number | null = 14) {
    const { code } = await access.createAccessCode({ label: `test ${suffix}`, maxUses, expiresInDays, createdBy: ADMIN });
    created.push(access.hashAccessCode(access.normalizeAccessCode(code)!));
    return code;
  }

  afterAll(async () => {
    const db = getDb();
    await db.execute(sql`DELETE FROM users WHERE email LIKE ${`%-${suffix}@test.local`}`);
    for (const h of created) await db.execute(sql`DELETE FROM access_codes WHERE code_hash = ${h}`);
    await closeDb();
  });

  it("refuses a new account without a code, and with a wrong code", async () => {
    expect(await access.admitUser(`nocode-${suffix}@test.local`, "No Code", undefined)).toEqual({ ok: false, error: access.INVITE_ONLY_MESSAGE });
    expect(await access.admitUser(`nocode-${suffix}@test.local`, "No Code", "FOLIO-0000-0000-0000")).toEqual({ ok: false, error: access.BAD_CODE_MESSAGE });
    expect(await access.admitUser(`nocode-${suffix}@test.local`, "No Code", "not a code")).toEqual({ ok: false, error: access.BAD_CODE_MESSAGE });
    const rows = await getDb().execute(sql`SELECT 1 FROM users WHERE email = ${`nocode-${suffix}@test.local`}`);
    expect(rows.rows).toHaveLength(0);
  });

  it("lets admins in without a code", async () => {
    const res = await access.admitUser(ADMIN, "Admin", undefined);
    expect(res).toMatchObject({ ok: true, newUser: true });
  });

  it("admits with a valid code, records who used it, and enforces max uses", async () => {
    const code = await newCode(1);
    expect(await access.isUsableAccessCode(code.toLowerCase().replace(/-/g, " "))).toBe(true);
    const first = await access.admitUser(`invitee-${suffix}@test.local`, "Invitee", code);
    expect(first).toMatchObject({ ok: true, newUser: true });

    expect(await access.isUsableAccessCode(code)).toBe(false);
    expect(await access.admitUser(`second-${suffix}@test.local`, "Second", code)).toEqual({ ok: false, error: access.BAD_CODE_MESSAGE });

    const view = (await access.listAccessCodes()).find((c) => c.id === created.at(-1));
    expect(view).toMatchObject({ uses: 1, maxUses: 1, status: "used_up" });
    expect(view?.redeemedBy.map((r) => r.email)).toEqual([`invitee-${suffix}@test.local`]);
  });

  it("lets an existing user back in without a code, without consuming one", async () => {
    const again = await access.admitUser(`invitee-${suffix}@test.local`, "Invitee", undefined);
    expect(again).toMatchObject({ ok: true, newUser: false });
  });

  it("never over-redeems a code under concurrent sign-ins", async () => {
    const code = await newCode(2);
    const results = await Promise.all([1, 2, 3, 4, 5].map((i) => access.admitUser(`race${i}-${suffix}@test.local`, `Race ${i}`, code)));
    expect(results.filter((r) => r.ok)).toHaveLength(2);
    const view = (await access.listAccessCodes()).find((c) => c.id === created.at(-1));
    expect(view?.uses).toBe(2);
  });

  it("rejects revoked and expired codes", async () => {
    const revoked = await newCode(5);
    expect(await access.revokeAccessCode(created.at(-1)!)).toBe(`test ${suffix}`);
    expect(await access.revokeAccessCode(created.at(-1)!)).toBeNull();
    expect(await access.admitUser(`revoked-${suffix}@test.local`, "R", revoked)).toEqual({ ok: false, error: access.BAD_CODE_MESSAGE });

    const expired = await newCode(5);
    await getDb().execute(sql`UPDATE access_codes SET expires_at = now() - interval '1 minute' WHERE code_hash = ${created.at(-1)!}`);
    expect(await access.admitUser(`expired-${suffix}@test.local`, "E", expired)).toEqual({ ok: false, error: access.BAD_CODE_MESSAGE });
    expect((await access.listAccessCodes()).find((c) => c.id === created.at(-1))?.status).toBe("expired");
  });
});
