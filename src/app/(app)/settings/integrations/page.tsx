import type { Metadata } from "next";
import Link from "next/link";
import { CheckCircle2, CircleAlert, Clock, Eye, Lock, PenLine, PlugZap, Plus } from "lucide-react";

import { isAdmin, requireCtx } from "@/lib/context";
import { features, missingLiveConfig } from "@/lib/env";
import { CONNECTORS, type ConnectorInfo } from "@/lib/connectors/registry";
import type { Connection } from "@/lib/domain/types";
import { formatDateTime } from "@/lib/time";
import { ConnectionControls } from "@/components/connection-controls";
import { ImportSampleButton } from "@/components/import-sample-button";
import { Badge, buttonClass, Card, PageHeader, PROVIDER_META } from "@/components/ui";

export const metadata: Metadata = { title: "Connected apps" };

export default async function IntegrationsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const ctx = await requireCtx();
  const sp = await searchParams;
  const connections = await ctx.repo.listConnections();
  const hasSample = ctx.mode === "live" && (await ctx.repo.listRecords({ limit: 2000 })).some((r) => r.isSample);
  const googleReady = features.googleOAuth;
  const googleConnected = connections.some((c) => c.provider === "gmail" || c.provider === "google_calendar");
  const admin = isAdmin(ctx);
  const available = CONNECTORS.filter((c) => c.availability !== "planned");
  const planned = CONNECTORS.filter((c) => c.availability === "planned");
  const notReadyNote = admin ? "Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to the server's settings to turn this on." : "Connecting isn't available yet. The site owner is still setting this up.";

  return (
    <div className="animate-fade-up mx-auto max-w-4xl">
      <PageHeader
        title="Connected apps"
        description="Connect the apps you work in. work can only look at them at first. It can send or change something only if you turn that on, and even then only after you approve each action."
      />

      {sp.error && (
        <p role="alert" className="mb-4 rounded-xl border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger">
          {sp.error}
        </p>
      )}
      {sp.ok && (
        <p role="status" className="mb-4 rounded-xl border border-ok/30 bg-ok-soft px-4 py-3 text-sm text-ok">
          {sp.ok === "connect" ? "Connected with read-only access. Your first sync is running." : "Permission granted. Approved actions can now run."}
        </p>
      )}

      {ctx.mode === "demo" ? (
        <Card className="mb-6 p-5">
          <h2 className="font-display text-[16px] font-bold">You&apos;re in demo mode</h2>
          <p className="mt-1 text-[14px] text-ink-2">
            Nothing is connected. Everything you see is sample data marked “Sample”, and approving an action never sends or changes anything.
          </p>
          <details className="mt-3 text-[13px] text-muted">
            <summary className="cursor-pointer">Server setup status</summary>
            <SetupStatus />
          </details>
        </Card>
      ) : (
        <Card className="mb-6 flex flex-wrap items-center gap-4 p-5">
          <PlugZap aria-hidden className="size-6 text-accent-text" />
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-[16px] font-bold">{googleConnected ? "Add another Google account" : "Start with Google"}</h2>
            <p className="text-[14px] text-muted">
              {googleConnected
                ? "Connect Gmail and Calendar for another account, such as a work or client address. Google will ask which account to use."
                : "Connect Gmail and Google Calendar in one step. work can only read them until you say otherwise."}
            </p>
          </div>
          {googleReady ? (
            <a href="/api/auth/google/start?intent=connect&providers=gmail,google_calendar" className={buttonClass(googleConnected ? "soft" : "primary")}>
              {googleConnected ? "Add Google account" : "Connect Gmail & Calendar"}
            </a>
          ) : (
            <span className="max-w-xs text-[13px] text-later">{notReadyNote}</span>
          )}
        </Card>
      )}

      <div className="grid gap-4">
        {available.map((info) => (
          <ConnectorCard key={info.provider} info={info} conns={connections.filter((c) => c.provider === info.provider)} mode={ctx.mode} googleReady={googleReady} tz={ctx.tz} notReadyNote={notReadyNote} />
        ))}
      </div>

      {planned.length > 0 && (
        <Card className="mt-4 p-5">
          <h2 className="flex items-center gap-2 font-display text-[16px] font-bold">
            <Clock aria-hidden className="size-4 text-muted" /> Coming soon
          </h2>
          <ul className="mt-3 grid gap-3 sm:grid-cols-3">
            {planned.map((info) => {
              const Icon = PROVIDER_META[info.provider].icon;
              return (
                <li key={info.provider} className="flex items-start gap-3 rounded-xl bg-surface-2 p-3">
                  <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-ink-2" />
                  <div>
                    <p className="text-[14px] font-semibold text-ink-2">
                      {info.name} <span className="sr-only">(coming soon)</span>
                    </p>
                    <p className="text-[13px] text-muted">{info.description}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      {ctx.mode === "live" && (
        <Card className="mt-6 flex flex-wrap items-center gap-4 p-5">
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-[16px] font-bold">Sample data</h2>
            <p className="text-[14px] text-muted">
              {hasSample
                ? "This workspace contains sample records (labelled “Sample”). Remove them any time."
                : "Load the sample week into this workspace to try work before connecting. Sample records are always labelled."}
            </p>
          </div>
          <ImportSampleButton remove={hasSample} />
        </Card>
      )}
    </div>
  );
}

function SetupStatus() {
  const missing = missingLiveConfig();
  const rows = [
    { label: "Database (PostgreSQL + pgvector)", ok: features.database },
    { label: "Encryption & session secrets", ok: !missing.includes("ENCRYPTION_KEY") && !missing.includes("SESSION_SECRET") },
    { label: "Google OAuth client", ok: features.googleOAuth },
    { label: "AI provider (Gemini or Anthropic)", ok: features.ai },
    { label: "Embeddings provider (Voyage, optional)", ok: features.voyage },
  ];
  return (
    <ul className="mt-4 grid gap-1.5 text-[13px] sm:grid-cols-2">
      {rows.map((r) => (
        <li key={r.label} className="flex items-center gap-2">
          {r.ok ? <CheckCircle2 aria-hidden className="size-4 text-ok" /> : <CircleAlert aria-hidden className="size-4 text-muted" />}
          <span className={r.ok ? "text-ink-2" : "text-muted"}>
            {r.label}: {r.ok ? "configured" : "not configured"}
          </span>
        </li>
      ))}
    </ul>
  );
}

function connStatus(conn: Connection) {
  return conn.status === "needs_reauth"
    ? { label: "Reconnect needed", tone: "danger" as const }
    : conn.status === "error"
      ? { label: "Sync error", tone: "danger" as const }
      : conn.status === "syncing"
        ? { label: "Syncing", tone: "accent" as const }
        : { label: "Connected", tone: "ok" as const };
}

function ConnectorCard({ info, conns, mode, googleReady, tz, notReadyNote }: { info: ConnectorInfo; conns: Connection[]; mode: "demo" | "live"; googleReady: boolean; tz: string; notReadyNote: string }) {
  const Icon = PROVIDER_META[info.provider].icon;
  const planned = info.availability === "planned";
  const canConnect = mode === "live" && googleReady && info.auth === "google" && !planned;
  const verb = info.provider === "gmail" ? "sending" : "editing";

  return (
    <Card className="p-5 sm:p-6">
      <div className="flex flex-wrap items-start gap-4">
        <span className="grid size-11 place-items-center rounded-xl bg-surface-2 text-ink-2">
          <Icon aria-hidden className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-[17px] font-bold">{info.name}</h2>
            {!conns.length && <Badge tone="neutral">{planned ? "Planned" : "Not connected"}</Badge>}
            {conns.length > 1 && <Badge tone="neutral">{conns.length} accounts</Badge>}
          </div>
          <p className="mt-0.5 text-[14px] text-muted">{info.description}</p>
        </div>
      </div>

      {conns.length > 0 && (
        <ul className="mt-4 divide-y divide-line rounded-xl border border-line">
          {conns.map((conn) => {
            const status = connStatus(conn);
            return (
              <li key={conn.id} className="p-3 sm:p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[14px] font-semibold text-ink">{conn.accountLabel}</span>
                  <Badge tone={status.tone}>{status.label}</Badge>
                  {conn.sendEnabled && (
                    <Badge tone="accent">
                      <PenLine aria-hidden className="size-3" /> {info.provider === "gmail" ? "Sending on" : "Editing on"}
                    </Badge>
                  )}
                  {conn.lastSyncedAt && <span className="text-[13px] text-muted">last synced {formatDateTime(conn.lastSyncedAt, tz)}</span>}
                </div>
                {conn.lastError && <p className="mt-1 text-[13px] text-danger">{conn.lastError}</p>}
                {mode === "live" && (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {conn.status === "needs_reauth" ? (
                      <a href={`/api/auth/google/start?intent=connect&providers=${info.provider}&account=${encodeURIComponent(conn.accountLabel)}`} className={buttonClass("primary", "sm")}>
                        Reconnect
                      </a>
                    ) : (
                      !conn.sendEnabled && (
                        <a
                          href={`/api/auth/google/start?intent=enable_write&provider=${info.provider}&account=${encodeURIComponent(conn.accountLabel)}`}
                          className={buttonClass("soft", "sm")}
                        >
                          <PenLine className="size-3.5" /> Allow {info.provider === "gmail" ? "sending approved replies" : "creating approved events"}
                        </a>
                      )
                    )}
                    <ConnectionControls id={conn.id} sendEnabled={conn.sendEnabled} name={info.name} account={conn.accountLabel} verb={verb} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <dl className="mt-4 grid gap-3 text-[13px] sm:grid-cols-2">
        <div className="rounded-xl bg-surface-2 p-3">
          <dt className="flex items-center gap-1.5 font-semibold text-ink-2">
            <Eye aria-hidden className="size-3.5" /> What work can see
          </dt>
          <dd className="mt-1 text-muted">{info.reads}</dd>
        </div>
        <div className="rounded-xl bg-surface-2 p-3">
          <dt className="flex items-center gap-1.5 font-semibold text-ink-2">
            <Lock aria-hidden className="size-3.5" /> What work can do (off until you allow it)
          </dt>
          <dd className="mt-1 text-muted">{info.writes}</dd>
        </div>
      </dl>
      <details className="mt-2 text-[12px] text-muted">
        <summary className="cursor-pointer">Exact permissions requested</summary>
        <p className="mt-1 break-all font-mono text-[11px]">Read: {info.readScopes.join(" · ")}</p>
        <p className="mt-0.5 break-all font-mono text-[11px]">Send or edit: {info.writeScopes.join(" · ")}</p>
      </details>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        {planned ? (
          <span className="inline-flex items-center gap-1.5 text-[13px] text-muted">
            <Clock aria-hidden className="size-4" /> Not available yet. The connector interface and permissions are defined; the sync isn&apos;t built.
          </span>
        ) : mode === "demo" ? (
          <span className="text-[13px] text-muted">Connecting is turned off in the demo.</span>
        ) : canConnect ? (
          <a href={`/api/auth/google/start?intent=connect&providers=${info.provider}`} className={buttonClass(conns.length ? "soft" : "primary", "sm")}>
            <Plus className="size-3.5" /> {conns.length ? "Connect another account" : "Connect"}
          </a>
        ) : (
          <span className="text-[13px] text-later">{notReadyNote}</span>
        )}
        <Link href="/settings/privacy" className="ml-auto text-[13px] font-medium text-accent-text hover:underline">
          What&apos;s stored
        </Link>
      </div>
    </Card>
  );
}
