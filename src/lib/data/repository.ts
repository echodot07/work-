import type {
  AiEnrichment,
  AuditEvent,
  Client,
  Connection,
  StagedAction,
  WorkRecord,
} from "@/lib/domain/types";
import type { StoredState } from "@/lib/ranking/rank";

export type Mode = "demo" | "live";

export interface Viewer {
  id: string;
  name: string;
  email: string;
  initials: string;
}

export type StoredEnrichment = AiEnrichment & { version: string };

export interface RecordQuery {
  clientId?: string | null;
  /** Only records that occurred, start, or are due after this instant. */
  since?: Date;
  ids?: string[];
  limit?: number;
}

export interface ScoredRecord {
  record: WorkRecord;
  score: number;
}

export type InsertActionResult = { action: StagedAction; duplicate: false } | { action: StagedAction; duplicate: true };

/**
 * Tenant-scoped data access. An instance is bound to exactly one workspace;
 * there is no method that takes a workspace id, so callers cannot reach
 * another tenant's data. The Postgres implementation additionally enforces
 * row-level security (see drizzle/0001_init.sql).
 */
export interface Repository {
  readonly mode: Mode;
  readonly workspaceId: string;

  listClients(): Promise<Client[]>;
  saveClient(client: Client): Promise<Client>;
  deleteClient(id: string): Promise<void>;

  listRecords(q?: RecordQuery): Promise<WorkRecord[]>;
  searchRecords(query: string, opts: { clientId: string | null; limit: number }): Promise<ScoredRecord[]>;

  getStates(): Promise<Record<string, StoredState>>;
  setState(priorityId: string, state: StoredState | null): Promise<void>;

  getEnrichments(): Promise<Record<string, StoredEnrichment>>;
  saveEnrichment(priorityId: string, enrichment: StoredEnrichment): Promise<void>;

  listConnections(): Promise<Connection[]>;

  listActions(): Promise<StagedAction[]>;
  getAction(id: string): Promise<StagedAction | null>;
  /** Inserts unless a non-rejected action with the same idempotency key exists. */
  insertAction(action: StagedAction): Promise<InsertActionResult>;
  /** Compare-and-set: only updates when the current status is one of `from`. */
  transitionAction(id: string, from: StagedAction["status"][], patch: Partial<StagedAction>): Promise<StagedAction | null>;

  listAudit(limit?: number): Promise<AuditEvent[]>;
  appendAudit(event: Omit<AuditEvent, "id" | "at">): Promise<void>;
}
