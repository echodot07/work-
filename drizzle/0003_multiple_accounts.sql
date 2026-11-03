-- Multiple Google accounts per workspace.
-- Record identity was (workspace, provider, external_id). Two connected accounts
-- can see the same item (e.g. a shared calendar event has the same id in both
-- calendars), so the second sync would steal the first account's row. Scope
-- identity to the connection instead. Sample records have no connection, so
-- NULLs must still collide (NULLS NOT DISTINCT, PostgreSQL 15+).

-- Drop the old unique constraint whatever it was named.
DO $$
DECLARE c text;
BEGIN
  FOR c IN
    SELECT con.conname
    FROM pg_constraint con
    WHERE con.conrelid = 'records'::regclass
      AND con.contype = 'u'
      AND (SELECT array_agg(att.attname::text ORDER BY att.attname)
           FROM unnest(con.conkey) k JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = k)
          = ARRAY['external_id', 'provider', 'workspace_id']
  LOOP
    EXECUTE format('ALTER TABLE records DROP CONSTRAINT %I', c);
  END LOOP;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS records_connection_external_idx
  ON records (workspace_id, connection_id, provider, external_id) NULLS NOT DISTINCT;
