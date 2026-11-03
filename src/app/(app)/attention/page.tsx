import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays, CheckCircle2, Coffee, Filter, Inbox, PlugZap, Target, TriangleAlert } from "lucide-react";
import { cookies } from "next/headers";
import { requireCtx } from "@/lib/context";
import { features } from "@/lib/env";
import { GETTING_STARTED_COOKIE } from "@/lib/auth/session";
import { GettingStarted } from "@/components/getting-started";
import { loadBoard } from "@/lib/services/workspace";
import { formatTime, isSameZonedDay, startOfZonedDay } from "@/lib/time";
import { PriorityCard, PriorityList } from "@/components/priority-card";
import { buttonClass, Card, ClientTag, cx, EmptyState } from "@/components/ui";
import { ImportSampleButton } from "@/components/import-sample-button";

export const metadata: Metadata = { title: "Attention" };

function greeting(now: Date, tz: string) {
  const h = Number(new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", hourCycle: "h23" }).format(now));
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

export default async function AttentionPage() {
  const ctx = await requireCtx();
  const [board, connections, todays] = await Promise.all([
    loadBoard(ctx),
    ctx.repo.listConnections(),
    ctx.repo.listRecords({ since: startOfZonedDay(ctx.now, ctx.tz) }),
  ]);
  const clientById = new Map(board.clients.map((c) => [c.id, c]));
  const events = todays
    .filter((r) => r.kind === "event" && r.startsAt && isSameZonedDay(new Date(r.startsAt), ctx.now, ctx.tz))
    .filter((r) => !ctx.scope || r.clientId === ctx.scope)
    .sort((a, b) => a.startsAt!.localeCompare(b.startsAt!));
  const waiting = board.priorities.filter((p) => p.group !== "handled" && p.reasons.some((r) => r.text.includes("waiting on your reply"))).length;
  const broken = connections.filter((c) => c.status === "needs_reauth" || c.status === "error");
  const isEmpty = board.priorities.length === 0;
  const dateLabel = new Intl.DateTimeFormat("en-US", { timeZone: ctx.tz, weekday: "long", month: "long", day: "numeric" }).format(ctx.now);
  const scopeName = ctx.scope ? clientById.get(ctx.scope)?.name : null;
  const googleConnected = connections.some((c) => c.provider === "gmail" || c.provider === "google_calendar");
  const showGettingStarted =
    ctx.mode === "live" && !(googleConnected && board.clients.length > 0) && (await cookies()).get(GETTING_STARTED_COOKIE)?.value !== "hidden";

  return (
    <div className="animate-fade-up">
      <div className="mb-7">
        <p className="text-[14px] text-muted">
          {dateLabel}
          {ctx.mode === "demo" && ` · demo clock ${formatTime(ctx.now, ctx.tz)}`}
        </p>
        <h1 className="mt-1 font-display text-[26px] font-extrabold tracking-tight sm:text-[30px]">
          {greeting(ctx.now, ctx.tz)}, {ctx.viewer.name.split(" ")[0]}.
        </h1>
        <p className="mt-1 text-[15px] text-muted">
          {isEmpty
            ? "Nothing to rank yet."
            : board.now.length
              ? `${board.now.length} ${board.now.length === 1 ? "thing needs" : "things need"} you${scopeName ? ` for ${scopeName}` : ""}. Everything else can wait.`
              : "Nothing needs you right now. Enjoy the space."}
        </p>
      </div>

      {broken.length > 0 && (
        <div className="mb-6 flex flex-wrap items-center gap-3 rounded-xl border border-later/30 bg-later-soft px-4 py-3 text-sm" role="status">
          <TriangleAlert aria-hidden className="size-4 text-later" />
          <span className="flex-1">
            {broken.map((c) => c.accountLabel).join(", ")} {broken.length === 1 ? "isn't" : "aren't"} syncing. What you see may be out of date.
          </span>
          <Link href="/settings/integrations" className={buttonClass("outline", "sm")}>
            Fix connection
          </Link>
        </div>
      )}

      {showGettingStarted && (
        <GettingStarted connected={googleConnected} hasClients={board.clients.length > 0} hasRecords={!isEmpty} googleReady={features.googleOAuth} />
      )}

      {isEmpty ? (
        showGettingStarted ? null : ctx.mode === "live" && connections.length === 0 ? (
          <EmptyState
            icon={PlugZap}
            title="Connect your first account"
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <Link href="/settings/integrations" className={buttonClass("primary")}>
                  Connect Gmail & Calendar
                </Link>
                <ImportSampleButton />
              </div>
            }
          >
            work reads your email and calendar (read-only) and ranks what needs you. You can also load clearly-labelled sample data to try it.
          </EmptyState>
        ) : (
          <EmptyState icon={Coffee} title={scopeName ? `Nothing for ${scopeName} right now` : "All clear"}>
            {connections.some((c) => c.status === "syncing") ? "Your first sync is running. This page fills in as items arrive." : "No messages, events or tasks in the last two weeks need your attention."}
          </EmptyState>
        )
      ) : (
        <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_300px]">
          <div className="min-w-0 space-y-8">
            <dl className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <Stat icon={Target} label="Need you now" value={board.now.length} tone="now" />
              <Stat icon={Inbox} label="Waiting on your reply" value={waiting} />
              <Stat icon={CalendarDays} label="On your calendar today" value={events.length} />
              <Stat icon={Filter} label="Filtered as noise" value={board.quiet.length} />
            </dl>

            <Section id="now" title="Now" hint="Due soon, and yours to act on." count={board.now.length}>
              {board.now.length ? (
                <PriorityList>
                  {board.now.map((p) => (
                    <PriorityCard key={p.id} p={p} client={clientById.get(p.clientId ?? "")} />
                  ))}
                </PriorityList>
              ) : (
                <p className="rounded-xl border border-dashed border-line-strong px-4 py-6 text-center text-sm text-muted">Nothing urgent.</p>
              )}
            </Section>

            <Section id="later" title="Later today" hint="Worth doing, not urgent." count={board.later.length}>
              {board.later.length ? (
                <PriorityList>
                  {board.later.map((p) => (
                    <PriorityCard key={p.id} p={p} client={clientById.get(p.clientId ?? "")} />
                  ))}
                </PriorityList>
              ) : (
                <p className="rounded-xl border border-dashed border-line-strong px-4 py-6 text-center text-sm text-muted">Nothing queued for later.</p>
              )}
            </Section>

            <Collapsible id="handled" title="Handled" icon={CheckCircle2} count={board.handled.length} hint="Reopens automatically if something new arrives.">
              <PriorityList>
                {board.handled.map((p) => (
                  <PriorityCard key={p.id} p={p} client={clientById.get(p.clientId ?? "")} />
                ))}
              </PriorityList>
            </Collapsible>

            <Collapsible id="quiet" title="Filtered out" icon={Filter} count={board.quiet.length} hint="Newsletters, notifications and receipts. Kept for search, hidden from your day.">
              <PriorityList>
                {board.quiet.map((p) => (
                  <PriorityCard key={p.id} p={p} client={clientById.get(p.clientId ?? "")} />
                ))}
              </PriorityList>
            </Collapsible>
          </div>

          <aside className="space-y-4" aria-label="Today">
            <Card className="p-5">
              <h2 className="flex items-center justify-between font-display text-[15px] font-bold">
                Today
                <Link href="/calendar" className="text-[13px] font-medium text-accent-text">
                  Calendar
                </Link>
              </h2>
              {events.length ? (
                <ol className="mt-3 space-y-3">
                  {events.map((e) => {
                    const past = new Date(e.endsAt ?? e.startsAt!) < ctx.now;
                    return (
                      <li key={e.id} className={past ? "is-dim" : ""}>
                        <div className="text-[12px] font-medium tabular-nums text-muted">
                          {formatTime(e.startsAt!, ctx.tz)}
                          {e.endsAt && ` – ${formatTime(e.endsAt, ctx.tz)}`}
                        </div>
                        <div className="text-[14px] font-medium">{e.title}</div>
                        {e.clientId && <ClientTag client={clientById.get(e.clientId)} className="text-[12px]" />}
                      </li>
                    );
                  })}
                </ol>
              ) : (
                <p className="mt-2 text-sm text-muted">No meetings today.</p>
              )}
            </Card>
            <Card className="p-5">
              <h2 className="font-display text-[15px] font-bold">How ranking works</h2>
              <p className="mt-1.5 text-[13px] leading-relaxed text-muted">
                Fixed rules weigh urgency, ownership, consequence, recency, effort and noise. AI can explain and adjust slightly, never reorder on its own. Open any card to see the breakdown.
              </p>
              <Link href="/briefing" className={buttonClass("outline", "sm", "mt-3")}>
                Read today&apos;s briefing
              </Link>
            </Card>
          </aside>
        </div>
      )}
    </div>
  );
}

function Stat({ icon: Icon, label, value, tone }: { icon: typeof Target; label: string; value: number; tone?: "now" }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-line bg-surface px-3.5 py-2.5">
      <dd className={cx("font-display text-[22px] font-extrabold tabular-nums", tone === "now" && value > 0 && "text-now")}>{value}</dd>
      <dt className="flex items-center gap-1.5 text-[13px] leading-tight text-muted">
        <Icon aria-hidden className="size-3.5 shrink-0" />
        {label}
      </dt>
    </div>
  );
}

function Section({ id, title, hint, count, children }: { id: string; title: string; hint: string; count: number; children: React.ReactNode }) {
  return (
    <section aria-labelledby={`${id}-h`}>
      <div className="mb-2.5 flex items-baseline gap-2">
        <h2 id={`${id}-h`} className="font-display text-[18px] font-extrabold tracking-tight">
          {title}
        </h2>
        <span className="rounded-full bg-surface-2 px-2 text-[12px] font-semibold tabular-nums text-muted">{count}</span>
        <span className="text-[13px] text-muted">{hint}</span>
      </div>
      {children}
    </section>
  );
}

function Collapsible({ id, title, icon: Icon, count, hint, children }: { id: string; title: string; icon: typeof Target; count: number; hint: string; children: React.ReactNode }) {
  return (
    <details className="group rounded-2xl border border-line bg-surface/50 open:bg-transparent" id={id}>
      <summary className="flex cursor-pointer list-none items-center gap-2 rounded-2xl px-5 py-4 hover:bg-surface-2 [&::-webkit-details-marker]:hidden">
        <Icon aria-hidden className="size-4 text-muted" />
        <span className="font-display text-[16px] font-bold">{title}</span>
        <span className="text-[13px] font-semibold text-muted">{count}</span>
        <span className="ml-2 hidden flex-1 text-[13px] text-muted sm:inline">{hint}</span>
        <span className="ml-auto text-[13px] font-medium text-accent-text group-open:hidden">Show</span>
        <span className="ml-auto hidden text-[13px] font-medium text-accent-text group-open:inline">Hide</span>
      </summary>
      <div className="px-1 pb-1 pt-1">{count ? children : <p className="px-4 pb-4 text-sm text-muted">Nothing here.</p>}</div>
    </details>
  );
}
