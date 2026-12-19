import { workforce } from './workforce.js';
import { passFor } from './studio-billing.js';
import { forbidden } from '../utils/http.js';

const ignored = new Set('and for the can could you are your our please help make create would like need want use about this that business company professional write build give draft with then also'.split(' '));
function terms(text) {
  return new Set((text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []).filter(w => !ignored.has(w)));
}

function rank(task, candidates, previous) {
  const words = terms(task);
  return candidates.map(a => {
    let score = 0;
    for (const word of words) {
      if (a.expertise.has(word)) score += 4;
      else if (a.setup.has(word)) score += 3;
      else if (a.descriptionWords.has(word)) score++;
    }
    return { ...a, score };
  }).sort((a, b) => b.score - a.score || Number(b.id === previous) - Number(a.id === previous));
}

// Only eligible, installed blueprints participate. Unmatched follow-ups stay
// with the last eligible role. Never return private sources to the caller.
export async function routeWorkspaceRequest(db, user, request, previous) {
  const pass = await passFor(user, 'workspace', db, true);
  if (!pass) throw forbidden('Choose a Workspace plan to chat.');
  const { roster, rules, remaining } = await workforce(user, pass, db);
  const available = roster.filter(a => a.enabled && (!request.documents.length || a.share_brain));
  if (!available.length) throw forbidden(request.documents.length
    ? 'No available specialist can read your Business Brain.'
    : 'No specialists are available on this plan. Contact support.');
  const explicit = request.agent || (request.plugin || request.specialists.length ? previous : null);
  if (explicit) {
    if (!available.some(a => a.id === explicit)) throw forbidden('This specialist is unavailable on your plan.');
    return { agent: explicit, specialists: request.specialists };
  }
  const { rows } = await db.query(
    `SELECT a.id,a.name,a.specialty,a.description,a.capabilities,a.use_cases,a.public_skills,a.public_workflows,
       s.share_brain,coalesce(v.prompt,a.system_prompt) AS prompt,coalesce(v.settings,a.execution_config) AS settings,
       coalesce((SELECT string_agg(src.content,E'\\n') FROM (
         SELECT left(convert_from(body,'UTF8'),3000) AS content FROM ai_sources
         WHERE version_id=v.id AND kind IN ('skill','workflow','guide','knowledge','template')
         ORDER BY path LIMIT 12) src), '') AS sources
     FROM ai_agent_subscriptions s JOIN ai_agents a ON a.id=s.agent_id
     LEFT JOIN ai_versions v ON v.id=coalesce(s.blueprint_version,a.live_version) AND v.agent_id=a.id
     WHERE s.user_id=$1 AND s.agent_id=ANY($2::uuid[]) AND s.execution_status='active'
       AND ai_access_basis(s.id) IS NOT NULL AND a.status='published'
     ORDER BY CASE WHEN a.name ILIKE '%personal assistant%' THEN 0 WHEN a.specialty='General' THEN 1 ELSE 2 END,a.id`,
    [user, available.map(a => a.id)],
  );
  const pool = rows.map(a => ({
    id: a.id, shared: a.share_brain,
    expertise: terms([a.name, a.specialty, ...a.capabilities, a.public_skills, a.public_workflows].join(' ')),
    setup: terms([a.prompt, JSON.stringify(a.settings), a.sources].join(' ')),
    descriptionWords: terms([a.description, a.use_cases].join(' ')),
  }));
  const [lead] = rank(request.task, pool, previous);
  if (!lead) throw forbidden('No specialists are available. Contact support.');
  const specialists = [...request.specialists];
  // Distinct deliverables can use a bounded team project. Direct attachments
  // and integration reads are never automatically shared across a team.
  if (!specialists.length && remaining && lead.shared && !request.plugin && !request.media && !request.documents.length && request.task.length <= 5000) {
    const capacity = Math.min(rules.teamSize, pass.plan.execution_limit - pass.executions,
      pass.plan.request_limit - pass.requests,
      pass.plan.rpm - (Date.now() - new Date(pass.window_start).getTime() < 60000 ? pass.recent : 0));
    for (const part of request.task.split(/\b(?:and|then|also|plus)\b|[;\n]/i).slice(0, 10)) {
      const [first, next] = rank(part, pool, previous);
      if (first.score < 3 || first.score <= (next?.score || 0) || !first.shared) continue;
      if (first.id !== lead.id && !specialists.includes(first.id) && specialists.length + 1 < capacity)
        specialists.push(first.id);
    }
  }
  return { agent: lead.id, specialists };
}
