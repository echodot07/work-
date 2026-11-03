import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { KeyRound } from "lucide-react";
import { isAdmin, requireCtx } from "@/lib/context";
import { env } from "@/lib/env";
import { listAccessCodes } from "@/lib/auth/access";
import { formatDateTime } from "@/lib/time";
import { Badge, Card, EmptyState, PageHeader } from "@/components/ui";
import { CreateAccessCode, RevokeAccessCode } from "@/components/access-codes";

export const metadata: Metadata = { title: "Access codes" };

const STATUS = {
  active: { label: "Active", tone: "ok" },
  used_up: { label: "Used up", tone: "neutral" },
  expired: { label: "Expired", tone: "later" },
  revoked: { label: "Revoked", tone: "danger" },
} as const;

export default async function AccessPage() {
  const ctx = await requireCtx();
  if (!isAdmin(ctx)) notFound();
  const codes = await listAccessCodes();

  return (
    <div className="animate-fade-up mx-auto max-w-3xl">
      <PageHeader
        title="Access codes"
        description={
          env.requireAccessCode
            ? "New accounts need one of these codes. People who already have an account sign in with Google as usual. Admins never need a code."
            : "REQUIRE_ACCESS_CODE isn't set on this server, so anyone with a Google account in your OAuth test users can sign up. Codes you create here start being required once it's on."
        }
      />

      <CreateAccessCode />

      <h2 className="mb-3 mt-8 font-display text-[17px] font-bold">Issued codes</h2>
      {codes.length === 0 ? (
        <EmptyState icon={KeyRound} title="No codes yet">Create a code above and send it to the person you&apos;re inviting.</EmptyState>
      ) : (
        <Card className="divide-y divide-line">
          {codes.map((c) => {
            const s = STATUS[c.status];
            return (
              <div key={c.id} className="flex flex-wrap items-start gap-3 p-4" data-testid="access-code">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-[15px] font-medium text-ink">
                    {c.label} <Badge tone={s.tone}>{s.label}</Badge>
                  </p>
                  <p className="mt-0.5 text-[13px] text-muted">
                    Ends in <span className="font-mono">…{c.hint}</span> · {c.uses} of {c.maxUses} used · created {formatDateTime(c.createdAt, ctx.tz)}
                    {c.expiresAt && !c.revokedAt ? ` · ${c.status === "expired" ? "expired" : "expires"} ${formatDateTime(c.expiresAt, ctx.tz)}` : ""}
                  </p>
                  {c.redeemedBy.length > 0 && <p className="mt-1 text-[13px] text-ink-2">Joined: {c.redeemedBy.map((r) => r.email).join(", ")}</p>}
                </div>
                {c.status === "active" && <RevokeAccessCode id={c.id} label={c.label} />}
              </div>
            );
          })}
        </Card>
      )}
    </div>
  );
}
