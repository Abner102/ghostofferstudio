-- Additive extension. Run in migrate.js's existing deployment transaction.
CREATE TABLE IF NOT EXISTS studio_plans (
  code text PRIMARY KEY, kind text NOT NULL CHECK(kind IN ('workspace','mcp','topup')),
  name text NOT NULL, price bigint NOT NULL DEFAULT 0 CHECK(price>=0), enabled boolean NOT NULL DEFAULT false,
  tokens bigint NOT NULL DEFAULT 0 CHECK(tokens>=0), days int NOT NULL DEFAULT 30,
  agent_limit int NOT NULL DEFAULT 5, plugin_limit int NOT NULL DEFAULT 10,
  request_limit int NOT NULL DEFAULT 5000, execution_limit int NOT NULL DEFAULT 500, rpm int NOT NULL DEFAULT 30,
  premium boolean NOT NULL DEFAULT false, backend_model boolean NOT NULL DEFAULT false,
  request_cost int NOT NULL DEFAULT 0, tool_cost int NOT NULL DEFAULT 0, storage_cost int NOT NULL DEFAULT 0,
  CHECK(NOT enabled OR price>0)
);
INSERT INTO studio_plans(code,kind,name,tokens) VALUES
 ('starter','workspace','Starter',500000),('professional','workspace','Professional',2000000),
 ('business','workspace','Business',5000000),('enterprise','workspace','Enterprise',15000000),
 ('refill','topup','Token top-up',100000),('remote','mcp','MCP Access',0),('remote-plus','mcp','MCP Plus',0)
ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS studio_invoices (
  reference text PRIMARY KEY, user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  plan jsonb NOT NULL, amount bigint NOT NULL CHECK(amount>0), status text NOT NULL DEFAULT 'pending',
  transaction_id text UNIQUE, created_at timestamptz NOT NULL DEFAULT now(), paid_at timestamptz
);
CREATE INDEX IF NOT EXISTS studio_invoice_owner ON studio_invoices(user_id,created_at);
CREATE TABLE IF NOT EXISTS studio_passes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  kind text NOT NULL CHECK(kind IN ('workspace','mcp')), plan jsonb NOT NULL,
  starts timestamptz NOT NULL DEFAULT now(), ends timestamptz NOT NULL, reference text UNIQUE REFERENCES studio_invoices,
  requests int NOT NULL DEFAULT 0, executions int NOT NULL DEFAULT 0,
  window_start timestamptz NOT NULL DEFAULT now(), recent int NOT NULL DEFAULT 0,
  stopped_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS studio_pass_owner ON studio_passes(user_id,kind,ends);
CREATE TABLE IF NOT EXISTS studio_ledger (
  entry text PRIMARY KEY, user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  amount bigint NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), valid_from timestamptz NOT NULL DEFAULT now(),
  execution_id uuid, reason text NOT NULL
);
CREATE INDEX IF NOT EXISTS studio_balance ON studio_ledger(user_id,valid_from);
CREATE TABLE IF NOT EXISTS studio_models (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), label text NOT NULL, provider text NOT NULL, model text NOT NULL,
  enabled boolean NOT NULL DEFAULT false, premium boolean NOT NULL DEFAULT false,
  input_cost bigint NOT NULL DEFAULT 0, output_cost bigint NOT NULL DEFAULT 0,
  priority int NOT NULL DEFAULT 10, rpm int NOT NULL DEFAULT 30,
  checked_at timestamptz, healthy boolean,
  UNIQUE(provider,model)
);
CREATE TABLE IF NOT EXISTS studio_model_calls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), model_id uuid REFERENCES studio_models,
  execution_id uuid, created_at timestamptz DEFAULT now(), success boolean NOT NULL DEFAULT false,
  input_tokens bigint DEFAULT 0,output_tokens bigint DEFAULT 0,cost bigint DEFAULT 0
);
CREATE INDEX IF NOT EXISTS studio_call_time ON studio_model_calls(model_id,created_at);
CREATE TABLE IF NOT EXISTS studio_policy (
  singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton), byok boolean NOT NULL DEFAULT false,
  advisor uuid REFERENCES studio_models, last_analysis timestamptz
);
INSERT INTO studio_policy DEFAULT VALUES ON CONFLICT DO NOTHING;
ALTER TABLE ai_agents ADD COLUMN IF NOT EXISTS studio_models uuid[] NOT NULL DEFAULT '{}';
ALTER TABLE ai_agents ADD COLUMN IF NOT EXISTS integrations text[] NOT NULL DEFAULT '{}';
ALTER TABLE ai_agents ADD COLUMN IF NOT EXISTS use_cases text NOT NULL DEFAULT '';
ALTER TABLE ai_agents ADD COLUMN IF NOT EXISTS instructions_public text NOT NULL DEFAULT '';
ALTER TABLE ai_agent_subscriptions ADD COLUMN IF NOT EXISTS chosen_model uuid REFERENCES studio_models;
ALTER TABLE ai_agent_subscriptions ADD COLUMN IF NOT EXISTS share_brain boolean NOT NULL DEFAULT true;
ALTER TABLE ai_agent_subscriptions ADD COLUMN IF NOT EXISTS mcp_enabled boolean NOT NULL DEFAULT true;
ALTER TABLE ai_agent_subscriptions ADD COLUMN IF NOT EXISTS interview jsonb NOT NULL DEFAULT '{}';
ALTER TABLE ai_agent_executions ADD COLUMN IF NOT EXISTS pass_id uuid REFERENCES studio_passes;
ALTER TABLE ai_agent_executions ADD COLUMN IF NOT EXISTS connection_id uuid REFERENCES mcp_connections ON DELETE SET NULL;
CREATE TABLE IF NOT EXISTS studio_plugins (
  provider text PRIMARY KEY, enabled boolean NOT NULL DEFAULT false, cost int NOT NULL DEFAULT 0 CHECK(cost>=0)
);
INSERT INTO studio_plugins(provider) VALUES ('gmail'),('drive'),('sheets'),('github'),('slack'),('notion') ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS studio_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  provider text NOT NULL REFERENCES studio_plugins, identity text NOT NULL,label text NOT NULL,
  ciphertext text, status text NOT NULL, expires timestamptz, created_at timestamptz DEFAULT now(),
  UNIQUE(user_id,provider,identity), UNIQUE(user_id,id)
);
CREATE TABLE IF NOT EXISTS studio_grants (
  user_id uuid NOT NULL, agent_id uuid NOT NULL, connection_id uuid NOT NULL,
  PRIMARY KEY(user_id,agent_id,connection_id),
  FOREIGN KEY(user_id,agent_id) REFERENCES ai_agent_subscriptions(user_id,agent_id) ON DELETE CASCADE,
  FOREIGN KEY(user_id,connection_id) REFERENCES studio_connections(user_id,id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS studio_oauth (
  digest text PRIMARY KEY,user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,provider text NOT NULL REFERENCES studio_plugins,
  verifier text NOT NULL,connection_id uuid,expires timestamptz DEFAULT now()+interval '10 minutes',account_version int NOT NULL
);
CREATE TABLE IF NOT EXISTS studio_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid REFERENCES users ON DELETE CASCADE,
  agent_id uuid,provider text,connection_id uuid,channel text,operation text,success boolean,latency int,cost bigint,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS studio_ideas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),fingerprint text UNIQUE NOT NULL,
  proposal jsonb NOT NULL,status text NOT NULL DEFAULT 'pending',created_at timestamptz DEFAULT now(),
  reviewed_by uuid REFERENCES users ON DELETE SET NULL,reviewed_at timestamptz
);
CREATE TABLE IF NOT EXISTS studio_feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid REFERENCES users ON DELETE CASCADE,
  topic text NOT NULL,detail text NOT NULL,created_at timestamptz DEFAULT now()
);
DO $guard$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['plans','invoices','passes','ledger','models','model_calls','policy','plugins','connections','grants','oauth','actions','ideas','feedback']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY','studio_'||t);
  END LOOP;
END $guard$;
