import "server-only";
import { z } from "zod";
import type { ActionPayload, Provider, StagedAction } from "@/lib/domain/types";
import { canonicalJson, sha256 } from "@/lib/crypto";
import type { Ctx } from "@/lib/services/context";
import { executeAction } from "./executors";

/**
 * Lifecycle: staged → (edit…) → approved → executing → succeeded
 *                                                   ↘ failed (retryable / permanent) → retry
 *                                                   ↘ needs_review (outcome unknown)
 *                                                   ↘ blocked (missing permission, demo mode)
 *            staged → rejected
 *
 * - Approval must quote the payload hash the user reviewed; any change after
 *   review invalidates the approval.
 * - Status changes are compare-and-set, so two clicks (or a click and the
 *   retry worker) can't execute the same action twice.
 * - The idempotency key is derived from the exact payload, so the same reply
 *   can't be staged or sent twice.
 */

export const MAX_AUTO_RETRIES = 3;

const email = z.string().trim().email();
export const PayloadSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("send_reply"),
    data: z.object({
      to: z.array(email).min(1).max(20),
      cc: z.array(email).max(20).default([]),
      subject: z.string().trim().min(1).max(300),
      body: z.string().trim().min(1).max(20000),
      inReplyToRecordId: z.string().nullable().default(null),
    }),
  }),
  z.object({
    kind: z.literal("create_event"),
    data: z.object({
      title: z.string().trim().min(1).max(300),
      startsAt: z.string().datetime({ offset: true }),
      endsAt: z.string().datetime({ offset: true }),
      attendees: z.array(email).max(50).default([]),
      description: z.string().max(5000).default(""),
    }),
  }),
  z.object({
    kind: z.literal("update_task"),
    data: z.object({
      recordId: z.string(),
      status: z.enum(["todo", "in_progress", "blocked", "done"]),
      comment: z.string().max(5000).default(""),
    }),
  }),
]);

export function payloadHash(p: ActionPayload): string {
  return sha256(canonicalJson(p));
}

function idempotencyKey(workspaceId: string, provider: Provider, p: ActionPayload): string {
  return sha256(`${workspaceId}|${provider}|${payloadHash(p)}`);
}

export function describeAction(a: Pick<StagedAction, "payload">): string {
  const p = a.payload;
  if (p.kind === "send_reply") return `Reply to ${p.data.to.join(", ")}: “${p.data.subject}”`;
  if (p.kind === "create_event") return `Calendar event “${p.data.title}”`;
  return `Set task status to ${p.data.status.replace("_", " ")}`;
}

export async function stageAction(
  ctx: Ctx,
  input: { provider: Provider; payload: unknown; priorityId: string | null; clientId: string | null },
): Promise<{ action: StagedAction; duplicate: boolean }> {
  const payload = PayloadSchema.parse(input.payload) as ActionPayload;
  const now = new Date().toISOString();
  const action: StagedAction = {
    id: crypto.randomUUID(),
    workspaceId: ctx.repo.workspaceId,
    clientId: input.clientId,
    priorityId: input.priorityId,
    provider: input.provider,
    payload,
    payloadHash: payloadHash(payload),
    idempotencyKey: idempotencyKey(ctx.repo.workspaceId, input.provider, payload),
    status: "staged",
    statusDetail: null,
    attempts: 0,
    externalId: null,
    createdAt: now,
    updatedAt: now,
    approvedAt: null,
    executedAt: null,
  };
  const res = await ctx.repo.insertAction(action);
  if (!res.duplicate) {
    await ctx.repo.appendAudit({ actor: ctx.viewer.email, type: "action.staged", summary: `Staged for review: ${describeAction(res.action)}`, actionId: res.action.id });
  }
  return res;
}

export async function editAction(ctx: Ctx, id: string, rawPayload: unknown): Promise<StagedAction> {
  const current = await ctx.repo.getAction(id);
  if (!current) throw new Error("Action not found.");
  const payload = PayloadSchema.parse(rawPayload) as ActionPayload;
  if (payload.kind !== current.payload.kind) throw new Error("The action type can't change.");
  const updated = await ctx.repo
    .transitionAction(id, ["staged"], {
      payload,
      payloadHash: payloadHash(payload),
      idempotencyKey: idempotencyKey(ctx.repo.workspaceId, current.provider, payload),
    })
    .catch((e: unknown) => {
      if (String((e as { code?: string })?.code) === "23505") throw new Error("An identical action is already in the queue.");
      throw e;
    });
  if (!updated) throw new Error("Only staged actions can be edited.");
  await ctx.repo.appendAudit({ actor: ctx.viewer.email, type: "action.edited", summary: `Edited before approval: ${describeAction(updated)}`, actionId: id });
  return updated;
}

export async function rejectAction(ctx: Ctx, id: string) {
  const a = await ctx.repo.transitionAction(id, ["staged", "blocked", "failed", "needs_review"], { status: "rejected", statusDetail: "Discarded by you." });
  if (!a) throw new Error("This action can no longer be discarded.");
  await ctx.repo.appendAudit({ actor: ctx.viewer.email, type: "action.rejected", summary: `Discarded: ${describeAction(a)}`, actionId: id });
  return a;
}

/** Approve the exact payload the user reviewed, then try to execute it. */
export async function approveAction(ctx: Ctx, id: string, reviewedHash: string): Promise<StagedAction> {
  const current = await ctx.repo.getAction(id);
  if (!current) throw new Error("Action not found.");
  if (current.payloadHash !== reviewedHash) throw new Error("This action changed after you reviewed it. Review it again before approving.");
  const approved = await ctx.repo.transitionAction(id, ["staged"], { status: "approved", approvedAt: new Date().toISOString() });
  if (!approved) throw new Error(`This action is already ${current.status.replace("_", " ")}.`);
  await ctx.repo.appendAudit({
    actor: ctx.viewer.email,
    type: "action.approved",
    summary: `Approved: ${describeAction(approved)}`,
    actionId: id,
    meta: { payloadHash: approved.payloadHash },
  });
  return runAction(ctx, id);
}

/** Manual retry of a failed action, or of one the user confirmed did not go through. */
export async function retryAction(ctx: Ctx, id: string, opts: { confirmedNotSent?: boolean } = {}) {
  const current = await ctx.repo.getAction(id);
  if (!current) throw new Error("Action not found.");
  if (current.status === "needs_review") {
    if (!opts.confirmedNotSent) throw new Error("Check the source app first, then confirm it wasn't sent.");
    await ctx.repo.transitionAction(id, ["needs_review"], { status: "failed", statusDetail: "You confirmed it didn't go through." });
  }
  if (current.status === "blocked") await ctx.repo.transitionAction(id, ["blocked"], { status: "failed" });
  await ctx.repo.appendAudit({ actor: ctx.viewer.email, type: "action.retry", summary: `Retry requested: ${describeAction(current)}`, actionId: id });
  return runAction(ctx, id);
}

export async function markActionDone(ctx: Ctx, id: string) {
  const a = await ctx.repo.transitionAction(id, ["needs_review"], { status: "succeeded", statusDetail: "You confirmed it went through.", executedAt: new Date().toISOString() });
  if (!a) throw new Error("Only actions awaiting review can be confirmed.");
  await ctx.repo.appendAudit({ actor: ctx.viewer.email, type: "action.confirmed", summary: `Confirmed as completed: ${describeAction(a)}`, actionId: id });
  return a;
}

/**
 * Execute once. Safe to call concurrently: only the caller that wins the
 * approved|failed → executing transition proceeds.
 */
export async function runAction(ctx: Ctx, id: string): Promise<StagedAction> {
  const current = await ctx.repo.getAction(id);
  if (!current) throw new Error("Action not found.");
  const claimed = await ctx.repo.transitionAction(id, ["approved", "failed"], { status: "executing", attempts: current.attempts + 1, statusDetail: null });
  if (!claimed) return current; // someone else is executing it, or it already finished

  const outcome = await executeAction(ctx, claimed);
  const statusFor = { succeeded: "succeeded", blocked: "blocked", retryable: "failed", permanent: "failed", ambiguous: "needs_review" } as const;
  const final = await ctx.repo.transitionAction(id, ["executing"], {
    status: statusFor[outcome.kind],
    statusDetail: outcome.detail,
    externalId: outcome.kind === "succeeded" ? outcome.externalId : null,
    executedAt: outcome.kind === "succeeded" ? new Date().toISOString() : null,
  });
  await ctx.repo.appendAudit({
    actor: "folio",
    type: `action.${outcome.kind}`,
    summary: `${outcome.kind === "succeeded" ? "Completed" : outcome.kind === "blocked" ? "Not performed" : outcome.kind === "ambiguous" ? "Outcome unknown" : "Failed"}: ${describeAction(claimed)}. ${outcome.detail}`,
    actionId: id,
    meta: { attempt: claimed.attempts },
  });
  if (outcome.kind === "retryable" && claimed.attempts < MAX_AUTO_RETRIES && ctx.mode === "live") {
    const { enqueue } = await import("@/lib/jobs/queue");
    await enqueue("actions.execute", ctx.repo.workspaceId, { actionId: id, userId: ctx.viewer.id }, { dedupeKey: `action:${id}`, delayMs: 2 ** claimed.attempts * 30_000 });
  }
  return final ?? claimed;
}
