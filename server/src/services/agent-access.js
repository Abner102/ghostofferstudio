import { query } from '../db/pool.js';

// Read only public catalogue fields, counts and task metadata. Projection is
// independent of private prompt/configuration keys and paths in the package.
export async function assignments(userId) {
  const { rows } = await query(
    `SELECT s.id AS subscription_id,a.id AS agent_id,a.name,a.description,a.icon,a.cover_url,a.capabilities,
    a.usage_limit,s.execution_status,ai_access_basis(s.id) AS access_basis,
    CASE WHEN ai_access_basis(s.id)='membership' THEN 'active' ELSE s.status END AS status,
    CASE WHEN ai_access_basis(s.id)<>'membership' THEN s.current_period_end END AS current_period_end,
    a.public_skills,a.public_workflows,t.last_activity,f.skills,f.workflows,f.knowledge,
    (SELECT count(*)::int FROM ai_agent_usage u WHERE u.subscription_id=s.id AND
        u.created_at>=coalesce(s.current_period_start,now()-interval '30 days')) AS used
    FROM ai_agent_subscriptions s JOIN ai_agents a ON a.id=s.agent_id
    CROSS JOIN LATERAL (SELECT count(*) FILTER(WHERE kind='skill')::int AS skills,
      count(*) FILTER(WHERE kind IN ('guide','workflow'))::int AS workflows,
      count(*) FILTER(WHERE kind='knowledge')::int AS knowledge FROM ai_sources WHERE version_id=a.live_version) f
    CROSS JOIN LATERAL (SELECT max(created_at) AS last_activity FROM ai_agent_executions WHERE subscription_id=s.id) t
    WHERE s.user_id=$1 AND ai_access_basis(s.id) IS NOT NULL ORDER BY a.name`,
    [userId],
  );
  return rows;
}
export function integrationState(agents) {
  const keys = agents.map((a) => a.access_basis);
  if (keys.includes('purchase')) return 'Paid';
  if (keys.includes('bundle')) return 'Included in agent plan';
  if (keys.includes('membership')) return 'Included in membership';
  if (keys.includes('grant')) return 'Admin grant';
  if (keys.includes('trial')) return 'Trial';
  return agents.length ? 'Free' : 'No active access';
}
