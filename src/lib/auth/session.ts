import "server-only";
import { and, eq, gt } from "drizzle-orm";
import { cookies } from "next/headers";
import { getDb, type Tx } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { randomToken, sha256 } from "@/lib/crypto";
import { DEFAULT_TZ } from "@/lib/time";

export const SESSION_COOKIE = "folio_session";
export const DEMO_COOKIE = "folio_demo";
export const SCOPE_COOKIE = "folio_scope";
export const GETTING_STARTED_COOKIE = "folio_getting_started";
const SESSION_DAYS = 30;

export const cookieBase = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
};

export interface SessionUser {
  userId: string;
  email: string;
  name: string;
  workspaceId: string;
  tz: string;
}

/** Find or create the user and their personal workspace. */
export async function upsertUser(email: string, name: string): Promise<{ userId: string; workspaceId: string }> {
  return getDb().transaction((tx) => upsertUserTx(tx, email, name));
}

export async function upsertUserTx(tx: Tx, email: string, name: string): Promise<{ userId: string; workspaceId: string }> {
  const normalized = email.trim().toLowerCase();
  const [user] = await tx
    .insert(t.users)
    .values({ email: normalized, name })
    .onConflictDoUpdate({ target: t.users.email, set: { name } })
    .returning();
  const [m] = await tx.select().from(t.memberships).where(eq(t.memberships.userId, user.id)).limit(1);
  if (m) return { userId: user.id, workspaceId: m.workspaceId };
  const [ws] = await tx.insert(t.workspaces).values({ name: `${name.split(" ")[0]}'s workspace`, tz: DEFAULT_TZ }).returning();
  await tx.insert(t.memberships).values({ workspaceId: ws.id, userId: user.id, role: "owner" });
  return { userId: user.id, workspaceId: ws.id };
}

export async function createSession(userId: string) {
  const token = randomToken();
  const expires = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await getDb().insert(t.sessions).values({ id: sha256(token), userId, expiresAt: expires.toISOString() });
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, { ...cookieBase, expires });
  jar.delete(DEMO_COOKIE);
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token && process.env.DATABASE_URL) await getDb().delete(t.sessions).where(eq(t.sessions.id, sha256(token)));
  jar.delete(SESSION_COOKIE);
}

export async function readSession(): Promise<SessionUser | null> {
  if (!process.env.DATABASE_URL) return null;
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const db = getDb();
  const [row] = await db
    .select({ userId: t.users.id, email: t.users.email, name: t.users.name, workspaceId: t.memberships.workspaceId, tz: t.workspaces.tz })
    .from(t.sessions)
    .innerJoin(t.users, eq(t.users.id, t.sessions.userId))
    .innerJoin(t.memberships, eq(t.memberships.userId, t.users.id))
    .innerJoin(t.workspaces, eq(t.workspaces.id, t.memberships.workspaceId))
    .where(and(eq(t.sessions.id, sha256(token)), gt(t.sessions.expiresAt, new Date().toISOString())))
    .limit(1);
  return row ?? null;
}
