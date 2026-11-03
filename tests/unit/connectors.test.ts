import { describe, expect, it } from "vitest";
import { normalizeCalendarEvent, normalizeGmail, parseAddressList, refineThreadFlags, stripQuoted, type GmailMessage } from "@/lib/connectors/google/normalize";
import { assignClient } from "@/lib/connectors/assign";
import { DEMO_CLIENTS } from "@/lib/demo/seed";
import { CONNECTORS } from "@/lib/connectors/registry";

const b64 = (s: string) => Buffer.from(s).toString("base64url");
const ctx = { workspaceId: "ws", accountEmail: "me@studio.co" };

function gmail(over: Partial<GmailMessage> & { headers?: Record<string, string>; text?: string } = {}): GmailMessage {
  const headers = { From: "Dana Reyes <dana@acmestudio.com>", To: "me@studio.co", Subject: "Scope", "Message-ID": "<m1@acme>", ...over.headers };
  return {
    id: over.id ?? "m1",
    threadId: over.threadId ?? "t1",
    labelIds: over.labelIds ?? ["INBOX"],
    internalDate: over.internalDate ?? String(Date.parse("2026-11-02T13:00:00Z")),
    snippet: "snippet",
    payload: {
      mimeType: "multipart/alternative",
      headers: Object.entries(headers).map(([name, value]) => ({ name, value })),
      parts: [
        { mimeType: "text/plain", body: { data: b64(over.text ?? "Can we lock scope?\n\nOn Mon, Dana wrote:\n> old stuff") } },
        { mimeType: "text/html", body: { data: b64("<p>html</p>") } },
      ],
    },
  };
}

describe("Gmail normalization", () => {
  it("maps headers, strips quoted history and links back to Gmail", () => {
    const r = normalizeGmail(gmail(), ctx);
    expect(r.author).toEqual({ name: "Dana Reyes", email: "dana@acmestudio.com" });
    expect(r.body).toBe("Can we lock scope?");
    expect(r.canonicalKey).toBe("<m1@acme>");
    expect(r.threadKey).toBe("gmail:t1");
    expect(r.sourceUrl).toContain("mail.google.com");
    expect(r.flags.directlyAddressed).toBe(true);
    expect(r.flags.awaitingMyReply).toBe(true);
  });

  it("recognises automated and bulk mail", () => {
    const r = normalizeGmail(gmail({ headers: { From: "Digest <no-reply@tool.io>", "List-Unsubscribe": "<mailto:x>" } }), ctx);
    expect(r.flags.automated).toBe(true);
    expect(r.flags.bulk).toBe(true);
    expect(r.flags.awaitingMyReply).toBe(false);
  });

  it("only the latest inbound message in a thread awaits a reply, and not after I replied", () => {
    const first = normalizeGmail(gmail({ id: "a", internalDate: "1000" }), ctx);
    const second = normalizeGmail(gmail({ id: "b", internalDate: "2000" }), ctx);
    let out = refineThreadFlags([first, second], ctx.accountEmail);
    expect(out.map((r) => r.flags.awaitingMyReply)).toEqual([false, true]);
    const mine = normalizeGmail(gmail({ id: "c", internalDate: "3000", headers: { From: "Me <me@studio.co>", To: "dana@acmestudio.com" } }), ctx);
    out = refineThreadFlags([first, second, mine], ctx.accountEmail);
    expect(out.some((r) => r.flags.awaitingMyReply)).toBe(false);
  });

  it("parses quoted names with commas", () => {
    expect(parseAddressList('"Reyes, Dana" <dana@x.com>, bob@y.com')).toEqual([
      { name: "Reyes, Dana", email: "dana@x.com" },
      { name: "bob@y.com", email: "bob@y.com" },
    ]);
  });

  it("strips quoted lines", () => {
    expect(stripQuoted("Yes.\n> earlier\n>> older")).toBe("Yes.");
  });
});

describe("Calendar normalization", () => {
  it("maps attendees, RSVP state and skips cancelled events", () => {
    const r = normalizeCalendarEvent(
      {
        id: "e1",
        iCalUID: "uid1",
        summary: "Kickoff",
        start: { dateTime: "2026-11-05T15:00:00Z" },
        end: { dateTime: "2026-11-05T16:00:00Z" },
        attendees: [{ email: "Me@studio.co", self: true, responseStatus: "needsAction" }, { email: "sam@northstarhealth.org", displayName: "Sam" }, { email: "room@r", resource: true }],
        organizer: { email: "sam@northstarhealth.org" },
        htmlLink: "https://calendar.google.com/x",
      },
      { ...ctx, tz: "UTC" },
    )!;
    expect(r.participants.map((p) => p.email)).toEqual(["me@studio.co", "sam@northstarhealth.org"]);
    expect(r.flags.awaitingMyReply).toBe(true);
    expect(r.sourceUrl).toBe("https://calendar.google.com/x");
    expect(normalizeCalendarEvent({ id: "x", status: "cancelled" }, { ...ctx, tz: "UTC" })).toBeNull();
  });
});

describe("client assignment", () => {
  const base = { title: "", body: "", externalId: "x", participants: [] };
  it("assigns by participant domain, ignoring my own address", () => {
    expect(assignClient({ ...base, author: { name: "D", email: "dana@acmestudio.com" } }, DEMO_CLIENTS, ["me@studio.co"])).toBe("acme");
  });
  it("assigns by Jira key and Slack channel keywords", () => {
    expect(assignClient({ ...base, author: { name: "J" }, externalId: "BLM-58" }, DEMO_CLIENTS, [])).toBe("bloom");
    expect(assignClient({ ...base, author: { name: "S" }, body: "posted in #northstar" }, DEMO_CLIENTS, [])).toBe("northstar");
  });
  it("leaves ambiguous records unassigned", () => {
    expect(
      assignClient({ ...base, author: { name: "x", email: "a@acmestudio.com" }, participants: [{ name: "y", email: "b@bloomandco.com" }] }, DEMO_CLIENTS, []),
    ).toBeNull();
  });
});

describe("connector registry", () => {
  it("requests read-only scopes on connect and keeps write scopes separate", () => {
    for (const c of CONNECTORS) {
      expect(c.readScopes.length).toBeGreaterThan(0);
      for (const s of c.readScopes) expect(c.writeScopes).not.toContain(s);
    }
    const gmail = CONNECTORS.find((c) => c.provider === "gmail")!;
    expect(gmail.readScopes).toEqual(["https://www.googleapis.com/auth/gmail.readonly"]);
    expect(CONNECTORS.filter((c) => c.availability === "available").map((c) => c.provider)).toEqual(["gmail", "google_calendar"]);
  });
});
