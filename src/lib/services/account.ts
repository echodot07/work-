import "server-only";
import { eq } from "drizzle-orm";
import { getDb, withTenant } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { decryptSecret } from "@/lib/crypto";
import { env } from "@/lib/env";
import { revokeToken, type GoogleTokens } from "@/lib/connectors/google/oauth";

/**
 * Permanently deletes a user's account: revokes work's Google access, then
 * deletes their workspace (every client, connection, synced record, summary,
 * action and audit entry cascades from it) and finally the user row (sessions
 * and access-code redemptions cascade from that).
 */
export async function deleteAccount(userId: string, workspaceId: string): Promise<{ revoked: number }> {
  const connections = await withTenant(workspaceId, (tx) =>
    tx.select({ accountEmail: t.connections.accountEmail, encryptedTokens: t.connections.encryptedTokens }).from(t.connections),
  );

  // One revoke per Google account; best effort, deletion goes ahead regardless.
  const seen = new Set<string>();
  let revoked = 0;
  for (const c of connections) {
    if (seen.has(c.accountEmail)) continue;
    seen.add(c.accountEmail);
    try {
      const tokens = JSON.parse(decryptSecret(c.encryptedTokens, env.encryptionKey)) as GoogleTokens;
      await revokeToken(tokens.refresh_token ?? tokens.access_token);
      revoked++;
    } catch (e) {
      console.error("token revoke failed during account deletion", e);
    }
  }

  await getDb().transaction(async (tx) => {
    // Only delete the workspace if this user is its sole member.
    const members = await tx.select({ userId: t.memberships.userId }).from(t.memberships).where(eq(t.memberships.workspaceId, workspaceId));
    if (members.every((m) => m.userId === userId)) await tx.delete(t.workspaces).where(eq(t.workspaces.id, workspaceId));
    await tx.delete(t.users).where(eq(t.users.id, userId));
  });
  return { revoked };
}
