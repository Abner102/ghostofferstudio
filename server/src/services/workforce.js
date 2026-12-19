import { query } from '../db/pool.js';
import { forbidden } from '../utils/http.js';

export function limits(plan) {
  const opts = plan?.options || {};
  const max = Number(plan?.agent_limit || 0);
  return {
    max,
    concurrent: opts.concurrent ?? Math.max(1, Math.min(max, 3)),
    collaborations:
      opts.collaboration === false || max < 2
        ? 0
        : (opts.collaborations ?? Math.min(50, Number(plan?.execution_limit || 0))),
    teamSize: Math.min(max, opts.team_size ?? 4),
    categories: (opts.categories || '')
      .split(',')
      .map((c) => c.trim().toLowerCase())
      .filter(Boolean),
    automations: !!plan && opts.automations !== false,
  };
}

export async function workforce(user, pass, client = { query }) {
  const rules = limits(pass?.plan);
  const { rows } = await client.query(
    `SELECT a.id,a.name,a.specialty,a.capabilities,a.description,a.use_cases,
    s.share_brain,s.execution_status,ai_access_basis(s.id) AS basis,
    EXISTS(SELECT FROM studio_selections x WHERE x.pass_id=$2 AND x.agent_id=a.id) AS selected,
    EXISTS (SELECT FROM agent_billing_records b WHERE b.id=s.payment_id AND b.user_id=s.user_id AND b.agent_id=s.agent_id
      AND b.status='paid' AND b.is_addon AND ai_direct_access(s.id)='purchase') AS extra
    FROM ai_agent_subscriptions s JOIN ai_agents a ON a.id=s.agent_id
    WHERE s.user_id=$1 AND ai_access_basis(s.id) IS NOT NULL AND a.status='published'
    ORDER BY selected DESC,s.created_at,s.id`,
    [user, pass?.id || null],
  );
  let used = 0,
    extra = 0,
    active = 0;
  const roster = rows.map((agent) => {
    const eligible = pass
      ? (agent.basis !== 'bundle' || agent.selected) &&
        (!rules.categories.length || rules.categories.includes(agent.specialty.toLowerCase()))
      : agent.basis !== 'bundle';
    const enabled = eligible && agent.execution_status === 'active' && (!pass || agent.extra || used < rules.max);
    if (enabled) {
      active++;
      if (!agent.extra) used++;
    }
    if (agent.extra && eligible) extra++;
    return { ...agent, eligible, enabled };
  });
  return {
    rules,
    roster,
    active,
    extra,
    available: Math.max(0, rules.max - used),
    remaining: Math.max(0, rules.collaborations - (pass?.collaborations || 0)),
  };
}

export async function requireSlot(user, id, pass, client, activating = false) {
  const { roster, available } = await workforce(user, pass, client);
  const agent = roster.find((a) => a.id === id);
  if (!agent?.eligible) throw forbidden('This agent is outside your current Workspace access.');
  if (!agent.enabled && (!activating || (pass && !agent.extra && !available)))
    throw forbidden('Pause another employee or upgrade your Workspace to free a slot.');
}
export async function checkQueue(client, user, pass) {
  const {
    rows: [{ n }],
  } = await client.query(
    "SELECT count(*) AS n FROM ai_agent_executions WHERE user_id=$1 AND source='website' AND status IN ('queued','running')",
    [user],
  );
  if (n >= limits(pass.plan).concurrent)
    throw forbidden('Your Workspace is at its task limit. Wait for a running task to finish.');
}
