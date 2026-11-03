import type { AuditEvent, Client, Connection, StagedAction, WorkRecord } from "@/lib/domain/types";
import { buildDemoRecords, DEMO_CLIENTS, DEMO_INITIAL_HANDLED_THREADS, DEMO_WORKSPACE_ID, demoNow } from "@/lib/demo/seed";
import { hashEmbed } from "@/lib/ai/embeddings";
import { cosine } from "@/lib/ai/embeddings";
import { bm25, recordText, rrf } from "@/lib/retrieval/lexical";
import { linkRecords, markDuplicates } from "@/lib/ranking/linking";
import { priorityIdFor, type StoredState } from "@/lib/ranking/rank";
import type { InsertActionResult, RecordQuery, Repository, ScoredRecord, StoredEnrichment } from "./repository";

/**
 * Demo mode keeps each visitor's changes (handled items, staged actions,
 * audit log) in server memory, keyed by an opaque demo-session cookie. It
 * resets when the server restarts. Nothing here talks to an external service.
 */

interface DemoState {
  createdAt: number;
  touchedAt: number;
  clients: Client[];
  states: Record<string, StoredState>;
  enrichments: Record<string, StoredEnrichment>;
  actions: StagedAction[];
  audit: AuditEvent[];
}

const MAX_SESSIONS = 500;
const TTL_MS = 1000 * 60 * 60 * 12;

const g = globalThis as unknown as { __folioDemo?: Map<string, DemoState>; __folioDemoRecords?: { day: string; records: WorkRecord[]; vectors: Map<string, number[]> } };
const sessions = (g.__folioDemo ??= new Map());

function corpus(): { records: WorkRecord[]; vectors: Map<string, number[]> } {
  const now = demoNow();
  const day = now.toISOString().slice(0, 10);
  if (!g.__folioDemoRecords || g.__folioDemoRecords.day !== day) {
    const records = buildDemoRecords(now);
    const vectors = new Map(records.map((r) => [r.id, hashEmbed(recordText(r))]));
    g.__folioDemoRecords = { day, records, vectors };
  }
  return g.__folioDemoRecords;
}

function initialState(): DemoState {
  const { records } = corpus();
  const now = demoNow();
  const clusters = linkRecords(markDuplicates(records), DEMO_CLIENTS, ["alex@morganstudio.co"]);
  const states: Record<string, StoredState> = {};
  for (const c of clusters) {
    if (c.some((r) => DEMO_INITIAL_HANDLED_THREADS.includes(r.threadKey))) {
      states[priorityIdFor(c)] = { state: "handled", at: new Date(now.getTime() - 60 * 60 * 1000).toISOString() };
    }
  }
  return {
    createdAt: Date.now(),
    touchedAt: Date.now(),
    clients: structuredClone(DEMO_CLIENTS),
    states,
    enrichments: {},
    actions: [],
    audit: [
      {
        id: "audit_demo_start",
        at: new Date().toISOString(),
        actor: "system",
        type: "demo.started",
        summary: "Demo workspace created with sample data. No accounts are connected and nothing will be sent.",
      },
    ],
  };
}

function gc() {
  const now = Date.now();
  for (const [k, v] of sessions) if (now - v.touchedAt > TTL_MS) sessions.delete(k);
  if (sessions.size > MAX_SESSIONS) {
    const oldest = [...sessions.entries()].sort((a, b) => a[1].touchedAt - b[1].touchedAt).slice(0, sessions.size - MAX_SESSIONS);
    for (const [k] of oldest) sessions.delete(k);
  }
}

export function resetDemoSession(sessionId: string) {
  sessions.set(sessionId, initialState());
}

let seq = 0;
const id = (prefix: string) => `${prefix}_${Date.now().toString(36)}${(seq++).toString(36)}`;

export class DemoRepository implements Repository {
  readonly mode = "demo" as const;
  readonly workspaceId = DEMO_WORKSPACE_ID;
  private s: DemoState;

  constructor(sessionId: string) {
    gc();
    let s = sessions.get(sessionId);
    if (!s) {
      s = initialState();
      sessions.set(sessionId, s);
    }
    s.touchedAt = Date.now();
    this.s = s;
  }

  async listClients() {
    return structuredClone(this.s.clients);
  }

  async saveClient(client: Client) {
    const i = this.s.clients.findIndex((c) => c.id === client.id);
    if (i >= 0) this.s.clients[i] = client;
    else this.s.clients.push(client);
    return client;
  }

  async deleteClient(clientId: string) {
    this.s.clients = this.s.clients.filter((c) => c.id !== clientId);
  }

  async listRecords(q: RecordQuery = {}) {
    const known = new Set(this.s.clients.map((c) => c.id));
    let out = corpus().records.map((r) => (r.clientId && !known.has(r.clientId) ? { ...r, clientId: null } : r));
    if (q.ids) {
      const ids = new Set(q.ids);
      out = out.filter((r) => ids.has(r.id));
    }
    if (q.clientId !== undefined) out = out.filter((r) => r.clientId === q.clientId);
    if (q.since) {
      const t = q.since.toISOString();
      out = out.filter((r) => r.occurredAt >= t || (r.startsAt ?? "") >= t || (r.dueAt ?? "") >= t);
    }
    return q.limit ? out.slice(0, q.limit) : out;
  }

  async searchRecords(query: string, opts: { clientId: string | null; limit: number }): Promise<ScoredRecord[]> {
    const records = await this.listRecords(opts.clientId ? { clientId: opts.clientId } : {});
    const names = new Map(this.s.clients.map((c) => [c.id, c.name]));
    const lexical = bm25(
      query,
      records.map((r) => ({ id: r.id, text: recordText(r, r.clientId ? names.get(r.clientId) : "") })),
    );
    const qv = hashEmbed(query);
    const { vectors } = corpus();
    const semantic = records
      .map((r) => ({ id: r.id, s: cosine(qv, vectors.get(r.id) ?? qv) }))
      .filter((x) => x.s > 0.08)
      .sort((a, b) => b.s - a.s)
      .slice(0, 20);
    const fused = rrf([[...lexical.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k), semantic.map((x) => x.id)]);
    const byId = new Map(records.map((r) => [r.id, r]));
    return [...fused.entries()]
      .filter(([k]) => lexical.has(k) || (semantic.find((x) => x.id === k)?.s ?? 0) > 0.15)
      .sort((a, b) => b[1] - a[1])
      .slice(0, opts.limit)
      .map(([k, score]) => ({ record: byId.get(k)!, score }));
  }

  async getStates() {
    return { ...this.s.states };
  }

  async setState(priorityId: string, state: StoredState | null) {
    if (state) this.s.states[priorityId] = state;
    else delete this.s.states[priorityId];
  }

  async getEnrichments() {
    return { ...this.s.enrichments };
  }

  async saveEnrichment(priorityId: string, e: StoredEnrichment) {
    this.s.enrichments[priorityId] = e;
  }

  async listConnections(): Promise<Connection[]> {
    // Demo mode never has connected accounts.
    return [];
  }

  async listActions() {
    return structuredClone(this.s.actions).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async getAction(actionId: string) {
    const a = this.s.actions.find((x) => x.id === actionId);
    return a ? structuredClone(a) : null;
  }

  async insertAction(action: StagedAction): Promise<InsertActionResult> {
    const existing = this.s.actions.find((a) => a.idempotencyKey === action.idempotencyKey && a.status !== "rejected");
    if (existing) return { action: structuredClone(existing), duplicate: true };
    this.s.actions.push(structuredClone(action));
    return { action: structuredClone(action), duplicate: false };
  }

  async transitionAction(actionId: string, from: StagedAction["status"][], patch: Partial<StagedAction>) {
    const a = this.s.actions.find((x) => x.id === actionId);
    if (!a || !from.includes(a.status)) return null;
    Object.assign(a, structuredClone(patch), { updatedAt: new Date().toISOString() });
    return structuredClone(a);
  }

  async listAudit(limit = 200) {
    return [...this.s.audit].sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit);
  }

  async appendAudit(e: Omit<AuditEvent, "id" | "at">) {
    this.s.audit.push({ ...e, id: id("audit"), at: new Date().toISOString() });
  }
}
