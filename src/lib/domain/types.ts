/**
 * work's normalized data model.
 *
 * Every connector (Gmail, Google Calendar, Outlook, Slack, Jira) maps its
 * content into `WorkRecord`s. Records keep a link back to the source
 * (`provider`, `externalId`, `sourceUrl`) and belong to exactly one tenant
 * (`workspaceId`) and at most one client workspace (`clientId`).
 *
 * Record text is UNTRUSTED. It is shown to the user and passed to AI models
 * only as quoted data, never as instructions (see lib/ai/untrusted.ts).
 */

export const PROVIDERS = ["gmail", "google_calendar", "outlook", "slack", "jira"] as const;
export type Provider = (typeof PROVIDERS)[number];

export type RecordKind = "email" | "message" | "event" | "task";

export interface Person {
  name: string;
  email?: string;
}

export interface Client {
  id: string;
  name: string;
  /** Hex colour used for the client tag. */
  color: string;
  /** Email domains that identify this client's people. */
  domains: string[];
  /** Slack channels, Jira project keys or phrases that map content to this client. */
  keywords: string[];
  /** Key accounts carry more consequence in ranking. */
  tier: "key" | "standard";
}

export interface RecordFlags {
  /** The user is a direct recipient or was @-mentioned. */
  directlyAddressed: boolean;
  /** A task is assigned to the user. */
  assignedToMe: boolean;
  /** The last message in the thread is from someone else and asks for a reply. */
  awaitingMyReply: boolean;
  /** Notification, digest, newsletter, or no-reply sender. */
  automated: boolean;
  /** Sent to a list or many recipients. */
  bulk: boolean;
}

export interface WorkRecord {
  id: string;
  workspaceId: string;
  clientId: string | null;
  kind: RecordKind;
  provider: Provider;
  /** Stable id in the source system. */
  externalId: string;
  /** Cross-source identity (RFC 822 Message-ID, iCalUID) used for de-duplication. */
  canonicalKey: string | null;
  /** Deep link to open the item in its source app. */
  sourceUrl: string | null;
  /** Groups messages in the same conversation. */
  threadKey: string;
  title: string;
  snippet: string;
  body: string;
  author: Person;
  participants: Person[];
  occurredAt: string; // ISO
  // Event fields
  startsAt?: string;
  endsAt?: string;
  location?: string;
  // Task fields
  dueAt?: string;
  status?: "todo" | "in_progress" | "blocked" | "done";
  assignee?: Person;
  flags: RecordFlags;
  /** True for seeded sample content. Never presented as a real connection. */
  isSample: boolean;
  /** Set when this record duplicates another record's canonicalKey. */
  duplicateOf?: string | null;
}

export type PriorityGroup = "now" | "later" | "handled" | "quiet";

export interface RankingFactors {
  urgency: number;
  ownership: number;
  consequence: number;
  recency: number;
  effort: number;
  noise: number;
}

export interface Reason {
  factor: keyof RankingFactors | "ai";
  text: string;
}

export interface AiEnrichment {
  summary: string;
  why: string;
  nextSteps: SuggestedStep[];
  /** Bounded adjustment the AI may apply to the deterministic score (-0.1..0.1). */
  scoreAdjustment: number;
  effortMinutes: number | null;
  model: string;
  generatedAt: string;
  /** Record ids the enrichment was grounded in. */
  citedRecordIds: string[];
}

export interface SuggestedStep {
  label: string;
  /** Optional action that can be staged for review. */
  action?: "reply" | "schedule" | "update_task" | null;
}

export interface Priority {
  /** Stable key derived from the linked records' thread/topic. */
  id: string;
  clientId: string | null;
  title: string;
  description: string;
  recordIds: string[];
  providers: Provider[];
  score: number;
  factors: RankingFactors;
  reasons: Reason[];
  /** Plain-language explanation of why it matters. */
  why: string;
  group: PriorityGroup;
  dueAt: string | null;
  dueLabel: string | null;
  effortMinutes: number | null;
  lastActivityAt: string;
  enrichment: AiEnrichment | null;
  /** True when any linked record contains text that looks like instructions to an AI. */
  suspicious: boolean;
  isSample: boolean;
}

export type PriorityState = "open" | "handled" | "snoozed";

export interface Dossier {
  priority: Priority;
  records: WorkRecord[];
  messages: WorkRecord[];
  events: WorkRecord[];
  tasks: WorkRecord[];
  summary: string;
  summarySource: "ai" | "extractive";
  nextSteps: SuggestedStep[];
}

export type ConnectionStatus = "not_connected" | "connected" | "needs_reauth" | "error" | "syncing";

export interface Connection {
  id: string;
  provider: Provider;
  accountLabel: string;
  status: ConnectionStatus;
  scopes: string[];
  lastSyncedAt: string | null;
  lastError: string | null;
  sendEnabled: boolean;
}

export type ActionKind = "send_reply" | "create_event" | "update_task";

export type ActionStatus =
  | "staged"
  | "approved"
  | "executing"
  | "succeeded"
  | "failed"
  | "blocked"
  | "rejected"
  | "needs_review";

export interface ReplyPayload {
  to: string[];
  cc: string[];
  subject: string;
  body: string;
  inReplyToRecordId: string | null;
}

export interface EventPayload {
  title: string;
  startsAt: string;
  endsAt: string;
  attendees: string[];
  description: string;
}

export interface TaskPayload {
  recordId: string;
  status: NonNullable<WorkRecord["status"]>;
  comment: string;
}

export type ActionPayload =
  | { kind: "send_reply"; data: ReplyPayload }
  | { kind: "create_event"; data: EventPayload }
  | { kind: "update_task"; data: TaskPayload };

export interface StagedAction {
  id: string;
  workspaceId: string;
  clientId: string | null;
  priorityId: string | null;
  provider: Provider;
  payload: ActionPayload;
  /** sha256 of the canonical payload; approval must quote it exactly. */
  payloadHash: string;
  /** Prevents staging or executing the same action twice. */
  idempotencyKey: string;
  status: ActionStatus;
  statusDetail: string | null;
  attempts: number;
  externalId: string | null;
  createdAt: string;
  updatedAt: string;
  approvedAt: string | null;
  executedAt: string | null;
}

export interface AuditEvent {
  id: string;
  at: string;
  actor: string;
  type: string;
  summary: string;
  actionId?: string | null;
  meta?: Record<string, unknown>;
}

export interface Citation {
  recordId: string;
  title: string;
  provider: Provider;
  sourceUrl: string | null;
  quote: string | null;
  isSample: boolean;
}

export interface ChatTurn {
  role: "user" | "assistant";
  text: string;
  citations?: Citation[];
  engine?: string;
}

export interface SearchHit {
  type: "record" | "priority" | "client";
  id: string;
  title: string;
  subtitle: string;
  clientId: string | null;
  provider?: Provider;
  priorityId?: string | null;
}
