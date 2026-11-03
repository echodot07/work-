"use client";

import { useId, useState, useTransition } from "react";
import { Trash2 } from "lucide-react";
import { deleteAccountAction } from "@/app/actions";
import { Button } from "@/components/ui";

export function DeleteAccount({ email }: { email: string }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const id = useId();

  if (!open)
    return (
      <Button variant="danger" onClick={() => setOpen(true)}>
        <Trash2 className="size-4" /> Delete my account…
      </Button>
    );

  const matches = typed.trim().toLowerCase() === email.toLowerCase();
  return (
    <form
      className="space-y-3 rounded-xl border border-danger/30 bg-danger-soft p-4"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          const res = await deleteAccountAction(typed);
          if (res && !res.ok) setError(res.error);
        });
      }}
    >
      <p className="text-[14px] text-ink">
        This permanently deletes your work account, your clients, everything synced from your connected apps, your review queue and your history. work&apos;s access to your
        Google account is revoked. Your actual Gmail and Calendar aren&apos;t touched. <strong>This can&apos;t be undone.</strong>
      </p>
      <div>
        <label htmlFor={id} className="block text-[13px] font-medium text-ink-2">
          Type <span className="font-mono">{email}</span> to confirm
        </label>
        <input
          id={id}
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          autoComplete="off"
          className="mt-1 w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-[14px]"
        />
      </div>
      {error && (
        <p role="alert" className="text-[13px] text-danger">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="danger" disabled={!matches || pending}>
          {pending ? "Deleting…" : "Permanently delete my account"}
        </Button>
        <Button
          variant="ghost"
          onClick={() => {
            setOpen(false);
            setTyped("");
            setError(null);
          }}
          disabled={pending}
        >
          Cancel
        </Button>
      </div>
    </form>
  );
}
