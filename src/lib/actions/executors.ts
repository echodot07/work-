import "server-only";
import type { StagedAction } from "@/lib/domain/types";
import type { Ctx } from "@/lib/services/context";
import { connectorFor } from "@/lib/connectors/registry";
import { accessTokenFor, googleConnectionFor } from "@/lib/connectors/google/sync";
import { GoogleApiError, googleFetch } from "@/lib/connectors/google/oauth";

export type ExecOutcome =
  | { kind: "succeeded"; externalId: string; detail: string }
  | { kind: "blocked"; detail: string }
  | { kind: "retryable"; detail: string }
  | { kind: "permanent"; detail: string }
  | { kind: "ambiguous"; detail: string };

/** RFC 2822 message, base64url-encoded for the Gmail API. Header values are sanitised against injection. */
export function buildRawEmail(opts: { from: string; to: string[]; cc: string[]; subject: string; body: string; inReplyTo?: string | null }): string {
  const clean = (s: string) => s.replace(/[\r\n]+/g, " ").trim();
  const encodeWord = (s: string) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s, "utf8").toString("base64")}?=`);
  const headers = [
    `From: ${clean(opts.from)}`,
    `To: ${opts.to.map(clean).join(", ")}`,
    ...(opts.cc.length ? [`Cc: ${opts.cc.map(clean).join(", ")}`] : []),
    `Subject: ${encodeWord(clean(opts.subject))}`,
    ...(opts.inReplyTo ? [`In-Reply-To: ${clean(opts.inReplyTo)}`, `References: ${clean(opts.inReplyTo)}`] : []),
    "MIME-Version: 1.0",
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: 8bit",
  ];
  return Buffer.from(`${headers.join("\r\n")}\r\n\r\n${opts.body.replace(/\r?\n/g, "\r\n")}`, "utf8").toString("base64url");
}

function classify(e: unknown): ExecOutcome {
  if (e instanceof GoogleApiError) {
    return e.retryable ? { kind: "retryable", detail: `Google returned ${e.status}. work will retry.` } : { kind: "permanent", detail: e.message };
  }
  // Network errors and timeouts: the request may or may not have reached Google.
  return {
    kind: "ambiguous",
    detail: "work couldn't confirm whether this went through (network error or timeout). Check the source app before retrying, so it isn't sent twice.",
  };
}

export async function executeAction(ctx: Ctx, action: StagedAction): Promise<ExecOutcome> {
  if (ctx.mode === "demo") {
    return { kind: "blocked", detail: "Demo mode: no account is connected, so nothing was sent or changed. Your approval was recorded in the audit history." };
  }
  const info = connectorFor(action.provider);
  if (info.availability !== "available") {
    return { kind: "blocked", detail: `${info.name} isn't available yet, so work can't perform this action. Nothing was changed.` };
  }

  if (action.payload.kind === "send_reply" && action.provider === "gmail") {
    const conn = await googleConnectionFor(ctx.repo.workspaceId, "gmail");
    if (!conn || conn.status === "needs_reauth") return { kind: "blocked", detail: "Gmail isn't connected. Reconnect it in Connected apps." };
    if (!conn.sendEnabled) return { kind: "blocked", detail: "Sending is turned off for Gmail. Turn it on in Connected apps (Google will ask for send permission)." };
    const p = action.payload.data;
    const original = p.inReplyToRecordId ? (await ctx.repo.listRecords({ ids: [p.inReplyToRecordId] }))[0] : null;
    const threadId = original?.threadKey.startsWith("gmail:") ? original.threadKey.slice(6) : undefined;
    try {
      const token = await accessTokenFor(ctx.repo.workspaceId, conn);
      const raw = buildRawEmail({ from: conn.accountEmail, to: p.to, cc: p.cc, subject: p.subject, body: p.body, inReplyTo: original?.canonicalKey });
      const sent = await googleFetch<{ id: string }>(token, "https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
        method: "POST",
        body: JSON.stringify({ raw, threadId }),
      });
      return { kind: "succeeded", externalId: sent.id, detail: `Sent from ${conn.accountEmail}.` };
    } catch (e) {
      return classify(e);
    }
  }

  if (action.payload.kind === "create_event" && action.provider === "google_calendar") {
    const conn = await googleConnectionFor(ctx.repo.workspaceId, "google_calendar");
    if (!conn || conn.status === "needs_reauth") return { kind: "blocked", detail: "Google Calendar isn't connected. Reconnect it in Connected apps." };
    if (!conn.sendEnabled) return { kind: "blocked", detail: "Editing is turned off for Google Calendar. Turn it on in Connected apps (Google will ask for calendar edit permission)." };
    const p = action.payload.data;
    try {
      const token = await accessTokenFor(ctx.repo.workspaceId, conn);
      const created = await googleFetch<{ id: string; htmlLink: string }>(
        token,
        `https://www.googleapis.com/calendar/v3/calendars/primary/events?sendUpdates=${p.attendees.length ? "all" : "none"}`,
        {
          method: "POST",
          body: JSON.stringify({
            summary: p.title,
            description: p.description,
            start: { dateTime: p.startsAt },
            end: { dateTime: p.endsAt },
            attendees: p.attendees.map((email) => ({ email })),
          }),
        },
      );
      return { kind: "succeeded", externalId: created.id, detail: "Added to your Google Calendar." };
    } catch (e) {
      return classify(e);
    }
  }

  return { kind: "blocked", detail: `work can't perform this action through ${info.name} yet. Nothing was changed.` };
}
