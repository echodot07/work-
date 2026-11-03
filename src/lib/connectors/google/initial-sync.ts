import "server-only";
import { handleJob } from "@/lib/jobs/handlers";
import { getAiEngine } from "@/lib/ai";

/** Run the first sync right after connecting so the user sees data without waiting for the worker. */
export async function runInitialSync(workspaceId: string, connectionIds: string[]) {
  const ai = getAiEngine();
  const base = { workspaceId, attempts: 1, maxAttempts: 1 } as const;
  for (const connectionId of connectionIds) {
    try {
      await handleJob({ ...base, id: 0, type: "sync.connection", payload: { connectionId } }, ai);
    } catch (e) {
      console.error("initial sync failed", e);
    }
  }
  try {
    await handleJob({ ...base, id: 0, type: "records.embed", payload: {} }, ai);
    await handleJob({ ...base, id: 0, type: "priorities.enrich", payload: {} }, ai);
  } catch (e) {
    console.error("initial enrichment failed", e);
  }
}
