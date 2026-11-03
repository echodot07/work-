import "server-only";
import { createHash } from "node:crypto";
import { env } from "@/lib/env";
import { hmac, randomToken, safeEqual } from "@/lib/crypto";

/**
 * Google OAuth 2.0 (authorization code + PKCE). We use incremental
 * authorization: sign-in asks only for identity, connecting asks for read-only
 * scopes, and send/edit scopes are requested only when the user turns them on.
 */

export const GOOGLE_IDENTITY_SCOPES = ["openid", "email", "profile"];
export const OAUTH_STATE_COOKIE = "folio_oauth";

export type OAuthIntent =
  | { kind: "signin"; accessCode?: string }
  | { kind: "connect"; providers: ("gmail" | "google_calendar")[] }
  | { kind: "enable_write"; provider: "gmail" | "google_calendar"; accountEmail?: string };

export interface GoogleTokens {
  access_token: string;
  refresh_token?: string;
  expires_at: number; // epoch ms
  scope: string;
  id_token?: string;
}

export function redirectUri() {
  return `${env.appUrl}/api/auth/google/callback`;
}

/** Signed, short-lived state stored in an httpOnly cookie. */
export function createOAuthState(intent: OAuthIntent) {
  const nonce = randomToken(16);
  const verifier = randomToken(48);
  const payload = Buffer.from(JSON.stringify({ nonce, verifier, intent, exp: Date.now() + 10 * 60_000 })).toString("base64url");
  const cookie = `${payload}.${hmac(payload, env.sessionSecret)}`;
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { cookie, nonce, challenge };
}

export function readOAuthState(cookie: string | undefined, nonce: string | null): { verifier: string; intent: OAuthIntent } | null {
  if (!cookie || !nonce) return null;
  const [payload, sig] = cookie.split(".");
  if (!payload || !sig || !safeEqual(sig, hmac(payload, env.sessionSecret))) return null;
  const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { nonce: string; verifier: string; intent: OAuthIntent; exp: number };
  if (data.exp < Date.now() || !safeEqual(data.nonce, nonce)) return null;
  return { verifier: data.verifier, intent: data.intent };
}

export function authorizationUrl(opts: { scopes: string[]; state: string; challenge: string; loginHint?: string; offline: boolean; chooseAccount?: boolean }) {
  const p = new URLSearchParams({
    client_id: env.googleClientId,
    redirect_uri: redirectUri(),
    response_type: "code",
    scope: [...new Set([...GOOGLE_IDENTITY_SCOPES, ...opts.scopes])].join(" "),
    state: opts.state,
    code_challenge: opts.challenge,
    code_challenge_method: "S256",
    include_granted_scopes: "true",
  });
  if (opts.offline) {
    p.set("access_type", "offline");
    // select_account shows Google's account picker so a second account can be connected.
    p.set("prompt", opts.chooseAccount ? "select_account consent" : "consent");
  }
  if (opts.loginHint) p.set("login_hint", opts.loginHint);
  return `https://accounts.google.com/o/oauth2/v2/auth?${p}`;
}

async function tokenRequest(body: Record<string, string>): Promise<GoogleTokens> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: env.googleClientId, client_secret: env.googleClientSecret, ...body }),
  });
  const json = (await res.json()) as { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string; id_token?: string; error?: string; error_description?: string };
  if (!res.ok || !json.access_token) {
    const err = new Error(`Google token request failed: ${json.error ?? res.status}${json.error_description ? ` (${json.error_description})` : ""}`);
    (err as Error & { code?: string }).code = json.error;
    throw err;
  }
  return {
    access_token: json.access_token,
    refresh_token: json.refresh_token,
    expires_at: Date.now() + (json.expires_in ?? 3600) * 1000 - 60_000,
    scope: json.scope ?? "",
    id_token: json.id_token,
  };
}

export function exchangeCode(code: string, verifier: string) {
  return tokenRequest({ grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: redirectUri() });
}

export async function refreshTokens(t: GoogleTokens): Promise<GoogleTokens> {
  if (!t.refresh_token) throw Object.assign(new Error("No refresh token; the user must reconnect."), { code: "invalid_grant" });
  const next = await tokenRequest({ grant_type: "refresh_token", refresh_token: t.refresh_token });
  return { ...next, refresh_token: next.refresh_token ?? t.refresh_token };
}

export async function fetchUserInfo(accessToken: string): Promise<{ email: string; name: string; email_verified: boolean }> {
  const res = await fetch("https://openidconnect.googleapis.com/v1/userinfo", { headers: { authorization: `Bearer ${accessToken}` } });
  if (!res.ok) throw new Error(`Google userinfo failed: ${res.status}`);
  const j = (await res.json()) as { email: string; name?: string; email_verified?: boolean };
  return { email: j.email, name: j.name ?? j.email.split("@")[0], email_verified: !!j.email_verified };
}

export async function revokeToken(token: string) {
  await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, { method: "POST" }).catch(() => undefined);
}

export class GoogleApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly retryable: boolean,
  ) {
    super(message);
  }
}

export async function googleFetch<T>(accessToken: string, url: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json", ...(init.headers ?? {}) },
    signal: init.signal ?? AbortSignal.timeout(30_000),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new GoogleApiError(`Google API ${res.status}: ${text.slice(0, 300)}`, res.status, res.status === 429 || res.status >= 500);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}
