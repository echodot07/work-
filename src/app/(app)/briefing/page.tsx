import type { Metadata } from "next";
import Link from "next/link";
import { requireCtx } from "@/lib/context";
import { getBriefing } from "@/lib/services/workspace";
import { formatTime } from "@/lib/time";
import { OpenDossierButton } from "@/components/open-dossier-button";
import { buttonClass, Card, ClientTag } from "@/components/ui";

export const metadata: Metadata = { title: "Daily briefing" };

export default async function BriefingPage() {
  const ctx = await requireCtx();
  const b = await getBriefing(ctx);
  const clientById = new Map(b.clients.map((c) => [c.id, c]));
  const weekday = new Intl.DateTimeFormat("en-US", { timeZone: ctx.tz, weekday: "long" }).format(ctx.now);

  return (
    <div className="animate-fade-up mx-auto max-w-3xl">
      <Card className="p-6 sm:p-10">
        <p className="text-[12px] font-semibold uppercase tracking-[0.12em] text-accent-text">Your {weekday} briefing</p>
        <h1 className="mt-2 font-display text-[28px] font-extrabold leading-tight tracking-tight sm:text-[34px]">{b.headline}</h1>
        <p className="mt-3 text-[16px] leading-relaxed text-ink-2">{b.subhead}</p>

        {b.startWith.length > 0 && (
          <section className="mt-10" aria-labelledby="start-h">
            <h2 id="start-h" className="text-[12px] font-semibold uppercase tracking-[0.12em] text-muted">
              Start with
            </h2>
            <ol className="mt-4 space-y-6">
              {b.startWith.map((p, i) => (
                <li key={p.id} className="grid grid-cols-[36px_1fr] gap-2">
                  <span className="font-display text-[22px] font-extrabold tabular-nums text-accent-text">{String(i + 1).padStart(2, "0")}</span>
                  <div>
                    <ClientTag client={clientById.get(p.clientId ?? "")} className="text-[12px]" />
                    <h3 className="mt-0.5 font-display text-[18px] font-bold leading-snug">{p.title}</h3>
                    <p className="mt-1 line-clamp-2 text-[15px] leading-relaxed text-ink-2" title={p.enrichment?.summary ?? p.why}>{p.enrichment?.summary ?? p.why}</p>
                    <OpenDossierButton id={p.id} className={buttonClass("outline", "sm", "mt-3")}>
                      Open dossier
                    </OpenDossierButton>
                  </div>
                </li>
              ))}
            </ol>
          </section>
        )}

        <section className="mt-10" aria-labelledby="day-h">
          <h2 id="day-h" className="text-[12px] font-semibold uppercase tracking-[0.12em] text-muted">
            Your day
          </h2>
          {b.todaysEvents.length ? (
            <ol className="mt-4 border-l border-line pl-5">
              {b.todaysEvents.map((e) => (
                <li key={e.id} className="relative pb-4 last:pb-0">
                  <span aria-hidden className="absolute -left-[25px] top-1.5 size-2 rounded-full" style={{ background: clientById.get(e.clientId ?? "")?.color ?? "var(--line-strong)" }} />
                  <span className="text-[13px] tabular-nums text-muted">{formatTime(e.startsAt!, ctx.tz)}</span> <span className="font-medium">{e.title}</span>
                  {e.priorityId && (
                    <OpenDossierButton id={e.priorityId} className="ml-2 text-[13px] font-medium text-accent-text hover:underline">
                      prep
                    </OpenDossierButton>
                  )}
                </li>
              ))}
            </ol>
          ) : (
            <p className="mt-3 text-[15px] text-ink-2">No meetings. A good day for focused work.</p>
          )}
        </section>

        {b.laterToday.length > 0 && (
          <section className="mt-10" aria-labelledby="later-h">
            <h2 id="later-h" className="text-[12px] font-semibold uppercase tracking-[0.12em] text-muted">
              When you have a moment
            </h2>
            <ul className="mt-3 space-y-2">
              {b.laterToday.map((p) => (
                <li key={p.id} className="flex flex-wrap items-baseline gap-x-2 text-[15px]">
                  <OpenDossierButton id={p.id} className="font-medium hover:underline">
                    {p.title}
                  </OpenDossierButton>
                  <span className="text-[13px] text-muted">
                    {clientById.get(p.clientId ?? "")?.name ?? "Unassigned"}
                    {p.effortMinutes ? ` · ~${p.effortMinutes} min` : ""}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <p className="mt-10 border-t border-line pt-5 text-[13px] text-muted">
          {b.handledCount} handled · {b.quietCount} filtered as noise. Built from work&apos;s ranking rules
          {b.startWith.some((p) => p.enrichment) ? ", with AI summaries where available" : ""}.{" "}
          <Link href="/attention" className="font-medium text-accent-text hover:underline">
            See everything
          </Link>
        </p>
      </Card>
    </div>
  );
}
