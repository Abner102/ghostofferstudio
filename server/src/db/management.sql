-- Main Admin is a role on the existing account, with an independently revocable delegation.
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK(role IN ('member','main_admin','super_admin'));
CREATE TABLE IF NOT EXISTS main_admins(
  user_id uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE,
  permissions text[] NOT NULL DEFAULT '{}', departments text[] NOT NULL DEFAULT '{}',
  status text NOT NULL CHECK(status IN ('invited','active','suspended','revoked')),
  invitation_hash text UNIQUE, invitation_until timestamptz,
  login_hash text, login_until timestamptz, attempts int NOT NULL DEFAULT 0,
  created_by uuid REFERENCES users ON DELETE SET NULL,created_at timestamptz DEFAULT now()
);
ALTER TABLE main_admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE member_questions ADD COLUMN IF NOT EXISTS support_status text NOT NULL DEFAULT 'open';
ALTER TABLE studio_feedback ADD COLUMN IF NOT EXISTS resolved boolean DEFAULT false;

ALTER TABLE studio_plans ADD COLUMN IF NOT EXISTS options jsonb NOT NULL DEFAULT '{}';
ALTER TABLE studio_plans ADD COLUMN IF NOT EXISTS archived boolean NOT NULL DEFAULT false;
ALTER TABLE studio_passes ADD COLUMN IF NOT EXISTS remote_executions int NOT NULL DEFAULT 0;
ALTER TABLE agent_billing_records ADD COLUMN IF NOT EXISTS is_addon boolean NOT NULL DEFAULT false;
ALTER TABLE studio_passes ADD COLUMN IF NOT EXISTS cancelled_at timestamptz;
ALTER TABLE studio_passes ADD COLUMN IF NOT EXISTS grace_until timestamptz;
ALTER TABLE studio_passes ADD COLUMN IF NOT EXISTS access_source text NOT NULL DEFAULT 'paid'
  CHECK(access_source IN ('paid','promotional','trial','admin'));
CREATE TABLE IF NOT EXISTS studio_payment_control (
  singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
  enforcement_enabled boolean NOT NULL DEFAULT true,
  updated_by uuid REFERENCES users ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  reason text
);
INSERT INTO studio_payment_control(singleton,enforcement_enabled) VALUES(true,true) ON CONFLICT DO NOTHING;
ALTER TABLE studio_payment_control ENABLE ROW LEVEL SECURITY;
CREATE TABLE IF NOT EXISTS studio_payment_control_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  previous_enabled boolean NOT NULL,
  new_enabled boolean NOT NULL,
  admin_id uuid REFERENCES users ON DELETE SET NULL,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE studio_payment_control_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE studio_invoices ADD COLUMN IF NOT EXISTS refund_status text;
ALTER TABLE ai_agents ADD COLUMN IF NOT EXISTS sales_mode text DEFAULT 'individual' CHECK(sales_mode IN ('individual','addon','exclusive','hidden'));
ALTER TABLE ai_agents ADD COLUMN IF NOT EXISTS addon_price bigint;
CREATE TABLE IF NOT EXISTS studio_plan_agents (
  code text REFERENCES studio_plans ON DELETE CASCADE,agent_id uuid REFERENCES ai_agents ON DELETE CASCADE,
  PRIMARY KEY(code,agent_id)
);
CREATE TABLE IF NOT EXISTS studio_selections (
  pass_id uuid REFERENCES studio_passes ON DELETE CASCADE,agent_id uuid REFERENCES ai_agents ON DELETE RESTRICT,
  PRIMARY KEY(pass_id,agent_id)
);
ALTER TABLE studio_selections ADD COLUMN IF NOT EXISTS blueprint_version uuid REFERENCES ai_versions(id) ON DELETE SET NULL;
ALTER TABLE studio_selections ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'installed'
  CHECK(status IN ('installed','failed'));
ALTER TABLE studio_selections ADD COLUMN IF NOT EXISTS installed_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE studio_plan_agents ENABLE ROW LEVEL SECURITY;
ALTER TABLE studio_selections ENABLE ROW LEVEL SECURITY;
CREATE TABLE IF NOT EXISTS studio_admin_chat_usage (
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  usage_date date NOT NULL,
  requests integer NOT NULL DEFAULT 0 CHECK(requests >= 0),
  PRIMARY KEY(user_id,usage_date)
);
ALTER TABLE studio_admin_chat_usage ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS studio_selected_agent ON studio_selections(agent_id,pass_id);
CREATE TABLE IF NOT EXISTS studio_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid REFERENCES users ON DELETE CASCADE,body text NOT NULL,
  status text NOT NULL DEFAULT 'open',reply text,created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE studio_requests ENABLE ROW LEVEL SECURITY;
INSERT INTO studio_plans(code,kind,name,price,agent_limit,tokens,plugin_limit,premium,options) VALUES
('basic','workspace','Basic',1900,2,500000,2,false,'{"currency":"USD","storage":50,"support":"Standard","features":"Business Brain, memory, standard workflows","priority":false}'),
('pro','workspace','Pro',4900,5,2000000,10,true,'{"currency":"USD","storage":250,"support":"Priority","features":"Advanced workflows, priority processing","priority":true}'),
('premium','workspace','Premium',9900,10,5000000,25,true,'{"currency":"USD","storage":1000,"support":"Premium","features":"Advanced workflows, premium support","priority":true}')
ON CONFLICT DO NOTHING;
-- One-time Super Admin test catalog setup. The marker keeps later admin price and
-- availability edits intact across the repeatable startup migration.
CREATE TABLE IF NOT EXISTS studio_admin_catalog_migrations (
  migration_key text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE studio_admin_catalog_migrations ENABLE ROW LEVEL SECURITY;
DO $catalog$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM studio_admin_catalog_migrations WHERE migration_key='workspace-test-catalog-v1') THEN
    INSERT INTO studio_plan_agents(code,agent_id)
    SELECT p.code,selected.id
    FROM studio_plans p
    CROSS JOIN LATERAL (
      SELECT a.id FROM ai_agents a WHERE a.status='published' AND coalesce(a.sales_mode,'individual')<>'hidden'
      ORDER BY a.name LIMIT p.agent_limit
    ) selected
    WHERE p.code IN ('basic','pro','premium')
      AND NOT EXISTS (SELECT 1 FROM studio_plan_agents current WHERE current.code=p.code);
    UPDATE studio_plans
      SET price=100000,options=(coalesce(options,'{}'::jsonb)-'annual'-'discount'-'until') || '{"currency":"NGN","tax":0}'::jsonb
      WHERE code='pro' AND kind='workspace';
    INSERT INTO studio_admin_catalog_migrations(migration_key) VALUES('workspace-test-catalog-v1');
  END IF;
END;
$catalog$;
-- Paid selections survive edits to the catalogue. Expiry never erases memory.
CREATE OR REPLACE FUNCTION ai_access_basis(subscription UUID) RETURNS TEXT LANGUAGE sql STABLE AS $access$
  SELECT coalesce(ai_direct_access(subscription),(
    SELECT 'bundle'::text FROM ai_agent_subscriptions s JOIN ai_agents a ON a.id=s.agent_id
      JOIN users u ON u.id=s.user_id JOIN studio_passes p ON p.user_id=s.user_id
      JOIN studio_selections x ON x.pass_id=p.id AND x.agent_id=a.id
      WHERE s.id=subscription AND u.is_active AND a.status='published' AND p.kind='workspace'
      AND p.stopped_at IS NULL AND p.starts<=now() AND (p.ends>now() OR p.grace_until>now()) LIMIT 1))
$access$;
REVOKE ALL ON FUNCTION ai_access_basis(UUID) FROM PUBLIC;
CREATE OR REPLACE FUNCTION studio_new_brain() RETURNS trigger LANGUAGE plpgsql AS $brain$
BEGIN
  IF NEW.role='member' THEN INSERT INTO ai_brains(user_id) VALUES(NEW.id) ON CONFLICT DO NOTHING; END IF;
  RETURN NEW;
END $brain$;
DROP TRIGGER IF EXISTS studio_registration ON users;
CREATE TRIGGER studio_registration AFTER INSERT ON users FOR EACH ROW EXECUTE FUNCTION studio_new_brain();
INSERT INTO ai_brains(user_id) SELECT id FROM users WHERE role='member' ON CONFLICT DO NOTHING;
