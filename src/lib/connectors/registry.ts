import type { Provider } from "@/lib/domain/types";

export interface ConnectorInfo {
  provider: Provider;
  name: string;
  description: string;
  /** "available" connectors have a working implementation; "planned" ones are documented but not built yet. */
  availability: "available" | "planned";
  auth: "google" | "microsoft" | "slack" | "atlassian";
  /** Requested when connecting. Read-only. */
  readScopes: string[];
  /** Requested only when the user turns on sending/editing for this connector. */
  writeScopes: string[];
  reads: string;
  writes: string;
  /** What normalized content work stores from this source. */
  stores: string;
}

export const CONNECTORS: ConnectorInfo[] = [
  {
    provider: "gmail",
    name: "Gmail",
    description: "Email threads, who's waiting on you, and what they asked.",
    availability: "available",
    auth: "google",
    readScopes: ["https://www.googleapis.com/auth/gmail.readonly"],
    writeScopes: ["https://www.googleapis.com/auth/gmail.send"],
    reads: "Your email from the last 14 days, then new email as it arrives. Only the text is kept; attachments aren't saved.",
    writes: "Sends a reply only after you approve it, exactly as you saw it.",
    stores: "Subject, sender, recipients, date, plain-text body (up to 20k characters), thread id and a link back to Gmail.",
  },
  {
    provider: "google_calendar",
    name: "Google Calendar",
    description: "Meetings, who's attending, and what needs preparation.",
    availability: "available",
    auth: "google",
    readScopes: ["https://www.googleapis.com/auth/calendar.readonly"],
    writeScopes: ["https://www.googleapis.com/auth/calendar.events"],
    reads: "Your main calendar from a week ago to three weeks ahead, kept up to date.",
    writes: "Adds an event only after you approve it, with the exact time and people shown.",
    stores: "Title, time, location, attendees, description and a link back to Google Calendar.",
  },
  {
    provider: "outlook",
    name: "Outlook",
    description: "Email and calendar from Microsoft 365 accounts.",
    availability: "planned",
    auth: "microsoft",
    readScopes: ["Mail.Read", "Calendars.Read", "offline_access"],
    writeScopes: ["Mail.Send", "Calendars.ReadWrite"],
    reads: "Your Outlook email and calendar.",
    writes: "Replies and events you approve.",
    stores: "The same details as Gmail and Google Calendar.",
  },
  {
    provider: "slack",
    name: "Slack",
    description: "Mentions, direct messages, and client channel threads.",
    availability: "planned",
    auth: "slack",
    readScopes: ["channels:history", "groups:history", "im:history", "users:read"],
    writeScopes: ["chat:write"],
    reads: "Messages that mention you, DMs, and channels you map to a client.",
    writes: "Thread replies you approve.",
    stores: "Message text, author, channel, timestamp and a permalink.",
  },
  {
    provider: "jira",
    name: "Jira",
    description: "Issues assigned to you, due dates, and blockers.",
    availability: "planned",
    auth: "atlassian",
    readScopes: ["read:jira-work", "read:jira-user", "offline_access"],
    writeScopes: ["write:jira-work"],
    reads: "Issues assigned to or watched by you in projects you map to a client.",
    writes: "Status changes and comments you approve.",
    stores: "Issue key, summary, description, status, due date, assignee and a link.",
  },
];

export const connectorFor = (p: Provider) => CONNECTORS.find((c) => c.provider === p)!;

export const PROVIDER_LABEL: Record<Provider, string> = {
  gmail: "Gmail",
  google_calendar: "Google Calendar",
  outlook: "Outlook",
  slack: "Slack",
  jira: "Jira",
};
