/**
 * Background worker: `npm run worker`.
 * Claims jobs from Postgres, runs them inside the job's tenant scope, retries
 * with exponential backoff, and schedules periodic syncs.
 */
import "dotenv/config";
import { hostname } from "node:os";
import { claim, complete, fail, scheduleDueSyncs } from "@/lib/jobs/queue";
import { handleJob } from "@/lib/jobs/handlers";
import { anthropicEngine } from "@/lib/ai/anthropic";
import { localEngine } from "@/lib/ai/engine";
import { closeDb } from "@/lib/db/client";

const workerId = `${hostname()}:${process.pid}`;
const ai = process.env.ANTHROPIC_API_KEY ? anthropicEngine(process.env.ANTHROPIC_API_KEY, process.env.FOLIO_AI_MODEL ?? "claude-opus-5-5") : localEngine;
let stopping = false;

async function tick() {
  const jobs = await claim(workerId, 4);
  await Promise.all(
    jobs.map(async (job) => {
      const started = Date.now();
      try {
        await handleJob(job, ai);
        await complete(job.id);
        console.log(`✓ ${job.type} #${job.id} (${Date.now() - started}ms)`);
      } catch (e) {
        await fail(job, e);
        console.error(`✗ ${job.type} #${job.id} attempt ${job.attempts}:`, e instanceof Error ? e.message : e);
      }
    }),
  );
  return jobs.length;
}

async function main() {
  console.log(`Folio worker ${workerId} · AI: ${ai.label}`);
  let lastSchedule = 0;
  while (!stopping) {
    if (Date.now() - lastSchedule > 60_000) {
      const n = await scheduleDueSyncs().catch((e) => (console.error("schedule failed", e), 0));
      if (n) console.log(`scheduled ${n} sync job(s)`);
      lastSchedule = Date.now();
    }
    const n = await tick().catch((e) => (console.error("tick failed", e), 0));
    if (!n) await new Promise((r) => setTimeout(r, 2000));
  }
  await closeDb();
}

for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => (stopping = true));
main();
