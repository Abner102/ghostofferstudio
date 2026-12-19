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

-- A workspace conversation belongs to a person. Each turn keeps its own
-- specialist and subscription, even when the next turn changes specialist.
ALTER TABLE ai_conversations ADD COLUMN IF NOT EXISTS workspace_chat boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX IF NOT EXISTS chat_owner ON ai_conversations(user_id,id);
CREATE UNIQUE INDEX IF NOT EXISTS chat_assignment ON ai_agent_subscriptions(user_id,agent_id,id);
CREATE INDEX IF NOT EXISTS chat_recent ON ai_conversations(user_id,updated_at DESC,id);
DO $chat$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_constraint WHERE conname='chat_assignment_owner'
                 AND conrelid='ai_agent_executions'::regclass) THEN
    ALTER TABLE ai_agent_executions DROP CONSTRAINT ai_turn_owner;
    ALTER TABLE ai_agent_executions ADD CONSTRAINT ai_turn_owner
      FOREIGN KEY(user_id,conversation_id) REFERENCES ai_conversations(user_id,id);
    ALTER TABLE ai_agent_executions ADD CONSTRAINT chat_assignment_owner
      FOREIGN KEY(user_id,agent_id,subscription_id) REFERENCES ai_agent_subscriptions(user_id,agent_id,id)
      DEFERRABLE INITIALLY DEFERRED;
    ALTER TABLE studio_projects ADD CONSTRAINT chat_project_owner
      FOREIGN KEY(user_id,conversation_id) REFERENCES ai_conversations(user_id,id)
      DEFERRABLE INITIALLY DEFERRED;
    UPDATE ai_conversations c SET workspace_chat=true
      WHERE EXISTS (SELECT FROM ai_agent_executions e WHERE e.user_id=c.user_id AND e.conversation_id=c.id
                    AND e.source='website' AND jsonb_typeof(e.request_data->'chat')='object')
        AND NOT EXISTS (SELECT FROM ai_agent_executions e WHERE e.user_id=c.user_id
                        AND e.conversation_id=c.id AND e.source<>'website');
  END IF;
END $chat$;

-- Private originals stay in the owner's library. Providers can only receive
-- a small JPEG preview selected for a particular turn.
CREATE TABLE IF NOT EXISTS studio_chat_media (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL, mime text NOT NULL, body bytea NOT NULL, preview bytea,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (octet_length(body) BETWEEN 1 AND 5242880),
  CHECK (octet_length(preview) <= 196608)
);
ALTER TABLE studio_chat_media ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS chat_media_owner ON studio_chat_media(user_id,created_at DESC);

-- Direct Super Admin messages have no customer agent or subscription.
CREATE TABLE IF NOT EXISTS studio_admin_threads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title text NOT NULL, archived_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(user_id,id)
);
CREATE TABLE IF NOT EXISTS studio_admin_turns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL, conversation_id uuid NOT NULL,
  message text NOT NULL, reply text NOT NULL, documents jsonb NOT NULL DEFAULT '[]',
  media uuid, created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(user_id,conversation_id) REFERENCES studio_admin_threads(user_id,id) ON DELETE CASCADE
);
ALTER TABLE studio_admin_threads ENABLE ROW LEVEL SECURITY;
ALTER TABLE studio_admin_turns ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS admin_recent ON studio_admin_threads(user_id,updated_at DESC);
CREATE INDEX IF NOT EXISTS admin_turn_history ON studio_admin_turns(user_id,conversation_id,created_at DESC);
