import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import * as t from "@/lib/db/schema";

export type JobType = "sync.connection" | "records.embed" | "priorities.enrich" | "actions.execute";

export interface Job {
  id: number;
  workspaceId: string | null;
  type: JobType;
  payload: Record<string, unknown>;
  attempts: number;
  maxAttempts: number;
}

/** Enqueue unless an identical job (same dedupe key) is already queued or running. */
export async function enqueue(
  type: JobType,
  workspaceId: string | null,
  payload: Record<string, unknown>,
  opts: { dedupeKey?: string; delayMs?: number; maxAttempts?: number } = {},
) {
  await getDb()
    .insert(t.jobs)
    .values({
      type,
      workspaceId,
      payload,
      dedupeKey: opts.dedupeKey ?? null,
      status: "queued",
      attempts: 0,
      maxAttempts: opts.maxAttempts ?? 5,
      runAt: new Date(Date.now() + (opts.delayMs ?? 0)).toISOString(),
    })
    .onConflictDoNothing();
}

/** Claim up to `limit` ready jobs. SKIP LOCKED lets several workers run safely. */
export async function claim(workerId: string, limit = 5): Promise<Job[]> {
  const res = await getDb().execute<{ id: string; workspace_id: string | null; type: JobType; payload: Record<string, unknown>; attempts: number; max_attempts: number }>(sql`
    UPDATE jobs SET status = 'running', locked_at = now(), locked_by = ${workerId}, attempts = attempts + 1, updated_at = now()
    WHERE id IN (
      SELECT id FROM jobs
      WHERE (status = 'queued' AND run_at <= now())
         OR (status = 'running' AND locked_at < now() - interval '10 minutes')   -- reclaim from crashed workers
      ORDER BY run_at
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED
    )
    RETURNING id, workspace_id, type, payload, attempts, max_attempts`);
  return res.rows.map((r) => ({ id: Number(r.id), workspaceId: r.workspace_id, type: r.type, payload: r.payload, attempts: r.attempts, maxAttempts: r.max_attempts }));
}

export async function complete(id: number) {
  await getDb().execute(sql`UPDATE jobs SET status = 'done', locked_at = NULL, updated_at = now() WHERE id = ${id}`);
}

export async function fail(job: Job, error: unknown) {
  const message = (error instanceof Error ? error.message : String(error)).slice(0, 1000);
  const final = job.attempts >= job.maxAttempts;
  const backoffSec = Math.min(3600, 15 * 2 ** job.attempts);
  await getDb().execute(sql`
    UPDATE jobs SET status = ${final ? "failed" : "queued"}, last_error = ${message}, locked_at = NULL,
      run_at = now() + make_interval(secs => ${backoffSec}), updated_at = now()
    WHERE id = ${job.id}`);
}

/** Schedule periodic syncs for connections that are due. */
export async function scheduleDueSyncs(everyMinutes = 5) {
  const due = await getDb().execute<{ id: string; workspace_id: string }>(sql`
    SELECT id, workspace_id FROM connections
    WHERE status IN ('connected', 'error') AND (last_synced_at IS NULL OR last_synced_at < now() - make_interval(mins => ${everyMinutes}))`);
  for (const c of due.rows) await enqueue("sync.connection", c.workspace_id, { connectionId: c.id }, { dedupeKey: `sync:${c.id}` });
  return due.rows.length;
}
