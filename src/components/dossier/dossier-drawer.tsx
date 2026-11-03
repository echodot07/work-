"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import {
  AlarmClock,
  ArrowUpRight,
  CalendarPlus,
  Check,
  ChevronDown,
  ListTodo,
  Mail,
  MessageSquareReply,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  X,
} from "lucide-react";
import type { Client, SuggestedStep, WorkRecord } from "@/lib/domain/types";
import { enrichAction, setPriorityStateAction } from "@/app/actions";
import { formatDateTime, relativeLabel } from "@/lib/time";
import { Badge, Button, ClientTag, cx, GROUP_META, SampleBadge, SourceChip, buttonClass } from "@/components/ui";
import { useToast } from "@/components/toast";
import { closeDossier } from "./open";
import type { DossierResponse } from "./types";
import { EventComposer, ReplyComposer, TaskComposer } from "./composers";

type Composer = { kind: "reply"; recordId?: string } | { kind: "schedule" } | { kind: "task"; recordId?: string } | null;

export function DossierDrawer({ clients }: { clients: Client[] }) {
  const params = useSearchParams();
  const id = params.get("d");
  if (!id) return null;
  // Keyed by id so each matter starts with fresh state.
  return <DossierPanel key={id} id={id} clients={clients} />;
}

function DossierPanel({ id, clients }: { id: string; clients: Client[] }) {
  const [data, setData] = useState<DossierResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [composer, setComposer] = useState<Composer>(null);
  const panel = useRef<HTMLDivElement>(null);

  const [version, setVersion] = useState(0);

  useEffect(() => {
    let ignore = false;
    fetch(`/api/dossier/${encodeURIComponent(id)}`, { cache: "no-store" })
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.error ?? "Couldn't load this item.");
        return json as DossierResponse;
      })
      .then(
        (json) => {
          if (ignore) return;
          setData(json);
          setError(null);
          setLoading(false);
        },
        (e: Error) => {
          if (ignore) return;
          setError(e.message);
          setData(null);
          setLoading(false);
        },
      );
    return () => {
      ignore = true;
    };
  }, [id, version]);

  const reload = () => {
    setLoading(true);
    setVersion((v) => v + 1);
  };

  useEffect(() => {
    const returnTo = document.activeElement as HTMLElement | null;
    const focusTimer = setTimeout(() => panel.current?.focus(), 30);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector("[cmdk-dialog]")) closeDossier();
      if (e.key === "Tab" && panel.current) {
        const f = panel.current.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input,textarea,select,[tabindex]:not([tabindex="-1"])');
        if (!f.length) return;
        const first = f[0];
        const last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      clearTimeout(focusTimer);
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
      returnTo?.focus?.();
    };
  }, []);

  const client = data ? (data.clients ?? clients).find((c) => c.id === data.priority.clientId) : null;

  return (
    <div className="fixed inset-0 z-50">
      <div className="absolute inset-0 bg-black/25 backdrop-blur-[1px]" onClick={closeDossier} aria-hidden />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby="dossier-title"
        tabIndex={-1}
        className="animate-slide-in absolute inset-y-0 right-0 flex w-full flex-col bg-bg shadow-pop outline-none sm:w-[min(720px,92vw)] sm:border-l sm:border-line"
      >
        <div className="flex items-center gap-3 border-b border-line bg-surface px-5 py-3 sm:px-7">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-[13px]">
            {data && (
              <>
                <ClientTag client={client} />
                <Badge tone={GROUP_META[data.priority.group].tone}>{GROUP_META[data.priority.group].label}</Badge>
                {data.priority.dueLabel && (
                  <span className="inline-flex items-center gap-1 text-muted">
                    <AlarmClock aria-hidden className="size-3.5" /> {data.priority.dueLabel}
                  </span>
                )}
                {data.priority.isSample && <SampleBadge />}
              </>
            )}
            {!data && <span className="text-muted">Dossier</span>}
          </div>
          <button onClick={closeDossier} className="grid size-9 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-ink" aria-label="Close dossier">
            <X className="size-5" />
          </button>
        </div>

        <div className="scrollbar-thin flex-1 overflow-y-auto px-5 pb-28 pt-6 sm:px-7">
          {loading && !data && <DossierSkeleton />}
          {error && (
            <div className="rounded-xl border border-danger/30 bg-danger-soft p-4 text-sm" role="alert">
              <p className="font-medium text-danger">{error}</p>
              <Button size="sm" className="mt-3" onClick={reload}>
                Try again
              </Button>
            </div>
          )}
          {data && <DossierBody data={data} reload={reload} composer={composer} setComposer={setComposer} />}
        </div>

        {data && <DossierFooter data={data} onChange={reload} />}
      </div>
    </div>
  );
}

function DossierBody({ data, reload, composer, setComposer }: { data: DossierResponse; reload: () => void; composer: Composer; setComposer: (c: Composer) => void }) {
  const p = data.priority;
  const now = new Date(data.now);
  const [showFactors, setShowFactors] = useState(false);
  const [enriching, startEnrich] = useTransition();
  const toast = useToast();
  const router = useRouter();

  const doEnrich = () =>
    startEnrich(async () => {
      const res = await enrichAction(p.id);
      if (!res.ok) toast(res.error, "error");
      else if (!res.data.ok) toast(res.data.reason ?? "Couldn't summarize.", "error");
      else {
        toast("Summary updated.");
        reload();
        router.refresh();
      }
    });

  const runStep = (s: SuggestedStep) => {
    if (s.action === "reply") setComposer({ kind: "reply" });
    else if (s.action === "schedule") setComposer({ kind: "schedule" });
    else if (s.action === "update_task") setComposer({ kind: "task" });
  };

  return (
    <article className="space-y-6">
      <header>
        <h2 id="dossier-title" className="font-display text-[22px] font-extrabold leading-tight tracking-tight sm:text-[26px]">
          {p.title}
        </h2>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {p.providers.map((pr) => (
            <SourceChip key={pr} provider={pr} sample={p.isSample} />
          ))}
        </div>
      </header>

      {p.suspicious && (
        <div className="flex gap-3 rounded-xl border border-danger/30 bg-danger-soft p-4 text-sm" role="note">
          <ShieldAlert aria-hidden className="mt-0.5 size-5 shrink-0 text-danger" />
          <div>
            <p className="font-semibold text-danger">Handle with care</p>
            <p className="mt-0.5 text-ink-2">
              {p.reasons.filter((r) => r.factor === "noise").map((r) => r.text.charAt(0).toUpperCase() + r.text.slice(1)).join(". ")}. work shows this content as plain text and
              never acts on instructions inside it.
            </p>
          </div>
        </div>
      )}

      <section aria-labelledby="why-h" className="rounded-2xl border border-accent/25 bg-accent-soft/60 p-5">
        <h3 id="why-h" className="flex items-center gap-1.5 text-[13px] font-semibold uppercase tracking-wider text-accent-text">
          <Sparkles aria-hidden className="size-4" /> Why this matters
        </h3>
        <p className="mt-2 text-[15px] leading-relaxed text-ink">{p.why}</p>
        <button onClick={() => setShowFactors((s) => !s)} className="mt-3 inline-flex items-center gap-1 text-[13px] font-medium text-accent-text" aria-expanded={showFactors}>
          How work ranked this <ChevronDown aria-hidden className={cx("size-4 transition-transform", showFactors && "rotate-180")} />
        </button>
        {showFactors && <FactorTable data={data} />}
      </section>

      <section aria-labelledby="sum-h">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id="sum-h" className="font-display text-[16px] font-bold">
            Summary
          </h3>
          <span className="text-[12px] text-muted">
            {data.summarySource === "ai" ? `AI summary · ${p.enrichment?.model ?? data.ai.label}` : "Quoted from the records (no AI)"}
          </span>
        </div>
        <p className="mt-2 whitespace-pre-line text-[15px] leading-relaxed text-ink-2">{data.summary}</p>
        {data.ai.external && (
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Button size="sm" variant="soft" onClick={doEnrich} disabled={enriching}>
              <Sparkles className="size-3.5" /> {enriching ? "Summarizing…" : data.summarySource === "ai" ? "Refresh AI summary" : "Summarize with AI"}
            </Button>
            <span className="text-[12px] text-muted">
              Sends these {data.records.length} records to {data.ai.label}.{" "}
              <Link className="underline underline-offset-2" href="/settings/privacy">
                Details
              </Link>
            </span>
          </div>
        )}
      </section>

      <section aria-labelledby="next-h">
        <h3 id="next-h" className="font-display text-[16px] font-bold">
          Suggested next steps
        </h3>
        <ol className="mt-3 space-y-2">
          {data.nextSteps.map((s, i) => (
            <li key={i} className="flex items-start gap-3 rounded-xl border border-line bg-surface p-3">
              <span className="grid size-6 shrink-0 place-items-center rounded-full bg-surface-2 text-[12px] font-semibold text-ink-2">{i + 1}</span>
              <span className="flex-1 pt-0.5 text-[14px]">{s.label}</span>
              {s.action && (
                <Button size="sm" variant="outline" onClick={() => runStep(s)}>
                  {s.action === "reply" ? (
                    <>
                      <MessageSquareReply className="size-3.5" /> Draft reply
                    </>
                  ) : s.action === "schedule" ? (
                    <>
                      <CalendarPlus className="size-3.5" /> Plan time
                    </>
                  ) : (
                    <>
                      <ListTodo className="size-3.5" /> Update task
                    </>
                  )}
                </Button>
              )}
            </li>
          ))}
        </ol>
        {composer && (
          <div className="mt-4">
            {composer.kind === "reply" && <ReplyComposer key={composer.recordId ?? "default"} data={data} initialRecordId={composer.recordId} onDone={() => setComposer(null)} />}
            {composer.kind === "schedule" && <EventComposer data={data} onDone={() => setComposer(null)} />}
            {composer.kind === "task" && <TaskComposer data={data} onDone={() => setComposer(null)} />}
          </div>
        )}
      </section>

      <Timeline title="Messages" records={data.messages} now={now} tz={data.tz} onReply={(rid) => setComposer({ kind: "reply", recordId: rid })} />
      <Timeline title="Events" records={data.events} now={now} tz={data.tz} />
      <Timeline title="Tasks" records={data.tasks} now={now} tz={data.tz} />

      {data.related.length > 0 && (
        <section aria-labelledby="rel-h">
          <h3 id="rel-h" className="font-display text-[16px] font-bold">
            Related elsewhere
          </h3>
          <p className="text-[13px] text-muted">Found by search in the same client workspace, not linked automatically.</p>
          <ul className="mt-2 space-y-2">
            {data.related.map((r) => (
              <li key={r.id} className="rounded-xl border border-line bg-surface p-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <SourceChip provider={r.provider} sample={r.isSample} compact />
                  <span className="font-medium">{r.title}</span>
                  <span className="text-muted">· {r.author.name}</span>
                </div>
                <p className="mt-1 line-clamp-2 text-ink-2">{r.snippet}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </article>
  );
}

const FACTOR_LABEL: Record<string, string> = {
  urgency: "Urgency",
  ownership: "Ownership",
  consequence: "Consequence",
  recency: "Recency",
  effort: "Low effort",
  noise: "Noise",
};

function FactorTable({ data }: { data: DossierResponse }) {
  const p = data.priority;
  return (
    <div className="mt-3 rounded-xl border border-line bg-surface p-4">
      <dl className="grid gap-2">
        {Object.entries(p.factors).map(([k, v]) => (
          <div key={k} className="grid grid-cols-[110px_1fr_40px] items-center gap-3 text-[13px]">
            <dt className="text-ink-2">{FACTOR_LABEL[k]}</dt>
            <dd className="h-1.5 overflow-hidden rounded-full bg-surface-3" aria-hidden>
              <div className={cx("h-full rounded-full", k === "noise" ? "bg-danger/70" : "bg-accent")} style={{ width: `${Math.round(v * 100)}%` }} />
            </dd>
            <dd className="text-right tabular-nums text-muted">{v.toFixed(2)}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 border-t border-line pt-3 text-[12px] text-muted">
        Score {p.score.toFixed(2)} from fixed rules (urgency 32%, ownership 25%, consequence 25%, recency 8%, effort 10%, minus noise).
        {p.enrichment ? ` AI review may adjust it by at most ±0.10 (applied: ${p.enrichment.scoreAdjustment >= 0 ? "+" : ""}${p.enrichment.scoreAdjustment.toFixed(2)}).` : " No AI adjustment applied."}
      </p>
    </div>
  );
}

function Timeline({ title, records, now, tz, onReply }: { title: string; records: WorkRecord[]; now: Date; tz: string; onReply?: (id: string) => void }) {
  if (!records.length) return null;
  return (
    <section aria-label={title}>
      <h3 className="font-display text-[16px] font-bold">
        {title} <span className="font-sans text-[13px] font-normal text-muted">({records.length})</span>
      </h3>
      <ul className="mt-3 space-y-3">
        {records.map((r) => (
          <RecordCard key={r.id} r={r} now={now} tz={tz} onReply={onReply} />
        ))}
      </ul>
    </section>
  );
}

function RecordCard({ r, now, tz, onReply }: { r: WorkRecord; now: Date; tz: string; onReply?: (id: string) => void }) {
  const [open, setOpen] = useState(r.body.length < 420);
  return (
    <li className="rounded-xl border border-line bg-surface p-4">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px]">
        <SourceChip provider={r.provider} compact sample={r.isSample} />
        <span className="font-semibold text-ink">{r.author.name}</span>
        <span className="text-muted">
          {r.kind === "event" && r.startsAt ? formatDateTime(r.startsAt, tz) : r.kind === "task" && r.dueAt ? `Due ${relativeLabel(r.dueAt, now, tz)}` : relativeLabel(r.occurredAt, now, tz)}
        </span>
        {r.flags.awaitingMyReply && <Badge tone="now">Waiting on you</Badge>}
        {r.status && <Badge>{r.status.replace("_", " ")}</Badge>}
        <span className="ml-auto">
          {r.sourceUrl ? (
            <a href={r.sourceUrl} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-0.5 text-accent-text hover:underline">
              Open source <ArrowUpRight aria-hidden className="size-3.5" />
            </a>
          ) : r.isSample ? (
            <SampleBadge />
          ) : null}
        </span>
      </div>
      <p className="mt-1.5 font-medium">{r.title}</p>
      {r.body && (
        <>
          {/* Untrusted content: rendered as plain text, never as HTML. */}
          <p className={cx("mt-1 whitespace-pre-line text-[14px] leading-relaxed text-ink-2", !open && "line-clamp-4")}>{r.body}</p>
          {r.body.length >= 420 && (
            <button className="mt-1 text-[13px] font-medium text-accent-text" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
              {open ? "Show less" : "Show more"}
            </button>
          )}
        </>
      )}
      {r.kind === "event" && r.location && <p className="mt-1 text-[13px] text-muted">{r.location}</p>}
      {onReply && r.kind === "email" && (
        <Button size="sm" variant="ghost" className="mt-2 -ml-2" onClick={() => onReply(r.id)}>
          <Mail className="size-3.5" /> Reply
        </Button>
      )}
    </li>
  );
}

function DossierFooter({ data, onChange }: { data: DossierResponse; onChange: () => void }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  const toast = useToast();
  const p = data.priority;
  const set = (state: "handled" | "open" | "snoozed") =>
    start(async () => {
      const res = await setPriorityStateAction(p.id, state);
      if (!res.ok) return toast(res.error, "error");
      toast(state === "handled" ? "Marked handled. It'll reopen if anything new arrives." : state === "snoozed" ? "Snoozed for 3 hours." : "Moved back to your list.");
      router.refresh();
      if (state === "handled") closeDossier();
      else onChange();
    });
  return (
    <div className="absolute inset-x-0 bottom-0 flex flex-wrap items-center gap-2 border-t border-line bg-surface/95 px-5 py-3 backdrop-blur sm:px-7">
      {p.group === "handled" ? (
        <Button onClick={() => set("open")} disabled={pending}>
          <RotateCcw className="size-4" /> Reopen
        </Button>
      ) : (
        <>
          <Button variant="primary" onClick={() => set("handled")} disabled={pending}>
            <Check className="size-4" /> Mark handled
          </Button>
          <Button onClick={() => set("snoozed")} disabled={pending}>
            <AlarmClock className="size-4" /> Snooze 3h
          </Button>
        </>
      )}
      <Link href="/approvals" className={buttonClass("ghost", "md", "ml-auto")}>
        Review queue
      </Link>
      <span className="sr-only" aria-live="polite">
        {pending ? "Saving…" : ""}
      </span>
    </div>
  );
}

function DossierSkeleton() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Loading dossier">
      <div className="skeleton h-8 w-3/4" />
      <div className="skeleton h-28 w-full" />
      <div className="skeleton h-16 w-full" />
      <div className="skeleton h-40 w-full" />
    </div>
  );
}
