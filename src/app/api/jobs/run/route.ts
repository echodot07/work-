import { NextResponse } from "next/server";
import { env } from "@/lib/env";
import { safeEqual } from "@/lib/crypto";
import { claim, complete, fail, scheduleDueSyncs } from "@/lib/jobs/queue";
import { handleJob } from "@/lib/jobs/handlers";
import { getAiEngine } from "@/lib/ai";

/**
 * Process a batch of background jobs. For platforms without a long-running
 * worker, call this from a scheduler with `Authorization: Bearer $CRON_SECRET`.
 */
export async function POST(req: Request) {
  const auth = req.headers.get("authorization") ?? "";
  if (!env.cronSecret || !env.databaseUrl || !safeEqual(auth, `Bearer ${env.cronSecret}`)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  await scheduleDueSyncs();
  const jobs = await claim(`cron:${Date.now()}`, 5);
  const results = [];
  for (const job of jobs) {
    try {
      await handleJob(job, getAiEngine());
      await complete(job.id);
      results.push({ id: job.id, type: job.type, ok: true });
    } catch (e) {
      await fail(job, e);
      results.push({ id: job.id, type: job.type, ok: false });
    }
  }
  return NextResponse.json({ processed: results });
}
