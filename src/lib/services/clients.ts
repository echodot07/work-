import "server-only";
import { and, eq } from "drizzle-orm";
import { assignClient } from "@/lib/connectors/assign";
import { DbRepository } from "@/lib/data/db-repo";
import { buildDemoRecords, DEMO_CLIENTS, demoNow } from "@/lib/demo/seed";
import { withTenant } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import type { Ctx } from "./context";

/** Re-run client assignment after client domains/keywords change. */
export async function reassignAfterClientChange(ctx: Ctx) {
  if (!(ctx.repo instanceof DbRepository)) return;
  const clients = await ctx.repo.listClients();
  await ctx.repo.reassignClients((r) => (r.isSample ? r.clientId : assignClient(r, clients, ctx.selfEmails)));
}

/**
 * Copy the sample workspace into a signed-in account so persistence and
 * tenant isolation can be exercised without connecting Google. Every record
 * is flagged `is_sample` and displayed with a "Sample" label.
 */
export async function importSampleData(ctx: Ctx): Promise<number> {
  if (!(ctx.repo instanceof DbRepository)) throw new Error("Sample import is only for signed-in workspaces.");
  const repo = ctx.repo;
  const idMap = new Map<string, string>();
  const existing = await repo.listClients();
  for (const c of DEMO_CLIENTS) {
    const match = existing.find((x) => x.name === c.name);
    const saved = match ?? (await repo.saveClient({ ...c, id: "new" }));
    idMap.set(c.id, saved.id);
  }
  // Shift the sample week so it's anchored to the real current week.
  const offset = Date.now() - demoNow().getTime();
  const shift = (iso?: string) => (iso ? new Date(new Date(iso).getTime() + offset).toISOString() : undefined);
  const records = buildDemoRecords().map((r) => ({
    ...r,
    workspaceId: repo.workspaceId,
    externalId: `sample:${r.externalId}`,
    clientId: r.clientId ? (idMap.get(r.clientId) ?? null) : null,
    occurredAt: shift(r.occurredAt)!,
    startsAt: shift(r.startsAt),
    endsAt: shift(r.endsAt),
    dueAt: shift(r.dueAt),
    isSample: true,
  }));
  await repo.upsertRecords(null, records);
  await repo.appendAudit({ actor: ctx.viewer.email, type: "sample.imported", summary: `Imported ${records.length} sample records (labelled “Sample”).` });
  return records.length;
}

export async function removeSampleData(ctx: Ctx) {
  if (!(ctx.repo instanceof DbRepository)) return;
  const ws = ctx.repo.workspaceId;
  // Client workspaces are kept: the user may have started using them for real data.
  await withTenant(ws, (tx) => tx.delete(t.records).where(and(eq(t.records.workspaceId, ws), eq(t.records.isSample, true))));
  await ctx.repo.appendAudit({ actor: ctx.viewer.email, type: "sample.removed", summary: "Removed all sample records. Client workspaces were kept." });
}
