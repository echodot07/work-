import { bigserial, boolean, integer, jsonb, pgTable, primaryKey, text, timestamp, uuid, vector } from "drizzle-orm/pg-core";
import type { Person, RecordFlags } from "@/lib/domain/types";

// Mirrors drizzle/0001_init.sql (the SQL file is the source of truth for
// RLS policies, generated columns and indexes).

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "string" });

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const accessCodes = pgTable("access_codes", {
  codeHash: text("code_hash").primaryKey(),
  hint: text("hint").notNull(),
  label: text("label").notNull(),
  createdBy: text("created_by").notNull(),
  maxUses: integer("max_uses").notNull(),
  uses: integer("uses").notNull().default(0),
  expiresAt: ts("expires_at"),
  revokedAt: ts("revoked_at"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const accessCodeRedemptions = pgTable("access_code_redemptions", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  codeHash: text("code_hash").notNull(),
  userId: uuid("user_id").notNull(),
  email: text("email").notNull(),
  redeemedAt: ts("redeemed_at").notNull().defaultNow(),
});

export const sessions = pgTable("sessions", {
  id: text("id").primaryKey(),
  userId: uuid("user_id").notNull(),
  expiresAt: ts("expires_at").notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const workspaces = pgTable("workspaces", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  tz: text("tz").notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const memberships = pgTable(
  "memberships",
  {
    workspaceId: uuid("workspace_id").notNull(),
    userId: uuid("user_id").notNull(),
    role: text("role").notNull(),
  },
  (t) => [primaryKey({ columns: [t.workspaceId, t.userId] })],
);

export const clients = pgTable("clients", {
  id: uuid("id").primaryKey().defaultRandom(),
  workspaceId: uuid("workspace_id").notNull(),
  name: text("name").notNull(),
  color: text("color").notNull(),
  domains: text("domains").array().notNull(),
  keywords: text("keywords").array().notNull(),
  tier: text("tier").$type<"key" | "standard">().notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const connections = pgTable("connections", {
  id: uuid("id").primaryKey().defaultRandom(),
  workspaceId: uuid("workspace_id").notNull(),
  provider: text("provider").notNull(),
  accountEmail: text("account_email").notNull(),
  status: text("status").notNull(),
  scopes: text("scopes").array().notNull(),
  sendEnabled: boolean("send_enabled").notNull(),
  encryptedTokens: text("encrypted_tokens").notNull(),
  cursor: jsonb("cursor").$type<Record<string, unknown>>().notNull(),
  lastSyncedAt: ts("last_synced_at"),
  lastError: text("last_error"),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const records = pgTable("records", {
  id: uuid("id").primaryKey().defaultRandom(),
  workspaceId: uuid("workspace_id").notNull(),
  connectionId: uuid("connection_id"),
  clientId: uuid("client_id"),
  kind: text("kind").$type<"email" | "message" | "event" | "task">().notNull(),
  provider: text("provider").notNull(),
  externalId: text("external_id").notNull(),
  canonicalKey: text("canonical_key"),
  sourceUrl: text("source_url"),
  threadKey: text("thread_key").notNull(),
  title: text("title").notNull(),
  snippet: text("snippet").notNull(),
  body: text("body").notNull(),
  author: jsonb("author").$type<Person>().notNull(),
  participants: jsonb("participants").$type<Person[]>().notNull(),
  occurredAt: ts("occurred_at").notNull(),
  startsAt: ts("starts_at"),
  endsAt: ts("ends_at"),
  location: text("location"),
  dueAt: ts("due_at"),
  status: text("status"),
  assignee: jsonb("assignee").$type<Person>(),
  flags: jsonb("flags").$type<RecordFlags>().notNull(),
  isSample: boolean("is_sample").notNull(),
  contentHash: text("content_hash").notNull(),
  embedding: vector("embedding", { dimensions: 1024 }),
  embeddingModel: text("embedding_model"),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const priorityStates = pgTable(
  "priority_states",
  {
    workspaceId: uuid("workspace_id").notNull(),
    priorityId: text("priority_id").notNull(),
    state: text("state").$type<"handled" | "snoozed">().notNull(),
    at: ts("at").notNull(),
    snoozedUntil: ts("snoozed_until"),
  },
  (t) => [primaryKey({ columns: [t.workspaceId, t.priorityId] })],
);

export const enrichments = pgTable(
  "enrichments",
  {
    workspaceId: uuid("workspace_id").notNull(),
    priorityId: text("priority_id").notNull(),
    version: text("version").notNull(),
    data: jsonb("data").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.workspaceId, t.priorityId] })],
);

export const actions = pgTable("actions", {
  id: uuid("id").primaryKey().defaultRandom(),
  workspaceId: uuid("workspace_id").notNull(),
  clientId: uuid("client_id"),
  priorityId: text("priority_id"),
  provider: text("provider").notNull(),
  payload: jsonb("payload").notNull(),
  payloadHash: text("payload_hash").notNull(),
  idempotencyKey: text("idempotency_key").notNull(),
  status: text("status").notNull(),
  statusDetail: text("status_detail"),
  attempts: integer("attempts").notNull(),
  externalId: text("external_id"),
  createdBy: uuid("created_by"),
  approvedBy: uuid("approved_by"),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
  approvedAt: ts("approved_at"),
  executedAt: ts("executed_at"),
});

export const auditEvents = pgTable("audit_events", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  workspaceId: uuid("workspace_id").notNull(),
  at: ts("at").notNull().defaultNow(),
  actor: text("actor").notNull(),
  type: text("type").notNull(),
  summary: text("summary").notNull(),
  actionId: uuid("action_id"),
  meta: jsonb("meta").$type<Record<string, unknown>>().notNull(),
});

export const jobs = pgTable("jobs", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  workspaceId: uuid("workspace_id"),
  type: text("type").notNull(),
  payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
  dedupeKey: text("dedupe_key"),
  status: text("status").$type<"queued" | "running" | "done" | "failed">().notNull(),
  attempts: integer("attempts").notNull(),
  maxAttempts: integer("max_attempts").notNull(),
  runAt: ts("run_at").notNull(),
  lockedAt: ts("locked_at"),
  lockedBy: text("locked_by"),
  lastError: text("last_error"),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});
