ALTER TABLE ai_conversations ADD COLUMN IF NOT EXISTS archived_at timestamptz;
ALTER TABLE ai_agent_executions ADD COLUMN IF NOT EXISTS partial_reply text;
ALTER TABLE ai_agent_executions ADD COLUMN IF NOT EXISTS chat_read_result text;
CREATE INDEX IF NOT EXISTS chat_list ON ai_conversations(user_id,agent_id,updated_at DESC);
ALTER TABLE studio_projects ADD COLUMN IF NOT EXISTS conversation_id uuid REFERENCES ai_conversations(id) ON DELETE SET NULL;
ALTER TABLE studio_projects ADD COLUMN IF NOT EXISTS request_key uuid;
CREATE UNIQUE INDEX IF NOT EXISTS project_request_key ON studio_projects(user_id,request_key);
CREATE UNIQUE INDEX IF NOT EXISTS chat_active_project ON studio_projects(conversation_id) WHERE state='running';
CREATE TABLE IF NOT EXISTS studio_chat_mail(
 id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 execution_id uuid NOT NULL REFERENCES ai_agent_executions(id) ON DELETE CASCADE,
 recipient text NOT NULL,subject text NOT NULL,body text NOT NULL,
 status text NOT NULL DEFAULT 'draft',created_at timestamptz NOT NULL DEFAULT now(),sent_at timestamptz
);
ALTER TABLE studio_chat_mail ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS chat_mail_customer ON studio_chat_mail(user_id,execution_id);
-- Conversational onboarding state is deliberately separate from private
-- business profile fields so progress can resume without replacing customer data.
CREATE TABLE IF NOT EXISTS studio_chat_onboarding(
 user_id uuid PRIMARY KEY REFERENCES ai_brains(user_id) ON DELETE CASCADE,
 status text NOT NULL DEFAULT 'in_progress' CHECK(status IN ('in_progress','complete')),
 step int NOT NULL DEFAULT 0 CHECK(step BETWEEN 0 AND 7),
 updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE studio_chat_onboarding ENABLE ROW LEVEL SECURITY;
