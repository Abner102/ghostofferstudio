-- Super Admin-only plan testing. Test passes are explicitly not paid revenue.
ALTER TABLE studio_passes DROP CONSTRAINT IF EXISTS studio_passes_access_source_check;
ALTER TABLE studio_passes ADD CONSTRAINT studio_passes_access_source_check
  CHECK(access_source IN ('paid','promotional','trial','admin','admin_test'));

-- While a simulated test pass is active, plan agents must come from that pass's
-- selected bundle. Restore the normal Super Admin grants when it ends.
CREATE OR REPLACE FUNCTION ai_direct_access(subscription UUID) RETURNS TEXT
LANGUAGE sql STABLE AS $access$
  SELECT CASE
    WHEN NOT u.is_active OR a.status<>'published' THEN NULL
    WHEN s.workspace_admin_access AND u.role='super_admin' AND s.status IN ('active','trialing')
      AND (s.current_period_end IS NULL OR s.current_period_end>now())
      AND NOT EXISTS (SELECT 1 FROM studio_passes p WHERE p.user_id=u.id AND p.kind='workspace'
        AND p.access_source='admin_test' AND p.starts<=now() AND p.ends>now() AND p.stopped_at IS NULL)
      THEN 'grant'
    WHEN NOT s.plan_assignment AND s.status IN ('active','trialing')
      AND (s.current_period_end IS NULL OR s.current_period_end>now())
      AND s.provider='admin' AND NOT s.workspace_admin_access THEN 'grant'
    WHEN NOT s.plan_assignment AND s.status='active'
      AND (s.current_period_end IS NULL OR s.current_period_end>now())
      AND s.price_minor>0 AND b.status='paid' AND b.paid_at IS NOT NULL AND b.verified_via IS NOT NULL
      AND b.amount_minor=s.price_minor AND b.currency=s.currency THEN 'purchase'
    WHEN a.included_tier IS NOT NULL AND m.status='active' AND m.source IN ('payment','admin')
      AND (a.included_tier=m.tier OR (a.included_tier='vip' AND m.tier='vvip')) THEN 'membership'
    WHEN NOT s.plan_assignment AND NOT a.plan_only AND s.status='trialing'
      AND s.current_period_end>now() AND a.trial_days>0 THEN 'trial'
    WHEN NOT s.plan_assignment AND NOT a.plan_only AND s.status='active'
      AND (s.current_period_end IS NULL OR s.current_period_end>now()) AND s.price_minor=0
      AND (a.price_minor=0 OR (s.billing_period='yearly' AND a.yearly_price_minor=0)) THEN 'free'
  END
  FROM ai_agent_subscriptions s JOIN users u ON u.id=s.user_id JOIN ai_agents a ON a.id=s.agent_id
  LEFT JOIN memberships m ON m.user_id=s.user_id
  LEFT JOIN agent_billing_records b ON b.id=s.payment_id AND b.user_id=s.user_id AND b.agent_id=s.agent_id AND b.subscription_id=s.id
  WHERE s.id=subscription
$access$;
REVOKE ALL ON FUNCTION ai_direct_access(UUID) FROM PUBLIC;
