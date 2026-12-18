-- Notification Templates and History Tables
-- This migration adds tables for email notification templates and delivery history

-- Notification Templates
CREATE TABLE IF NOT EXISTS notification_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL, -- 'payment_success', 'subscription_activation', 'subscription_renewal', 'renewal_reminder_7d', 'renewal_reminder_3d', 'renewal_reminder_24h', 'payment_failed', 'payment_retry', 'subscription_cancellation', 'subscription_expiration', 'plan_upgrade', 'plan_downgrade', 'agent_purchase', 'credit_topup'
  subject TEXT NOT NULL,
  body_html TEXT NOT NULL,
  body_text TEXT NOT NULL,
  variables TEXT[], -- List of variables to replace (e.g., ['customer_name', 'amount', 'subscription_plan'])
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS notification_templates_type_idx ON notification_templates(type);

-- Notification History
CREATE TABLE IF NOT EXISTS notification_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  template_id UUID REFERENCES notification_templates(id) ON DELETE SET NULL,
  type TEXT NOT NULL,
  subject TEXT NOT NULL,
  body_html TEXT,
  body_text TEXT,
  recipient_email TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', -- 'pending', 'sent', 'delivered', 'bounced', 'failed'
  provider TEXT DEFAULT 'resend', -- 'resend', 'onesignal'
  provider_message_id TEXT, -- External message ID from provider
  error_message TEXT,
  sent_at TIMESTAMPTZ,
  delivered_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS notification_history_user_idx ON notification_history(user_id);
CREATE INDEX IF NOT EXISTS notification_history_status_idx ON notification_history(status);
CREATE INDEX IF NOT EXISTS notification_history_type_idx ON notification_history(type);
CREATE INDEX IF NOT EXISTS notification_history_created_idx ON notification_history(created_at DESC);

-- Dashboard Notifications (in-app notifications for customers)
CREATE TABLE IF NOT EXISTS dashboard_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL, -- 'payment_success', 'subscription_activated', 'subscription_renewed', 'renewal_due', 'payment_failed', 'payment_pending', 'subscription_cancelled', 'subscription_expired', 'payment_method_expiry', 'failed_auto_renewal', 'plan_upgrade', 'plan_downgrade', 'agent_purchase', 'credit_topup', 'task_completion', 'execution_failed', 'low_credits'
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  action_url TEXT,
  action_label TEXT,
  related_type TEXT, -- 'payment', 'subscription', 'agent', 'credit'
  related_id UUID,
  is_read BOOLEAN DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS dashboard_notifications_user_idx ON dashboard_notifications(user_id);
CREATE INDEX IF NOT EXISTS dashboard_notifications_read_idx ON dashboard_notifications(user_id, is_read);
CREATE INDEX IF NOT EXISTS dashboard_notifications_created_idx ON dashboard_notifications(user_id, created_at DESC);

-- RLS Policies
ALTER TABLE notification_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE notification_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE dashboard_notifications ENABLE ROW LEVEL SECURITY;

-- Notification Templates: Super Admin can manage
CREATE POLICY notification_templates_admin_access ON notification_templates
  FOR ALL USING (EXISTS (
    SELECT 1 FROM users WHERE id = current_user_id() AND role = 'super_admin'
  ));

-- Notification History: Users can see their own history, Super Admin can see all
CREATE POLICY notification_history_user_isolation ON notification_history
  FOR SELECT USING (user_id = current_user_id());

CREATE POLICY notification_history_admin_access ON notification_history
  FOR ALL USING (EXISTS (
    SELECT 1 FROM users WHERE id = current_user_id() AND role = 'super_admin'
  ));

-- Dashboard Notifications: Users can only see their own
CREATE POLICY dashboard_notifications_user_isolation ON dashboard_notifications
  FOR ALL USING (user_id = current_user_id());

-- Functions

-- Function to send notification from template
CREATE OR REPLACE FUNCTION send_notification_from_template(
  p_user_id UUID,
  p_template_name TEXT,
  p_variables JSONB DEFAULT '{}'::jsonb
)
RETURNS UUID AS $$
DECLARE
  template_record RECORD;
  history_id UUID;
  user_email TEXT;
  subject TEXT;
  body_html TEXT;
  body_text TEXT;
BEGIN
  -- Get template
  SELECT * INTO template_record
  FROM notification_templates
  WHERE name = p_template_name AND is_active = true;
  
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Notification template not found: %', p_template_name;
  END IF;
  
  -- Get user email
  SELECT email INTO user_email
  FROM users
  WHERE id = p_user_id;
  
  IF NOT FOUND THEN
    RAISE EXCEPTION 'User not found: %', p_user_id;
  END IF;
  
  -- Replace variables in subject and body
  subject := template_record.subject;
  body_html := template_record.body_html;
  body_text := template_record.body_text;
  
  -- Simple variable replacement (can be enhanced with a proper template engine)
  -- This is a basic implementation - in production, use a proper template library
  -- For now, we'll just pass the variables to the email service
  
  -- Create notification history record
  INSERT INTO notification_history (user_id, template_id, type, subject, body_html, body_text, recipient_email, status)
  VALUES (p_user_id, template_record.id, template_record.type, subject, body_html, body_text, user_email, 'pending')
  RETURNING id INTO history_id;
  
  RETURN history_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function to create dashboard notification
CREATE OR REPLACE FUNCTION create_dashboard_notification(
  p_user_id UUID,
  p_type TEXT,
  p_title TEXT,
  p_message TEXT,
  p_action_url TEXT DEFAULT NULL,
  p_action_label TEXT DEFAULT NULL,
  p_related_type TEXT DEFAULT NULL,
  p_related_id UUID DEFAULT NULL
)
RETURNS UUID AS $$
DECLARE
  notification_id UUID;
BEGIN
  INSERT INTO dashboard_notifications (user_id, type, title, message, action_url, action_label, related_type, related_id)
  VALUES (p_user_id, p_type, p_title, p_message, p_action_url, p_action_label, p_related_type, p_related_id)
  RETURNING id INTO notification_id;
  
  RETURN notification_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function to mark notification as read
CREATE OR REPLACE FUNCTION mark_notification_read(p_notification_id UUID, p_user_id UUID)
RETURNS VOID AS $$
BEGIN
  UPDATE dashboard_notifications
  SET is_read = true
  WHERE id = p_notification_id AND user_id = p_user_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function to mark all notifications as read for a user
CREATE OR REPLACE FUNCTION mark_all_notifications_read(p_user_id UUID)
RETURNS INTEGER AS $$
DECLARE
  updated_count INTEGER;
BEGIN
  UPDATE dashboard_notifications
  SET is_read = true
  WHERE user_id = p_user_id AND is_read = false
  RETURNING COUNT(*) INTO updated_count;
  
  RETURN updated_count;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function to get unread notification count
CREATE OR REPLACE FUNCTION get_unread_notification_count(p_user_id UUID)
RETURNS INTEGER AS $$
DECLARE
  count INTEGER;
BEGIN
  SELECT COUNT(*) INTO count
  FROM dashboard_notifications
  WHERE user_id = p_user_id AND is_read = false;
  
  RETURN count;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Trigger to update updated_at
CREATE TRIGGER notification_templates_updated_at BEFORE UPDATE ON notification_templates
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- Insert default notification templates
INSERT INTO notification_templates (name, type, subject, body_html, body_text, variables) VALUES
('payment_success', 'payment_success', 'Payment Successful – Your Ghost Offers Studio Subscription Is Active', 
'<h1>Payment Successful</h1><p>Dear {{customer_name}},</p><p>Your payment of {{amount}} {{currency}} was successful.</p><p>Subscription: {{subscription_plan}}</p><p>Transaction Reference: {{reference}}</p><p>Payment Date: {{payment_date}}</p><p>Next Renewal Date: {{next_renewal_date}}</p><p><a href="{{dashboard_url}}">View Your Dashboard</a></p>',
'Payment Successful

Dear {{customer_name}},

Your payment of {{amount}} {{currency}} was successful.

Subscription: {{subscription_plan}}
Transaction Reference: {{reference}}
Payment Date: {{payment_date}}
Next Renewal Date: {{next_renewal_date}}

View Your Dashboard: {{dashboard_url}}',
ARRAY['customer_name', 'amount', 'currency', 'subscription_plan', 'reference', 'payment_date', 'next_renewal_date', 'dashboard_url']),

('subscription_renewal_7d', 'renewal_reminder_7d', 'Your Ghost Offers Studio Subscription Renews in 7 Days',
'<h1>Subscription Renewal Reminder</h1><p>Dear {{customer_name}},</p><p>Your {{subscription_plan}} subscription will renew in 7 days.</p><p>Amount Due: {{amount}} {{currency}}</p><p>Renewal Date: {{renewal_date}}</p><p><a href="{{renew_url}}">Renew Now</a></p><p><a href="{{manage_url}}">Manage Subscription</a></p>',
'Subscription Renewal Reminder

Dear {{customer_name}},

Your {{subscription_plan}} subscription will renew in 7 days.

Amount Due: {{amount}} {{currency}}
Renewal Date: {{renewal_date}}

Renew Now: {{renew_url}}
Manage Subscription: {{manage_url}}',
ARRAY['customer_name', 'subscription_plan', 'amount', 'currency', 'renewal_date', 'renew_url', 'manage_url']),

('subscription_renewal_3d', 'renewal_reminder_3d', 'Your Ghost Offers Studio Subscription Renews in 3 Days',
'<h1>Subscription Renewal Reminder</h1><p>Dear {{customer_name}},</p><p>Your {{subscription_plan}} subscription will renew in 3 days.</p><p>Amount Due: {{amount}} {{currency}}</p><p>Renewal Date: {{renewal_date}}</p><p><a href="{{renew_url}}">Renew Now</a></p><p><a href="{{manage_url}}">Manage Subscription</a></p>',
'Subscription Renewal Reminder

Dear {{customer_name}},

Your {{subscription_plan}} subscription will renew in 3 days.

Amount Due: {{amount}} {{currency}}
Renewal Date: {{renewal_date}}

Renew Now: {{renew_url}}
Manage Subscription: {{manage_url}}',
ARRAY['customer_name', 'subscription_plan', 'amount', 'currency', 'renewal_date', 'renew_url', 'manage_url']),

('subscription_renewal_24h', 'renewal_reminder_24h', 'Your Ghost Offers Studio Subscription Renews Tomorrow',
'<h1>Subscription Renewal Reminder</h1><p>Dear {{customer_name}},</p><p>Your {{subscription_plan}} subscription will renew tomorrow.</p><p>Amount Due: {{amount}} {{currency}}</p><p>Renewal Date: {{renewal_date}}</p><p><a href="{{renew_url}}">Renew Now</a></p><p><a href="{{manage_url}}">Manage Subscription</a></p>',
'Subscription Renewal Reminder

Dear {{customer_name}},

Your {{subscription_plan}} subscription will renew tomorrow.

Amount Due: {{amount}} {{currency}}
Renewal Date: {{renewal_date}}

Renew Now: {{renew_url}}
Manage Subscription: {{manage_url}}',
ARRAY['customer_name', 'subscription_plan', 'amount', 'currency', 'renewal_date', 'renew_url', 'manage_url']),

('payment_failed', 'payment_failed', 'Payment Failed – Please Update Your Payment Method',
'<h1>Payment Failed</h1><p>Dear {{customer_name}},</p><p>Your subscription payment could not be completed.</p><p>Amount: {{amount}} {{currency}}</p><p>Reason: {{reason}}</p><p><a href="{{update_payment_url}}">Update Payment Method</a></p>',
'Payment Failed

Dear {{customer_name}},

Your subscription payment could not be completed.

Amount: {{amount}} {{currency}}
Reason: {{reason}}

Update Payment Method: {{update_payment_url}}',
ARRAY['customer_name', 'amount', 'currency', 'reason', 'update_payment_url']),

('subscription_expiration', 'subscription_expiration', 'Your Ghost Offers Studio Subscription Has Expired',
'<h1>Subscription Expired</h1><p>Dear {{customer_name}},</p><p>Your {{subscription_plan}} subscription has expired.</p><p>Expired on: {{expiration_date}}</p><p><a href="{{renew_url}}">Renew Now to Restore Access</a></p>',
'Subscription Expired

Dear {{customer_name}},

Your {{subscription_plan}} subscription has expired.

Expired on: {{expiration_date}}

Renew Now to Restore Access: {{renew_url}}',
ARRAY['customer_name', 'subscription_plan', 'expiration_date', 'renew_url'])

ON CONFLICT (name) DO NOTHING;
