import type { Client, WorkRecord } from "@/lib/domain/types";
import { addDays, zonedInstant, zonedYmd } from "@/lib/time";

export interface Deadline {
  at: Date;
  label: string;
  recordId: string;
  kind: "task_due" | "meeting" | "stated";
}

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

/** Deadlines stated in plain text, interpreted relative to when the message was sent. */
export function statedDeadlines(r: WorkRecord, tz: string): Deadline[] {
  const text = `${r.title}\n${r.body}`;
  const sent = new Date(r.occurredAt);
  const { y, m, d } = zonedYmd(sent, tz);
  const out: Deadline[] = [];
  const push = (at: Date, phrase: string) => out.push({ at, label: phrase.trim(), recordId: r.id, kind: "stated" });

  for (const match of text.matchAll(/\b(?:by|before|until|due)\s+(?:the\s+)?(?:end of (?:the )?day|eod)\b/gi)) {
    push(zonedInstant(y, m, d, 17, 0, tz), match[0]);
  }
  for (const match of text.matchAll(/\b(?:by|before|until|closes at|due at|due by)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/gi)) {
    let h = Number(match[1]) % 12;
    if (match[3].toLowerCase() === "pm") h += 12;
    push(zonedInstant(y, m, d, h, Number(match[2] ?? 0), tz), match[0]);
  }
  for (const match of text.matchAll(/\b(?:by|before|until|due)\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/gi)) {
    const target = WEEKDAYS.indexOf(match[1].toLowerCase());
    const noon = zonedInstant(y, m, d, 12, 0, tz);
    const today = new Date(noon).getUTCDay();
    const delta = (target - today + 7) % 7;
    const day = zonedYmd(addDays(noon, delta), tz);
    push(zonedInstant(day.y, day.m, day.d, 17, 0, tz), match[0]);
  }
  for (const match of text.matchAll(/\b(?:by|before)\s+tomorrow\b/gi)) {
    const day = zonedYmd(addDays(zonedInstant(y, m, d, 12, 0, tz), 1), tz);
    push(zonedInstant(day.y, day.m, day.d, 17, 0, tz), match[0]);
  }
  return out;
}

export function recordDeadlines(r: WorkRecord, tz: string): Deadline[] {
  const out = r.kind === "event" ? [] : statedDeadlines(r, tz);
  if (r.kind === "task" && r.dueAt && r.status !== "done") {
    out.push({ at: new Date(r.dueAt), label: `${r.externalId} due`, recordId: r.id, kind: "task_due" });
  }
  if (r.kind === "event" && r.startsAt) {
    out.push({ at: new Date(r.startsAt), label: r.title, recordId: r.id, kind: "meeting" });
  }
  return out;
}

const CONSEQUENCE = /\b(contract|sow|legal|sign-?off|invoice|payment|purchase order|launch|blocks|blocking|blocked|deadline|kickoff|security|compliance|outage|escalat\w*)\b/i;
const COST_OF_DELAY = /\b(otherwise|if we miss|next cycle|following week|slip|delay(ed)?|moves? to the next)\b/i;
const CALM = /\b(no rush|no pressure|not urgent|none are blocking|whenever (you|works)|no action is needed|is fine)\b/i;

export function consequenceOf(r: WorkRecord, client: Client | undefined): { score: number; costOfDelay: string | null; calm: boolean } {
  const text = `${r.title}\n${r.body}`;
  let score = client ? (client.tier === "key" ? 0.5 : 0.35) : 0.15;
  if (CONSEQUENCE.test(text)) score += 0.25;
  const cost = sentenceMatching(r.body, COST_OF_DELAY);
  if (cost) score += 0.15;
  const calm = CALM.test(text);
  if (calm) score -= 0.25;
  return { score: clamp(score), costOfDelay: cost, calm };
}

export function effortMinutes(r: WorkRecord): number | null {
  const text = `${r.title}\n${r.body}`;
  const m = text.match(/\b(\d{1,3})\s*(?:minutes?|mins?)\b/i);
  if (m) return Number(m[1]);
  if (/\bhalf an hour\b/i.test(text)) return 30;
  if (/\b(attached|attachment|questionnaire|proposal|sow|contract|draft)\b/i.test(text)) return 30;
  if (r.kind === "email" && r.flags.awaitingMyReply) return 10;
  if (r.kind === "message" && r.flags.awaitingMyReply) return 5;
  if (r.kind === "task") return 30;
  return null;
}

/** Sender domain imitates a client's domain (e.g. acme-studio-payments.com vs acmestudio.com). */
export function lookalikeOf(r: WorkRecord, clients: Client[]): Client | null {
  const domain = r.author.email?.split("@")[1]?.toLowerCase();
  if (!domain) return null;
  for (const c of clients) {
    if (c.domains.some((d) => domain === d || domain.endsWith(`.${d}`))) return null;
  }
  // Compare the registrable part only: acmestudio.atlassian.net is a vendor
  // subdomain, acme-studio-payments.com is an imitation.
  const registrable = domain.split(".").slice(-2).join(".");
  const squashed = registrable.replace(/[^a-z0-9]/g, "");
  for (const c of clients) {
    for (const d of c.domains) {
      const base = d.split(".")[0].replace(/[^a-z0-9]/g, "");
      if (base.length >= 4 && squashed.includes(base)) return c;
    }
  }
  return null;
}

export function sentenceMatching(text: string, re: RegExp): string | null {
  const sentences = text.replace(/\n+/g, " ").split(/(?<=[.!?])\s+/);
  const hit = sentences.find((s) => re.test(s));
  return hit ? hit.trim() : null;
}

export function clamp(n: number, lo = 0, hi = 1): number {
  return Math.max(lo, Math.min(hi, n));
}
