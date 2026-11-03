"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import Link from "next/link";
import { CalendarPlus, CheckCircle2, CircleAlert, CircleDashed, Clock3, ListTodo, Mail, Pencil, RotateCcw, ShieldCheck, Trash2, XCircle } from "lucide-react";
import type { Client, StagedAction } from "@/lib/domain/types";
import { approveActionAction, confirmActionDoneAction, editActionAction, rejectActionAction, retryActionAction } from "@/app/actions";
import { formatDateTime } from "@/lib/time";
import { Badge, Button, ClientTag, cx, PROVIDER_META } from "@/components/ui";
import { useToast } from "@/components/toast";

export interface Readiness {
  ok: boolean;
  note: string;
}

const STATUS: Record<StagedAction["status"], { label: string; tone: "neutral" | "now" | "later" | "ok" | "danger" | "accent"; icon: typeof Clock3 }> = {
  staged: { label: "Needs your review", tone: "accent", icon: Clock3 },
  approved: { label: "Approved", tone: "accent", icon: CircleDashed },
  executing: { label: "In progress", tone: "accent", icon: CircleDashed },
  succeeded: { label: "Done", tone: "ok", icon: CheckCircle2 },
  failed: { label: "Failed", tone: "danger", icon: CircleAlert },
  blocked: { label: "Not performed", tone: "later", icon: XCircle },
  rejected: { label: "Discarded", tone: "neutral", icon: Trash2 },
  needs_review: { label: "Outcome unknown", tone: "later", icon: CircleAlert },
};

const input = "w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-[14px] outline-none focus:border-accent focus:ring-2 focus:ring-accent/20";

export function ActionItem({ a, client, readiness, tz }: { a: StagedAction; client?: Client; readiness: Readiness; tz: string }) {
  const [pending, start] = useTransition();
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const router = useRouter();
  const toast = useToast();
  const p = a.payload;
  const s = STATUS[a.status];
  const Icon = p.kind === "send_reply" ? Mail : p.kind === "create_event" ? CalendarPlus : ListTodo;

  const act = (fn: () => Promise<{ ok: true; data: StagedAction } | { ok: false; error: string }>, done: (x: StagedAction) => string) =>
    start(async () => {
      const res = await fn();
      if (!res.ok) return toast(res.error, "error");
      const st = res.data.status;
      toast(done(res.data), st === "failed" || st === "needs_review" ? "error" : st === "blocked" ? "info" : "ok");
      setConfirming(false);
      router.refresh();
    });

  return (
    <article className="rounded-2xl border border-line bg-surface p-5 shadow-card sm:p-6" data-testid="action-item" data-status={a.status}>
      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        <span className="grid size-7 place-items-center rounded-lg bg-surface-2 text-ink-2">
          <Icon aria-hidden className="size-4" />
        </span>
        <span className="font-medium">{p.kind === "send_reply" ? "Send email reply" : p.kind === "create_event" ? "Create calendar event" : "Update task"}</span>
        <span className="text-muted">via {PROVIDER_META[a.provider].label}</span>
        <ClientTag client={client} className="text-[12px]" />
        <Badge tone={s.tone} className="ml-auto">
          <s.icon aria-hidden className="size-3.5" /> {s.label}
        </Badge>
      </div>

      {editing && p.kind === "send_reply" ? (
        <EditReply a={a} onClose={() => setEditing(false)} />
      ) : (
        <ExactPreview a={a} tz={tz} />
      )}

      {a.statusDetail && (
        <p className={cx("mt-3 rounded-lg px-3 py-2 text-[13px]", a.status === "failed" ? "bg-danger-soft text-danger" : a.status === "succeeded" ? "bg-ok-soft text-ok" : "bg-surface-2 text-ink-2")}>{a.statusDetail}</p>
      )}

      {a.status === "staged" && !editing && (
        <div className="mt-4 space-y-3">
          <p className={cx("flex items-start gap-1.5 text-[13px]", readiness.ok ? "text-muted" : "text-later")}>
            <ShieldCheck aria-hidden className="mt-0.5 size-4 shrink-0" />
            <span>
              {readiness.note}{" "}
              {!readiness.ok && (
                <Link href="/settings/integrations" className="font-medium underline underline-offset-2">
                  Connected apps
                </Link>
              )}
            </span>
          </p>
          {confirming ? (
            <div className="rounded-xl border border-accent/30 bg-accent-soft/60 p-3">
              <p className="text-[14px] font-medium">
                {readiness.ok
                  ? `work will ${p.kind === "send_reply" ? "send this exact email" : p.kind === "create_event" ? "create this exact event" : "apply this exact change"}. This can't be undone.`
                  : "Approving records your decision, but work can't perform it yet. Nothing will be sent or changed."}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button variant="primary" disabled={pending} onClick={() => act(() => approveActionAction(a.id, a.payloadHash), (x) => (x.status === "succeeded" ? "Done." : x.statusDetail ?? "Approved."))}>
                  {pending ? "Working…" : "Yes, approve exactly this"}
                </Button>
                <Button variant="ghost" onClick={() => setConfirming(false)}>
                  Back
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" onClick={() => setConfirming(true)} disabled={pending}>
                <CheckCircle2 className="size-4" /> Approve…
              </Button>
              {p.kind === "send_reply" && (
                <Button onClick={() => setEditing(true)} disabled={pending}>
                  <Pencil className="size-4" /> Edit
                </Button>
              )}
              <Button variant="ghost" disabled={pending} onClick={() => act(() => rejectActionAction(a.id), () => "Discarded. Nothing was sent.")}>
                <Trash2 className="size-4" /> Discard
              </Button>
            </div>
          )}
        </div>
      )}

      {(a.status === "failed" || a.status === "blocked") && (
        <div className="mt-4 flex flex-wrap gap-2">
          <Button disabled={pending} onClick={() => act(() => retryActionAction(a.id), (x) => (x.status === "succeeded" ? "Done." : (x.statusDetail ?? "Retried.")))}>
            <RotateCcw className="size-4" /> Retry
          </Button>
          <Button variant="ghost" disabled={pending} onClick={() => act(() => rejectActionAction(a.id), () => "Discarded.")}>
            Discard
          </Button>
        </div>
      )}

      {a.status === "needs_review" && (
        <div className="mt-4 flex flex-wrap gap-2">
          <Button disabled={pending} onClick={() => act(() => confirmActionDoneAction(a.id), () => "Marked as done.")}>
            It went through
          </Button>
          <Button disabled={pending} onClick={() => act(() => retryActionAction(a.id, true), (x) => x.statusDetail ?? "Retried.")}>
            It didn&apos;t — retry
          </Button>
        </div>
      )}

      <p className="mt-4 text-[12px] text-muted">
        Staged {formatDateTime(a.createdAt, tz)}
        {a.approvedAt && ` · approved ${formatDateTime(a.approvedAt, tz)}`}
        {a.attempts > 0 && ` · ${a.attempts} attempt${a.attempts === 1 ? "" : "s"}`}
        {" · "}
        <span title={a.payloadHash}>fingerprint {a.payloadHash.slice(0, 10)}</span>
      </p>
    </article>
  );
}

function ExactPreview({ a, tz }: { a: StagedAction; tz: string }) {
  const p = a.payload;
  if (p.kind === "send_reply") {
    return (
      <dl className="mt-4 overflow-hidden rounded-xl border border-line text-[14px]">
        <Row k="To" v={p.data.to.join(", ")} />
        {p.data.cc.length > 0 && <Row k="Cc" v={p.data.cc.join(", ")} />}
        <Row k="Subject" v={p.data.subject} />
        <div className="whitespace-pre-wrap bg-surface-2/50 px-4 py-3 leading-relaxed">{p.data.body}</div>
      </dl>
    );
  }
  if (p.kind === "create_event") {
    return (
      <dl className="mt-4 overflow-hidden rounded-xl border border-line text-[14px]">
        <Row k="Title" v={p.data.title} />
        <Row k="When" v={`${formatDateTime(p.data.startsAt, tz)} – ${formatDateTime(p.data.endsAt, tz)} (${tz})`} />
        <Row k="Invites" v={p.data.attendees.length ? p.data.attendees.join(", ") : "None (private block)"} />
      </dl>
    );
  }
  return (
    <dl className="mt-4 overflow-hidden rounded-xl border border-line text-[14px]">
      <Row k="New status" v={p.data.status.replace("_", " ")} />
      {p.data.comment && <Row k="Comment" v={p.data.comment} />}
    </dl>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="grid grid-cols-[84px_1fr] gap-3 border-b border-line px-4 py-2 last:border-b-0">
      <dt className="text-muted">{k}</dt>
      <dd className="min-w-0 break-words">{v}</dd>
    </div>
  );
}

function EditReply({ a, onClose }: { a: StagedAction; onClose: () => void }) {
  const d = a.payload.kind === "send_reply" ? a.payload.data : null;
  const [to, setTo] = useState(d?.to.join(", ") ?? "");
  const [cc, setCc] = useState(d?.cc.join(", ") ?? "");
  const [subject, setSubject] = useState(d?.subject ?? "");
  const [body, setBody] = useState(d?.body ?? "");
  const [pending, start] = useTransition();
  const router = useRouter();
  const toast = useToast();
  if (!d) return null;
  const split = (s: string) => s.split(/[,;\s]+/).filter(Boolean);
  return (
    <div className="mt-4 space-y-3">
      <label className="block text-[13px] font-medium text-ink-2">
        To <input className={input} value={to} onChange={(e) => setTo(e.target.value)} />
      </label>
      <label className="block text-[13px] font-medium text-ink-2">
        Cc <input className={input} value={cc} onChange={(e) => setCc(e.target.value)} />
      </label>
      <label className="block text-[13px] font-medium text-ink-2">
        Subject <input className={input} value={subject} onChange={(e) => setSubject(e.target.value)} />
      </label>
      <label className="block text-[13px] font-medium text-ink-2">
        Message <textarea className={`${input} min-h-40`} value={body} onChange={(e) => setBody(e.target.value)} />
      </label>
      <div className="flex gap-2">
        <Button
          variant="primary"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const res = await editActionAction(a.id, { kind: "send_reply", data: { ...d, to: split(to), cc: split(cc), subject, body } });
              if (!res.ok) return toast(res.error, "error");
              toast("Saved. Review it once more before approving.");
              onClose();
              router.refresh();
            })
          }
        >
          Save changes
        </Button>
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
