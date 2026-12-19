-- Member direct chat shares the private thread store with admin chat. The
-- channel is checked on every read and write, including after a role change.
ALTER TABLE studio_admin_threads ADD COLUMN IF NOT EXISTS member_chat boolean NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS studio_free_usage(
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  usage_date date NOT NULL, requests integer NOT NULL CHECK (requests >= 0),
  PRIMARY KEY(user_id,usage_date)
);
CREATE TABLE IF NOT EXISTS studio_member_offer(
  singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
  daily_messages integer NOT NULL DEFAULT 10 CHECK(daily_messages BETWEEN 1 AND 1000),
  trial_days integer NOT NULL DEFAULT 3 CHECK(trial_days BETWEEN 0 AND 60),
  trial_tasks integer NOT NULL DEFAULT 10 CHECK(trial_tasks BETWEEN 1 AND 1000),
  trial_plugins integer NOT NULL DEFAULT 2 CHECK(trial_plugins BETWEEN 0 AND 100),
  trial_agents uuid[] NOT NULL DEFAULT '{}',
  labels jsonb NOT NULL DEFAULT '{"basic":"Narab 1","pro":"Narab 2","premium":"Narab 3"}',
  descriptions jsonb NOT NULL DEFAULT '{
    "basic":"Draft emails and social posts. Get answers about your business.",
    "pro":"Plan campaigns, compare options and prepare detailed reports.",
    "premium":"Coordinate a larger team on research and business strategy."
  }',
  instructions jsonb NOT NULL DEFAULT '{
    "ChatGPT":"In ChatGPT settings, open Apps. If developer mode is available, create a custom app.",
    "Claude":"In Claude settings, open Connectors and add a custom connector.",
    "Other":"In your app, add a remote MCP server with Streamable HTTP and OAuth."
  }',
  mcp_help text NOT NULL DEFAULT 'Use your Ghost Offers agents and business knowledge in an external AI app.',
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE studio_free_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE studio_member_offer ENABLE ROW LEVEL SECURITY;

-- Seed the trial just once. Subsequent deployments preserve owner edits,
-- including removal of either specialist. No paid sales flags are changed.
DO $offer$
DECLARE
  item record;
  agent uuid;
  revision uuid;
  team uuid[] := '{}';
BEGIN
  IF NOT EXISTS (SELECT FROM studio_member_offer WHERE singleton) THEN
    FOR item IN SELECT * FROM (VALUES
      ('narab-writing-assistant','Writing assistant','Writing',
       'Draft emails, write social posts and improve your copy.',
       '["Writing and editing","Email drafts","Social media content"]'::jsonb,
       'You are a business writer. Help with emails, content, articles, social posts, product descriptions and editing. Write a ready-to-use draft in the customer’s voice. Ask about the audience only when essential. Never claim a message has been sent.'),
      ('narab-business-planner','Business planner','Planning',
       'Turn a business goal into a practical action plan.',
       '["Business planning","Marketing strategy","Weekly priorities"]'::jsonb,
       'You are a business planning assistant. Help with strategy, market research questions, prioritization, budgets, goals and weekly plans. Separate assumptions from facts. Give achievable steps, timelines and success measures. Do not invent customer results.')
    ) AS templates(slug,name,specialty,description,capabilities,prompt) LOOP
      INSERT INTO ai_agents(slug,name,specialty,description,capabilities,system_prompt,backend_agent_id,
        status,sales_mode,plan_only,integrations)
      VALUES(item.slug,item.name,item.specialty,item.description,item.capabilities,item.prompt,item.slug,
        'published','exclusive',false,ARRAY['gmail','drive','sheets','notion','slack','github'])
      ON CONFLICT(slug) DO NOTHING RETURNING id INTO agent;
      IF agent IS NOT NULL THEN
        INSERT INTO ai_versions(agent_id,revision,prompt,settings,backend_id)
        VALUES(agent,1,item.prompt,'{}',item.slug) RETURNING id INTO revision;
        INSERT INTO ai_sources(version_id,path,kind,digest,body)
        SELECT revision,path,kind,encode(sha256(bytes),'hex'),bytes FROM (VALUES
          ('instructions.md','instructions',convert_to(item.prompt,'UTF8')),
          ('agent.json','manifest',convert_to(jsonb_build_object('name',item.name,'slug',item.slug,
            'description',item.description,'capabilities',item.capabilities)::text,'UTF8'))
        ) AS files(path,kind,bytes);
        UPDATE ai_agents SET live_version=revision WHERE id=agent;
        team:=array_append(team,agent);
      END IF;
    END LOOP;
    INSERT INTO studio_member_offer(trial_agents) VALUES(team);
  END IF;
END $offer$;
