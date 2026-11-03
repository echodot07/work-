import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { DemoRepository } from "@/lib/data/demo-repo";
import { DbRepository } from "@/lib/data/db-repo";
import { DEMO_TZ, DEMO_USER, demoNow } from "@/lib/demo/seed";
import { getAiEngine } from "@/lib/ai";
import { DEMO_COOKIE, readSession, SCOPE_COOKIE } from "@/lib/auth/session";
import type { Ctx } from "@/lib/services/context";
import { env, isAdminEmail } from "@/lib/env";

function initials(name: string) {
  return name
    .split(/\s+/)
    .map((s) => s[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

/**
 * Resolve the tenant for this request. A signed-in session (live mode) wins
 * over a demo cookie. Memoised per request.
 */
export const getCtx = cache(async (): Promise<Ctx | null> => {
  const jar = await cookies();
  const scopeRaw = jar.get(SCOPE_COOKIE)?.value ?? null;
  const ai = getAiEngine();

  const session = await readSession().catch(() => null);
  if (session) {
    const repo = new DbRepository(session.workspaceId, session.userId);
    return {
      mode: "live",
      repo,
      viewer: { id: session.userId, name: session.name, email: session.email, initials: initials(session.name) },
      tz: session.tz,
      now: new Date(),
      scope: scopeRaw,
      ai,
      selfEmails: [session.email],
    };
  }

  const demoId = jar.get(DEMO_COOKIE)?.value;
  if (env.demoEnabled && demoId && /^[A-Za-z0-9_-]{16,64}$/.test(demoId)) {
    return {
      mode: "demo",
      repo: new DemoRepository(demoId),
      viewer: { id: "demo", ...DEMO_USER },
      tz: DEMO_TZ,
      now: demoNow(),
      scope: scopeRaw,
      ai,
      selfEmails: [DEMO_USER.email],
    };
  }
  return null;
});

/** Signed-in user listed in ADMIN_EMAILS. Admins manage access codes. */
export function isAdmin(ctx: Ctx | null): boolean {
  return !!ctx && ctx.mode === "live" && isAdminEmail(ctx.viewer.email);
}

export async function requireCtx(): Promise<Ctx> {
  const ctx = await getCtx();
  if (!ctx) redirect("/welcome");
  // Drop a scope that points at a client this tenant doesn't have.
  if (ctx.scope) {
    const clients = await ctx.repo.listClients();
    if (!clients.some((c) => c.id === ctx.scope)) ctx.scope = null;
  }
  return ctx;
}
