-- Customer API Token System
-- Allows customers to create and manage API access tokens for external integrations

CREATE TABLE IF NOT EXISTS customer_api_tokens (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_name          TEXT NOT NULL CHECK (length(trim(token_name)) BETWEEN 1 AND 100),
  token_hash          TEXT NOT NULL UNIQUE,
  token_prefix        TEXT NOT NULL, -- First 8 characters for identification (shown to user)
  permissions         TEXT[] NOT NULL DEFAULT '{}',
  authorized_resources JSONB NOT NULL DEFAULT '{}'::jsonb,
  expires_at          TIMESTAMPTZ,
  last_used_at        TIMESTAMPTZ,
  status              TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked', 'expired')),
  revoked_at          TIMESTAMPTZ,
  revoked_by          UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS customer_api_tokens_customer_idx ON customer_api_tokens(customer_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS customer_api_tokens_hash_idx ON customer_api_tokens(token_hash);
CREATE INDEX IF NOT EXISTS customer_api_tokens_expiry_idx ON customer_api_tokens(expires_at) WHERE expires_at IS NOT NULL;

-- Enable Row Level Security
ALTER TABLE customer_api_tokens ENABLE ROW LEVEL SECURITY;

-- Policy: Customers can only view their own tokens
CREATE POLICY customer_own_tokens_read ON customer_api_tokens
  FOR SELECT USING (customer_id = current_setting('app.current_user_id', true)::uuid);

-- Policy: Customers can insert their own tokens
CREATE POLICY customer_own_tokens_insert ON customer_api_tokens
  FOR INSERT WITH CHECK (customer_id = current_setting('app.current_user_id', true)::uuid);

-- Policy: Customers can update their own active tokens
CREATE POLICY customer_own_tokens_update ON customer_api_tokens
  FOR UPDATE USING (customer_id = current_setting('app.current_user_id', true)::uuid);

-- Policy: Customers can delete their own tokens
CREATE POLICY customer_own_tokens_delete ON customer_api_tokens
  FOR DELETE USING (customer_id = current_setting('app.current_user_id', true)::uuid);

-- Super Admin can view all tokens
CREATE POLICY admin_all_tokens_read ON customer_api_tokens
  FOR SELECT TO super_admin USING (true);

-- Function to mark expired tokens
CREATE OR REPLACE FUNCTION mark_expired_tokens()
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  UPDATE customer_api_tokens
  SET status = 'expired', updated_at = now()
  WHERE status = 'active' AND expires_at IS NOT NULL AND expires_at < now();
END;
$$;

-- Function to check if a token is valid
CREATE OR REPLACE FUNCTION validate_api_token(p_token_hash TEXT)
RETURNS TABLE(customer_id UUID, permissions TEXT[], authorized_resources JSONB) LANGUAGE sql STABLE AS $$
  SELECT customer_id, permissions, authorized_resources
  FROM customer_api_tokens
  WHERE token_hash = p_token_hash
    AND status = 'active'
    AND (expires_at IS NULL OR expires_at > now());
$$;

-- Function to update last_used timestamp
CREATE OR REPLACE FUNCTION update_token_last_used(p_token_hash TEXT)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  UPDATE customer_api_tokens
  SET last_used_at = now(), updated_at = now()
  WHERE token_hash = p_token_hash AND status = 'active';
END;
$$;
