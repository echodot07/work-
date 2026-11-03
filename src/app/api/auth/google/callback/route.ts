import { appUrl } from "@/lib/env";
import { NextResponse, after } from "next/server";
import { cookies } from "next/headers";
import { getCtx } from "@/lib/context";
import { createSession } from "@/lib/auth/session";
import { admitUser } from "@/lib/auth/access";
import { exchangeCode, fetchUserInfo, OAUTH_STATE_COOKIE, readOAuthState } from "@/lib/connectors/google/oauth";
import { saveGoogleConnections } from "@/lib/connectors/google/sync";
import { runInitialSync } from "@/lib/connectors/google/initial-sync";
import { connectorFor } from "@/lib/connectors/registry";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const jar = await cookies();
  const state = readOAuthState(jar.get(OAUTH_STATE_COOKIE)?.value, url.searchParams.get("state"));
  jar.delete(OAUTH_STATE_COOKIE);
  const fail = (msg: string, path = "/settings/integrations") => NextResponse.redirect(appUrl(`${path}?error=${encodeURIComponent(msg)}`));

  if (!state) return fail("That sign-in link expired or was tampered with. Please try again.", "/welcome");
  const errorParam = url.searchParams.get("error");
  if (errorParam) return fail(errorParam === "access_denied" ? "Google access wasn't granted. Nothing was connected." : `Google returned: ${errorParam}`, state.intent.kind === "signin" ? "/welcome" : undefined);
  const code = url.searchParams.get("code");
  if (!code) return fail("Missing authorization code.");

  try {
    const tokens = await exchangeCode(code, state.verifier);
    const info = await fetchUserInfo(tokens.access_token);
    if (!info.email_verified) return fail("Your Google email address isn't verified.", "/welcome");

    if (state.intent.kind === "signin") {
      const admitted = await admitUser(info.email, info.name || info.email.split("@")[0], state.intent.accessCode);
      if (!admitted.ok) return fail(admitted.error, "/welcome");
      await createSession(admitted.userId);
      return NextResponse.redirect(appUrl("/attention"));
    }

    const ctx = await getCtx();
    if (!ctx || ctx.mode !== "live") return fail("Your session ended. Sign in again.", "/welcome");
    if (state.intent.kind === "enable_write" && state.intent.accountEmail && state.intent.accountEmail !== info.email.toLowerCase())
      return fail(`You picked ${info.email} in Google, but this was for ${state.intent.accountEmail}. Nothing was changed. Try again and choose ${state.intent.accountEmail}.`);
    const providers = state.intent.kind === "connect" ? state.intent.providers : [state.intent.provider];
    const ids = await saveGoogleConnections({
      workspaceId: ctx.repo.workspaceId,
      accountEmail: info.email.toLowerCase(),
      tokens,
      providers,
      enableWriteFor: state.intent.kind === "enable_write" ? state.intent.provider : undefined,
    });
    if (!ids.length) return fail("Google didn't grant the read-only permissions work needs. Nothing was connected.");

    const names = providers.map((p) => connectorFor(p).name).join(" and ");
    await ctx.repo.appendAudit({
      actor: ctx.viewer.email,
      type: state.intent.kind === "connect" ? "connection.connected" : "permission.granted",
      summary:
        state.intent.kind === "connect"
          ? `Connected ${names} (${info.email}) with read-only access.`
          : `Granted ${names} (${info.email}) permission to ${state.intent.provider === "gmail" ? "send approved replies" : "create approved events"}.`,
      meta: { scopes: tokens.scope.split(" ") },
    });
    if (state.intent.kind === "connect") after(() => runInitialSync(ctx.repo.workspaceId, ids));
    return NextResponse.redirect(appUrl(`/settings/integrations?ok=${state.intent.kind}`));
  } catch (e) {
    console.error("google callback failed", e);
    return fail("Couldn't complete the Google connection. Please try again.");
  }
}
