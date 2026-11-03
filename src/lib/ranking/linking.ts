import type { Client, WorkRecord } from "@/lib/domain/types";
import { durations } from "@/lib/time";

/**
 * Groups related records into "matters" (one priority card each) using
 * deterministic, explainable rules:
 *
 *  1. Same conversation thread.
 *  2. A record mentions a task key (e.g. ACME-142) that exists as a task.
 *  3. A message is about an upcoming meeting: same client, a shared
 *     participant, the meeting starts within 4 days, and the text overlaps the
 *     meeting by a meeting word (call, sync, kickoff…) or two topic words.
 *
 * Duplicates (same canonical key synced twice) are excluded before linking.
 */

const TASK_KEY = /\b([A-Z][A-Z0-9]{1,9}-\d{1,6})\b/g;
const MEETING_WORDS = new Set(["call", "sync", "kickoff", "standup", "walkthrough", "review", "meeting", "demo", "workshop", "interview"]);
const STOP = new Set(
  "this that with from have will your about there their would could should which what when where them they then than just also into only some more like been were here able after before because please thanks thank hello morning today tomorrow week same link need needs want".split(
    " ",
  ),
);

export function tokens(text: string, exclude: Set<string> = new Set()): Set<string> {
  const out = new Set<string>();
  for (const raw of text.toLowerCase().split(/[^a-z0-9]+/)) {
    if (raw.length < 4 && !MEETING_WORDS.has(raw)) continue;
    if (STOP.has(raw) || exclude.has(raw) || /^\d+$/.test(raw)) continue;
    // crude singularisation so "launches" ≈ "launch"
    out.add(raw.length > 5 && raw.endsWith("es") ? raw.slice(0, -2) : raw.length > 4 && raw.endsWith("s") ? raw.slice(0, -1) : raw);
  }
  return out;
}

export function mentionedTaskKeys(text: string): string[] {
  return [...text.matchAll(TASK_KEY)].map((m) => m[1]);
}

/** Mark records whose canonicalKey was already seen. The earliest-synced copy wins. */
export function markDuplicates(records: WorkRecord[]): WorkRecord[] {
  const seen = new Map<string, string>();
  const ordered = [...records].sort((a, b) => scoreCanonical(b) - scoreCanonical(a) || a.id.localeCompare(b.id));
  const dupOf = new Map<string, string>();
  for (const r of ordered) {
    if (!r.canonicalKey) continue;
    const key = `${r.kind}:${r.canonicalKey.toLowerCase()}`;
    const first = seen.get(key);
    if (first) dupOf.set(r.id, first);
    else seen.set(key, r.id);
  }
  return records.map((r) => ({ ...r, duplicateOf: dupOf.get(r.id) ?? null }));
}

/** Prefer the copy where the user is a direct recipient. */
function scoreCanonical(r: WorkRecord): number {
  return (r.flags.directlyAddressed ? 2 : 0) + (r.flags.bulk ? -1 : 0);
}

class UnionFind {
  private parent = new Map<string, string>();
  find(x: string): string {
    const p = this.parent.get(x);
    if (!p || p === x) {
      this.parent.set(x, x);
      return x;
    }
    const root = this.find(p);
    this.parent.set(x, root);
    return root;
  }
  union(a: string, b: string) {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.parent.set(rb, ra);
  }
}

export function clientExclusions(clients: Client[]): Set<string> {
  const ex = new Set<string>();
  for (const c of clients) {
    for (const t of tokens(c.name)) ex.add(t);
    for (const d of c.domains) for (const t of tokens(d.split(".")[0])) ex.add(t);
  }
  return ex;
}

export function linkRecords(records: WorkRecord[], clients: Client[], selfEmails: string[]): WorkRecord[][] {
  const self = new Set(selfEmails.map((e) => e.toLowerCase()));
  const live = records.filter((r) => !r.duplicateOf);
  const uf = new UnionFind();
  live.forEach((r) => uf.find(r.id));

  // 1. Same thread.
  const byThread = new Map<string, string>();
  for (const r of live) {
    const first = byThread.get(r.threadKey);
    if (first) uf.union(first, r.id);
    else byThread.set(r.threadKey, r.id);
  }

  // 2. Task key mentions.
  const taskByKey = new Map(live.filter((r) => r.kind === "task").map((t) => [t.externalId, t.id]));
  for (const r of live) {
    for (const key of mentionedTaskKeys(`${r.title}\n${r.body}`)) {
      const taskId = taskByKey.get(key);
      if (taskId && taskId !== r.id) uf.union(taskId, r.id);
    }
  }

  // 3. Messages that relate to an upcoming meeting.
  const exclude = clientExclusions(clients);
  const events = live.filter((r) => r.kind === "event" && r.clientId && r.startsAt);
  const others = live.filter((r) => r.kind !== "event" && r.clientId && !r.flags.automated);
  for (const r of others) {
    const rTokens = tokens(`${r.title} ${r.body}`, exclude);
    const rPeople = new Set(r.participants.concat(r.author).map((p) => p.email?.toLowerCase()).filter(Boolean));
    for (const e of events) {
      if (e.clientId !== r.clientId) continue;
      const start = new Date(e.startsAt!).getTime();
      const sent = new Date(r.occurredAt).getTime();
      if (start < sent || start - sent > 4 * durations.DAY) continue;
      const sharesPerson = e.participants.some((p) => p.email && !self.has(p.email.toLowerCase()) && rPeople.has(p.email.toLowerCase()));
      if (!sharesPerson) continue;
      const eTokens = tokens(`${e.title} ${e.body}`, exclude);
      const overlap = [...eTokens].filter((t) => rTokens.has(t));
      if (overlap.some((t) => MEETING_WORDS.has(t)) || overlap.length >= 2) uf.union(e.id, r.id);
    }
  }

  const groups = new Map<string, WorkRecord[]>();
  for (const r of live) {
    const root = uf.find(r.id);
    const g = groups.get(root) ?? [];
    g.push(r);
    groups.set(root, g);
  }
  return [...groups.values()];
}
