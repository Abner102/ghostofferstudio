-- Workflow and Automation Tables
-- This migration adds tables for customer workflow and automation management

-- Workflows
CREATE TABLE IF NOT EXISTS workflows (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  type TEXT NOT NULL, -- 'scheduled', 'triggered', 'manual'
  trigger_type TEXT, -- 'schedule', 'webhook', 'event', 'agent_completion'
  trigger_config JSONB DEFAULT '{}'::jsonb, -- Trigger-specific configuration
  agent_id UUID REFERENCES ai_agents(id) ON DELETE SET NULL,
  agent_subscription_id UUID REFERENCES ai_agent_subscriptions(id) ON DELETE SET NULL,
  enabled BOOLEAN DEFAULT true,
  status TEXT NOT NULL DEFAULT 'draft', -- 'draft', 'active', 'paused', 'archived'
  schedule_expression TEXT, -- Cron expression for scheduled workflows
  timezone TEXT DEFAULT 'Africa/Lagos',
  last_run_at TIMESTAMPTZ,
  next_run_at TIMESTAMPTZ,
  total_runs INTEGER DEFAULT 0,
  successful_runs INTEGER DEFAULT 0,
  failed_runs INTEGER DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS workflows_user_idx ON workflows(user_id);
CREATE INDEX IF NOT EXISTS workflows_agent_idx ON workflows(agent_id);
CREATE INDEX IF NOT EXISTS workflows_status_idx ON workflows(status);
CREATE INDEX IF NOT EXISTS workflows_enabled_idx ON workflows(enabled) WHERE enabled = true;
CREATE INDEX IF NOT EXISTS workflows_next_run_idx ON workflows(next_run_at) WHERE enabled = true AND status = 'active';

-- Workflow Executions
CREATE TABLE IF NOT EXISTS workflow_executions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workflow_id UUID NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending', -- 'pending', 'running', 'succeeded', 'failed', 'cancelled'
  trigger_type TEXT,
  trigger_data JSONB DEFAULT '{}'::jsonb,
  input_data JSONB DEFAULT '{}'::jsonb,
  output_data JSONB DEFAULT '{}'::jsonb,
  error_message TEXT,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  duration_seconds INTEGER,
  agent_execution_id UUID REFERENCES ai_agent_executions(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS workflow_executions_workflow_idx ON workflow_executions(workflow_id);
CREATE INDEX IF NOT EXISTS workflow_executions_user_idx ON workflow_executions(user_id);
CREATE INDEX IF NOT EXISTS workflow_executions_status_idx ON workflow_executions(status);
CREATE INDEX IF NOT EXISTS workflow_executions_created_idx ON workflow_executions(created_at DESC);

-- Workflow Steps (for multi-step workflows)
CREATE TABLE IF NOT EXISTS workflow_steps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workflow_id UUID NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
  step_order INTEGER NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL, -- 'agent_task', 'email', 'notification', 'webhook', 'delay', 'condition', 'loop'
  config JSONB NOT NULL DEFAULT '{}'::jsonb,
  depends_on INTEGER[], -- Array of step orders this step depends on
  enabled BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS workflow_steps_workflow_idx ON workflow_steps(workflow_id);
CREATE INDEX IF NOT EXISTS workflow_steps_order_idx ON workflow_steps(workflow_id, step_order);

-- Workflow Step Executions
CREATE TABLE IF NOT EXISTS workflow_step_executions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workflow_execution_id UUID NOT NULL REFERENCES workflow_executions(id) ON DELETE CASCADE,
  workflow_step_id UUID NOT NULL REFERENCES workflow_steps(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending', -- 'pending', 'running', 'succeeded', 'failed', 'skipped'
  input_data JSONB DEFAULT '{}'::jsonb,
  output_data JSONB DEFAULT '{}'::jsonb,
  error_message TEXT,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  duration_seconds INTEGER,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS workflow_step_executions_execution_idx ON workflow_step_executions(workflow_execution_id);
CREATE INDEX IF NOT EXISTS workflow_step_executions_step_idx ON workflow_step_executions(workflow_step_id);
CREATE INDEX IF NOT EXISTS workflow_step_executions_status_idx ON workflow_step_executions(status);

-- RLS Policies
ALTER TABLE workflows ENABLE ROW LEVEL SECURITY;
ALTER TABLE workflow_executions ENABLE ROW LEVEL SECURITY;
ALTER TABLE workflow_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE workflow_step_executions ENABLE ROW LEVEL SECURITY;

-- Workflows: Users can only see their own workflows
CREATE POLICY workflows_user_isolation ON workflows
  FOR ALL USING (user_id = current_user_id());

-- Workflow Executions: Users can only see their own executions
CREATE POLICY workflow_executions_user_isolation ON workflow_executions
  FOR ALL USING (user_id = current_user_id());

-- Workflow Steps: Users can only see steps for their own workflows
CREATE POLICY workflow_steps_user_isolation ON workflow_steps
  FOR ALL USING (workflow_id IN (SELECT id FROM workflows WHERE user_id = current_user_id()));

-- Workflow Step Executions: Users can only see executions for their own workflows
CREATE POLICY workflow_step_executions_user_isolation ON workflow_step_executions
  FOR ALL USING (workflow_execution_id IN (
    SELECT id FROM workflow_executions WHERE user_id = current_user_id()
  ));

-- Super Admin can access all records
CREATE POLICY workflows_admin_access ON workflows
  FOR ALL USING (EXISTS (
    SELECT 1 FROM users WHERE id = current_user_id() AND role = 'super_admin'
  ));

CREATE POLICY workflow_executions_admin_access ON workflow_executions
  FOR ALL USING (EXISTS (
    SELECT 1 FROM users WHERE id = current_user_id() AND role = 'super_admin'
  ));

CREATE POLICY workflow_steps_admin_access ON workflow_steps
  FOR ALL USING (EXISTS (
    SELECT 1 FROM users WHERE id = current_user_id() AND role = 'super_admin'
  ));

CREATE POLICY workflow_step_executions_admin_access ON workflow_step_executions
  FOR ALL USING (EXISTS (
    SELECT 1 FROM users WHERE id = current_user_id() AND role = 'super_admin'
  ));

-- Functions

-- Function to calculate next run time based on cron expression
CREATE OR REPLACE FUNCTION calculate_next_run_time(p_cron_expression TEXT, p_timezone TEXT DEFAULT 'Africa/Lagos')
RETURNS TIMESTAMPTZ AS $$
DECLARE
  next_run TIMESTAMPTZ;
BEGIN
  -- This is a simplified implementation
  -- In production, use a proper cron library like node-cron or a PostgreSQL extension
  -- For now, we'll return NULL and the application will handle cron parsing
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

-- Function to create workflow
CREATE OR REPLACE FUNCTION create_workflow(
  p_user_id UUID,
  p_name TEXT,
  p_description TEXT,
  p_type TEXT,
  p_trigger_type TEXT,
  p_trigger_config JSONB,
  p_agent_id UUID,
  p_agent_subscription_id UUID,
  p_schedule_expression TEXT,
  p_timezone TEXT DEFAULT 'Africa/Lagos'
)
RETURNS UUID AS $$
DECLARE
  workflow_id UUID;
  next_run TIMESTAMPTZ;
BEGIN
  -- Calculate next run time if scheduled
  IF p_type = 'scheduled' AND p_schedule_expression IS NOT NULL THEN
    next_run := calculate_next_run_time(p_schedule_expression, p_timezone);
  END IF;
  
  INSERT INTO workflows (
    user_id, name, description, type, trigger_type, trigger_config,
    agent_id, agent_subscription_id, schedule_expression, timezone, next_run_at
  )
  VALUES (
    p_user_id, p_name, p_description, p_type, p_trigger_type, p_trigger_config,
    p_agent_id, p_agent_subscription_id, p_schedule_expression, p_timezone, next_run
  )
  RETURNING id INTO workflow_id;
  
  RETURN workflow_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function to add workflow step
CREATE OR REPLACE FUNCTION add_workflow_step(
  p_workflow_id UUID,
  p_step_order INTEGER,
  p_name TEXT,
  p_type TEXT,
  p_config JSONB,
  p_depends_on INTEGER[] DEFAULT ARRAY[]::INTEGER[]
)
RETURNS UUID AS $$
DECLARE
  step_id UUID;
BEGIN
  INSERT INTO workflow_steps (workflow_id, step_order, name, type, config, depends_on)
  VALUES (p_workflow_id, p_step_order, p_name, p_type, p_config, p_depends_on)
  RETURNING id INTO step_id;
  
  RETURN step_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function to trigger workflow execution
CREATE OR REPLACE FUNCTION trigger_workflow_execution(
  p_workflow_id UUID,
  p_trigger_type TEXT,
  p_trigger_data JSONB DEFAULT '{}'::jsonb,
  p_input_data JSONB DEFAULT '{}'::jsonb
)
RETURNS UUID AS $$
DECLARE
  execution_id UUID;
  workflow_user_id UUID;
BEGIN
  -- Get workflow user_id
  SELECT user_id INTO workflow_user_id
  FROM workflows
  WHERE id = p_workflow_id;
  
  -- Create execution record
  INSERT INTO workflow_executions (
    workflow_id, user_id, trigger_type, trigger_data, input_data, started_at
  )
  VALUES (p_workflow_id, workflow_user_id, p_trigger_type, p_trigger_data, p_input_data, NOW())
  RETURNING id INTO execution_id;
  
  -- Update workflow stats
  UPDATE workflows
  SET last_run_at = NOW(),
      total_runs = total_runs + 1
  WHERE id = p_workflow_id;
  
  RETURN execution_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function to complete workflow execution
CREATE OR REPLACE FUNCTION complete_workflow_execution(
  p_execution_id UUID,
  p_status TEXT,
  p_output_data JSONB DEFAULT '{}'::jsonb,
  p_error_message TEXT DEFAULT NULL
)
RETURNS VOID AS $$
DECLARE
  workflow_id UUID;
  duration_seconds INTEGER;
BEGIN
  -- Get workflow_id and calculate duration
  SELECT workflow_id, EXTRACT(EPOCH FROM (NOW() - started_at))::INTEGER
  INTO workflow_id, duration_seconds
  FROM workflow_executions
  WHERE id = p_execution_id;
  
  -- Update execution
  UPDATE workflow_executions
  SET status = p_status,
      output_data = p_output_data,
      error_message = p_error_message,
      completed_at = NOW(),
      duration_seconds = duration_seconds
  WHERE id = p_execution_id;
  
  -- Update workflow stats
  IF p_status = 'succeeded' THEN
    UPDATE workflows
    SET successful_runs = successful_runs + 1
    WHERE id = workflow_id;
  ELSIF p_status = 'failed' THEN
    UPDATE workflows
    SET failed_runs = failed_runs + 1
    WHERE id = workflow_id;
  END IF;
  
  -- Calculate next run time for scheduled workflows
  IF EXISTS (
    SELECT 1 FROM workflows
    WHERE id = workflow_id AND type = 'scheduled' AND schedule_expression IS NOT NULL
  ) THEN
    UPDATE workflows
    SET next_run_at = calculate_next_run_time(schedule_expression, timezone)
    WHERE id = workflow_id;
  END IF;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function to enable/disable workflow
CREATE OR REPLACE FUNCTION set_workflow_status(p_workflow_id UUID, p_enabled BOOLEAN)
RETURNS VOID AS $$
BEGIN
  UPDATE workflows
  SET enabled = p_enabled,
      updated_at = NOW()
  WHERE id = p_workflow_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function to archive workflow
CREATE OR REPLACE FUNCTION archive_workflow(p_workflow_id UUID)
RETURNS VOID AS $$
BEGIN
  UPDATE workflows
  SET status = 'archived',
      enabled = false,
      updated_at = NOW()
  WHERE id = p_workflow_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Triggers to update updated_at
CREATE TRIGGER workflows_updated_at BEFORE UPDATE ON workflows
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
