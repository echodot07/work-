import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import { Pool } from "pg";
import * as schema from "./schema";

export type Db = NodePgDatabase<typeof schema>;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

const g = globalThis as unknown as { __folioPool?: Pool; __folioDb?: Db };

export function getDb(): Db {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  if (!g.__folioDb) {
    g.__folioPool = new Pool({ connectionString: url, max: Number(process.env.DB_POOL_SIZE ?? 10) });
    g.__folioDb = drizzle(g.__folioPool, { schema });
  }
  return g.__folioDb;
}

export async function closeDb() {
  await g.__folioPool?.end();
  g.__folioPool = undefined;
  g.__folioDb = undefined;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Run `fn` with row-level security bound to one workspace. The transaction
 * drops to the `folio_tenant` role (no BYPASSRLS, not a table owner) and sets
 * `app.workspace_id`; Postgres then filters and checks every row.
 */
export async function withTenant<T>(workspaceId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  if (!UUID.test(workspaceId)) throw new Error("Invalid workspace id");
  return getDb().transaction(async (tx) => {
    await tx.execute(sql`SET LOCAL ROLE folio_tenant`);
    await tx.execute(sql`SELECT set_config('app.workspace_id', ${workspaceId}, true)`);
    return fn(tx);
  });
}
