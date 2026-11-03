-- Folio initial schema.
-- Tenant isolation: every tenant-owned table has workspace_id and a row-level
-- security policy keyed on the `app.workspace_id` setting. Application queries
-- run inside a transaction that does `SET LOCAL ROLE folio_tenant` and sets
-- `app.workspace_id`, so the policies apply even if the connecting user owns
-- the tables. See src/lib/db/tenant.ts.

CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'folio_tenant') THEN
    CREATE ROLE folio_tenant NOLOGIN;
  END IF;
END $$;

-- Grant the connecting role permission to switch into folio_tenant.
DO $$ BEGIN
  EXECUTE format('GRANT folio_tenant TO %I', current_user);
END $$;

-- ── Identity (not tenant-scoped; accessed only by auth code) ─────────────────
CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
  id text PRIMARY KEY,                 -- sha256 of the cookie token; the token itself is never stored
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user_idx ON sessions(user_id);

CREATE TABLE workspaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  tz text NOT NULL DEFAULT 'America/New_York',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE memberships (
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'owner',
  PRIMARY KEY (workspace_id, user_id)
);

-- ── Tenant data ──────────────────────────────────────────────────────────────
CREATE TABLE clients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name text NOT NULL,
  color text NOT NULL,
  domains text[] NOT NULL DEFAULT '{}',
  keywords text[] NOT NULL DEFAULT '{}',
  tier text NOT NULL DEFAULT 'standard' CHECK (tier IN ('key', 'standard')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX clients_ws_idx ON clients(workspace_id);

CREATE TABLE connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  provider text NOT NULL,
  account_email text NOT NULL,
  status text NOT NULL DEFAULT 'connected',
  scopes text[] NOT NULL DEFAULT '{}',
  send_enabled boolean NOT NULL DEFAULT false,
  encrypted_tokens text NOT NULL,       -- AES-256-GCM envelope, see src/lib/crypto.ts
  cursor jsonb NOT NULL DEFAULT '{}',
  last_synced_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, provider, account_email)
);

CREATE TABLE records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  connection_id uuid REFERENCES connections(id) ON DELETE CASCADE,
  client_id uuid REFERENCES clients(id) ON DELETE SET NULL,
  kind text NOT NULL CHECK (kind IN ('email', 'message', 'event', 'task')),
  provider text NOT NULL,
  external_id text NOT NULL,
  canonical_key text,
  source_url text,
  thread_key text NOT NULL,
  title text NOT NULL,
  snippet text NOT NULL DEFAULT '',
  body text NOT NULL DEFAULT '',
  author jsonb NOT NULL,
  participants jsonb NOT NULL DEFAULT '[]',
  occurred_at timestamptz NOT NULL,
  starts_at timestamptz,
  ends_at timestamptz,
  location text,
  due_at timestamptz,
  status text,
  assignee jsonb,
  flags jsonb NOT NULL DEFAULT '{}',
  is_sample boolean NOT NULL DEFAULT false,
  content_hash text NOT NULL,
  search tsvector GENERATED ALWAYS AS (
    setweight(to_tsvector('english', coalesce(title, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(author->>'name', '') || ' ' || coalesce(external_id, '')), 'B') ||
    setweight(to_tsvector('english', coalesce(body, '')), 'C')
  ) STORED,
  embedding vector(1024),
  embedding_model text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, provider, external_id)
);
CREATE INDEX records_ws_time_idx ON records(workspace_id, occurred_at DESC);
CREATE INDEX records_ws_starts_idx ON records(workspace_id, starts_at);
CREATE INDEX records_ws_canonical_idx ON records(workspace_id, canonical_key);
CREATE INDEX records_search_idx ON records USING gin(search);
CREATE INDEX records_embedding_idx ON records USING hnsw (embedding vector_cosine_ops);

CREATE TABLE priority_states (
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  priority_id text NOT NULL,
  state text NOT NULL CHECK (state IN ('handled', 'snoozed')),
  at timestamptz NOT NULL,
  snoozed_until timestamptz,
  PRIMARY KEY (workspace_id, priority_id)
);

CREATE TABLE enrichments (
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  priority_id text NOT NULL,
  version text NOT NULL,
  data jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, priority_id)
);

CREATE TABLE actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  client_id uuid,
  priority_id text,
  provider text NOT NULL,
  payload jsonb NOT NULL,
  payload_hash text NOT NULL,
  idempotency_key text NOT NULL,
  status text NOT NULL,
  status_detail text,
  attempts int NOT NULL DEFAULT 0,
  external_id text,
  created_by uuid REFERENCES users(id),
  approved_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  approved_at timestamptz,
  executed_at timestamptz
);
-- The same action can't be staged or executed twice. A rejected one may be re-staged.
CREATE UNIQUE INDEX actions_idempotency_idx ON actions(workspace_id, idempotency_key) WHERE status <> 'rejected';

CREATE TABLE audit_events (
  id bigserial PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  at timestamptz NOT NULL DEFAULT now(),
  actor text NOT NULL,
  type text NOT NULL,
  summary text NOT NULL,
  action_id uuid,
  meta jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX audit_ws_time_idx ON audit_events(workspace_id, at DESC);

-- ── Background jobs (cross-tenant queue; handlers re-enter tenant scope) ─────
CREATE TABLE jobs (
  id bigserial PRIMARY KEY,
  workspace_id uuid REFERENCES workspaces(id) ON DELETE CASCADE,
  type text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}',
  dedupe_key text,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'done', 'failed')),
  attempts int NOT NULL DEFAULT 0,
  max_attempts int NOT NULL DEFAULT 5,
  run_at timestamptz NOT NULL DEFAULT now(),
  locked_at timestamptz,
  locked_by text,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX jobs_ready_idx ON jobs(status, run_at);
CREATE UNIQUE INDEX jobs_dedupe_idx ON jobs(dedupe_key) WHERE status IN ('queued', 'running') AND dedupe_key IS NOT NULL;

-- ── Row-level security ───────────────────────────────────────────────────────
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['clients', 'connections', 'records', 'priority_states', 'enrichments', 'actions', 'audit_events'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (workspace_id = nullif(current_setting(''app.workspace_id'', true), '''')::uuid) WITH CHECK (workspace_id = nullif(current_setting(''app.workspace_id'', true), '''')::uuid)',
      t
    );
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO folio_tenant', t);
  END LOOP;
END $$;

-- The audit log is append-only for application code.
REVOKE UPDATE, DELETE ON audit_events FROM folio_tenant;
GRANT USAGE, SELECT ON SEQUENCE audit_events_id_seq TO folio_tenant;
GRANT SELECT ON workspaces TO folio_tenant;
