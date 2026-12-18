-- Three-Tier AI Model Configuration
-- Configures Qwen, DeepSeek, and Claude Sonnet for Basic, Pro, and Premium plans

-- Add backend_model column to studio_plans if not exists
ALTER TABLE studio_plans ADD COLUMN IF NOT EXISTS backend_model uuid REFERENCES studio_models;

-- Insert the three models into studio_models
-- These are placeholder model IDs - Super Admin should update with exact production IDs
INSERT INTO studio_models (label, provider, model, enabled, premium, input_cost, output_cost, priority, rpm)
VALUES 
  ('Qwen (Basic)', 'openrouter', 'qwen/qwen-2.5-7b-instruct', true, false, 10, 30, 10, 60),
  ('DeepSeek (Pro)', 'openrouter', 'deepseek/deepseek-chat', true, true, 20, 60, 20, 60),
  ('Claude Sonnet (Premium)', 'anthropic', 'claude-3-5-sonnet-20241022', true, true, 300, 1500, 30, 60)
ON CONFLICT (provider, model) DO UPDATE SET
  enabled = EXCLUDED.enabled,
  premium = EXCLUDED.premium,
  input_cost = EXCLUDED.input_cost,
  output_cost = EXCLUDED.output_cost,
  priority = EXCLUDED.priority,
  rpm = EXCLUDED.rpm;

-- Update studio_plans with model assignments
-- Map membership tiers to studio plans
-- Basic (free tier) -> Qwen
-- Pro (vip tier) -> DeepSeek  
-- Premium (vvip tier) -> Claude Sonnet

-- First, we need to update the studio_plans to have backend_model assignments
-- The studio_plans table has codes like 'starter', 'professional', 'business', 'enterprise'
-- We'll map these to the membership tiers

UPDATE studio_plans SET backend_model = (SELECT id FROM studio_models WHERE provider = 'openrouter' AND model = 'qwen/qwen-2.5-7b-instruct')
WHERE code = 'starter';

UPDATE studio_plans SET backend_model = (SELECT id FROM studio_models WHERE provider = 'openrouter' AND model = 'deepseek/deepseek-chat')
WHERE code = 'professional';

UPDATE studio_plans SET backend_model = (SELECT id FROM studio_models WHERE provider = 'anthropic' AND model = 'claude-3-5-sonnet-20241022')
WHERE code IN ('business', 'enterprise');

-- Add a function to get the model for a user based on their membership tier
CREATE OR REPLACE FUNCTION get_user_model_id(p_user_id UUID)
RETURNS UUID AS $$
DECLARE
  v_tier TEXT;
  v_model_id UUID;
BEGIN
  -- Get user's membership tier
  SELECT tier INTO v_tier
  FROM memberships
  WHERE user_id = p_user_id;
  
  -- Default to free if no membership
  v_tier := COALESCE(v_tier, 'free');
  
  -- Map tier to model
  CASE v_tier
    WHEN 'free' THEN
      SELECT id INTO v_model_id FROM studio_models WHERE provider = 'openrouter' AND model = 'qwen/qwen-2.5-7b-instruct';
    WHEN 'vip' THEN
      SELECT id INTO v_model_id FROM studio_models WHERE provider = 'openrouter' AND model = 'deepseek/deepseek-chat';
    WHEN 'vvip' THEN
      SELECT id INTO v_model_id FROM studio_models WHERE provider = 'anthropic' AND model = 'claude-3-5-sonnet-20241022';
    ELSE
      SELECT id INTO v_model_id FROM studio_models WHERE provider = 'openrouter' AND model = 'qwen/qwen-2.5-7b-instruct';
  END CASE;
  
  RETURN v_model_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Add a function to check if a user can access a specific model
CREATE OR REPLACE FUNCTION can_user_access_model(p_user_id UUID, p_model_id UUID)
RETURNS BOOLEAN AS $$
DECLARE
  v_tier TEXT;
  v_model_provider TEXT;
  v_model_premium BOOLEAN;
BEGIN
  -- Get user's membership tier
  SELECT tier INTO v_tier
  FROM memberships
  WHERE user_id = p_user_id;
  
  v_tier := COALESCE(v_tier, 'free');
  
  -- Get model details
  SELECT provider, premium INTO v_model_provider, v_model_premium
  FROM studio_models
  WHERE id = p_model_id;
  
  -- Check access based on tier and model premium status
  -- Free tier can only access non-premium models (Qwen)
  -- VIP tier can access premium models (DeepSeek)
  -- VVIP tier can access all models (Claude Sonnet)
  
  IF v_tier = 'free' THEN
    RETURN NOT v_model_premium OR v_model_provider = 'openrouter';
  ELSIF v_tier = 'vip' THEN
    RETURN v_model_provider IN ('openrouter', 'anthropic') OR NOT v_model_premium;
  ELSIF v_tier = 'vvip' THEN
    RETURN true;
  ELSE
    RETURN NOT v_model_premium;
  END IF;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Add a view for model assignments by membership tier
CREATE OR REPLACE VIEW membership_model_assignments AS
SELECT 
  'free' as tier,
  (SELECT id FROM studio_models WHERE provider = 'openrouter' AND model = 'qwen/qwen-2.5-7b-instruct') as model_id,
  'Qwen' as model_family,
  'openrouter' as provider
UNION ALL
SELECT 
  'vip' as tier,
  (SELECT id FROM studio_models WHERE provider = 'openrouter' AND model = 'deepseek/deepseek-chat') as model_id,
  'DeepSeek' as model_family,
  'openrouter' as provider
UNION ALL
SELECT 
  'vvip' as tier,
  (SELECT id FROM studio_models WHERE provider = 'anthropic' AND model = 'claude-3-5-sonnet-20241022') as model_id,
  'Claude Sonnet' as model_family,
  'anthropic' as provider;
