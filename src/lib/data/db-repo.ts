import { and, desc, eq, gte, inArray, isNotNull, or, sql, ne } from "drizzle-orm";
import type { AuditEvent, Client, Connection, Provider, StagedAction, WorkRecord } from "@/lib/domain/types";
import { getEmbedder } from "@/lib/ai/embeddings";
import { rrf } from "@/lib/retrieval/lexical";
import { sha256 } from "@/lib/crypto";
import type { StoredState } from "@/lib/ranking/rank";
import { withTenant, type Tx } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import type { InsertActionResult, RecordQuery, Repository, ScoredRecord, StoredEnrichment } from "./repository";

type RecordRow = typeof t.records.$inferSelect;
type ActionRow = typeof t.actions.$inferSelect;

const RECORD_COLUMNS = {
  id: t.records.id,
  workspaceId: t.records.workspaceId,
  clientId: t.records.clientId,
  kind: t.records.kind,
  provider: t.records.provider,
  externalId: t.records.externalId,
  canonicalKey: t.records.canonicalKey,
  sourceUrl: t.records.sourceUrl,
  threadKey: t.records.threadKey,
  title: t.records.title,
  snippet: t.records.snippet,
  body: t.records.body,
  author: t.records.author,
  participants: t.records.participants,
  occurredAt: t.records.occurredAt,
  startsAt: t.records.startsAt,
  endsAt: t.records.endsAt,
  location: t.records.location,
  dueAt: t.records.dueAt,
  status: t.records.status,
  assignee: t.records.assignee,
  flags: t.records.flags,
  isSample: t.records.isSample,
};

const iso = (s: string | null | undefined) => (s ? new Date(s).toISOString() : undefined);

export function rowToRecord(r: Omit<RecordRow, "embedding" | "embeddingModel" | "contentHash" | "createdAt" | "updatedAt" | "connectionId">): WorkRecord {
  return {
    id: r.id,
    workspaceId: r.workspaceId,
    clientId: r.clientId,
    kind: r.kind,
    provider: r.provider as Provider,
    externalId: r.externalId,
    canonicalKey: r.canonicalKey,
    sourceUrl: r.sourceUrl,
    threadKey: r.threadKey,
    title: r.title,
    snippet: r.snippet,
    body: r.body,
    author: r.author,
    participants: r.participants,
    occurredAt: iso(r.occurredAt)!,
    startsAt: iso(r.startsAt),
    endsAt: iso(r.endsAt),
    location: r.location ?? undefined,
    dueAt: iso(r.dueAt),
    status: (r.status as WorkRecord["status"]) ?? undefined,
    assignee: r.assignee ?? undefined,
    flags: r.flags,
    isSample: r.isSample,
  };
}

function rowToAction(a: ActionRow): StagedAction {
  return {
    id: a.id,
    workspaceId: a.workspaceId,
    clientId: a.clientId,
    priorityId: a.priorityId,
    provider: a.provider as Provider,
    payload: a.payload as StagedAction["payload"],
    payloadHash: a.payloadHash,
    idempotencyKey: a.idempotencyKey,
    status: a.status as StagedAction["status"],
    statusDetail: a.statusDetail,
    attempts: a.attempts,
    externalId: a.externalId,
    createdAt: iso(a.createdAt)!,
    updatedAt: iso(a.updatedAt)!,
    approvedAt: iso(a.approvedAt) ?? null,
    executedAt: iso(a.executedAt) ?? null,
  };
}

export function recordContentHash(r: Pick<WorkRecord, "title" | "body" | "startsAt" | "endsAt" | "dueAt" | "status">): string {
  return sha256([r.title, r.body, r.startsAt ?? "", r.endsAt ?? "", r.dueAt ?? "", r.status ?? ""].join("␞"));
}

export class DbRepository implements Repository {
  readonly mode = "live" as const;
  constructor(
    readonly workspaceId: string,
    private readonly userId: string,
  ) {}

  private tx<T>(fn: (tx: Tx) => Promise<T>) {
    return withTenant(this.workspaceId, fn);
  }

  async listClients(): Promise<Client[]> {
    const rows = await this.tx((tx) => tx.select().from(t.clients).where(eq(t.clients.workspaceId, this.workspaceId)).orderBy(t.clients.name));
    return rows.map((c) => ({ id: c.id, name: c.name, color: c.color, domains: c.domains, keywords: c.keywords, tier: c.tier }));
  }

  async saveClient(c: Client): Promise<Client> {
    const isUuid = /^[0-9a-f-]{36}$/i.test(c.id);
    return this.tx(async (tx) => {
      const values = { workspaceId: this.workspaceId, name: c.name, color: c.color, domains: c.domains, keywords: c.keywords, tier: c.tier };
      const [row] = isUuid
        ? await tx.update(t.clients).set(values).where(and(eq(t.clients.id, c.id), eq(t.clients.workspaceId, this.workspaceId))).returning()
        : await tx.insert(t.clients).values(values).returning();
      return { ...c, id: row.id };
    });
  }

  async deleteClient(id: string) {
    await this.tx((tx) => tx.delete(t.clients).where(and(eq(t.clients.id, id), eq(t.clients.workspaceId, this.workspaceId))));
  }

  async listRecords(q: RecordQuery = {}): Promise<WorkRecord[]> {
    const conds = [eq(t.records.workspaceId, this.workspaceId)];
    if (q.ids) {
      if (!q.ids.length) return [];
      conds.push(inArray(t.records.id, q.ids.filter((x) => /^[0-9a-f-]{36}$/i.test(x))));
    }
    if (q.clientId !== undefined) conds.push(q.clientId === null ? sql`${t.records.clientId} IS NULL` : eq(t.records.clientId, q.clientId));
    if (q.since) {
      const s = q.since.toISOString();
      conds.push(or(gte(t.records.occurredAt, s), gte(t.records.startsAt, s), gte(t.records.dueAt, s))!);
    }
    const rows = await this.tx((tx) =>
      tx
        .select(RECORD_COLUMNS)
        .from(t.records)
        .where(and(...conds))
        .orderBy(desc(t.records.occurredAt))
        .limit(q.limit ?? 2000),
    );
    return rows.map(rowToRecord);
  }

  async searchRecords(query: string, opts: { clientId: string | null; limit: number }): Promise<ScoredRecord[]> {
    const words = query.toLowerCase().match(/[a-z0-9]+/g)?.filter((w) => w.length > 1) ?? [];
    if (!words.length) return [];
    const tsq = words.map((w) => `${w}:*`).join(" | ");
    const embedder = getEmbedder();
    let qv: number[] | null = null;
    try {
      [qv] = await embedder.embed([query], "query");
    } catch {
      qv = null; // Lexical search still works if the embedding provider is down.
    }
    const clientCond = opts.clientId ? sql`AND client_id = ${opts.clientId}` : sql``;
    return this.tx(async (tx) => {
      const lex = await tx.execute<{ id: string; r: number }>(sql`
        SELECT id, ts_rank_cd(search, to_tsquery('english', ${tsq})) AS r FROM records
        WHERE workspace_id = ${this.workspaceId} ${clientCond} AND search @@ to_tsquery('english', ${tsq})
        ORDER BY r DESC LIMIT 30`);
      const vec = qv
        ? await tx.execute<{ id: string; s: number }>(sql`
        SELECT id, 1 - (embedding <=> ${JSON.stringify(qv)}::vector) AS s FROM records
        WHERE workspace_id = ${this.workspaceId} ${clientCond} AND embedding IS NOT NULL AND embedding_model = ${embedder.model}
        ORDER BY embedding <=> ${JSON.stringify(qv)}::vector LIMIT 20`)
        : { rows: [] as { id: string; s: number }[] };
      const fused = rrf([lex.rows.map((r) => r.id), vec.rows.filter((r) => r.s > 0.2).map((r) => r.id)]);
      const ids = [...fused.entries()].sort((a, b) => b[1] - a[1]).slice(0, opts.limit).map(([id]) => id);
      if (!ids.length) return [];
      const rows = await tx.select(RECORD_COLUMNS).from(t.records).where(and(eq(t.records.workspaceId, this.workspaceId), inArray(t.records.id, ids)));
      const byId = new Map(rows.map((r) => [r.id, rowToRecord(r)]));
      return ids.filter((id) => byId.has(id)).map((id) => ({ record: byId.get(id)!, score: fused.get(id)! }));
    });
  }

  async getStates(): Promise<Record<string, StoredState>> {
    const rows = await this.tx((tx) => tx.select().from(t.priorityStates).where(eq(t.priorityStates.workspaceId, this.workspaceId)));
    return Object.fromEntries(rows.map((r) => [r.priorityId, { state: r.state, at: iso(r.at)!, snoozedUntil: iso(r.snoozedUntil) ?? null }]));
  }

  async setState(priorityId: string, state: StoredState | null) {
    await this.tx(async (tx) => {
      if (!state) {
        await tx.delete(t.priorityStates).where(and(eq(t.priorityStates.workspaceId, this.workspaceId), eq(t.priorityStates.priorityId, priorityId)));
        return;
      }
      const values = { workspaceId: this.workspaceId, priorityId, state: state.state as "handled" | "snoozed", at: state.at, snoozedUntil: state.snoozedUntil ?? null };
      await tx.insert(t.priorityStates).values(values).onConflictDoUpdate({ target: [t.priorityStates.workspaceId, t.priorityStates.priorityId], set: values });
    });
  }

  async getEnrichments(): Promise<Record<string, StoredEnrichment>> {
    const rows = await this.tx((tx) => tx.select().from(t.enrichments).where(eq(t.enrichments.workspaceId, this.workspaceId)));
    return Object.fromEntries(rows.map((r) => [r.priorityId, { ...(r.data as StoredEnrichment), version: r.version }]));
  }

  async saveEnrichment(priorityId: string, e: StoredEnrichment) {
    const values = { workspaceId: this.workspaceId, priorityId, version: e.version, data: e };
    await this.tx((tx) =>
      tx.insert(t.enrichments).values(values).onConflictDoUpdate({ target: [t.enrichments.workspaceId, t.enrichments.priorityId], set: { version: e.version, data: e, createdAt: sql`now()` } }),
    );
  }

  async listConnections(): Promise<Connection[]> {
    const rows = await this.tx((tx) => tx.select().from(t.connections).where(eq(t.connections.workspaceId, this.workspaceId)));
    return rows.map((c) => ({
      id: c.id,
      provider: c.provider as Provider,
      accountLabel: c.accountEmail,
      status: c.status as Connection["status"],
      scopes: c.scopes,
      lastSyncedAt: iso(c.lastSyncedAt) ?? null,
      lastError: c.lastError,
      sendEnabled: c.sendEnabled,
    }));
  }

  async listActions() {
    const rows = await this.tx((tx) => tx.select().from(t.actions).where(eq(t.actions.workspaceId, this.workspaceId)).orderBy(desc(t.actions.createdAt)).limit(200));
    return rows.map(rowToAction);
  }

  async getAction(id: string) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
    const [row] = await this.tx((tx) => tx.select().from(t.actions).where(and(eq(t.actions.id, id), eq(t.actions.workspaceId, this.workspaceId))));
    return row ? rowToAction(row) : null;
  }

  async insertAction(a: StagedAction): Promise<InsertActionResult> {
    return this.tx(async (tx) => {
      const [row] = await tx
        .insert(t.actions)
        .values({
          workspaceId: this.workspaceId,
          clientId: a.clientId && /^[0-9a-f-]{36}$/i.test(a.clientId) ? a.clientId : null,
          priorityId: a.priorityId,
          provider: a.provider,
          payload: a.payload,
          payloadHash: a.payloadHash,
          idempotencyKey: a.idempotencyKey,
          status: a.status,
          attempts: 0,
          createdBy: this.userId,
        })
        .onConflictDoNothing()
        .returning();
      if (row) return { action: rowToAction(row), duplicate: false as const };
      const [existing] = await tx
        .select()
        .from(t.actions)
        .where(and(eq(t.actions.workspaceId, this.workspaceId), eq(t.actions.idempotencyKey, a.idempotencyKey), ne(t.actions.status, "rejected")));
      return { action: rowToAction(existing), duplicate: true as const };
    });
  }

  async transitionAction(id: string, from: StagedAction["status"][], patch: Partial<StagedAction>) {
    const set: Partial<typeof t.actions.$inferInsert> = { updatedAt: new Date().toISOString() };
    if (patch.status) set.status = patch.status;
    if (patch.statusDetail !== undefined) set.statusDetail = patch.statusDetail;
    if (patch.attempts !== undefined) set.attempts = patch.attempts;
    if (patch.externalId !== undefined) set.externalId = patch.externalId;
    if (patch.approvedAt !== undefined) {
      set.approvedAt = patch.approvedAt;
      set.approvedBy = this.userId;
    }
    if (patch.executedAt !== undefined) set.executedAt = patch.executedAt;
    if (patch.payload) set.payload = patch.payload;
    if (patch.payloadHash) set.payloadHash = patch.payloadHash;
    if (patch.idempotencyKey) set.idempotencyKey = patch.idempotencyKey;
    const [row] = await this.tx((tx) =>
      tx
        .update(t.actions)
        .set(set)
        .where(and(eq(t.actions.id, id), eq(t.actions.workspaceId, this.workspaceId), inArray(t.actions.status, from)))
        .returning(),
    );
    return row ? rowToAction(row) : null;
  }

  async listAudit(limit = 200): Promise<AuditEvent[]> {
    const rows = await this.tx((tx) => tx.select().from(t.auditEvents).where(eq(t.auditEvents.workspaceId, this.workspaceId)).orderBy(desc(t.auditEvents.at)).limit(limit));
    return rows.map((r) => ({ id: String(r.id), at: iso(r.at)!, actor: r.actor, type: r.type, summary: r.summary, actionId: r.actionId, meta: r.meta }));
  }

  async appendAudit(e: Omit<AuditEvent, "id" | "at">) {
    await this.tx((tx) =>
      tx.insert(t.auditEvents).values({ workspaceId: this.workspaceId, actor: e.actor, type: e.type, summary: e.summary, actionId: e.actionId ?? null, meta: e.meta ?? {} }),
    );
  }

  // ── Sync helpers (not part of the shared interface) ───────────────────────

  /** Insert or update normalized records. Returns ids whose content changed (to re-embed). */
  async upsertRecords(connectionId: string | null, recs: WorkRecord[]): Promise<string[]> {
    if (!recs.length) return [];
    return this.tx(async (tx) => {
      const changed: string[] = [];
      for (const r of recs) {
        const contentHash = recordContentHash(r);
        const values = {
          workspaceId: this.workspaceId,
          connectionId,
          clientId: r.clientId,
          kind: r.kind,
          provider: r.provider,
          externalId: r.externalId,
          canonicalKey: r.canonicalKey,
          sourceUrl: r.sourceUrl,
          threadKey: r.threadKey,
          title: r.title.slice(0, 500),
          snippet: r.snippet.slice(0, 300),
          body: r.body.slice(0, 20000),
          author: r.author,
          participants: r.participants.slice(0, 50),
          occurredAt: r.occurredAt,
          startsAt: r.startsAt ?? null,
          endsAt: r.endsAt ?? null,
          location: r.location ?? null,
          dueAt: r.dueAt ?? null,
          status: r.status ?? null,
          assignee: r.assignee ?? null,
          flags: r.flags,
          isSample: r.isSample,
          contentHash,
        };
        const [row] = await tx
          .insert(t.records)
          .values(values)
          .onConflictDoUpdate({
            target: [t.records.workspaceId, t.records.connectionId, t.records.provider, t.records.externalId],
            set: { ...values, updatedAt: sql`now()`, embedding: sql`CASE WHEN records.content_hash = ${contentHash} THEN records.embedding ELSE NULL END` },
            setWhere: sql`records.content_hash <> ${contentHash} OR records.client_id IS DISTINCT FROM ${r.clientId}`,
          })
          .returning({ id: t.records.id, embedding: t.records.embedding });
        if (row && !row.embedding) changed.push(row.id);
      }
      return changed;
    });
  }

  /** Deletes records that one connection synced (other accounts may hold an item with the same id). */
  async deleteRecordsByExternalId(connectionId: string, provider: Provider, externalIds: string[]) {
    if (!externalIds.length) return;
    await this.tx((tx) =>
      tx
        .delete(t.records)
        .where(
          and(
            eq(t.records.workspaceId, this.workspaceId),
            eq(t.records.connectionId, connectionId),
            eq(t.records.provider, provider),
            inArray(t.records.externalId, externalIds),
          ),
        ),
    );
  }

  async recordsMissingEmbeddings(limit = 64) {
    const embedder = getEmbedder();
    const rows = await this.tx((tx) =>
      tx
        .select(RECORD_COLUMNS)
        .from(t.records)
        .where(and(eq(t.records.workspaceId, this.workspaceId), or(sql`${t.records.embedding} IS NULL`, ne(t.records.embeddingModel, embedder.model))))
        .limit(limit),
    );
    return rows.map(rowToRecord);
  }

  async saveEmbeddings(model: string, items: { id: string; vector: number[] }[]) {
    await this.tx(async (tx) => {
      for (const it of items) {
        await tx
          .update(t.records)
          .set({ embedding: it.vector, embeddingModel: model })
          .where(and(eq(t.records.id, it.id), eq(t.records.workspaceId, this.workspaceId)));
      }
    });
  }

  async reassignClients(assign: (r: WorkRecord) => string | null) {
    const recs = await this.listRecords({ limit: 5000 });
    await this.tx(async (tx) => {
      for (const r of recs) {
        const next = assign(r);
        if (next !== r.clientId) await tx.update(t.records).set({ clientId: next }).where(and(eq(t.records.id, r.id), eq(t.records.workspaceId, this.workspaceId)));
      }
    });
  }

  async hasRecords(): Promise<boolean> {
    const [row] = await this.tx((tx) => tx.select({ id: t.records.id }).from(t.records).where(and(eq(t.records.workspaceId, this.workspaceId), isNotNull(t.records.id))).limit(1));
    return !!row;
  }
}
