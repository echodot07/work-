import type { AiEnrichment, Client, Priority, SuggestedStep, WorkRecord } from "@/lib/domain/types";
import { sentenceMatching } from "@/lib/ranking/signals";
import { pickAnchor } from "@/lib/ranking/rank";

export interface EnrichInput {
  priority: Priority;
  records: WorkRecord[];
  clients: Client[];
  now: Date;
  tz: string;
  userName: string;
}

export interface AnswerInput {
  question: string;
  history: { role: "user" | "assistant"; text: string }[];
  records: WorkRecord[];
  clients: Client[];
  scopeLabel: string;
  now: Date;
  tz: string;
  userName: string;
}

export interface Answer {
  text: string;
  citations: { recordId: string; quote: string | null }[];
}

export interface DraftInput {
  priority: Priority;
  records: WorkRecord[];
  replyTo: WorkRecord;
  userName: string;
  intent?: string;
}

export interface Draft {
  subject: string;
  body: string;
}

export interface AiEngine {
  /** Machine id shown in the UI, e.g. "claude-opus-5-5" or "local-extractive". */
  id: string;
  /** Human label, e.g. "Claude Opus 5.5" or "On-server extractive summaries (no AI provider)". */
  label: string;
  /** True when content is sent to an external AI provider. */
  external: boolean;
  /** Company that runs the external model (e.g. "Google", "Anthropic"); null for on-server engines. */
  provider: string | null;
  enrich(input: EnrichInput): Promise<AiEnrichment>;
  answer(input: AnswerInput): Promise<Answer>;
  draftReply(input: DraftInput): Promise<Draft>;
}

const firstName = (name: string) => name.split(/\s+/)[0];

export function suggestedSteps(priority: Priority, records: WorkRecord[]): SuggestedStep[] {
  const steps: SuggestedStep[] = [];
  const awaiting = records.filter((r) => r.flags.awaitingMyReply && r.kind === "email");
  const tasks = records.filter((r) => r.kind === "task" && r.status !== "done");
  const meetings = records.filter((r) => r.kind === "event" && r.startsAt);
  if (priority.suspicious && priority.reasons.some((r) => r.text.includes("phishing"))) {
    steps.push({ label: "Don't click links or share payment details. Confirm with your contact through a known channel.", action: null });
    return steps;
  }
  for (const r of awaiting.slice(0, 2)) steps.push({ label: `Reply to ${firstName(r.author.name)} about “${r.title.replace(/^re:\s*/i, "")}”`, action: "reply" });
  for (const t of tasks.slice(0, 2)) steps.push({ label: `Update ${t.externalId} (${t.status?.replace("_", " ")})`, action: "update_task" });
  if (meetings.length) steps.push({ label: `Block 15 minutes to prepare for “${meetings[0].title}”`, action: "schedule" });
  if (!steps.length) steps.push({ label: "Read the thread and mark it handled when you're done.", action: null });
  return steps;
}

/**
 * Deterministic fallback used when no AI provider is configured. It never
 * invents content: summaries are sentences quoted from the records.
 */
export const localEngine: AiEngine = {
  id: "local-extractive",
  label: "Basic summaries (quotes from your messages)",
  external: false,
  provider: null,

  async enrich({ priority, records }) {
    const anchor = pickAnchor(records);
    const body = anchor.body.replace(/^(hi|hello|hey|dear)\b[^,\n]*[,\n]+\s*/i, "");
    const ask = sentenceMatching(body, /\b(can we|could (we|you)|please|need|let me know|sign-off|reply|confirm)\b/i);
    const lead = body.split(/(?<=[.!?])\s+/).slice(0, 2).join(" ").trim();
    const summary = [`${anchor.author.name}: ${lead}`, ask && !lead.includes(ask) ? `Ask: ${ask}` : ""].filter(Boolean).join(" ");
    return {
      summary,
      why: priority.why,
      nextSteps: suggestedSteps(priority, records),
      scoreAdjustment: 0,
      effortMinutes: priority.effortMinutes,
      model: "local-extractive",
      generatedAt: new Date().toISOString(),
      citedRecordIds: [anchor.id],
    };
  },

  async answer({ records }) {
    if (!records.length) {
      return { text: "I couldn't find anything in your workspace that matches that. Try a client name, a person, or a topic.", citations: [] };
    }
    // Prefer records with something to quote over bare calendar entries.
    const top = [...records].sort((a, b) => Number(b.body.length > 40) - Number(a.body.length > 40)).slice(0, 4);
    const lines = top.map((r, i) => `• ${r.title} — ${r.author.name}: “${r.snippet.slice(0, 140)}${r.snippet.length > 140 ? "…" : ""}” [${i + 1}]`);
    return {
      text: `AI answers are turned off on this server, so here are the most relevant items instead:\n\n${lines.join("\n")}`,
      citations: top.map((r) => ({ recordId: r.id, quote: null })),
    };
  },

  async draftReply({ replyTo, userName }) {
    return {
      subject: replyTo.title.startsWith("Re:") ? replyTo.title : `Re: ${replyTo.title}`,
      body: `Hi ${firstName(replyTo.author.name)},\n\nThanks for this — [your reply here].\n\nBest,\n${firstName(userName)}`,
    };
  },
};
