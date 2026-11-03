import type { Citation, Client, Dossier, Priority, SearchHit, WorkRecord } from "@/lib/domain/types";
import { localEngine, suggestedSteps } from "@/lib/ai/engine";
import { contentVersion, rankPriorities } from "@/lib/ranking/rank";
import { addDays, isSameZonedDay, startOfZonedDay } from "@/lib/time";
import { terms } from "@/lib/retrieval/lexical";
import type { Ctx } from "./context";

export interface PriorityBoard {
  clients: Client[];
  priorities: Priority[];
  now: Priority[];
  later: Priority[];
  handled: Priority[];
  quiet: Priority[];
}

/** Working window: two weeks back, two weeks ahead. */
async function workingSet(ctx: Ctx): Promise<WorkRecord[]> {
  return ctx.repo.listRecords({ since: addDays(ctx.now, -14) });
}

export async function loadBoard(ctx: Ctx, scope: string | null = ctx.scope): Promise<PriorityBoard> {
  const [clients, records, states, enrichments] = await Promise.all([
    ctx.repo.listClients(),
    workingSet(ctx),
    ctx.repo.getStates(),
    ctx.repo.getEnrichments(),
  ]);
  const all = rankPriorities({ records, clients, now: ctx.now, tz: ctx.tz, selfEmails: ctx.selfEmails, states, enrichments });
  const priorities = scope ? all.filter((p) => p.clientId === scope) : all;
  return {
    clients,
    priorities,
    now: priorities.filter((p) => p.group === "now"),
    later: priorities.filter((p) => p.group === "later"),
    handled: priorities.filter((p) => p.group === "handled"),
    quiet: priorities.filter((p) => p.group === "quiet"),
  };
}

export async function setPriorityState(ctx: Ctx, priorityId: string, state: "handled" | "open" | "snoozed", snoozeHours = 3) {
  const board = await loadBoard(ctx, null);
  const p = board.priorities.find((x) => x.id === priorityId);
  if (!p) throw new Error("That item no longer exists.");
  if (state === "open") await ctx.repo.setState(priorityId, null);
  else
    await ctx.repo.setState(priorityId, {
      state,
      at: ctx.now.toISOString(),
      snoozedUntil: state === "snoozed" ? new Date(ctx.now.getTime() + snoozeHours * 3_600_000).toISOString() : null,
    });
  await ctx.repo.appendAudit({
    actor: ctx.viewer.email,
    type: `priority.${state}`,
    summary: `${state === "open" ? "Reopened" : state === "handled" ? "Marked handled" : `Snoozed for ${snoozeHours}h`}: ${p.title}`,
    meta: { priorityId },
  });
}

export async function getDossier(ctx: Ctx, priorityId: string): Promise<(Dossier & { related: WorkRecord[]; clients: Client[] }) | null> {
  const board = await loadBoard(ctx, null);
  const priority = board.priorities.find((p) => p.id === priorityId);
  if (!priority) return null;
  const records = (await ctx.repo.listRecords({ ids: priority.recordIds })).sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));

  // Related context from the same client that the linking rules didn't join.
  const hits = await ctx.repo.searchRecords(`${priority.title} ${records.map((r) => r.externalId).join(" ")}`, {
    clientId: priority.clientId,
    limit: 8,
  });
  const related = hits
    .map((h) => h.record)
    .filter((r) => !priority.recordIds.includes(r.id) && !r.flags.automated && !r.duplicateOf && r.clientId === priority.clientId)
    .slice(0, 3);

  const enrichment = priority.enrichment ?? (await localEngine.enrich({ priority, records, clients: board.clients, now: ctx.now, tz: ctx.tz, userName: ctx.viewer.name }));
  return {
    priority,
    records,
    messages: records.filter((r) => r.kind === "email" || r.kind === "message"),
    events: records.filter((r) => r.kind === "event"),
    tasks: records.filter((r) => r.kind === "task"),
    summary: enrichment.summary,
    summarySource: priority.enrichment ? "ai" : "extractive",
    nextSteps: enrichment.nextSteps.length ? enrichment.nextSteps : suggestedSteps(priority, records),
    related,
    clients: board.clients,
  };
}

/** Generate (or refresh) AI enrichment for one matter. No-op without an external AI provider. */
export async function enrichPriority(ctx: Ctx, priorityId: string): Promise<{ ok: boolean; reason?: string }> {
  if (!ctx.ai.external) return { ok: false, reason: "AI summaries are turned off on this server." };
  const board = await loadBoard(ctx, null);
  const priority = board.priorities.find((p) => p.id === priorityId);
  if (!priority) return { ok: false, reason: "Not found" };
  const records = await ctx.repo.listRecords({ ids: priority.recordIds });
  const enrichment = await ctx.ai.enrich({ priority, records, clients: board.clients, now: ctx.now, tz: ctx.tz, userName: ctx.viewer.name });
  await ctx.repo.saveEnrichment(priorityId, { ...enrichment, version: contentVersion(records) });
  await ctx.repo.appendAudit({
    actor: "folio",
    type: "ai.enriched",
    summary: `Sent ${records.length} record${records.length === 1 ? "" : "s"} to ${ctx.ai.label} to summarise “${priority.title}”.`,
    meta: { priorityId, model: enrichment.model, recordIds: records.map((r) => r.id) },
  });
  return { ok: true };
}

export interface Briefing {
  headline: string;
  subhead: string;
  startWith: Priority[];
  laterToday: Priority[];
  todaysEvents: (WorkRecord & { priorityId: string | null })[];
  quietCount: number;
  handledCount: number;
  clients: Client[];
}

export async function getBriefing(ctx: Ctx): Promise<Briefing> {
  const board = await loadBoard(ctx);
  const dayStart = startOfZonedDay(ctx.now, ctx.tz);
  const events = (await ctx.repo.listRecords({ since: dayStart }))
    .filter((r) => r.kind === "event" && r.startsAt && isSameZonedDay(new Date(r.startsAt), ctx.now, ctx.tz))
    .filter((r) => !ctx.scope || r.clientId === ctx.scope)
    .sort((a, b) => a.startsAt!.localeCompare(b.startsAt!));
  const eventToPriority = new Map<string, string>();
  for (const p of board.priorities) for (const id of p.recordIds) eventToPriority.set(id, p.id);

  const n = board.now.length;
  const clientCount = new Set(board.priorities.filter((p) => p.group !== "quiet" && p.clientId).map((p) => p.clientId)).size;
  const external = events.filter((e) => e.clientId);
  const headline =
    n === 0 ? "Nothing urgent. A good day for deep work." : n <= 3 ? "A focused day, with space between." : "A full day. Start with the few that can't wait.";
  const parts = [
    clientCount ? `You're balancing ${clientCount} client${clientCount === 1 ? "" : "s"} today.` : "",
    n ? `${n} ${n === 1 ? "thing needs" : "things need"} you before the end of the day` : "Nothing needs you right away",
    external.length ? `and you have ${external.length} client meeting${external.length === 1 ? "" : "s"}.` : ".",
    board.later.length ? ` ${board.later.length} more can wait until later.` : "",
  ];
  return {
    headline,
    subhead: parts.join(" ").replace(/\s+\./g, ".").replace(/ +/g, " ").trim(),
    startWith: board.now.slice(0, 3),
    laterToday: board.later.slice(0, 4),
    todaysEvents: events.map((e) => ({ ...e, priorityId: eventToPriority.get(e.id) ?? null })),
    quietCount: board.quiet.length,
    handledCount: board.handled.length,
    clients: board.clients,
  };
}

export async function search(ctx: Ctx, query: string, limit = 12): Promise<SearchHit[]> {
  const q = query.trim();
  if (!q) return [];
  const board = await loadBoard(ctx, null);
  const qTerms = terms(q);
  const hits: SearchHit[] = [];
  for (const c of board.clients) {
    if (c.name.toLowerCase().includes(q.toLowerCase())) hits.push({ type: "client", id: c.id, title: c.name, subtitle: "Client workspace", clientId: c.id });
  }
  const recordToPriority = new Map<string, string>();
  for (const p of board.priorities) for (const id of p.recordIds) recordToPriority.set(id, p.id);
  for (const p of board.priorities) {
    const t = terms(`${p.title} ${p.description}`);
    if (qTerms.every((x) => t.some((y) => y.startsWith(x)))) {
      hits.push({ type: "priority", id: p.id, title: p.title, subtitle: groupLabel(p.group), clientId: p.clientId, priorityId: p.id });
    }
  }
  const records = await ctx.repo.searchRecords(q, { clientId: ctx.scope, limit });
  for (const { record: r } of records) {
    hits.push({
      type: "record",
      id: r.id,
      title: r.title,
      subtitle: `${r.author.name} · ${r.snippet.slice(0, 80)}`,
      clientId: r.clientId,
      provider: r.provider,
      priorityId: recordToPriority.get(r.id) ?? null,
    });
  }
  return hits.slice(0, limit + 4);
}

export function groupLabel(g: Priority["group"]): string {
  return g === "now" ? "Now" : g === "later" ? "Later today" : g === "handled" ? "Handled" : "Filtered out";
}

const GENERIC = /\b(today|now|need|urgent|priorit|catch me up|what('?s| is) (up|happening)|can wait|overview|summary|week)\b/i;

export async function chat(ctx: Ctx, question: string, history: { role: "user" | "assistant"; text: string }[]) {
  const board = await loadBoard(ctx);
  const hits = await ctx.repo.searchRecords(question, { clientId: ctx.scope, limit: 8 });
  const picked = new Map<string, WorkRecord>();
  for (const h of hits) if (!h.record.duplicateOf) picked.set(h.record.id, h.record);
  if (GENERIC.test(question) || picked.size < 3) {
    const ids = [...board.now, ...board.later].slice(0, 6).flatMap((p) => p.recordIds.slice(0, 2));
    for (const r of await ctx.repo.listRecords({ ids })) if (picked.size < 10) picked.set(r.id, r);
  }
  const records = [...picked.values()].filter((r) => !r.flags.automated || /newsletter|digest|receipt|notification/i.test(question));
  const scopeLabel = ctx.scope ? `the ${board.clients.find((c) => c.id === ctx.scope)?.name ?? "selected"} client workspace` : "all clients";
  const answer = await ctx.ai.answer({ question, history, records, clients: board.clients, scopeLabel, now: ctx.now, tz: ctx.tz, userName: ctx.viewer.name });

  if (ctx.ai.external) {
    await ctx.repo.appendAudit({
      actor: "folio",
      type: "ai.chat",
      summary: `Answered a question using ${records.length} record${records.length === 1 ? "" : "s"} sent to ${ctx.ai.label}. The question and answer were not stored.`,
      meta: { recordIds: records.map((r) => r.id) },
    });
  }
  const byId = new Map(records.map((r) => [r.id, r]));
  const citations: Citation[] = answer.citations
    .map((c) => {
      const r = byId.get(c.recordId);
      return r ? { recordId: r.id, title: r.title, provider: r.provider, sourceUrl: r.sourceUrl, quote: c.quote, isSample: r.isSample } : null;
    })
    .filter((x): x is Citation => !!x);
  const recordToPriority = Object.fromEntries(board.priorities.flatMap((p) => p.recordIds.map((id) => [id, p.id])));
  return { text: answer.text, citations, engine: ctx.ai.label, recordToPriority };
}
