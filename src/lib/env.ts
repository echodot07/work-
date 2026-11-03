import "server-only";

/**
 * Central place for configuration. Every optional integration degrades to a
 * clearly-labelled state instead of pretending to work.
 */
export const env = {
  databaseUrl: process.env.DATABASE_URL ?? "",
  appUrl: (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, ""),
  encryptionKey: process.env.ENCRYPTION_KEY ?? "",
  sessionSecret: process.env.SESSION_SECRET ?? "",
  allowDevLogin: process.env.ALLOW_DEV_LOGIN === "true" && process.env.NODE_ENV !== "production",
  googleClientId: process.env.GOOGLE_CLIENT_ID ?? "",
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "",
  anthropicApiKey: process.env.ANTHROPIC_API_KEY ?? "",
  anthropicModel: process.env.FOLIO_AI_MODEL ?? "claude-opus-5-5",
  /** When set, Gemini is used as the AI assistant (takes precedence over Anthropic). */
  geminiApiKey: process.env.GEMINI_API_KEY ?? "",
  geminiModel: process.env.GEMINI_MODEL ?? "gemini-3.6-flash",
  voyageApiKey: process.env.VOYAGE_API_KEY ?? "",
  cronSecret: process.env.CRON_SECRET ?? "",
  /** Comma-separated emails that may sign in without a code and manage access codes. */
  adminEmails: (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean),
  /** New accounts need an access code from an admin. */
  requireAccessCode: process.env.REQUIRE_ACCESS_CODE === "true",
  /** The public sample-data demo. On by default; set DEMO_ENABLED=false to turn it off. */
  demoEnabled: process.env.DEMO_ENABLED !== "false",
  /** Shown on the public privacy policy and terms as the contact address. */
  supportEmail: (process.env.SUPPORT_EMAIL ?? "").trim(),
};

/**
 * Absolute URL on the public origin. Route handlers must redirect with this,
 * not `req.url`: behind a reverse proxy `req.url` is the internal address.
 */
export function appUrl(path: string) {
  return new URL(path, env.appUrl);
}

export function isAdminEmail(email: string) {
  return env.adminEmails.includes(email.trim().toLowerCase());
}

export const features = {
  get database() {
    return !!env.databaseUrl;
  },
  get googleOAuth() {
    return !!(env.googleClientId && env.googleClientSecret);
  },
  get ai() {
    return !!(env.geminiApiKey || env.anthropicApiKey);
  },
  get voyage() {
    return !!env.voyageApiKey;
  },
  /** Live mode needs a database plus secrets for sessions and credential encryption. */
  get liveReady() {
    return !!(env.databaseUrl && env.encryptionKey && env.sessionSecret);
  },
};

export function missingLiveConfig(): string[] {
  const missing: string[] = [];
  if (!env.databaseUrl) missing.push("DATABASE_URL");
  if (!env.encryptionKey) missing.push("ENCRYPTION_KEY");
  if (!env.sessionSecret) missing.push("SESSION_SECRET");
  return missing;
}
