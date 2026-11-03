/**
 * Account deletion removes every trace of the account. Skipped when DATABASE_URL is unset.
 */
import { config } from "dotenv";
config({ path: ".env.local" });

import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";

const hasDb = !!process.env.DATABASE_URL;

describe.skipIf(!hasDb)("account deletion", async () => {
  const { closeDb, getDb } = await import("@/lib/db/client");
  const { sql } = await import("drizzle-orm");
  const { upsertUser } = await import("@/lib/auth/session");
  const { DbRepository } = await import("@/lib/data/db-repo");
  const { importSampleData } = await import("@/lib/services/clients");
  const { deleteAccount } = await import("@/lib/services/account");
  const { localEngine } = await import("@/lib/ai/engine");
  type Ctx = import("@/lib/services/context").Ctx;

  const suffix = randomUUID().slice(0, 8);

  async function makeCtx(email: string): Promise<Ctx> {
    const { userId, workspaceId } = await upsertUser(email, "Test");
    return {
      mode: "live",
      repo: new DbRepository(workspaceId, userId),
      viewer: { id: userId, name: "Test", email, initials: "T" },
      tz: "America/New_York",
      now: new Date(),
      scope: null,
      ai: localEngine,
      selfEmails: [email],
    };
  }

  afterAll(async () => {
    await getDb().execute(sql`DELETE FROM users WHERE email LIKE ${`%-${suffix}@test.local`}`);
    await closeDb();
  });

  it("deletes the user, their workspace and everything in it, and leaves other accounts alone", async () => {
    const doomed = await makeCtx(`doomed-${suffix}@test.local`);
    const keeper = await makeCtx(`keeper-${suffix}@test.local`);
    await importSampleData(doomed);
    await importSampleData(keeper);
    await doomed.repo.appendAudit({ actor: doomed.viewer.email, type: "test", summary: "before deletion" });

    const ws = doomed.repo.workspaceId;
    const count = async (table: string, workspaceId: string) =>
      Number((await getDb().execute(sql`SELECT count(*)::int AS n FROM ${sql.identifier(table)} WHERE workspace_id = ${workspaceId}`)).rows[0].n);
    expect(await count("records", ws)).toBeGreaterThan(0);
    expect(await count("clients", ws)).toBeGreaterThan(0);

    await deleteAccount(doomed.viewer.id, ws);

    for (const table of ["records", "clients", "connections", "priority_states", "actions", "audit_events", "jobs"]) expect(await count(table, ws), table).toBe(0);
    const ws2 = (await getDb().execute(sql`SELECT count(*)::int AS n FROM workspaces WHERE id = ${ws}`)).rows[0].n;
    const user = (await getDb().execute(sql`SELECT count(*)::int AS n FROM users WHERE id = ${doomed.viewer.id}`)).rows[0].n;
    const sessions = (await getDb().execute(sql`SELECT count(*)::int AS n FROM sessions WHERE user_id = ${doomed.viewer.id}`)).rows[0].n;
    expect([ws2, user, sessions]).toEqual([0, 0, 0]);

    expect(await count("records", keeper.repo.workspaceId)).toBeGreaterThan(0);
  });
});
