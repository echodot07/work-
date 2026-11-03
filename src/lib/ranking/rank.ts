import type {
  AiEnrichment,
  Client,
  Priority,
  PriorityGroup,
  PriorityState,
  Provider,
  RankingFactors,
  Reason,
  WorkRecord,
} from "@/lib/domain/types";
import { recordIsSuspicious } from "@/lib/ai/untrusted";
import { durations, formatTime, relativeLabel } from "@/lib/time";
import { linkRecords, markDuplicates } from "./linking";
import { clamp, consequenceOf, effortMinutes, lookalikeOf, recordDeadlines, sentenceMatching, type Deadline } from "./signals";

/**
 * Deterministic ranking. Six factors, each 0..1, combined with fixed weights.
 * AI enrichment may nudge the score by at most ±0.1 and never changes the
 * group on its own — see `groupFor`.
 */
export const WEIGHTS = { urgency: 0.32, ownership: 0.25, consequence: 0.25, recency: 0.08, effort: 0.1, noise: -0.45 } as const;
export const MAX_AI_ADJUSTMENT = 0.1;

export interface StoredState {
  state: PriorityState;
  at: string;
  snoozedUntil?: string | null;
}

export interface RankInput {
  records: WorkRecord[];
  clients: Client[];
  now: Date;
  tz: string;
  selfEmails: string[];
  states?: Record<string, StoredState>;
  enrichments?: Record<string, AiEnrichment & { version: string }>;
}

export function fnv(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

/** Drop a leading "Hi Alex," so previews start with the substance. */
export function stripGreeting(text: string): string {
  return text.replace(/^(hi|hello|hey|dear)\b[^,\n]*[,\n]+\s*/i, "");
}

/** Messages and tasks, plus calendar invites still waiting for your RSVP. */
export function isActionable(r: WorkRecord): boolean {
  return r.kind !== "event" || r.flags.awaitingMyReply;
}

export function priorityIdFor(cluster: WorkRecord[]): string {
  const anchors = cluster.filter((r) => r.kind !== "event");
  const pool = anchors.length ? anchors : cluster;
  const oldest = [...pool].sort((a, b) => a.occurredAt.localeCompare(b.occurredAt) || a.id.localeCompare(b.id))[0];
  return `m_${fnv(oldest.threadKey)}`;
}

/** Changes whenever the matter gets new content; used to invalidate AI enrichment. */
export function contentVersion(cluster: WorkRecord[]): string {
  return fnv(
    cluster
      .map((r) => `${r.id}@${r.occurredAt}:${r.status ?? ""}:${r.dueAt ?? ""}:${r.startsAt ?? ""}`)
      .sort()
      .join("|"),
  );
}

function urgencyFrom(deadline: Deadline | null, now: Date): number {
  if (!deadline) return 0.1;
  const hours = (deadline.at.getTime() - now.getTime()) / durations.HOUR;
  if (hours <= 2) return 1;
  if (hours <= 4) return 0.9;
  if (hours <= 10) return 0.75;
  if (hours <= 24) return 0.55;
  if (hours <= 72) return 0.35;
  return 0.15;
}

function ownershipOf(r: WorkRecord): number {
  if (r.flags.directlyAddressed && r.flags.awaitingMyReply) return 0.95;
  if (r.flags.assignedToMe) return 0.9;
  if (r.flags.directlyAddressed) return 0.7;
  if (r.flags.bulk) return 0.1;
  return 0.35;
}

function effortScore(minutes: number | null): number {
  if (minutes == null) return 0.5;
  if (minutes <= 10) return 1;
  if (minutes <= 20) return 0.7;
  if (minutes <= 45) return 0.4;
  return 0.2;
}

function noiseOf(cluster: WorkRecord[]): number {
  const actionable = cluster.filter(isActionable);
  if (!actionable.length) return 0.3;
  if (actionable.every((r) => r.flags.automated)) return 0.9;
  if (actionable.every((r) => r.flags.bulk)) return 0.5;
  return 0;
}

export function groupFor(score: number, f: RankingFactors, state?: StoredState, now?: Date): PriorityGroup {
  if (state?.state === "handled") return "handled";
  if (state?.state === "snoozed" && (!state.snoozedUntil || !now || new Date(state.snoozedUntil) > now)) return "later";
  if (f.noise >= 0.6 || score < 0.3) return "quiet";
  if ((f.urgency >= 0.55 && score >= 0.6) || score >= 0.8 || (f.urgency >= 0.9 && f.ownership >= 0.7)) return "now";
  return "later";
}

function names(people: string[]): string {
  const u = [...new Set(people)];
  if (u.length <= 1) return u[0] ?? "";
  return `${u.slice(0, -1).join(", ")} and ${u[u.length - 1]}`;
}

function sentence(parts: string[]): string {
  return parts
    .filter(Boolean)
    .map((p) => {
      const s = `${p.charAt(0).toUpperCase()}${p.slice(1)}`;
      return /[.!?]["”]?$/.test(s) ? s : `${s}.`;
    })
    .join(" ");
}

function titleFor(anchor: WorkRecord): string {
  if (anchor.kind === "message") {
    const first = anchor.body.split(/(?<=[.!?:])\s+/)[0].replace(/@\w+/g, "you").replace(/[:\s]+$/, "");
    return first.length > 90 ? `${first.slice(0, 87)}…` : first;
  }
  return anchor.title.replace(/^(re|fwd?):\s*/i, "");
}

/** The record that best represents a matter: the email awaiting your reply, then tasks, then chat. */
export function pickAnchor(cluster: WorkRecord[]): WorkRecord {
  const rank = (r: WorkRecord) =>
    (r.kind === "event" ? -10 : 0) +
    (r.kind === "email" ? 2 : r.kind === "task" ? 1 : 0) +
    (r.flags.awaitingMyReply ? 3 : 0) +
    (r.flags.directlyAddressed ? 1 : 0) -
    (r.flags.automated ? 5 : 0);
  return [...cluster].sort((a, b) => rank(b) - rank(a) || b.occurredAt.localeCompare(a.occurredAt))[0];
}

export function rankPriorities(input: RankInput): Priority[] {
  const { clients, now, tz } = input;
  const clientById = new Map(clients.map((c) => [c.id, c]));
  const records = markDuplicates(input.records);
  const clusters = linkRecords(records, clients, input.selfEmails).filter((c) => c.some(isActionable));

  return clusters
    .map((cluster) => buildPriority(cluster, input, clientById, now, tz))
    .sort((a, b) => b.score - a.score || b.lastActivityAt.localeCompare(a.lastActivityAt));
}

function buildPriority(
  cluster: WorkRecord[],
  input: RankInput,
  clientById: Map<string, Client>,
  now: Date,
  tz: string,
): Priority {
  const id = priorityIdFor(cluster);
  const anchor = pickAnchor(cluster);
  const clientId = anchor.clientId ?? cluster.find((r) => r.clientId)?.clientId ?? null;
  const client = clientId ? clientById.get(clientId) : undefined;
  const actionable = cluster.filter(isActionable);
  const lastActivityAt = actionable.map((r) => r.occurredAt).sort().at(-1) ?? anchor.occurredAt;

  // Deadlines: tasks, stated deadlines, and meetings that the matter feeds into.
  const deadlines = cluster
    .flatMap((r) => recordDeadlines(r, tz))
    .filter((d) => d.at.getTime() > now.getTime() - 30 * durations.MIN)
    .filter((d) => d.kind !== "meeting" || d.at.toISOString() > lastActivityAt)
    .sort((a, b) => a.at.getTime() - b.at.getTime());
  const nearest = deadlines[0] ?? null;
  const meeting = deadlines.find((d) => d.kind === "meeting") ?? null;

  const conseq = actionable.map((r) => consequenceOf(r, client));
  let consequence = Math.max(...conseq.map((c) => c.score));
  if (meeting && meeting.at.getTime() - now.getTime() <= 4 * durations.DAY) consequence = clamp(consequence + 0.15);
  const costOfDelay = conseq.find((c) => c.costOfDelay)?.costOfDelay ?? null;

  const efforts = actionable.map(effortMinutes).filter((m): m is number => m != null);
  const effort = efforts.length ? Math.max(...efforts) : null;

  const factors: RankingFactors = {
    urgency: urgencyFrom(nearest, now),
    ownership: Math.max(...actionable.map(ownershipOf)),
    consequence,
    recency: Math.exp(-Math.max(0, now.getTime() - new Date(lastActivityAt).getTime()) / durations.DAY),
    effort: effortScore(effort),
    noise: noiseOf(cluster),
  };

  const lookalike = actionable.map((r) => lookalikeOf(r, [...clientById.values()])).find(Boolean) ?? null;
  const suspicious = cluster.some(recordIsSuspicious) || !!lookalike;

  const version = contentVersion(cluster);
  const storedEnrichment = input.enrichments?.[id];
  const enrichment = storedEnrichment && storedEnrichment.version === version ? storedEnrichment : null;
  const aiAdj = enrichment ? clamp(enrichment.scoreAdjustment, -MAX_AI_ADJUSTMENT, MAX_AI_ADJUSTMENT) : 0;

  const base =
    WEIGHTS.urgency * factors.urgency +
    WEIGHTS.ownership * factors.ownership +
    WEIGHTS.consequence * factors.consequence +
    WEIGHTS.recency * factors.recency +
    WEIGHTS.effort * factors.effort +
    WEIGHTS.noise * factors.noise;
  const score = clamp(base + aiAdj);

  // Handled matters reopen when new activity arrives after they were handled.
  let state = input.states?.[id];
  const reopened = state?.state === "handled" && lastActivityAt > state.at;
  if (reopened) state = undefined;

  const reasons = explain({ cluster, actionable, nearest, meeting, factors, costOfDelay, lookalike, suspicious, now, tz, reopened, client });
  if (enrichment && aiAdj !== 0) {
    reasons.push({ factor: "ai", text: `AI review ${aiAdj > 0 ? "raised" : "lowered"} the score slightly (${aiAdj > 0 ? "+" : ""}${aiAdj.toFixed(2)}).` });
  }

  const providers = [...new Set(cluster.map((r) => r.provider))] as Provider[];
  const dueAt = nearest ? nearest.at.toISOString() : null;

  return {
    id,
    clientId,
    title: titleFor(anchor),
    description: stripGreeting(anchor.body).replace(/\s+/g, " ").trim().slice(0, 260) || anchor.snippet,
    recordIds: cluster.map((r) => r.id),
    providers,
    score: Math.round(score * 1000) / 1000,
    factors,
    reasons,
    why: enrichment?.why || composeWhy(reasons),
    group: groupFor(score, factors, state, now),
    dueAt,
    dueLabel: nearest ? dueLabel(nearest, now, tz) : null,
    effortMinutes: enrichment?.effortMinutes ?? effort,
    lastActivityAt,
    enrichment,
    suspicious,
    isSample: cluster.every((r) => r.isSample),
  };
}

function dueLabel(d: Deadline, now: Date, tz: string): string {
  const rel = relativeLabel(d.at.toISOString(), now, tz);
  if (d.kind === "meeting") return `Meeting ${rel}`;
  if (d.at < now) return `Overdue · was ${formatTime(d.at, tz)}`;
  return `Due ${rel}`;
}

interface ExplainCtx {
  cluster: WorkRecord[];
  actionable: WorkRecord[];
  nearest: Deadline | null;
  meeting: Deadline | null;
  factors: RankingFactors;
  costOfDelay: string | null;
  lookalike: Client | null;
  suspicious: boolean;
  now: Date;
  tz: string;
  reopened: boolean;
  client: Client | undefined;
}

function explain(c: ExplainCtx): Reason[] {
  const out: Reason[] = [];
  if (c.lookalike) {
    out.push({
      factor: "noise",
      text: `the sender's domain imitates ${c.lookalike.name}'s${
        c.actionable.some((r) => /\b(bank|payment|card) details\b/i.test(r.body)) ? " and asks for payment details" : ""
      } — treat it as possible phishing`,
    });
  }
  if (c.suspicious && c.cluster.some(recordIsSuspicious)) {
    out.push({ factor: "noise", text: "it contains instructions aimed at AI tools, which work ignored" });
  }
  if (c.factors.noise >= 0.6) {
    const who = c.actionable[0]?.author.name ?? "a service";
    out.push({ factor: "noise", text: `this is an automated message from ${who} with nothing to act on` });
    return out;
  }
  if (c.reopened) out.push({ factor: "recency", text: "there's new activity since you marked it handled" });

  const waiting = c.actionable.filter((r) => r.flags.awaitingMyReply).map((r) => r.author.name);
  const assigned = c.actionable.filter((r) => r.kind === "task" && r.flags.assignedToMe);
  if (waiting.length && !c.lookalike) out.push({ factor: "ownership", text: `${names(waiting)} ${waiting.length > 1 ? "are" : "is"} waiting on your reply` });
  else if (assigned.length) out.push({ factor: "ownership", text: `${assigned.map((t) => t.externalId).join(" and ")} ${assigned.length > 1 ? "are" : "is"} assigned to you` });
  else if (c.actionable.some((r) => r.flags.directlyAddressed)) {
    out.push({ factor: "ownership", text: `${c.actionable.find((r) => r.flags.directlyAddressed)!.author.name} mentioned you directly` });
  }

  if (c.nearest && c.nearest.kind !== "meeting") {
    const when = relativeLabel(c.nearest.at.toISOString(), c.now, c.tz);
    const last = out[out.length - 1];
    const taskKey = c.nearest.label.replace(/ due$/, "");
    // "BLM-58 is assigned to you" + "BLM-58 is due Wed" → one sentence.
    if (c.nearest.kind === "task_due" && last?.text === `${taskKey} is assigned to you`) {
      last.text = `${taskKey} is assigned to you and due ${when}`;
    } else out.push({
      factor: "urgency",
      text:
        c.nearest.kind === "task_due"
          ? `${c.nearest.label.replace(/ due$/, "")} is due ${when}`
          : `the deadline is ${when} (${c.cluster.find((r) => r.id === c.nearest!.recordId)?.author.name ?? "sender"}: “${c.nearest.label}”)`,
    });
  }
  if (c.meeting) {
    out.push({ factor: "consequence", text: `it feeds into “${c.meeting.label}” ${relativeLabel(c.meeting.at.toISOString(), c.now, c.tz)}` });
  }
  if (c.costOfDelay) out.push({ factor: "consequence", text: `if it waits: “${trimQuote(c.costOfDelay)}”` });
  else if (c.client?.tier === "key" && c.factors.consequence >= 0.7) out.push({ factor: "consequence", text: `${c.client.name} is a key account` });

  const calm = c.actionable.map((r) => sentenceMatching(r.body, /\b(no rush|no pressure|not urgent|none are blocking|is fine)\b/i)).find(Boolean);
  if (calm && c.factors.urgency < 0.55) out.push({ factor: "urgency", text: `the sender says “${trimQuote(calm)}”` });
  if (c.factors.effort >= 0.7 && c.factors.noise < 0.6 && !c.lookalike) out.push({ factor: "effort", text: "it's a quick one" });
  return out;
}

function trimQuote(s: string): string {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > 120 ? `${t.slice(0, 117)}…` : t;
}

export function composeWhy(reasons: Reason[]): string {
  return sentence(reasons.filter((r) => r.factor !== "ai").map((r) => r.text));
}
