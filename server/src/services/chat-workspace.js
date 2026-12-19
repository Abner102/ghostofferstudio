import { query } from '../db/pool.js';
import { passFor, balance } from './studio-billing.js';
import { workforce } from './workforce.js';
import { enabledProviders, modelCredentials, workspaceModel } from './ai-provider.js';
import { brand } from './intelligence.js';

// Customer chat does not need the storefront, invoices, prompts or account settings.
export async function chatWorkspace(user) {
  const pass = await passFor(user, 'workspace');
  const [team, model, enabled, credits, accounts, running, brain] = await Promise.all([
    workforce(user, pass), workspaceModel(pass), enabledProviders(), balance(user),
    query(`SELECT c.id,c.status,c.label,ARRAY(SELECT g.agent_id FROM studio_grants g
      WHERE g.user_id=c.user_id AND g.connection_id=c.id) AS agents
      FROM studio_connections c WHERE c.user_id=$1 AND c.status='active'
      ORDER BY c.created_at,c.id LIMIT $2`, [user, pass?.plan.plugin_limit || 0]),
    query(`SELECT e.id,a.name,e.status,left(coalesce(e.request_data->'chat'->>'objective',e.request_data->>'task'),120) AS title
      FROM ai_agent_executions e JOIN ai_agents a ON a.id=e.agent_id
      WHERE e.user_id=$1 AND e.status IN ('queued','running') AND ai_access_basis(e.subscription_id) IS NOT NULL
      ORDER BY e.created_at DESC LIMIT 25`, [user]),
    query('SELECT memory_enabled FROM ai_brains WHERE user_id=$1', [user]),
  ]);
  const roster = pass ? team.roster.filter(a => a.enabled).map(
    ({ id, name, specialty, capabilities, share_brain }) => ({ id, name, specialty, capabilities, share_brain, enabled: true }),
  ) : [];
  const { name, execution_limit, options = {} } = pass?.plan || {};
  const { attachments, integration_reads, chat_email } = options;
  const { max, teamSize, automations } = team.rules;
  return {
    balance: credits, accounts: accounts.rows, running: running.rows, memoryEnabled: !!brain.rows[0]?.memory_enabled,
    assigned: model && { label: brand(model.code), ready: !!(model.enabled && enabled.includes(model.provider) && modelCredentials(model)) },
    workforce: { roster, active: roster.length, extra: team.extra, remaining: team.remaining, rules: { max, teamSize, automations } },
    passes: pass ? [{ id: pass.id, kind: 'workspace', active: true, executions: pass.executions,
      plan: { name, execution_limit, options: { attachments, integration_reads, chat_email } } }] : [],
  };
}
