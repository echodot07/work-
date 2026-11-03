import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { DbRepository } from "@/lib/data/db-repo";
import { getEmbedder } from "@/lib/ai/embeddings";
import { recordText } from "@/lib/retrieval/lexical";
import { syncConnection } from "@/lib/connectors/google/sync";
import { enrichPriority, loadBoard } from "@/lib/services/workspace";
import { runAction } from "@/lib/actions/service";
import type { Ctx } from "@/lib/services/context";
import type { AiEngine } from "@/lib/ai/engine";
import { enqueue, type Job } from "./queue";

/** Build a tenant-bound context for background work, acting as the workspace owner. */
async function jobCtx(workspaceId: string, ai: AiEngine, userId?: string): Promise<Ctx> {
  const db = getDb();
  const rows = await db
    .select({ id: t.users.id, name: t.users.name, email: t.users.email, tz: t.workspaces.tz })
    .from(t.memberships)
    .innerJoin(t.users, eq(t.users.id, t.memberships.userId))
    .innerJoin(t.workspaces, eq(t.workspaces.id, t.memberships.workspaceId))
    .where(eq(t.memberships.workspaceId, workspaceId));
  const owner = rows.find((r) => r.id === userId) ?? rows[0];
  if (!owner) throw new Error(`Workspace ${workspaceId} has no members`);
  return {
    mode: "live",
    repo: new DbRepository(workspaceId, owner.id),
    viewer: { id: owner.id, name: owner.name, email: owner.email, initials: owner.name.slice(0, 2).toUpperCase() },
    tz: owner.tz,
    now: new Date(),
    scope: null,
    ai,
    selfEmails: rows.map((r) => r.email),
  };
}

export async function handleJob(job: Job, ai: AiEngine) {
  if (!job.workspaceId) throw new Error("Job has no workspace");
  const ctx = await jobCtx(job.workspaceId, ai, job.payload.userId as string | undefined);

  switch (job.type) {
    case "sync.connection": {
      const { changed } = await syncConnection(job.workspaceId, String(job.payload.connectionId), ctx.selfEmails);
      if (changed.length) await enqueue("records.embed", job.workspaceId, {}, { dedupeKey: `embed:${job.workspaceId}` });
      await enqueue("priorities.enrich", job.workspaceId, {}, { dedupeKey: `enrich:${job.workspaceId}`, delayMs: 5_000 });
      return;
    }
    case "records.embed": {
      const repo = ctx.repo as DbRepository;
      const embedder = getEmbedder();
      for (let i = 0; i < 20; i++) {
        const batch = await repo.recordsMissingEmbeddings(64);
        if (!batch.length) break;
        const vectors = await embedder.embed(batch.map((r) => recordText(r).slice(0, 8000)), "document");
        await repo.saveEmbeddings(embedder.model, batch.map((r, j) => ({ id: r.id, vector: vectors[j] })));
      }
      return;
    }
    case "priorities.enrich": {
      if (!ai.external) return;
      const board = await loadBoard(ctx, null);
      // Enrich what the user will look at first; the rest is enriched on demand.
      const targets = [...board.now, ...board.later.slice(0, 3)].filter((p) => !p.enrichment).slice(0, 8);
      for (const p of targets) await enrichPriority(ctx, p.id);
      return;
    }
    case "actions.execute": {
      await runAction(ctx, String(job.payload.actionId));
      return;
    }
  }
}
