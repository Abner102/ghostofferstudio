-- Support Tickets Tables
-- This migration adds tables for customer support ticket management

-- Support Tickets
CREATE TABLE IF NOT EXISTS support_tickets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ticket_number TEXT NOT NULL UNIQUE,
  category TEXT NOT NULL, -- 'general', 'billing', 'technical', 'feature_request', 'bug_report', 'account', 'integration', 'agent', 'subscription'
  priority TEXT NOT NULL DEFAULT 'normal', -- 'low', 'normal', 'high', 'urgent'
  status TEXT NOT NULL DEFAULT 'open', -- 'open', 'in_progress', 'waiting_customer', 'resolved', 'closed'
  subject TEXT NOT NULL,
  description TEXT NOT NULL,
  assigned_to UUID REFERENCES users(id) ON DELETE SET NULL, -- Support staff
  resolution TEXT,
  resolution_notes TEXT,
  customer_satisfaction INTEGER, -- 1-5 rating
  closed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS support_tickets_user_idx ON support_tickets(user_id);
CREATE INDEX IF NOT EXISTS support_tickets_number_idx ON support_tickets(ticket_number);
CREATE INDEX IF NOT EXISTS support_tickets_category_idx ON support_tickets(category);
CREATE INDEX IF NOT EXISTS support_tickets_status_idx ON support_tickets(status);
CREATE INDEX IF NOT EXISTS support_tickets_assigned_idx ON support_tickets(assigned_to);
CREATE INDEX IF NOT EXISTS support_tickets_created_idx ON support_tickets(created_at DESC);

-- Support Ticket Messages
CREATE TABLE IF NOT EXISTS support_ticket_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id UUID NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  sender_id UUID REFERENCES users(id) ON DELETE SET NULL, -- NULL for system messages
  sender_type TEXT NOT NULL, -- 'customer', 'staff', 'system'
  message TEXT NOT NULL,
  is_internal BOOLEAN DEFAULT false, -- Internal notes visible only to staff
  attachments JSONB DEFAULT '[]'::jsonb, -- Array of attachment URLs
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS support_ticket_messages_ticket_idx ON support_ticket_messages(ticket_id);
CREATE INDEX IF NOT EXISTS support_ticket_messages_created_idx ON support_ticket_messages(created_at ASC);

-- Support Staff Assignments
CREATE TABLE IF NOT EXISTS support_staff_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category TEXT NOT NULL, -- The category this staff member handles
  is_primary BOOLEAN DEFAULT false,
  active BOOLEAN DEFAULT true,
  assigned_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS support_staff_assignments_staff_idx ON support_staff_assignments(staff_id);
CREATE INDEX IF NOT EXISTS support_staff_assignments_category_idx ON support_staff_assignments(category);
CREATE UNIQUE INDEX IF NOT EXISTS support_staff_assignments_unique ON support_staff_assignments(staff_id, category);

-- RLS Policies
ALTER TABLE support_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE support_ticket_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE support_staff_assignments ENABLE ROW LEVEL SECURITY;

-- Support Tickets: Users can see their own tickets, staff can see assigned tickets, Super Admin can see all
CREATE POLICY support_tickets_user_isolation ON support_tickets
  FOR SELECT USING (user_id = current_user_id());

CREATE POLICY support_tickets_staff_access ON support_tickets
  FOR SELECT USING (assigned_to = current_user_id());

CREATE POLICY support_tickets_admin_access ON support_tickets
  FOR ALL USING (EXISTS (
    SELECT 1 FROM users WHERE id = current_user_id() AND role = 'super_admin'
  ));

-- Support Ticket Messages: Users can see messages for their own tickets, staff can see messages for assigned tickets
CREATE POLICY support_ticket_messages_user_isolation ON support_ticket_messages
  FOR SELECT USING (ticket_id IN (
    SELECT id FROM support_tickets WHERE user_id = current_user_id()
  ));

CREATE POLICY support_ticket_messages_staff_access ON support_ticket_messages
  FOR SELECT USING (ticket_id IN (
    SELECT id FROM support_tickets WHERE assigned_to = current_user_id()
  ));

CREATE POLICY support_ticket_messages_admin_access ON support_ticket_messages
  FOR ALL USING (EXISTS (
    SELECT 1 FROM users WHERE id = current_user_id() AND role = 'super_admin'
  ));

-- Support Staff Assignments: Staff can see their own assignments, Super Admin can see all
CREATE POLICY support_staff_assignments_staff_isolation ON support_staff_assignments
  FOR SELECT USING (staff_id = current_user_id());

CREATE POLICY support_staff_assignments_admin_access ON support_staff_assignments
  FOR ALL USING (EXISTS (
    SELECT 1 FROM users WHERE id = current_user_id() AND role = 'super_admin'
  ));

-- Functions

-- Function to generate unique ticket number
CREATE OR REPLACE FUNCTION generate_ticket_number()
RETURNS TEXT AS $$
DECLARE
  ticket_num TEXT;
  ticket_exists BOOLEAN;
  sequence_num INTEGER;
BEGIN
  -- Get next sequence number
  SELECT COALESCE(MAX(CAST(substring(ticket_number FROM 7) AS INTEGER)), 0) + 1 INTO sequence_num
  FROM support_tickets;
  
  ticket_num := 'GOS-' || LPAD(sequence_num::TEXT, 6, '0');
  
  RETURN ticket_num;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function to create support ticket
CREATE OR REPLACE FUNCTION create_support_ticket(
  p_user_id UUID,
  p_category TEXT,
  p_priority TEXT,
  p_subject TEXT,
  p_description TEXT
)
RETURNS UUID AS $$
DECLARE
  ticket_id UUID;
  ticket_number TEXT;
  assigned_staff UUID;
BEGIN
  -- Generate ticket number
  ticket_number := generate_ticket_number();
  
  -- Auto-assign staff based on category
  SELECT staff_id INTO assigned_staff
  FROM support_staff_assignments
  WHERE category = p_category AND active = true
  ORDER BY is_primary DESC, assigned_at ASC
  LIMIT 1;
  
  -- Create ticket
  INSERT INTO support_tickets (user_id, ticket_number, category, priority, subject, description, assigned_to)
  VALUES (p_user_id, ticket_number, p_category, p_priority, p_subject, p_description, assigned_staff)
  RETURNING id INTO ticket_id;
  
  RETURN ticket_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function to add ticket message
CREATE OR REPLACE FUNCTION add_ticket_message(
  p_ticket_id UUID,
  p_sender_id UUID,
  p_sender_type TEXT,
  p_message TEXT,
  p_is_internal BOOLEAN DEFAULT false,
  p_attachments JSONB DEFAULT '[]'::jsonb
)
RETURNS UUID AS $$
DECLARE
  message_id UUID;
BEGIN
  INSERT INTO support_ticket_messages (ticket_id, sender_id, sender_type, message, is_internal, attachments)
  VALUES (p_ticket_id, p_sender_id, p_sender_type, p_message, p_is_internal, p_attachments)
  RETURNING id INTO message_id;
  
  -- Update ticket updated_at
  UPDATE support_tickets
  SET updated_at = NOW()
  WHERE id = p_ticket_id;
  
  RETURN message_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function to assign ticket to staff
CREATE OR REPLACE FUNCTION assign_ticket_to_staff(p_ticket_id UUID, p_staff_id UUID)
RETURNS VOID AS $$
BEGIN
  UPDATE support_tickets
  SET assigned_to = p_staff_id,
      updated_at = NOW()
  WHERE id = p_ticket_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function to update ticket status
CREATE OR REPLACE FUNCTION update_ticket_status(
  p_ticket_id UUID,
  p_status TEXT,
  p_resolution TEXT DEFAULT NULL,
  p_resolution_notes TEXT DEFAULT NULL
)
RETURNS VOID AS $$
BEGIN
  UPDATE support_tickets
  SET status = p_status,
      resolution = COALESCE(p_resolution, resolution),
      resolution_notes = COALESCE(p_resolution_notes, resolution_notes),
      updated_at = NOW(),
      closed_at = CASE WHEN p_status = 'closed' THEN NOW() ELSE closed_at END
  WHERE id = p_ticket_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function to set customer satisfaction
CREATE OR REPLACE FUNCTION set_ticket_satisfaction(p_ticket_id UUID, p_satisfaction INTEGER)
RETURNS VOID AS $$
BEGIN
  IF p_satisfaction < 1 OR p_satisfaction > 5 THEN
    RAISE EXCEPTION 'Satisfaction rating must be between 1 and 5';
  END IF;
  
  UPDATE support_tickets
  SET customer_satisfaction = p_satisfaction,
      updated_at = NOW()
  WHERE id = p_ticket_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function to add staff member to category
CREATE OR REPLACE FUNCTION add_support_staff(
  p_staff_id UUID,
  p_category TEXT,
  p_is_primary BOOLEAN DEFAULT false
)
RETURNS UUID AS $$
DECLARE
  assignment_id UUID;
BEGIN
  INSERT INTO support_staff_assignments (staff_id, category, is_primary)
  VALUES (p_staff_id, p_category, p_is_primary)
  ON CONFLICT (staff_id, category) DO UPDATE SET
    is_primary = p_is_primary,
    active = true
  RETURNING id INTO assignment_id;
  
  RETURN assignment_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function to remove staff member from category
CREATE OR REPLACE FUNCTION remove_support_staff(p_staff_id UUID, p_category TEXT)
RETURNS VOID AS $$
BEGIN
  UPDATE support_staff_assignments
  SET active = false
  WHERE staff_id = p_staff_id AND category = p_category;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Triggers to update updated_at
CREATE TRIGGER support_tickets_updated_at BEFORE UPDATE ON support_tickets
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
