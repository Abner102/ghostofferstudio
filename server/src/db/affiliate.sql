-- Affiliate Programme Tables
-- This migration adds tables for affiliate tracking, referrals, commissions, and withdrawals

-- Affiliates
CREATE TABLE IF NOT EXISTS affiliates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending', -- 'pending', 'approved', 'rejected', 'suspended'
  referral_code TEXT NOT NULL UNIQUE,
  commission_rate NUMERIC(5, 2) DEFAULT 10.00, -- Percentage (e.g., 10.00 for 10%)
  minimum_payout_amount BIGINT DEFAULT 5000000, -- Minimum payout in kobo (5000 NGN)
  payout_method TEXT, -- 'bank_transfer'
  bank_account_name TEXT,
  bank_account_number TEXT,
  bank_name TEXT,
  bank_sort_code TEXT,
  total_clicks INTEGER DEFAULT 0,
  total_registrations INTEGER DEFAULT 0,
  total_conversions INTEGER DEFAULT 0,
  total_commission_earned BIGINT DEFAULT 0, -- In kobo
  total_commission_paid BIGINT DEFAULT 0, -- In kobo
  total_commission_pending BIGINT DEFAULT 0, -- In kobo
  approved_at TIMESTAMPTZ,
  rejected_at TIMESTAMPTZ,
  suspended_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS affiliates_user_idx ON affiliates(user_id);
CREATE INDEX IF NOT EXISTS affiliates_code_idx ON affiliates(referral_code);
CREATE INDEX IF NOT EXISTS affiliates_status_idx ON affiliates(status);

-- Affiliate Referrals
CREATE TABLE IF NOT EXISTS affiliate_referrals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  affiliate_id UUID NOT NULL REFERENCES affiliates(id) ON DELETE CASCADE,
  referred_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  referral_code TEXT NOT NULL,
  click_timestamp TIMESTAMPTZ DEFAULT NOW(),
  registration_timestamp TIMESTAMPTZ,
  conversion_timestamp TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'clicked', -- 'clicked', 'registered', 'converted', 'bounced'
  ip_address TEXT,
  user_agent TEXT,
  utm_source TEXT,
  utm_medium TEXT,
  utm_campaign TEXT,
  utm_content TEXT,
  utm_term TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS affiliate_referrals_affiliate_idx ON affiliate_referrals(affiliate_id);
CREATE INDEX IF NOT EXISTS affiliate_referrals_user_idx ON affiliate_referrals(referred_user_id);
CREATE INDEX IF NOT EXISTS affiliate_referrals_code_idx ON affiliate_referrals(referral_code);
CREATE INDEX IF NOT EXISTS affiliate_referrals_status_idx ON affiliate_referrals(status);

-- Affiliate Commissions
CREATE TABLE IF NOT EXISTS affiliate_commissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  affiliate_id UUID NOT NULL REFERENCES affiliates(id) ON DELETE CASCADE,
  referral_id UUID REFERENCES affiliate_referrals(id) ON DELETE SET NULL,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL, -- The customer who made the purchase
  payment_id UUID REFERENCES payments(id) ON DELETE SET NULL,
  eligible_product_type TEXT NOT NULL, -- 'membership', 'agent_subscription', 'studio_pass'
  eligible_product_id UUID,
  purchase_amount BIGINT NOT NULL, -- In kobo
  commission_rate NUMERIC(5, 2) NOT NULL,
  commission_amount BIGINT NOT NULL, -- In kobo
  status TEXT NOT NULL DEFAULT 'pending', -- 'pending', 'approved', 'rejected', 'paid'
  approved_by UUID REFERENCES users(id) ON DELETE SET NULL,
  approved_at TIMESTAMPTZ,
  rejected_by UUID REFERENCES users(id) ON DELETE SET NULL,
  rejected_at TIMESTAMPTZ,
  rejection_reason TEXT,
  paid_at TIMESTAMPTZ,
  withdrawal_id UUID, -- Reference to withdrawal
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS affiliate_commissions_affiliate_idx ON affiliate_commissions(affiliate_id);
CREATE INDEX IF NOT EXISTS affiliate_commissions_user_idx ON affiliate_commissions(user_id);
CREATE INDEX IF NOT EXISTS affiliate_commissions_payment_idx ON affiliate_commissions(payment_id);
CREATE INDEX IF NOT EXISTS affiliate_commissions_status_idx ON affiliate_commissions(status);
CREATE INDEX IF NOT EXISTS affiliate_commissions_created_idx ON affiliate_commissions(created_at DESC);

-- Affiliate Withdrawals
CREATE TABLE IF NOT EXISTS affiliate_withdrawals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  affiliate_id UUID NOT NULL REFERENCES affiliates(id) ON DELETE CASCADE,
  amount BIGINT NOT NULL, -- In kobo
  status TEXT NOT NULL DEFAULT 'pending', -- 'pending', 'processing', 'completed', 'rejected', 'failed'
  bank_account_name TEXT,
  bank_account_number TEXT,
  bank_name TEXT,
  bank_sort_code TEXT,
  requested_at TIMESTAMPTZ DEFAULT NOW(),
  processed_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  rejected_at TIMESTAMPTZ,
  rejected_by UUID REFERENCES users(id) ON DELETE SET NULL,
  rejection_reason TEXT,
  transaction_reference TEXT, -- Bank transfer reference
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS affiliate_withdrawals_affiliate_idx ON affiliate_withdrawals(affiliate_id);
CREATE INDEX IF NOT EXISTS affiliate_withdrawals_status_idx ON affiliate_withdrawals(status);
CREATE INDEX IF NOT EXISTS affiliate_withdrawals_created_idx ON affiliate_withdrawals(created_at DESC);

-- RLS Policies
ALTER TABLE affiliates ENABLE ROW LEVEL SECURITY;
ALTER TABLE affiliate_referrals ENABLE ROW LEVEL SECURITY;
ALTER TABLE affiliate_commissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE affiliate_withdrawals ENABLE ROW LEVEL SECURITY;

-- Affiliates: Users can see their own affiliate record
CREATE POLICY affiliates_user_isolation ON affiliates
  FOR SELECT USING (user_id = current_user_id());

-- Affiliate Referrals: Users can see their own referrals
CREATE POLICY affiliate_referrals_user_isolation ON affiliate_referrals
  FOR SELECT USING (affiliate_id IN (SELECT id FROM affiliates WHERE user_id = current_user_id()));

-- Affiliate Commissions: Users can see their own commissions
CREATE POLICY affiliate_commissions_user_isolation ON affiliate_commissions
  FOR SELECT USING (affiliate_id IN (SELECT id FROM affiliates WHERE user_id = current_user_id()));

-- Affiliate Withdrawals: Users can see their own withdrawals
CREATE POLICY affiliate_withdrawals_user_isolation ON affiliate_withdrawals
  FOR SELECT USING (affiliate_id IN (SELECT id FROM affiliates WHERE user_id = current_user_id()));

-- Super Admin can access all records
CREATE POLICY affiliates_admin_access ON affiliates
  FOR ALL USING (EXISTS (
    SELECT 1 FROM users WHERE id = current_user_id() AND role = 'super_admin'
  ));

CREATE POLICY affiliate_referrals_admin_access ON affiliate_referrals
  FOR ALL USING (EXISTS (
    SELECT 1 FROM users WHERE id = current_user_id() AND role = 'super_admin'
  ));

CREATE POLICY affiliate_commissions_admin_access ON affiliate_commissions
  FOR ALL USING (EXISTS (
    SELECT 1 FROM users WHERE id = current_user_id() AND role = 'super_admin'
  ));

CREATE POLICY affiliate_withdrawals_admin_access ON affiliate_withdrawals
  FOR ALL USING (EXISTS (
    SELECT 1 FROM users WHERE id = current_user_id() AND role = 'super_admin'
  ));

-- Functions

-- Function to generate unique referral code
CREATE OR REPLACE FUNCTION generate_referral_code()
RETURNS TEXT AS $$
DECLARE
  code TEXT;
  code_exists BOOLEAN;
BEGIN
  LOOP
    code := upper(substring(encode(gen_random_bytes(4), 'base64'), 1, 8));
    SELECT EXISTS(SELECT 1 FROM affiliates WHERE referral_code = code) INTO code_exists;
    EXIT WHEN NOT code_exists;
  END LOOP;
  RETURN code;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function to create affiliate application
CREATE OR REPLACE FUNCTION create_affiliate_application(p_user_id UUID)
RETURNS UUID AS $$
DECLARE
  affiliate_id UUID;
  referral_code TEXT;
BEGIN
  referral_code := generate_referral_code();
  
  INSERT INTO affiliates (user_id, referral_code)
  VALUES (p_user_id, referral_code)
  RETURNING id INTO affiliate_id;
  
  RETURN affiliate_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function to track referral click
CREATE OR REPLACE FUNCTION track_referral_click(
  p_referral_code TEXT,
  p_ip_address TEXT DEFAULT NULL,
  p_user_agent TEXT DEFAULT NULL,
  p_utm_source TEXT DEFAULT NULL,
  p_utm_medium TEXT DEFAULT NULL,
  p_utm_campaign TEXT DEFAULT NULL,
  p_utm_content TEXT DEFAULT NULL,
  p_utm_term TEXT DEFAULT NULL
)
RETURNS UUID AS $$
DECLARE
  affiliate_id UUID;
  referral_id UUID;
BEGIN
  -- Get affiliate from referral code
  SELECT id INTO affiliate_id
  FROM affiliates
  WHERE referral_code = p_referral_code AND status = 'approved';
  
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invalid or inactive referral code: %', p_referral_code;
  END IF;
  
  -- Create referral record
  INSERT INTO affiliate_referrals (
    affiliate_id, referral_code, ip_address, user_agent,
    utm_source, utm_medium, utm_campaign, utm_content, utm_term
  )
  VALUES (
    affiliate_id, p_referral_code, p_ip_address, p_user_agent,
    p_utm_source, p_utm_medium, p_utm_campaign, p_utm_content, p_utm_term
  )
  RETURNING id INTO referral_id;
  
  -- Increment click count
  UPDATE affiliates
  SET total_clicks = total_clicks + 1
  WHERE id = affiliate_id;
  
  RETURN referral_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function to record referral registration
CREATE OR REPLACE FUNCTION record_referral_registration(p_referral_id UUID, p_user_id UUID)
RETURNS VOID AS $$
DECLARE
  affiliate_id UUID;
BEGIN
  -- Get affiliate from referral
  SELECT affiliate_id INTO affiliate_id
  FROM affiliate_referrals
  WHERE id = p_referral_id;
  
  -- Update referral status
  UPDATE affiliate_referrals
  SET referred_user_id = p_user_id,
      registration_timestamp = NOW(),
      status = 'registered'
  WHERE id = p_referral_id;
  
  -- Increment registration count
  UPDATE affiliates
  SET total_registrations = total_registrations + 1
  WHERE id = affiliate_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function to record referral conversion
CREATE OR REPLACE FUNCTION record_referral_conversion(p_referral_id UUID)
RETURNS VOID AS $$
DECLARE
  affiliate_id UUID;
BEGIN
  -- Get affiliate from referral
  SELECT affiliate_id INTO affiliate_id
  FROM affiliate_referrals
  WHERE id = p_referral_id;
  
  -- Update referral status
  UPDATE affiliate_referrals
  SET conversion_timestamp = NOW(),
      status = 'converted'
  WHERE id = p_referral_id;
  
  -- Increment conversion count
  UPDATE affiliates
  SET total_conversions = total_conversions + 1
  WHERE id = affiliate_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function to calculate commission
CREATE OR REPLACE FUNCTION calculate_affiliate_commission(
  p_affiliate_id UUID,
  p_user_id UUID,
  p_payment_id UUID,
  p_product_type TEXT,
  p_product_id UUID,
  p_purchase_amount BIGINT
)
RETURNS UUID AS $$
DECLARE
  commission_id UUID;
  commission_rate NUMERIC(5, 2);
  commission_amount BIGINT;
BEGIN
  -- Get affiliate commission rate
  SELECT commission_rate INTO commission_rate
  FROM affiliates
  WHERE id = p_affiliate_id AND status = 'approved';
  
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Affiliate not found or not approved: %', p_affiliate_id;
  END IF;
  
  -- Calculate commission amount
  commission_amount := ROUND(p_purchase_amount * commission_rate / 100);
  
  -- Create commission record
  INSERT INTO affiliate_commissions (
    affiliate_id, user_id, payment_id, eligible_product_type, eligible_product_id,
    purchase_amount, commission_rate, commission_amount
  )
  VALUES (
    p_affiliate_id, p_user_id, p_payment_id, p_product_type, p_product_id,
    p_purchase_amount, commission_rate, commission_amount
  )
  RETURNING id INTO commission_id;
  
  -- Update affiliate totals
  UPDATE affiliates
  SET total_commission_earned = total_commission_earned + commission_amount,
      total_commission_pending = total_commission_pending + commission_amount
  WHERE id = p_affiliate_id;
  
  RETURN commission_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function to approve commission
CREATE OR REPLACE FUNCTION approve_affiliate_commission(p_commission_id UUID, p_admin_id UUID)
RETURNS VOID AS $$
DECLARE
  affiliate_id UUID;
  commission_amount BIGINT;
BEGIN
  -- Get commission details
  SELECT affiliate_id, commission_amount INTO affiliate_id, commission_amount
  FROM affiliate_commissions
  WHERE id = p_commission_id;
  
  -- Update commission status
  UPDATE affiliate_commissions
  SET status = 'approved',
      approved_by = p_admin_id,
      approved_at = NOW()
  WHERE id = p_commission_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function to reject commission
CREATE OR REPLACE FUNCTION reject_affiliate_commission(p_commission_id UUID, p_admin_id UUID, p_reason TEXT)
RETURNS VOID AS $$
DECLARE
  affiliate_id UUID;
  commission_amount BIGINT;
BEGIN
  -- Get commission details
  SELECT affiliate_id, commission_amount INTO affiliate_id, commission_amount
  FROM affiliate_commissions
  WHERE id = p_commission_id;
  
  -- Update commission status
  UPDATE affiliate_commissions
  SET status = 'rejected',
      rejected_by = p_admin_id,
      rejected_at = NOW(),
      rejection_reason = p_reason
  WHERE id = p_commission_id;
  
  -- Update affiliate totals
  UPDATE affiliates
  SET total_commission_earned = total_commission_earned - commission_amount,
      total_commission_pending = total_commission_pending - commission_amount
  WHERE id = affiliate_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function to create withdrawal request
CREATE OR REPLACE FUNCTION create_affiliate_withdrawal(
  p_affiliate_id UUID,
  p_amount BIGINT,
  p_bank_account_name TEXT,
  p_bank_account_number TEXT,
  p_bank_name TEXT,
  p_bank_sort_code TEXT
)
RETURNS UUID AS $$
DECLARE
  withdrawal_id UUID;
BEGIN
  -- Check if affiliate has sufficient pending commission
  IF NOT EXISTS (
    SELECT 1 FROM affiliates
    WHERE id = p_affiliate_id
    AND total_commission_pending >= p_amount
  ) THEN
    RAISE EXCEPTION 'Insufficient commission balance for withdrawal';
  END IF;
  
  -- Create withdrawal request
  INSERT INTO affiliate_withdrawals (
    affiliate_id, amount, bank_account_name, bank_account_number,
    bank_name, bank_sort_code
  )
  VALUES (
    p_affiliate_id, p_amount, p_bank_account_name, p_bank_account_number,
    p_bank_name, p_bank_sort_code
  )
  RETURNING id INTO withdrawal_id;
  
  -- Deduct from pending commission
  UPDATE affiliates
  SET total_commission_pending = total_commission_pending - p_amount
  WHERE id = p_affiliate_id;
  
  RETURN withdrawal_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function to approve withdrawal
CREATE OR REPLACE FUNCTION approve_affiliate_withdrawal(p_withdrawal_id UUID, p_admin_id UUID, p_transaction_reference TEXT)
RETURNS VOID AS $$
DECLARE
  affiliate_id UUID;
  amount BIGINT;
BEGIN
  -- Get withdrawal details
  SELECT affiliate_id, amount INTO affiliate_id, amount
  FROM affiliate_withdrawals
  WHERE id = p_withdrawal_id;
  
  -- Update withdrawal status
  UPDATE affiliate_withdrawals
  SET status = 'completed',
      processed_at = NOW(),
      completed_at = NOW(),
      transaction_reference = p_transaction_reference
  WHERE id = p_withdrawal_id;
  
  -- Update affiliate totals
  UPDATE affiliates
  SET total_commission_paid = total_commission_paid + amount
  WHERE id = affiliate_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function to reject withdrawal
CREATE OR REPLACE FUNCTION reject_affiliate_withdrawal(p_withdrawal_id UUID, p_admin_id UUID, p_reason TEXT)
RETURNS VOID AS $$
DECLARE
  affiliate_id UUID;
  amount BIGINT;
BEGIN
  -- Get withdrawal details
  SELECT affiliate_id, amount INTO affiliate_id, amount
  FROM affiliate_withdrawals
  WHERE id = p_withdrawal_id;
  
  -- Update withdrawal status
  UPDATE affiliate_withdrawals
  SET status = 'rejected',
      rejected_at = NOW(),
      rejected_by = p_admin_id,
      rejection_reason = p_reason
  WHERE id = p_withdrawal_id;
  
  -- Return amount to pending commission
  UPDATE affiliates
  SET total_commission_pending = total_commission_pending + amount
  WHERE id = affiliate_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Triggers to update updated_at
CREATE TRIGGER affiliates_updated_at BEFORE UPDATE ON affiliates
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER affiliate_commissions_updated_at BEFORE UPDATE ON affiliate_commissions
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER affiliate_withdrawals_updated_at BEFORE UPDATE ON affiliate_withdrawals
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
