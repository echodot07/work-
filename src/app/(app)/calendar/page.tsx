import type { Metadata } from "next";
import { CalendarDays, MapPin, Users } from "lucide-react";
import { requireCtx } from "@/lib/context";
import { loadBoard } from "@/lib/services/workspace";
import { addDays, formatTime, isSameZonedDay, startOfZonedDay } from "@/lib/time";
import { OpenDossierButton } from "@/components/open-dossier-button";
import { Badge, ClientTag, cx, EmptyState, PageHeader, SampleBadge } from "@/components/ui";

export const metadata: Metadata = { title: "Calendar" };

export default async function CalendarPage() {
  const ctx = await requireCtx();
  const start = startOfZonedDay(ctx.now, ctx.tz);
  const [board, records] = await Promise.all([loadBoard(ctx, null), ctx.repo.listRecords({ since: start })]);
  const clientById = new Map(board.clients.map((c) => [c.id, c]));
  const eventToPriority = new Map(board.priorities.flatMap((p) => p.recordIds.map((id) => [id, p] as const)));
  const events = records
    .filter((r) => r.kind === "event" && r.startsAt && r.startsAt >= start.toISOString() && r.startsAt < addDays(start, 7).toISOString())
    .filter((r) => !ctx.scope || r.clientId === ctx.scope)
    .sort((a, b) => a.startsAt!.localeCompare(b.startsAt!));

  const days = Array.from({ length: 7 }, (_, i) => {
    const day = addDays(start, i);
    return { day, events: events.filter((e) => isSameZonedDay(new Date(e.startsAt!), new Date(day.getTime() + 12 * 3_600_000), ctx.tz)) };
  });

  return (
    <div className="animate-fade-up">
      <PageHeader title="Calendar" description="The next seven days. Meetings linked to something that needs you are marked, so you know what to prepare." />
      {events.length === 0 ? (
        <EmptyState icon={CalendarDays} title="No upcoming events">
          {ctx.mode === "live" ? "Connect Google Calendar to see your schedule here." : "Nothing scheduled in this client workspace."}
        </EmptyState>
      ) : (
        <ol className="space-y-6">
          {days.map(({ day, events: list }, i) => (
            <li key={i} aria-labelledby={`day-${i}`}>
              <h2 id={`day-${i}`} className="mb-2 flex items-baseline gap-2">
                <span className={cx("font-display text-[16px] font-bold", i === 0 && "text-accent-text")}>
                  {i === 0 ? "Today" : i === 1 ? "Tomorrow" : new Intl.DateTimeFormat("en-US", { timeZone: ctx.tz, weekday: "long" }).format(new Date(day.getTime() + 12 * 3_600_000))}
                </span>
                <span className="text-[13px] text-muted">{new Intl.DateTimeFormat("en-US", { timeZone: ctx.tz, month: "short", day: "numeric" }).format(new Date(day.getTime() + 12 * 3_600_000))}</span>
              </h2>
              {list.length ? (
                <ul className="space-y-2">
                  {list.map((e) => {
                    const p = eventToPriority.get(e.id);
                    const client = e.clientId ? clientById.get(e.clientId) : undefined;
                    const past = new Date(e.endsAt ?? e.startsAt!) < ctx.now;
                    return (
                      <li
                        key={e.id}
                        className={cx("relative flex gap-4 rounded-xl border border-line bg-surface p-4", past && "is-dim", p && "hover:border-line-strong")}
                        style={{ borderLeft: `3px solid ${client?.color ?? "var(--line-strong)"}` }}
                      >
                        <div className="w-24 shrink-0 text-[13px] tabular-nums text-muted">
                          <div className="font-semibold text-ink">{formatTime(e.startsAt!, ctx.tz)}</div>
                          {e.endsAt && <div>{formatTime(e.endsAt, ctx.tz)}</div>}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="font-medium">{p ? <OpenDossierButton id={p.id} stretch>{e.title}</OpenDossierButton> : e.title}</div>
                          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted">
                            <ClientTag client={client} className="text-[12px]" />
                            {e.location && (
                              <span className="inline-flex items-center gap-1">
                                <MapPin aria-hidden className="size-3.5" />
                                {e.location}
                              </span>
                            )}
                            {e.participants.length > 1 && (
                              <span className="inline-flex items-center gap-1">
                                <Users aria-hidden className="size-3.5" />
                                {e.participants.length} people
                              </span>
                            )}
                            {e.isSample && <SampleBadge />}
                          </div>
                        </div>
                        {p && p.group !== "handled" && p.group !== "quiet" && (
                          <Badge tone={p.group === "now" ? "now" : "later"} className="self-start">
                            Prep needed
                          </Badge>
                        )}
                        {e.flags.awaitingMyReply && <Badge tone="accent" className="self-start">RSVP</Badge>}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="rounded-xl border border-dashed border-line px-4 py-3 text-[13px] text-muted">Open day.</p>
              )}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
