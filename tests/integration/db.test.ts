/**
 * Runs against the database in DATABASE_URL (see .env.local). Skipped when unset.
 *   npm run db:up && npm run db:migrate && npm test
 */
import { config } from "dotenv";
config({ path: ".env.local" });

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";

const hasDb = !!process.env.DATABASE_URL;

describe.skipIf(!hasDb)("Postgres persistence & tenant isolation", async () => {
  const { closeDb, getDb, withTenant } = await import("@/lib/db/client");
  const { upsertUser } = await import("@/lib/auth/session");
  const { DbRepository } = await import("@/lib/data/db-repo");
  const { importSampleData } = await import("@/lib/services/clients");
  const { loadBoard, search, setPriorityState } = await import("@/lib/services/workspace");
  const { approveAction, stageAction } = await import("@/lib/actions/service");
  const { localEngine } = await import("@/lib/ai/engine");
  const { getEmbedder } = await import("@/lib/ai/embeddings");
  const { recordText } = await import("@/lib/retrieval/lexical");
  type Ctx = import("@/lib/services/context").Ctx;

  const suffix = randomUUID().slice(0, 8);
  let a: Ctx;
  let b: Ctx;

  async function makeCtx(email: string, name: string): Promise<Ctx> {
    const { userId, workspaceId } = await upsertUser(email, name);
    return {
      mode: "live",
      repo: new DbRepository(workspaceId, userId),
      viewer: { id: userId, name, email, initials: "T" },
      tz: "America/New_York",
      now: new Date(),
      scope: null,
      ai: localEngine,
      selfEmails: [email, "alex@morganstudio.co"],
    };
  }

  beforeAll(async () => {
    a = await makeCtx(`a-${suffix}@test.local`, "Tenant A");
    b = await makeCtx(`b-${suffix}@test.local`, "Tenant B");
    await importSampleData(a);
  });

  afterAll(async () => {
    await getDb().execute(sql`DELETE FROM workspaces WHERE id IN (${a.repo.workspaceId}, ${b.repo.workspaceId})`);
    await getDb().execute(sql`DELETE FROM users WHERE email LIKE ${`%-${suffix}@test.local`}`);
    await closeDb();
  });

  it("persists imported records and ranks them", async () => {
    const board = await loadBoard(a);
    expect(board.clients.map((c) => c.name).sort()).toEqual(["Acme Studio", "Bloom & Co.", "Northstar Health"]);
    expect(board.priorities.length).toBeGreaterThan(5);
    expect(board.priorities.every((p) => p.isSample)).toBe(true);
  });

  it("tenant B sees none of tenant A's data through the repository", async () => {
    expect(await b.repo.listRecords()).toHaveLength(0);
    expect(await b.repo.listClients()).toHaveLength(0);
    expect(await b.repo.searchRecords("launch scope", { clientId: null, limit: 10 })).toHaveLength(0);
  });

  it("row-level security hides other tenants' rows even without a WHERE clause", async () => {
    const res = await withTenant(b.repo.workspaceId, (tx) => tx.execute<{ n: string }>(sql`SELECT count(*)::text AS n FROM records`));
    expect(res.rows[0].n).toBe("0");
    const own = await withTenant(a.repo.workspaceId, (tx) => tx.execute<{ n: string }>(sql`SELECT count(*)::text AS n FROM records`));
    expect(Number(own.rows[0].n)).toBeGreaterThan(20);
  });

  it("row-level security rejects writes into another tenant", async () => {
    await expect(
      withTenant(b.repo.workspaceId, (tx) =>
        tx.execute(sql`INSERT INTO clients (workspace_id, name, color) VALUES (${a.repo.workspaceId}, 'intruder', '#000000')`),
      ),
    ).rejects.toMatchObject({ cause: { message: expect.stringMatching(/row-level security/) } });
  });

  it("queries outside a tenant scope see nothing (fail closed)", async () => {
    const res = await getDb().transaction(async (tx) => {
      await tx.execute(sql`SET LOCAL ROLE folio_tenant`);
      return tx.execute<{ n: string }>(sql`SELECT count(*)::text AS n FROM records`);
    });
    expect(res.rows[0].n).toBe("0");
  });

  it("keeps the audit log append-only", async () => {
    await expect(withTenant(a.repo.workspaceId, (tx) => tx.execute(sql`DELETE FROM audit_events`))).rejects.toMatchObject({ cause: { message: expect.stringMatching(/permission denied/) } });
  });

  it("persists handled state", async () => {
    const p = (await loadBoard(a)).now[0];
    await setPriorityState(a, p.id, "handled");
    expect((await loadBoard(a)).handled.map((x) => x.id)).toContain(p.id);
  });

  it("blocks duplicate actions with the unique index and never executes without a connection", async () => {
    const payload = { kind: "send_reply", data: { to: ["dana@acmestudio.com"], cc: [], subject: "Re: scope", body: "Yes.", inReplyToRecordId: null } };
    const first = await stageAction(a, { provider: "gmail", payload, priorityId: null, clientId: null });
    const second = await stageAction(a, { provider: "gmail", payload, priorityId: null, clientId: null });
    expect(second.duplicate).toBe(true);
    expect(second.action.id).toBe(first.action.id);
    const done = await approveAction(a, first.action.id, first.action.payloadHash);
    expect(done.status).toBe("blocked");
    expect(done.statusDetail).toMatch(/Gmail isn't connected/);
    expect(await b.repo.getAction(first.action.id)).toBeNull();
  });

  it("hybrid search uses full-text and pgvector embeddings", async () => {
    const repo = a.repo as InstanceType<typeof DbRepository>;
    const missing = await repo.recordsMissingEmbeddings(100);
    const embedder = getEmbedder();
    const vectors = await embedder.embed(missing.map((r) => recordText(r)), "document");
    await repo.saveEmbeddings(embedder.model, missing.map((r, i) => ({ id: r.id, vector: vectors[i] })));
    expect(await repo.recordsMissingEmbeddings(5)).toHaveLength(0);
    const hits = await search(a, "purchase order invoice");
    expect(hits.some((h) => h.title.includes("Invoice MS-2026-031"))).toBe(true);
  });
});
