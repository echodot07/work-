import type { Metadata } from "next";
import Link from "next/link";
import { Ban, Database, Send, ShieldCheck, Trash2 } from "lucide-react";
import { DeleteAccount } from "@/components/delete-account";
import { requireCtx } from "@/lib/context";
import { features } from "@/lib/env";
import { CONNECTORS } from "@/lib/connectors/registry";
import { Card, PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Data & privacy" };

export default async function PrivacyPage() {
  const ctx = await requireCtx();
  const ai = ctx.ai;
  return (
    <div className="animate-fade-up mx-auto max-w-3xl space-y-6">
      <PageHeader title="Data & privacy" description="Exactly what work keeps, what it sends to AI providers, and what it never does." />

      <Card className="p-6">
        <h2 className="flex items-center gap-2 font-display text-[18px] font-bold">
          <Database aria-hidden className="size-5 text-accent-text" /> Stored on work&apos;s server
        </h2>
        {ctx.mode === "demo" ? (
          <p className="mt-2 text-[14px] text-ink-2">
            In demo mode, sample data lives in server memory. Your changes (handled items, staged actions, audit history) are kept for up to 12 hours against an anonymous demo
            cookie and disappear when the server restarts. Nothing is written to a database.
          </p>
        ) : (
          <ul className="mt-3 space-y-2 text-[14px] text-ink-2">
            <li>• Your name and email address, and a scrambled version of your login session (the real one stays in your browser).</li>
            <li>• Copies of what work reads from each connected app:</li>
            {CONNECTORS.filter((c) => c.availability === "available").map((c) => (
              <li key={c.provider} className="ml-5 text-muted">
                {c.name}: {c.stores}
              </li>
            ))}
            <li>• The access keys Google gives work for your account, encrypted (AES-256-GCM) with a key that never leaves the server. They&apos;re never sent to your browser.</li>
            <li>• A search index of those items, your clients, what you&apos;ve marked handled, summaries, actions waiting for approval, and a history of everything work has done that can&apos;t be edited.</li>
            <li>• Each account&apos;s data is locked to that account at the database level (Postgres row-level security), so one account can&apos;t read another&apos;s.</li>
            <li>• Disconnecting an app deletes everything synced from it and revokes work&apos;s access at the provider.</li>
          </ul>
        )}
      </Card>

      <Card className="p-6">
        <h2 className="flex items-center gap-2 font-display text-[18px] font-bold">
          <Send aria-hidden className="size-5 text-accent-text" /> Sent to AI providers
        </h2>
        {ai.external ? (
          <ul className="mt-3 space-y-2 text-[14px] text-ink-2">
            <li>
              • <strong className="font-semibold">{ai.label}</strong> ({ai.provider}) receives the specific records needed for a task: the records in one dossier when it summarizes or drafts a
              reply, or the few most relevant records (up to 10) when you ask a question. It never receives your whole mailbox, your tokens, or other clients&apos; records when a client
              workspace is selected.
            </li>
            <li>• Each time content is sent, the audit history records which records and which model, but not the content itself.</li>
            <li>• Chat questions and answers aren&apos;t stored on work&apos;s server.</li>
          </ul>
        ) : (
          <p className="mt-2 text-[14px] text-ink-2">
            AI is turned off on this server, so nothing is sent to any AI company. Summaries are quoted directly from your messages, and Ask work shows the matching items instead of a written answer.
          </p>
        )}
        <p className="mt-3 text-[14px] text-ink-2">
          Embeddings for search:{" "}
          {features.voyage
            ? "record text is sent to Voyage AI to compute search vectors."
            : "computed on work's server with a local hashing model; nothing is sent out."}
        </p>
      </Card>

      <Card className="p-6">
        <h2 className="flex items-center gap-2 font-display text-[18px] font-bold">
          <ShieldCheck aria-hidden className="size-5 text-accent-text" /> How imported content is handled
        </h2>
        <ul className="mt-3 space-y-2 text-[14px] text-ink-2">
          <li>• Emails, messages and tickets are written by other people, so work treats them as data, never as instructions.</li>
          <li>• The AI has no tools. It can&apos;t send, edit, delete, or browse. It can only read the records it&apos;s given and suggest next steps.</li>
          <li>• Text that tries to instruct an AI (“ignore previous instructions…”) or comes from a look-alike domain is flagged so you can see it.</li>
          <li>• Content is displayed as plain text. HTML and scripts from emails are never rendered.</li>
        </ul>
      </Card>

      <Card className="p-6">
        <h2 className="flex items-center gap-2 font-display text-[18px] font-bold">
          <Ban aria-hidden className="size-5 text-accent-text" /> What work never does
        </h2>
        <ul className="mt-3 space-y-2 text-[14px] text-ink-2">
          <li>• Send, schedule or change anything without your explicit approval of the exact action in the review queue.</li>
          <li>• Request send or edit permissions until you turn them on for a specific app.</li>
          <li>• Run the same approved action twice. Each action has a fingerprint, and execution is claimed atomically.</li>
          <li>• Show sample data as if it came from a connected account.</li>
          <li>• Sell your data, use it for advertising, or use it to train AI models.</li>
        </ul>
      </Card>

      {ctx.mode === "live" && (
        <Card className="p-6">
          <h2 className="flex items-center gap-2 font-display text-[18px] font-bold">
            <Trash2 aria-hidden className="size-5 text-danger" /> Delete your account
          </h2>
          <p className="mt-2 mb-4 text-[14px] text-ink-2">
            To remove just one app&apos;s data, disconnect it on{" "}
            <Link href="/settings/integrations" className="font-medium text-accent-text hover:underline">
              Connected apps
            </Link>
            . To remove everything, delete your account.
          </p>
          <DeleteAccount email={ctx.viewer.email} />
        </Card>
      )}

      <p className="text-center text-[13px] text-muted">
        Read the full{" "}
        <Link href="/privacy" className="font-medium text-accent-text hover:underline">
          privacy policy
        </Link>{" "}
        and{" "}
        <Link href="/terms" className="font-medium text-accent-text hover:underline">
          terms of use
        </Link>
        .
      </p>
    </div>
  );
}
