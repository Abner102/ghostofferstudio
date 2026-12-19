import { query } from '../db/pool.js';
import { workforce } from './workforce.js';
import { passFor } from './studio-billing.js';

const ignored = new Set(`about above after again against all also am an and any are as at be because been before being below between both but by can could did do does doing down during each few for from further get got had has have having he her here hers herself him himself his how i if in into is it its itself just me more most my myself no nor not of off on once only or other our ours ourselves out over own same she should so some such than that the their theirs them themselves then there these they this those through to too under until up very was we were what when where which while who whom why will with would you your yours yourself yourselves business company help need want would like make create do me give use plan work.`.split(/\s+/));
function terms(value) {
  return new Set((String(value || '').toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []).filter((word) => !ignored.has(word)));
}

function score(task, agent) {
  const intent = terms(task);
  const primary = terms([
    agent.name,
    agent.specialty,
    agent.description,
    agent.use_cases,
    agent.public_skills,
    agent.public_workflows,
    ...(Array.isArray(agent.capabilities) ? agent.capabilities : []),
  ].join(' '));
  const setup = terms([agent.prompt, JSON.stringify(agent.settings || {}), agent.sources].join(' '));
  let total = 0;
  for (const word of intent) {
    if (primary.has(word)) total += 2;
    else if (setup.has(word)) total += 1;
  }
  const normalizedTask = String(task || '').toLowerCase().trim();
  if (normalizedTask.length > 7) {
    if (String(agent.name || '').toLowerCase().includes(normalizedTask)) total += 8;
    if (String(agent.description || '').toLowerCase().includes(normalizedTask)) total += 5;
  }
  return total;
}

/** Route only among active, entitled agents using each one's published setup blueprint. */
export async function routeWorkspaceRequest(userId, task) {
  const pass = await passFor(userId, 'workspace');
  if (!pass) return { unavailable: 'Activate a Workspace plan to chat with your business assistants.' };
  const team = await workforce(userId, pass);
  const available = team.roster.filter((agent) => agent.enabled);
  if (!available.length) return { unavailable: 'There are no active specialists on this Workspace plan yet. Review your plan or contact support.' };

  const { rows } = await query(
    `SELECT a.id,a.name,a.specialty,a.description,a.capabilities,a.use_cases,a.public_skills,a.public_workflows,
       v.prompt,v.settings,
       coalesce((SELECT string_agg(src.content,E'\\n') FROM (
         SELECT left(convert_from(body,'UTF8'),2000) AS content FROM ai_sources
         WHERE version_id=coalesce(s.blueprint_version,a.live_version)
           AND kind IN ('skill','workflow','guide','knowledge','template')
         ORDER BY path LIMIT 12) src), '') AS sources
     FROM ai_agent_subscriptions s JOIN ai_agents a ON a.id=s.agent_id
     LEFT JOIN ai_versions v ON v.id=coalesce(s.blueprint_version,a.live_version)
     WHERE s.user_id=$1 AND s.agent_id=ANY($2::uuid[]) AND s.execution_status='active'
       AND ai_access_basis(s.id) IS NOT NULL AND a.status='published'`,
    [userId, available.map((agent) => agent.id)],
  );
  const ranked = rows.map((agent) => ({ agent, score: score(task, agent) })).sort((a, b) => b.score - a.score);
  const first = ranked[0];
  const second = ranked[1];
  if (!first || first.score < 2) {
    const { rows: catalog } = await query(
      `SELECT id,name,specialty,description,capabilities,use_cases,public_skills,public_workflows
       FROM ai_agents WHERE status='published' AND NOT (id=ANY($1::uuid[]))`,
      [available.map((agent) => agent.id)],
    );
    const locked = catalog
      .map((agent) => ({ agent, score: score(task, agent) }))
      .sort((a, b) => b.score - a.score)[0];
    if (locked?.score >= 2) {
      return {
        unavailable: 'Your current Workspace plan does not include a specialist for this capability. Review Workspace plans to see available options.',
      };
    }
    return {
      clarification: 'What outcome would you like to work toward? Add a little more detail and I’ll find the right help.',
    };
  }
  if (second && second.score >= 2 && first.score - second.score < Math.max(2, first.score * 0.2)) {
    return {
      clarification: 'Could you clarify the result you need first? For example, are you looking to plan, create something, or analyze information?',
    };
  }
  return { agent_id: first.agent.id, agent_name: first.agent.name };
}
