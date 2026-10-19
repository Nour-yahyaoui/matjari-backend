-- Additive compatibility prerequisite. Does not alter any business/order tables.
-- Shared by the legacy lib/auth.ts and the Rust API. Run as schema owner.
BEGIN;
CREATE TABLE IF NOT EXISTS token_blacklist (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS token_blacklist_expiry_idx ON token_blacklist(expires_at);
COMMIT;
-- Grant SELECT, INSERT on this table to both runtime roles, never anon/public.
-- Schedule DELETE FROM token_blacklist WHERE expires_at < now();
