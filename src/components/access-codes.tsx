"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { Check, Copy, KeyRound } from "lucide-react";
import { createAccessCodeAction, revokeAccessCodeAction } from "@/app/access-actions";
import { Button, Card } from "@/components/ui";
import { useToast } from "@/components/toast";

const input = "w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-[14px] outline-none focus:border-accent focus:ring-2 focus:ring-accent/20";

export function CreateAccessCode() {
  const [label, setLabel] = useState("");
  const [maxUses, setMaxUses] = useState(1);
  const [days, setDays] = useState(14);
  const [created, setCreated] = useState<{ code: string; label: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();
  const router = useRouter();
  const toast = useToast();
  const id = useId();

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      const res = await createAccessCodeAction({ label, maxUses, expiresInDays: days });
      if (!res.ok) return toast(res.error, "error");
      setCreated({ code: res.data.code, label });
      setCopied(false);
      setLabel("");
      router.refresh();
    });
  };

  return (
    <Card className="p-5">
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-[1fr_110px_130px_auto] sm:items-end">
        <div>
          <label htmlFor={`${id}-label`} className="mb-1 block text-[13px] font-medium text-ink-2">
            Who is it for?
          </label>
          <input id={`${id}-label`} className={input} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Sam at Northstar" maxLength={80} required />
        </div>
        <div>
          <label htmlFor={`${id}-uses`} className="mb-1 block text-[13px] font-medium text-ink-2">
            Uses
          </label>
          <input id={`${id}-uses`} className={input} type="number" min={1} max={500} value={maxUses} onChange={(e) => setMaxUses(Number(e.target.value))} />
        </div>
        <div>
          <label htmlFor={`${id}-days`} className="mb-1 block text-[13px] font-medium text-ink-2">
            Expires after
          </label>
          <select id={`${id}-days`} className={input} value={days} onChange={(e) => setDays(Number(e.target.value))}>
            <option value={1}>1 day</option>
            <option value={7}>7 days</option>
            <option value={14}>14 days</option>
            <option value={30}>30 days</option>
            <option value={0}>Never</option>
          </select>
        </div>
        <Button type="submit" variant="primary" disabled={pending}>
          <KeyRound className="size-4" /> Create code
        </Button>
      </form>

      {created && (
        <div role="status" className="mt-4 rounded-xl border border-accent/30 bg-accent-soft p-4">
          <p className="text-[13px] text-ink-2">
            Code for <strong>{created.label}</strong>. Copy it now: work only stores a hash, so it can&apos;t be shown again.
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <code className="rounded-lg bg-surface px-3 py-2 font-mono text-[16px] tracking-wide text-ink" data-testid="new-access-code">
              {created.code}
            </code>
            <Button
              size="sm"
              onClick={async () => {
                await navigator.clipboard.writeText(created.code).catch(() => undefined);
                setCopied(true);
              }}
            >
              {copied ? <Check className="size-4" /> : <Copy className="size-4" />} {copied ? "Copied" : "Copy"}
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}

export function RevokeAccessCode({ id, label }: { id: string; label: string }) {
  const [confirming, setConfirming] = useState(false);
  const [pending, start] = useTransition();
  const router = useRouter();
  const toast = useToast();
  if (!confirming)
    return (
      <Button size="sm" onClick={() => setConfirming(true)} aria-label={`Revoke code for ${label}`}>
        Revoke
      </Button>
    );
  return (
    <div className="flex gap-2">
      <Button size="sm" onClick={() => setConfirming(false)} disabled={pending}>
        Keep
      </Button>
      <Button
        size="sm"
        variant="danger"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const res = await revokeAccessCodeAction(id);
            if (!res.ok) return toast(res.error, "error");
            toast(`Revoked the code for ${label}.`);
            router.refresh();
          })
        }
      >
        Yes, revoke
      </Button>
    </div>
  );
}
