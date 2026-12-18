ALTER TABLE ai_agents ADD COLUMN IF NOT EXISTS specialty text NOT NULL DEFAULT 'General';
ALTER TABLE ai_agent_subscriptions ADD COLUMN IF NOT EXISTS blueprint_version uuid REFERENCES ai_versions(id);
UPDATE ai_agent_subscriptions s SET blueprint_version=a.live_version FROM ai_agents a
 WHERE s.agent_id=a.id AND s.blueprint_version IS NULL AND a.live_version IS NOT NULL AND s.execution_status='active';
ALTER TABLE studio_passes ADD COLUMN IF NOT EXISTS collaborations int NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS studio_projects(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
 pass_id uuid NOT NULL REFERENCES studio_passes, objective text NOT NULL,
 state text NOT NULL DEFAULT 'running', plan jsonb NOT NULL, step int NOT NULL DEFAULT 0,
 execution_id uuid, results jsonb NOT NULL DEFAULT '[]', issue text, document_id uuid, email_status text,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
-- Super Admin Workspace access is role based and does not create a paid pass.
ALTER TABLE studio_projects ALTER COLUMN pass_id DROP NOT NULL;
ALTER TABLE studio_projects ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS studio_project_owner ON studio_projects(user_id, created_at);
CREATE INDEX IF NOT EXISTS studio_project_pending ON studio_projects(updated_at) WHERE state='running';
-- Cancel future annual instalments when a term stops. Keep both ledger
-- entries for audit and share the reversal key with the refund path.
CREATE OR REPLACE FUNCTION studio_stop_instalments() RETURNS trigger LANGUAGE plpgsql AS $stop$
BEGIN
  INSERT INTO studio_ledger(entry,user_id,amount,valid_from,reason)
   SELECT 'reverse:'||entry,user_id,-amount,valid_from,'unused allowance cancelled'
   FROM studio_ledger WHERE user_id=NEW.user_id AND valid_from>NEW.stopped_at
   AND (entry=NEW.reference OR entry LIKE NEW.reference||':month:%')
   ON CONFLICT DO NOTHING;
  RETURN NEW;
END $stop$;
DROP TRIGGER IF EXISTS studio_term_stop ON studio_passes;
CREATE TRIGGER studio_term_stop AFTER UPDATE OF stopped_at ON studio_passes
 FOR EACH ROW WHEN (NEW.stopped_at IS NOT NULL AND OLD.stopped_at IS NULL AND NEW.reference IS NOT NULL)
 EXECUTE FUNCTION studio_stop_instalments();
