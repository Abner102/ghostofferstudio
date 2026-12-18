-- Subscription Renewal Tracking Tables
-- This migration adds tables for automatic subscription renewals, payment methods, and renewal reminders

-- Payment Methods (tokenized references from payment gateway)
CREATE TABLE IF NOT EXISTS payment_methods (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL, -- 'paystack'
  provider_method_id TEXT NOT NULL, -- Tokenized reference from provider
  provider_customer_id TEXT, -- Customer ID from provider
  last_four TEXT, -- Last 4 digits of card for display
  brand TEXT, -- Card brand (visa, mastercard, etc.)
  expiry_month INTEGER,
  expiry_year INTEGER,
  is_default BOOLEAN DEFAULT false,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Unique constraint: one payment method per provider_method_id
CREATE UNIQUE INDEX IF NOT EXISTS payment_methods_provider_method_idx ON payment_methods(provider_method_id);
CREATE INDEX IF NOT EXISTS payment_methods_user_idx ON payment_methods(user_id);

-- Subscription Renewals
CREATE TABLE IF NOT EXISTS subscription_renewals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subscription_type TEXT NOT NULL, -- 'membership', 'agent_subscription', 'studio_pass'
  subscription_id UUID, -- Reference to the subscription being renewed
  payment_method_id UUID REFERENCES payment_methods(id) ON DELETE SET NULL,
  scheduled_at TIMESTAMPTZ NOT NULL, -- When the renewal is scheduled
  processed_at TIMESTAMPTZ, -- When the renewal was processed
  status TEXT NOT NULL DEFAULT 'pending', -- 'pending', 'processing', 'succeeded', 'failed', 'cancelled'
  amount_kobo BIGINT, -- Amount charged
  currency TEXT DEFAULT 'NGN',
  payment_reference TEXT, -- Payment gateway reference
  payment_status TEXT, -- 'pending', 'success', 'failed'
  failure_reason TEXT,
  retry_count INTEGER DEFAULT 0,
  max_retries INTEGER DEFAULT 3,
  next_retry_at TIMESTAMPTZ,
  grace_period_until TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS subscription_renewals_user_idx ON subscription_renewals(user_id);
CREATE INDEX IF NOT EXISTS subscription_renewals_status_idx ON subscription_renewals(status);
CREATE INDEX IF NOT EXISTS subscription_renewals_scheduled_idx ON subscription_renewals(scheduled_at) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS subscription_renewals_retry_idx ON subscription_renewals(next_retry_at) WHERE status = 'failed';

-- Renewal Reminders
CREATE TABLE IF NOT EXISTS renewal_reminders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subscription_type TEXT NOT NULL,
  subscription_id UUID,
  reminder_type TEXT NOT NULL, -- '7_days', '3_days', '24_hours', 'renewal_day'
  scheduled_at TIMESTAMPTZ NOT NULL,
  sent_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'pending', -- 'pending', 'sent', 'skipped', 'failed'
  email_template TEXT,
  error_message TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS renewal_reminders_user_idx ON renewal_reminders(user_id);
CREATE INDEX IF NOT EXISTS renewal_reminders_status_idx ON renewal_reminders(status);
CREATE INDEX IF NOT EXISTS renewal_reminders_scheduled_idx ON renewal_reminders(scheduled_at) WHERE status = 'pending';

-- Subscription Status History
CREATE TABLE IF NOT EXISTS subscription_status_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subscription_type TEXT NOT NULL,
  subscription_id UUID,
  previous_status TEXT,
  new_status TEXT NOT NULL,
  reason TEXT,
  changed_by TEXT, -- 'system', 'admin', 'user'
  changed_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS subscription_status_history_user_idx ON subscription_status_history(user_id);
CREATE INDEX IF NOT EXISTS subscription_status_history_subscription_idx ON subscription_status_history(subscription_id);
CREATE INDEX IF NOT EXISTS subscription_status_history_at_idx ON subscription_status_history(changed_at DESC);

-- RLS Policies
ALTER TABLE payment_methods ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscription_renewals ENABLE ROW LEVEL SECURITY;
ALTER TABLE renewal_reminders ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscription_status_history ENABLE ROW LEVEL SECURITY;

-- Payment Methods: Users can only see their own payment methods
CREATE POLICY payment_methods_user_isolation ON payment_methods
  FOR ALL USING (user_id = current_user_id());

-- Subscription Renewals: Users can only see their own renewals
CREATE POLICY subscription_renewals_user_isolation ON subscription_renewals
  FOR ALL USING (user_id = current_user_id());

-- Renewal Reminders: Users can only see their own reminders
CREATE POLICY renewal_reminders_user_isolation ON renewal_reminders
  FOR ALL USING (user_id = current_user_id());

-- Subscription Status History: Users can only see their own history
CREATE POLICY subscription_status_history_user_isolation ON subscription_status_history
  FOR ALL USING (user_id = current_user_id());

-- Super Admin can access all records
CREATE POLICY payment_methods_admin_access ON payment_methods
  FOR ALL USING (EXISTS (
    SELECT 1 FROM users WHERE id = current_user_id() AND role = 'super_admin'
  ));

CREATE POLICY subscription_renewals_admin_access ON subscription_renewals
  FOR ALL USING (EXISTS (
    SELECT 1 FROM users WHERE id = current_user_id() AND role = 'super_admin'
  ));

CREATE POLICY renewal_reminders_admin_access ON renewal_reminders
  FOR ALL USING (EXISTS (
    SELECT 1 FROM users WHERE id = current_user_id() AND role = 'super_admin'
  ));

CREATE POLICY subscription_status_history_admin_access ON subscription_status_history
  FOR ALL USING (EXISTS (
    SELECT 1 FROM users WHERE id = current_user_id() AND role = 'super_admin'
  ));

-- Functions

-- Function to create default payment method
CREATE OR REPLACE FUNCTION set_default_payment_method(user_id UUID, method_id UUID)
RETURNS VOID AS $$
BEGIN
  UPDATE payment_methods
  SET is_default = false
  WHERE user_id = $1;
  
  UPDATE payment_methods
  SET is_default = true
  WHERE id = $2 AND user_id = $1;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function to schedule renewal reminder
CREATE OR REPLACE FUNCTION schedule_renewal_reminder(
  p_user_id UUID,
  p_subscription_type TEXT,
  p_subscription_id UUID,
  p_reminder_type TEXT,
  p_scheduled_at TIMESTAMPTZ
)
RETURNS UUID AS $$
DECLARE
  reminder_id UUID;
BEGIN
  INSERT INTO renewal_reminders (user_id, subscription_type, subscription_id, reminder_type, scheduled_at)
  VALUES (p_user_id, p_subscription_type, p_subscription_id, p_reminder_type, p_scheduled_at)
  RETURNING id INTO reminder_id;
  
  RETURN reminder_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function to create subscription renewal
CREATE OR REPLACE FUNCTION create_subscription_renewal(
  p_user_id UUID,
  p_subscription_type TEXT,
  p_subscription_id UUID,
  p_scheduled_at TIMESTAMPTZ,
  p_amount_kobo BIGINT,
  p_currency TEXT DEFAULT 'NGN'
)
RETURNS UUID AS $$
DECLARE
  renewal_id UUID;
BEGIN
  INSERT INTO subscription_renewals (user_id, subscription_type, subscription_id, scheduled_at, amount_kobo, currency)
  VALUES (p_user_id, p_subscription_type, p_subscription_id, p_scheduled_at, p_amount_kobo, p_currency)
  RETURNING id INTO renewal_id;
  
  RETURN renewal_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function to log subscription status change
CREATE OR REPLACE FUNCTION log_subscription_status_change(
  p_user_id UUID,
  p_subscription_type TEXT,
  p_subscription_id UUID,
  p_previous_status TEXT,
  p_new_status TEXT,
  p_reason TEXT DEFAULT NULL,
  p_changed_by TEXT DEFAULT 'system'
)
RETURNS UUID AS $$
DECLARE
  history_id UUID;
BEGIN
  INSERT INTO subscription_status_history (user_id, subscription_type, subscription_id, previous_status, new_status, reason, changed_by)
  VALUES (p_user_id, p_subscription_type, p_subscription_id, p_previous_status, p_new_status, p_reason, p_changed_by)
  RETURNING id INTO history_id;
  
  RETURN history_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Trigger to update updated_at
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER payment_methods_updated_at BEFORE UPDATE ON payment_methods
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER subscription_renewals_updated_at BEFORE UPDATE ON subscription_renewals
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
