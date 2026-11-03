"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireCtx } from "@/lib/context";
import { cookieBase, DEMO_COOKIE, destroySession, GETTING_STARTED_COOKIE, SCOPE_COOKIE, SESSION_COOKIE } from "@/lib/auth/session";
import { resetDemoSession } from "@/lib/data/demo-repo";
import { enrichPriority, getDossier, setPriorityState } from "@/lib/services/workspace";
import { approveAction, editAction, markActionDone, rejectAction, retryAction, stageAction } from "@/lib/actions/service";
import type { Client, Provider, StagedAction } from "@/lib/domain/types";
import { PROVIDERS } from "@/lib/domain/types";

export type Result<T = unknown> = { ok: true; data: T } | { ok: false; error: string };

async function run<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    if (e && typeof e === "object" && "digest" in e) throw e; // let redirect() through
    if (e instanceof z.ZodError) return { ok: false, error: e.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; ") };
    console.error(e);
    return { ok: false, error: e instanceof Error ? e.message : "Something went wrong." };
  }
}

function refreshAll() {
  revalidatePath("/", "layout");
}

export async function setScopeAction(clientId: string | null) {
  const jar = await cookies();
  if (clientId) jar.set(SCOPE_COOKIE, clientId, { ...cookieBase, httpOnly: false, maxAge: 60 * 60 * 24 * 180 });
  else jar.delete(SCOPE_COOKIE);
  refreshAll();
}

/** Hides the first-run checklist on the Attention page. */
export async function dismissGettingStartedAction() {
  const jar = await cookies();
  jar.set(GETTING_STARTED_COOKIE, "hidden", { ...cookieBase, maxAge: 60 * 60 * 24 * 365 });
  refreshAll();
}

export async function setPriorityStateAction(priorityId: string, state: "handled" | "open" | "snoozed"): Promise<Result<null>> {
  return run(async () => {
    const ctx = await requireCtx();
    await setPriorityState(ctx, z.string().min(1).max(64).parse(priorityId), z.enum(["handled", "open", "snoozed"]).parse(state));
    refreshAll();
    return null;
  });
}

export async function enrichAction(priorityId: string): Promise<Result<{ ok: boolean; reason?: string }>> {
  return run(async () => {
    const ctx = await requireCtx();
    const res = await enrichPriority(ctx, priorityId);
    refreshAll();
    return res;
  });
}

/** Prepare a reply draft. Nothing is staged until the user chooses to. */
export async function draftReplyAction(priorityId: string, recordId: string, intent?: string): Promise<Result<{ to: string[]; cc: string[]; subject: string; body: string; engine: string }>> {
  return run(async () => {
    const ctx = await requireCtx();
    const dossier = await getDossier(ctx, priorityId);
    if (!dossier) throw new Error("That item no longer exists.");
    const replyTo = dossier.records.find((r) => r.id === recordId);
    if (!replyTo || replyTo.kind !== "email") throw new Error("Choose an email to reply to.");
    const draft = await ctx.ai.draftReply({ priority: dossier.priority, records: dossier.records, replyTo, userName: ctx.viewer.name, intent: intent?.slice(0, 500) });
    if (ctx.ai.external) {
      await ctx.repo.appendAudit({
        actor: "folio",
        type: "ai.draft",
        summary: `Drafted a reply with ${ctx.ai.label} using ${dossier.records.length} record(s). The draft is not sent.`,
        meta: { priorityId },
      });
    }
    const self = new Set(ctx.selfEmails.map((e) => e.toLowerCase()));
    return {
      to: replyTo.author.email && !self.has(replyTo.author.email) ? [replyTo.author.email] : [],
      cc: [],
      subject: draft.subject,
      body: draft.body,
      engine: ctx.ai.label,
    };
  });
}

const StageInput = z.object({
  provider: z.enum(PROVIDERS),
  priorityId: z.string().max(64).nullable(),
  clientId: z.string().max(64).nullable(),
  payload: z.unknown(),
});

export async function stageActionAction(input: { provider: Provider; priorityId: string | null; clientId: string | null; payload: unknown }): Promise<Result<{ action: StagedAction; duplicate: boolean }>> {
  return run(async () => {
    const ctx = await requireCtx();
    const res = await stageAction(ctx, StageInput.parse(input));
    refreshAll();
    return res;
  });
}

export async function editActionAction(id: string, payload: unknown): Promise<Result<StagedAction>> {
  return run(async () => {
    const ctx = await requireCtx();
    const a = await editAction(ctx, id, payload);
    refreshAll();
    return a;
  });
}

export async function approveActionAction(id: string, reviewedHash: string): Promise<Result<StagedAction>> {
  return run(async () => {
    const ctx = await requireCtx();
    const a = await approveAction(ctx, id, z.string().length(64).parse(reviewedHash));
    refreshAll();
    return a;
  });
}

export async function rejectActionAction(id: string): Promise<Result<StagedAction>> {
  return run(async () => {
    const ctx = await requireCtx();
    const a = await rejectAction(ctx, id);
    refreshAll();
    return a;
  });
}

export async function retryActionAction(id: string, confirmedNotSent = false): Promise<Result<StagedAction>> {
  return run(async () => {
    const ctx = await requireCtx();
    const a = await retryAction(ctx, id, { confirmedNotSent });
    refreshAll();
    return a;
  });
}

export async function confirmActionDoneAction(id: string): Promise<Result<StagedAction>> {
  return run(async () => {
    const ctx = await requireCtx();
    const a = await markActionDone(ctx, id);
    refreshAll();
    return a;
  });
}

const ClientInput = z.object({
  id: z.string().max(64).optional(),
  name: z.string().trim().min(1).max(80),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  domains: z.array(z.string().trim().toLowerCase().regex(/^[a-z0-9.-]+\.[a-z]{2,}$/, "Use a domain like example.com")).max(20),
  keywords: z.array(z.string().trim().min(2).max(60)).max(30),
  tier: z.enum(["key", "standard"]),
});

export async function saveClientAction(input: z.input<typeof ClientInput>): Promise<Result<Client>> {
  return run(async () => {
    const ctx = await requireCtx();
    const parsed = ClientInput.parse(input);
    const client: Client = { ...parsed, id: parsed.id || `c_${Date.now().toString(36)}` };
    const saved = await ctx.repo.saveClient(client);
    if (ctx.mode === "live") {
      const { reassignAfterClientChange } = await import("@/lib/services/clients");
      await reassignAfterClientChange(ctx);
    }
    await ctx.repo.appendAudit({ actor: ctx.viewer.email, type: "client.saved", summary: `${parsed.id ? "Updated" : "Created"} client workspace “${saved.name}”.` });
    refreshAll();
    return saved;
  });
}

export async function deleteClientAction(id: string): Promise<Result<null>> {
  return run(async () => {
    const ctx = await requireCtx();
    const c = (await ctx.repo.listClients()).find((x) => x.id === id);
    if (!c) throw new Error("Client not found.");
    await ctx.repo.deleteClient(id);
    await ctx.repo.appendAudit({ actor: ctx.viewer.email, type: "client.deleted", summary: `Deleted client workspace “${c.name}”. Its records are now unassigned.` });
    if (ctx.scope === id) (await cookies()).delete(SCOPE_COOKIE);
    refreshAll();
    return null;
  });
}

export async function resetDemoAction(): Promise<Result<null>> {
  return run(async () => {
    const ctx = await requireCtx();
    if (ctx.mode !== "demo") throw new Error("Only the demo can be reset.");
    const id = (await cookies()).get(DEMO_COOKIE)?.value;
    if (id) resetDemoSession(id);
    refreshAll();
    return null;
  });
}

/** Permanently deletes the signed-in account and everything in it. The user must type their email to confirm. */
export async function deleteAccountAction(confirmEmail: string): Promise<Result<null>> {
  const ctx = await requireCtx();
  if (ctx.mode !== "live") return { ok: false, error: "There's no account to delete in the demo." };
  if (confirmEmail.trim().toLowerCase() !== ctx.viewer.email.toLowerCase()) return { ok: false, error: "Type your email address exactly to confirm." };
  try {
    const { deleteAccount } = await import("@/lib/services/account");
    await deleteAccount(ctx.viewer.id, ctx.repo.workspaceId);
  } catch (e) {
    console.error("account deletion failed", e);
    return { ok: false, error: "Couldn't delete your account. Your data is still here; please try again. (If you had connected Google, you may need to reconnect it.)" };
  }
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
  jar.delete(SCOPE_COOKIE);
  jar.delete(GETTING_STARTED_COOKIE);
  redirect("/welcome?deleted=1");
}

export async function signOutAction() {
  await destroySession();
  const jar = await cookies();
  jar.delete(DEMO_COOKIE);
  jar.delete(SCOPE_COOKIE);
  redirect("/welcome");
}
