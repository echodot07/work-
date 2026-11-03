import { NextResponse } from "next/server";
import { appUrl, env, features, missingLiveConfig } from "@/lib/env";
import { BAD_CODE_MESSAGE, isUsableAccessCode } from "@/lib/auth/access";
import { getCtx } from "@/lib/context";
import { connectorFor } from "@/lib/connectors/registry";
import { cookieBase } from "@/lib/auth/session";
import { authorizationUrl, createOAuthState, OAUTH_STATE_COOKIE, type OAuthIntent } from "@/lib/connectors/google/oauth";

const GOOGLE = ["gmail", "google_calendar"] as const;
type GoogleProvider = (typeof GOOGLE)[number];
const isGoogle = (p: string | null): p is GoogleProvider => GOOGLE.includes(p as GoogleProvider);

export async function GET(req: Request) {
  const url = new URL(req.url);
  const back = (msg: string, path = "/settings/integrations") => NextResponse.redirect(appUrl(`${path}?error=${encodeURIComponent(msg)}`));
  if (!features.liveReady) return back(`Server is missing: ${missingLiveConfig().join(", ")}`, "/welcome");
  if (!features.googleOAuth) return back("Google OAuth isn't configured (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET).", "/welcome");

  const kind = url.searchParams.get("intent");
  let intent: OAuthIntent;
  let scopes: string[] = [];
  let offline = false;
  let loginHint: string | undefined;
  let chooseAccount = false;
  if (kind === "signin") {
    // An access code is only needed for a new account; existing users sign in without one.
    const accessCode = (url.searchParams.get("code") ?? "").trim().slice(0, 64) || undefined;
    if (accessCode && env.requireAccessCode && !(await isUsableAccessCode(accessCode))) return back(BAD_CODE_MESSAGE, "/welcome");
    intent = { kind: "signin", accessCode };
  }
  else {
    const ctx = await getCtx();
    if (!ctx || ctx.mode !== "live") return back("Sign in before connecting accounts.", "/welcome");
    if (kind === "connect") {
      const providers = (url.searchParams.get("providers") ?? "").split(",").filter(isGoogle);
      if (!providers.length) return back("Choose at least one Google service.");
      intent = { kind: "connect", providers };
      scopes = providers.flatMap((p) => connectorFor(p).readScopes);
      offline = true;
      // Reconnecting a specific account pre-selects it; otherwise let the user pick any account.
      loginHint = url.searchParams.get("account")?.trim().toLowerCase().slice(0, 254) || undefined;
      chooseAccount = !loginHint;
    } else if (kind === "enable_write") {
      const provider = url.searchParams.get("provider");
      if (!isGoogle(provider)) return back("Unknown provider.");
      const accountEmail = url.searchParams.get("account")?.trim().toLowerCase().slice(0, 254) || undefined;
      intent = { kind: "enable_write", provider, accountEmail };
      scopes = [...connectorFor(provider).readScopes, ...connectorFor(provider).writeScopes];
      offline = true;
      loginHint = accountEmail;
    } else return back("Unknown request.");
  }

  const { cookie, nonce, challenge } = createOAuthState(intent);
  const res = NextResponse.redirect(authorizationUrl({ scopes, state: nonce, challenge, offline, loginHint, chooseAccount }));
  res.cookies.set(OAUTH_STATE_COOKIE, cookie, { ...cookieBase, maxAge: 600 });
  return res;
}
