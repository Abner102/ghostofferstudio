-- Keep the existing backend_model boolean separate from native Workspace assignments.
CREATE TABLE IF NOT EXISTS studio_tier_models(
 code TEXT PRIMARY KEY REFERENCES studio_plans(code) ON DELETE CASCADE,
 model_id UUID NOT NULL REFERENCES studio_models(id),
 updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE studio_tier_models ENABLE ROW LEVEL SECURITY;
CREATE UNIQUE INDEX IF NOT EXISTS studio_reminder_once ON renewal_reminders(subscription_id,reminder_type) WHERE subscription_type='workspace_term';
CREATE UNIQUE INDEX IF NOT EXISTS affiliate_account ON affiliates(user_id);
CREATE UNIQUE INDEX IF NOT EXISTS attributed_customer ON affiliate_referrals(referred_user_id) WHERE referred_user_id IS NOT NULL;
ALTER TABLE affiliate_commissions ADD COLUMN IF NOT EXISTS reference TEXT UNIQUE;
ALTER TABLE affiliate_commissions ADD COLUMN IF NOT EXISTS currency TEXT DEFAULT 'NGN';
ALTER TABLE affiliate_commissions ADD COLUMN IF NOT EXISTS plan_code TEXT;
ALTER TABLE affiliate_withdrawals ADD COLUMN IF NOT EXISTS currency TEXT DEFAULT 'NGN';
ALTER TABLE affiliates ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;
ALTER TABLE affiliates ADD COLUMN IF NOT EXISTS verification_digest TEXT;
ALTER TABLE affiliates ADD COLUMN IF NOT EXISTS verification_until TIMESTAMPTZ;
ALTER TABLE affiliates ADD COLUMN IF NOT EXISTS verification_attempts int NOT NULL DEFAULT 0;
ALTER TABLE workflows ADD COLUMN IF NOT EXISTS dispatch_until timestamptz;
ALTER TABLE workflows ADD COLUMN IF NOT EXISTS last_error text;
CREATE INDEX IF NOT EXISTS automation_due ON workflows(next_run_at) WHERE enabled AND type='agent_task';
CREATE TABLE IF NOT EXISTS affiliate_rules(
 code text PRIMARY KEY REFERENCES studio_plans(code) ON DELETE CASCADE, rate int NOT NULL CHECK(rate BETWEEN 0 AND 10000),
 recurring boolean NOT NULL DEFAULT false, hold_days int NOT NULL DEFAULT 14 CHECK(hold_days>=0),minimum bigint NOT NULL DEFAULT 0);
ALTER TABLE affiliate_rules ENABLE ROW LEVEL SECURITY;
CREATE OR REPLACE FUNCTION tier_model_valid(tier text,provider text,model text) RETURNS boolean LANGUAGE SQL IMMUTABLE AS $$
 SELECT CASE tier WHEN 'basic' THEN provider='openrouter' AND model ~ '^qwen/qwen[a-z0-9._-]*$'
 WHEN 'pro' THEN provider='openrouter' AND model ~ '^deepseek/deepseek[a-z0-9._-]*$'

 WHEN 'premium' THEN provider='anthropic' AND model ~ '^claude-([0-9-]+-)?sonnet-[a-z0-9-]+$' ELSE false END
$$;
ALTER TABLE affiliate_commissions ADD COLUMN IF NOT EXISTS eligible_at timestamptz;
ALTER TABLE affiliate_commissions ADD COLUMN IF NOT EXISTS minimum bigint DEFAULT 0;
CREATE UNIQUE INDEX IF NOT EXISTS affiliate_transfer_reference ON affiliate_withdrawals(transaction_reference) WHERE transaction_reference IS NOT NULL;
CREATE TABLE IF NOT EXISTS affiliate_terms(version uuid PRIMARY KEY DEFAULT gen_random_uuid(), body text NOT NULL,created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS affiliate_acceptance(affiliate_id uuid REFERENCES affiliates(id), version uuid REFERENCES affiliate_terms(version),accepted_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(affiliate_id,version));
ALTER TABLE affiliate_terms ENABLE ROW LEVEL SECURITY;
ALTER TABLE affiliate_acceptance ENABLE ROW LEVEL SECURITY;
ALTER TABLE studio_tier_models ADD COLUMN IF NOT EXISTS env_model text;
ALTER TABLE studio_models ADD COLUMN IF NOT EXISTS probe_version text;
ALTER TABLE studio_models ADD COLUMN IF NOT EXISTS monthly_limit bigint DEFAULT 0 NOT NULL;
ALTER TABLE studio_model_calls ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE studio_model_calls ADD COLUMN IF NOT EXISTS latency_ms int;
ALTER TABLE studio_model_calls ADD COLUMN IF NOT EXISTS reserved_cost bigint NOT NULL DEFAULT 0;
ALTER TABLE studio_model_calls ADD COLUMN IF NOT EXISTS model_name text;
UPDATE studio_model_calls c SET user_id=e.user_id FROM ai_agent_executions e WHERE c.user_id IS NULL AND c.execution_id=e.id;
CREATE INDEX IF NOT EXISTS studio_usage_customer ON studio_model_calls(user_id,created_at);
UPDATE studio_policy SET byok=false WHERE byok;
