"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCtx, isAdmin } from "@/lib/context";
import { createAccessCode, revokeAccessCode } from "@/lib/auth/access";
import type { Result } from "@/app/actions";

async function requireAdmin() {
  const ctx = await getCtx();
  if (!ctx || !isAdmin(ctx)) throw new Error("Only admins can manage access codes.");
  return ctx;
}

const CreateSchema = z.object({
  label: z.string().trim().min(1, "Add a label so you know who the code is for").max(80),
  maxUses: z.coerce.number().int().min(1).max(500),
  expiresInDays: z.coerce.number().int().min(0).max(365),
});

/** Returns the plaintext code once. Only its hash is stored. */
export async function createAccessCodeAction(input: { label: string; maxUses: number; expiresInDays: number }): Promise<Result<{ code: string }>> {
  try {
    const ctx = await requireAdmin();
    const v = CreateSchema.parse(input);
    const { code } = await createAccessCode({ label: v.label, maxUses: v.maxUses, expiresInDays: v.expiresInDays || null, createdBy: ctx.viewer.email });
    await ctx.repo.appendAudit({ actor: ctx.viewer.email, type: "access.code_created", summary: `Created access code "${v.label}" (${v.maxUses} use${v.maxUses === 1 ? "" : "s"}).`, meta: {} });
    revalidatePath("/settings/access");
    return { ok: true, data: { code } };
  } catch (e) {
    if (e instanceof z.ZodError) return { ok: false, error: e.issues.map((i) => i.message).join("; ") };
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't create the code." };
  }
}

export async function revokeAccessCodeAction(id: string): Promise<Result<null>> {
  try {
    const ctx = await requireAdmin();
    const label = await revokeAccessCode(z.string().regex(/^[0-9a-f]{64}$/).parse(id));
    if (label === null) return { ok: false, error: "That code was already revoked." };
    await ctx.repo.appendAudit({ actor: ctx.viewer.email, type: "access.code_revoked", summary: `Revoked access code "${label}". Accounts already created with it keep access.`, meta: {} });
    revalidatePath("/settings/access");
    return { ok: true, data: null };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't revoke the code." };
  }
}
