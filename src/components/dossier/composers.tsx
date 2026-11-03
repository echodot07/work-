"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { cloneElement, useId, useMemo, useState, useTransition, type ReactElement, type ReactNode } from "react";
import { Info, Sparkles } from "lucide-react";
import { draftReplyAction, stageActionAction } from "@/app/actions";
import type { Provider } from "@/lib/domain/types";
import { Button } from "@/components/ui";
import { useToast } from "@/components/toast";
import type { DossierResponse } from "./types";

const inputClass =
  "w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-[14px] text-ink outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/20";

function Field({ label, children, hint }: { label: string; children: ReactElement<{ id?: string; "aria-describedby"?: string }>; hint?: string }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-[13px] font-medium text-ink-2">
        {label}
      </label>
      {cloneElement(children, { id, "aria-describedby": hint ? `${id}-hint` : undefined })}
      {hint && (
        <span id={`${id}-hint`} className="mt-1 block text-[12px] text-muted">
          {hint}
        </span>
      )}
    </div>
  );
}

function ComposerFrame({ title, children, footer }: { title: string; children: ReactNode; footer: ReactNode }) {
  return (
    <div className="animate-fade-up rounded-2xl border border-line-strong bg-surface p-4 shadow-card sm:p-5">
      <h4 className="font-display text-[15px] font-bold">{title}</h4>
      <div className="mt-3 space-y-3">{children}</div>
      <div className="mt-4 flex flex-wrap items-center gap-2">{footer}</div>
      <p className="mt-3 flex items-start gap-1.5 text-[12px] text-muted">
        <Info aria-hidden className="mt-0.5 size-3.5 shrink-0" />
        Staging adds this to your review queue. Nothing is sent or changed until you approve the exact action there.
      </p>
    </div>
  );
}

const splitEmails = (s: string) =>
  s
    .split(/[,;\s]+/)
    .map((x) => x.trim())
    .filter(Boolean);

function useStage(onDone: () => void) {
  const toast = useToast();
  const router = useRouter();
  const [pending, start] = useTransition();
  const stage = (provider: Provider, payload: unknown, data: DossierResponse) =>
    start(async () => {
      const res = await stageActionAction({ provider, payload, priorityId: data.priority.id, clientId: data.priority.clientId });
      if (!res.ok) return toast(res.error, "error");
      toast(res.data.duplicate ? `This exact action is already in your review queue (${res.data.action.status.replace("_", " ")}).` : "Staged in your review queue. Nothing has been sent.", res.data.duplicate ? "info" : "ok");
      router.refresh();
      onDone();
    });
  return { stage, pending };
}

export function ReplyComposer({ data, onDone, initialRecordId }: { data: DossierResponse; onDone: () => void; initialRecordId?: string }) {
  const emails = data.messages.filter((r) => r.kind === "email");
  const defaultId = initialRecordId ?? emails.find((r) => r.flags.awaitingMyReply)?.id ?? emails[0]?.id;
  const [recordId, setRecordId] = useState(defaultId);
  const [to, setTo] = useState("");
  const [cc, setCc] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [intent, setIntent] = useState("");
  const [engine, setEngine] = useState<string | null>(null);
  const [drafting, startDraft] = useTransition();
  const { stage, pending } = useStage(onDone);
  const toast = useToast();

  if (!emails.length) {
    return (
      <ComposerFrame title="Reply" footer={<Button onClick={onDone}>Close</Button>}>
        <p className="text-sm text-muted">There&apos;s no email in this matter to reply to. Replies to Slack threads arrive with the Slack connector.</p>
      </ComposerFrame>
    );
  }

  const draft = () =>
    startDraft(async () => {
      if (!recordId) return;
      const res = await draftReplyAction(data.priority.id, recordId, intent || undefined);
      if (!res.ok) return toast(res.error, "error");
      setTo(res.data.to.join(", "));
      setCc(res.data.cc.join(", "));
      setSubject(res.data.subject);
      setBody(res.data.body);
      setEngine(res.data.engine);
    });

  const provider: Provider = emails.find((e) => e.id === recordId)?.provider ?? "gmail";
  return (
    <ComposerFrame
      title="Draft a reply"
      footer={
        <>
          <Button
            variant="primary"
            disabled={pending || !to || !subject || !body}
            onClick={() => stage(provider, { kind: "send_reply", data: { to: splitEmails(to), cc: splitEmails(cc), subject, body, inReplyToRecordId: recordId ?? null } }, data)}
          >
            {pending ? "Staging…" : "Stage for review"}
          </Button>
          <Button variant="ghost" onClick={onDone}>
            Cancel
          </Button>
        </>
      }
    >
      <Field label="Reply to">
        <select className={inputClass} value={recordId} onChange={(e) => setRecordId(e.target.value)}>
          {emails.map((e) => (
            <option key={e.id} value={e.id}>
              {e.author.name} — {e.title}
            </option>
          ))}
        </select>
      </Field>
      <div className="rounded-xl bg-surface-2 p-3">
        <Field label="What should the reply say? (optional)" hint={data.ai.external ? `Drafts use ${data.ai.label} and the records in this dossier.` : "AI drafting is off on this server, so you'll start from a simple template you can edit."}>
          <input className={inputClass} value={intent} onChange={(e) => setIntent(e.target.value)} placeholder="e.g. Agree to move analytics to phase two" />
        </Field>
        <Button size="sm" variant="soft" className="mt-2" onClick={draft} disabled={drafting}>
          <Sparkles className="size-3.5" /> {drafting ? "Drafting…" : data.ai.external ? "Draft with AI" : "Start from template"}
        </Button>
        {engine && <span className="ml-2 text-[12px] text-muted">Draft by {engine}. Review every word.</span>}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="To">
          <input className={inputClass} value={to} onChange={(e) => setTo(e.target.value)} placeholder="name@example.com" />
        </Field>
        <Field label="Cc">
          <input className={inputClass} value={cc} onChange={(e) => setCc(e.target.value)} />
        </Field>
      </div>
      <Field label="Subject">
        <input className={inputClass} value={subject} onChange={(e) => setSubject(e.target.value)} />
      </Field>
      <Field label="Message">
        <textarea className={`${inputClass} min-h-40 leading-relaxed`} value={body} onChange={(e) => setBody(e.target.value)} />
      </Field>
    </ComposerFrame>
  );
}

function toLocalInput(d: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function EventComposer({ data, onDone }: { data: DossierResponse; onDone: () => void }) {
  const meeting = data.events.find((e) => e.startsAt && new Date(e.startsAt) > new Date(data.now));
  const defaultStart = useMemo(() => {
    const base = meeting?.startsAt ? new Date(new Date(meeting.startsAt).getTime() - 45 * 60_000) : new Date(new Date(data.now).getTime() + 60 * 60_000);
    base.setMinutes(Math.floor(base.getMinutes() / 15) * 15, 0, 0);
    return toLocalInput(base);
  }, [meeting, data.now]);
  const [title, setTitle] = useState(meeting ? `Prep: ${meeting.title}` : `Focus: ${data.priority.title}`.slice(0, 120));
  const [start, setStart] = useState(defaultStart);
  const [minutes, setMinutes] = useState(15);
  const [attendees, setAttendees] = useState("");
  const { stage, pending } = useStage(onDone);
  const startsAt = new Date(start);
  const valid = !Number.isNaN(startsAt.getTime()) && title.trim().length > 0;

  return (
    <ComposerFrame
      title="Plan time on your calendar"
      footer={
        <>
          <Button
            variant="primary"
            disabled={!valid || pending}
            onClick={() =>
              stage(
                "google_calendar",
                {
                  kind: "create_event",
                  data: {
                    title,
                    startsAt: startsAt.toISOString(),
                    endsAt: new Date(startsAt.getTime() + minutes * 60_000).toISOString(),
                    attendees: splitEmails(attendees),
                    description: `Planned in work for: ${data.priority.title}`,
                  },
                },
                data,
              )
            }
          >
            {pending ? "Staging…" : "Stage for review"}
          </Button>
          <Button variant="ghost" onClick={onDone}>
            Cancel
          </Button>
        </>
      }
    >
      <Field label="Title">
        <input className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Starts" hint="In your browser's time zone.">
          <input type="datetime-local" className={inputClass} value={start} onChange={(e) => setStart(e.target.value)} />
        </Field>
        <Field label="Length">
          <select className={inputClass} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
            {[15, 30, 45, 60, 90].map((m) => (
              <option key={m} value={m}>
                {m} minutes
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Field label="Invite (optional)" hint="Leave empty for a private block. Invitees get an email from Google when it's created.">
        <input className={inputClass} value={attendees} onChange={(e) => setAttendees(e.target.value)} placeholder="name@example.com" />
      </Field>
    </ComposerFrame>
  );
}

export function TaskComposer({ data, onDone }: { data: DossierResponse; onDone: () => void }) {
  const tasks = data.tasks;
  const [recordId, setRecordId] = useState(tasks[0]?.id);
  const task = tasks.find((t) => t.id === recordId);
  const [status, setStatus] = useState<"todo" | "in_progress" | "blocked" | "done">("done");
  const [comment, setComment] = useState("");
  const { stage, pending } = useStage(onDone);

  if (!task) {
    return (
      <ComposerFrame title="Update task" footer={<Button onClick={onDone}>Close</Button>}>
        <p className="text-sm text-muted">There&apos;s no task linked to this matter.</p>
      </ComposerFrame>
    );
  }
  return (
    <ComposerFrame
      title="Update a task"
      footer={
        <>
          <Button variant="primary" disabled={pending} onClick={() => stage(task.provider, { kind: "update_task", data: { recordId: task.id, status, comment } }, data)}>
            {pending ? "Staging…" : "Stage for review"}
          </Button>
          <Button variant="ghost" onClick={onDone}>
            Cancel
          </Button>
          <Link href="/settings/integrations" className="text-[12px] text-muted underline underline-offset-2">
            Jira connector status
          </Link>
        </>
      }
    >
      <Field label="Task">
        <select className={inputClass} value={recordId} onChange={(e) => setRecordId(e.target.value)}>
          {tasks.map((t) => (
            <option key={t.id} value={t.id}>
              {t.title}
            </option>
          ))}
        </select>
      </Field>
      <Field label="New status">
        <select className={inputClass} value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
          <option value="todo">To do</option>
          <option value="in_progress">In progress</option>
          <option value="blocked">Blocked</option>
          <option value="done">Done</option>
        </select>
      </Field>
      <Field label="Comment (optional)">
        <textarea className={`${inputClass} min-h-20`} value={comment} onChange={(e) => setComment(e.target.value)} />
      </Field>
    </ComposerFrame>
  );
}
