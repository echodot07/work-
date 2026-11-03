-- Invite-only sign-up. When REQUIRE_ACCESS_CODE=true, a Google account that
-- isn't already a Folio user (and isn't listed in ADMIN_EMAILS) must present a
-- valid access code. Only a hash of each code is stored; the plaintext is shown
-- to the admin once, when it's created.
--
-- These are global (not per-workspace) tables, like `users`, so they have no
-- RLS policy and no grant to folio_tenant: tenant-scoped queries can't see them.

CREATE TABLE access_codes (
  code_hash text PRIMARY KEY,                 -- sha256 of the normalized code
  hint text NOT NULL,                         -- last 4 characters, to tell codes apart
  label text NOT NULL,                        -- who or what the code is for
  created_by text NOT NULL,                   -- admin email
  max_uses integer NOT NULL CHECK (max_uses > 0),
  uses integer NOT NULL DEFAULT 0 CHECK (uses >= 0),
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (uses <= max_uses)
);

CREATE TABLE access_code_redemptions (
  id bigserial PRIMARY KEY,
  code_hash text NOT NULL REFERENCES access_codes(code_hash) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email text NOT NULL,
  redeemed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX access_code_redemptions_code_idx ON access_code_redemptions (code_hash);
