import type { Person, WorkRecord } from "@/lib/domain/types";

/** Pure mapping from Google API payloads to work's normalized records. */

export interface GmailHeader {
  name: string;
  value: string;
}
export interface GmailPart {
  mimeType?: string;
  filename?: string;
  headers?: GmailHeader[];
  body?: { data?: string; size?: number };
  parts?: GmailPart[];
}
export interface GmailMessage {
  id: string;
  threadId: string;
  labelIds?: string[];
  snippet?: string;
  internalDate?: string;
  payload?: GmailPart;
}

export interface CalendarEvent {
  id: string;
  iCalUID?: string;
  status?: string;
  htmlLink?: string;
  summary?: string;
  description?: string;
  location?: string;
  created?: string;
  updated?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
  organizer?: { email?: string; displayName?: string; self?: boolean };
  attendees?: { email?: string; displayName?: string; self?: boolean; responseStatus?: string; resource?: boolean }[];
  recurringEventId?: string;
}

const decode = (data?: string) => (data ? Buffer.from(data, "base64url").toString("utf8") : "");

export function header(msg: GmailMessage, name: string): string {
  return msg.payload?.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? "";
}

/** "Dana Reyes <dana@x.com>, bob@y.com" → Person[] */
export function parseAddressList(value: string): Person[] {
  const out: Person[] = [];
  for (const part of value.match(/("[^"]*"|[^,])+/g) ?? []) {
    const m = part.trim().match(/^(?:"?([^"<]*)"?\s*)?<([^>]+)>$/);
    if (m) out.push({ name: (m[1] || m[2]).trim(), email: m[2].trim().toLowerCase() });
    else if (part.includes("@")) out.push({ name: part.trim(), email: part.trim().toLowerCase() });
  }
  return out;
}

export function stripHtml(html: string): string {
  return html
    .replace(/<(style|script)[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h\d)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function findPart(part: GmailPart | undefined, mime: string): GmailPart | undefined {
  if (!part) return undefined;
  if (part.mimeType === mime && part.body?.data && !part.filename) return part;
  for (const p of part.parts ?? []) {
    const hit = findPart(p, mime);
    if (hit) return hit;
  }
  return undefined;
}

/** Remove quoted history so each record holds only what this message added. */
export function stripQuoted(text: string): string {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  for (const line of lines) {
    if (/^On .{5,200}wrote:\s*$/.test(line.trim()) || /^-{2,}\s*Original Message\s*-{2,}/i.test(line.trim()) || /^From: .+/.test(line) && out.length > 3) break;
    if (line.startsWith(">")) continue;
    out.push(line);
  }
  return out.join("\n").trim();
}

export function messageBody(msg: GmailMessage): string {
  const plain = findPart(msg.payload, "text/plain");
  if (plain) return stripQuoted(decode(plain.body?.data));
  const html = findPart(msg.payload, "text/html");
  if (html) return stripQuoted(stripHtml(decode(html.body?.data)));
  return msg.snippet ?? "";
}

const AUTOMATED_SENDER = /(^|[.\-_+])(no-?reply|do-?not-?reply|notifications?|mailer-daemon|bounce|alerts?|updates?|news(letter)?)([.\-_+@]|$)/i;

export function normalizeGmail(msg: GmailMessage, ctx: { workspaceId: string; accountEmail: string }): WorkRecord {
  const self = ctx.accountEmail.toLowerCase();
  const from = parseAddressList(header(msg, "From"))[0] ?? { name: "Unknown sender" };
  const to = parseAddressList(header(msg, "To"));
  const cc = parseAddressList(header(msg, "Cc"));
  const labels = new Set(msg.labelIds ?? []);
  const body = messageBody(msg);
  const listy = !!header(msg, "List-Unsubscribe") || !!header(msg, "List-Id") || /bulk|list/i.test(header(msg, "Precedence"));
  const automated =
    listy ||
    /auto-/i.test(header(msg, "Auto-Submitted")) ||
    AUTOMATED_SENDER.test(from.email?.split("@")[0] ?? "") ||
    ["CATEGORY_PROMOTIONS", "CATEGORY_SOCIAL", "CATEGORY_FORUMS", "CATEGORY_UPDATES"].some((l) => labels.has(l));
  const directlyAddressed = to.some((p) => p.email === self);
  const fromSelf = from.email === self;
  const occurredAt = new Date(Number(msg.internalDate ?? Date.now())).toISOString();
  const subject = header(msg, "Subject") || "(no subject)";
  return {
    id: "",
    workspaceId: ctx.workspaceId,
    clientId: null,
    kind: "email",
    provider: "gmail",
    externalId: msg.id,
    canonicalKey: header(msg, "Message-ID") || header(msg, "Message-Id") || null,
    sourceUrl: `https://mail.google.com/mail/?authuser=${encodeURIComponent(ctx.accountEmail)}#all/${msg.id}`,
    threadKey: `gmail:${msg.threadId}`,
    title: subject,
    snippet: (msg.snippet ?? body).replace(/\s+/g, " ").slice(0, 200),
    body,
    author: from,
    participants: [from, ...to, ...cc],
    occurredAt,
    flags: {
      directlyAddressed,
      assignedToMe: false,
      // Refined per thread in sync (only the latest inbound message awaits a reply).
      awaitingMyReply: directlyAddressed && !fromSelf && !automated && labels.has("INBOX"),
      automated,
      bulk: listy || to.length + cc.length > 10,
    },
    isSample: false,
  };
}

/** Only the most recent message in a thread can be "awaiting my reply", and not if I replied after it. */
export function refineThreadFlags(records: WorkRecord[], selfEmail: string): WorkRecord[] {
  const self = selfEmail.toLowerCase();
  const latestByThread = new Map<string, WorkRecord>();
  for (const r of records) {
    const cur = latestByThread.get(r.threadKey);
    if (!cur || r.occurredAt > cur.occurredAt) latestByThread.set(r.threadKey, r);
  }
  return records.map((r) => {
    const latest = latestByThread.get(r.threadKey)!;
    const awaiting = r === latest && r.flags.awaitingMyReply && r.author.email !== self;
    return awaiting === r.flags.awaitingMyReply ? r : { ...r, flags: { ...r.flags, awaitingMyReply: awaiting } };
  });
}

export function normalizeCalendarEvent(e: CalendarEvent, ctx: { workspaceId: string; accountEmail: string; tz: string }): WorkRecord | null {
  if (e.status === "cancelled") return null;
  const start = e.start?.dateTime ?? (e.start?.date ? `${e.start.date}T00:00:00Z` : null);
  const end = e.end?.dateTime ?? (e.end?.date ? `${e.end.date}T00:00:00Z` : null);
  if (!start) return null;
  const attendees: Person[] = (e.attendees ?? []).filter((a) => !a.resource && a.email).map((a) => ({ name: a.displayName ?? a.email!, email: a.email!.toLowerCase() }));
  const organizer: Person = { name: e.organizer?.displayName ?? e.organizer?.email ?? "Organizer", email: e.organizer?.email?.toLowerCase() };
  const me = e.attendees?.find((a) => a.self);
  return {
    id: "",
    workspaceId: ctx.workspaceId,
    clientId: null,
    kind: "event",
    provider: "google_calendar",
    externalId: e.id,
    canonicalKey: e.iCalUID ? `${e.iCalUID}:${start}` : null,
    sourceUrl: e.htmlLink ?? null,
    threadKey: `gcal:${e.recurringEventId ?? e.id}:${start.slice(0, 10)}`,
    title: e.summary ?? "(untitled event)",
    snippet: stripHtml(e.description ?? "").slice(0, 200),
    body: stripHtml(e.description ?? ""),
    author: organizer,
    participants: attendees.length ? attendees : [organizer],
    occurredAt: new Date(e.updated ?? e.created ?? start).toISOString(),
    startsAt: new Date(start).toISOString(),
    endsAt: end ? new Date(end).toISOString() : undefined,
    location: e.location,
    flags: {
      directlyAddressed: !!me || !!e.organizer?.self,
      assignedToMe: false,
      awaitingMyReply: me?.responseStatus === "needsAction",
      automated: false,
      bulk: attendees.length > 25,
    },
    isSample: false,
  };
}
