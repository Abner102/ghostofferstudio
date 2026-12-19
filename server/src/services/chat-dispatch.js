import { isDeepStrictEqual } from 'node:util';
import { withTransaction } from '../db/pool.js';
import { badRequest, conflict, forbidden, notFound } from '../utils/http.js';
import { enqueueAgentExecution } from './agent-engine.js';
import { startProject } from './projects.js';
import { routeWorkspaceRequest } from './workspace-router.js';
import { pluginTool } from './studio-plugins.js';
import { switches } from './platform-features.js';
import { learnFromChat } from './chat-memory.js';

// Serialize retries with both queue types. A changed plan or a consumed
// collaboration allowance must never turn a retry into a second paid job.
async function replay(db, user, d) {
  const { rows: [job] } = await db.query(
    `SELECT id,conversation_id,agent_id,status,request_data FROM ai_agent_executions
     WHERE user_id=$1 AND source='website' AND idempotency_key=$2`, [user, 'chat-' + d.request_key]);
  const { rows: [team] } = await db.query(
    'SELECT id,conversation_id,objective,plan FROM studio_projects WHERE user_id=$1 AND request_key=$2',
    [user, d.request_key]);
  if (!job && !team) return;
  const prior = job || team;
  const agent = job?.agent_id || team.plan.at(-1).agent;
  if (!prior.conversation_id || (d.conversation_id && prior.conversation_id !== d.conversation_id) ||
    (d.agent && d.agent !== agent) || (job ? job.request_data.task : team.objective) !== d.task ||
    !isDeepStrictEqual(d.documents, job?.request_data.chat?.documents || []) ||
    d.media !== job?.request_data.chat?.media ||
    !isDeepStrictEqual(d.plugin || null, job?.request_data.chat?.plugin || null) ||
    (d.specialists.length && (!team || team.plan.length !== d.specialists.length + 1 ||
      !team.plan.slice(0, -1).every(a => d.specialists.includes(a.agent)))))
    throw conflict('This request was already used. Send a new message.');
  return { id: prior.id, conversation_id: prior.conversation_id, agent_id: agent,
    ...(job ? { status: job.status } : { team: true }) };
}

export async function dispatchChat(user, d) {
  if (d.plugin) {
    if (!d.agent) throw badRequest('Select a permitted integration before sending.');
    const tools = await pluginTool(user, d.agent, null, 'workspace');
    if (!tools.some(t => t.connection_id === d.plugin.connection_id && t.operation === d.plugin.operation))
      throw forbidden('Integration unavailable.');
  }
  return withTransaction(async db => {
    await db.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [user]);
    const prior = await replay(db, user, d);
    if (prior) return prior;
    let thread;
    if (d.conversation_id) {
      ({ rows: [thread] } = await db.query(
        `SELECT agent_id,workspace_chat FROM ai_conversations WHERE user_id=$1 AND id=$2
         AND archived_at IS NULL FOR UPDATE`, [user, d.conversation_id]));
      if (!thread) throw notFound('Conversation unavailable.');
      if (!thread.workspace_chat) {
        if (d.agent && d.agent !== thread.agent_id) throw forbidden('This conversation is specialist-specific.');
        d.agent = thread.agent_id;
      }
    }
    const { agent, specialists } = await routeWorkspaceRequest(db, user, d, thread?.agent_id);
    const transaction = fn => fn(db);
    let result;
    if (specialists.length) {
      if (d.documents.length || d.media || d.plugin) throw badRequest('Team requests cannot include direct attachments or reads.');
      if (d.task.length > 5000) throw badRequest('Keep a project brief under 5,000 characters.');
      const project = await startProject(user, { ...d, lead: agent, specialists, objective: d.task }, transaction);
      result = { ...project, team: true };
    } else {
      result = await enqueueAgentExecution({
        userId: user, agentId: agent, source: 'website', task: d.task,
        conversation_id: d.conversation_id, idempotency_key: 'chat-' + d.request_key,
        chat: { documents: d.documents, media: d.media, plugin: d.plugin || null },
      }, transaction);
    }
    if(!(await switches(db)).ai_brain) return {...result,agent_id:agent,saved:[]};
    const saved = await learnFromChat(db, user, agent, d.task);
    // Keep optional setup answers in the editable Business Brain profile.
    if (thread && thread.agent_id === agent) {
      await db.query(
        `WITH learning AS (
         UPDATE ai_agent_subscriptions s SET interview=s.interview||'{"onboarding_status":"learning"}'::jsonb
         FROM ai_brains b, ai_agents a WHERE b.user_id=s.user_id AND a.id=s.agent_id AND s.user_id=$1 AND s.agent_id=$2
           AND s.share_brain AND b.memory_enabled AND s.interview->>'onboarding_status' IN ('started','learning')
           AND EXISTS(SELECT FROM ai_agent_executions e WHERE e.user_id=$1 AND e.agent_id=$2
             AND e.conversation_id=$3 AND e.request_data->'chat'->>'onboarding'='true')
         RETURNING a.slug)
         UPDATE ai_brains SET profile=profile||jsonb_build_object('agent_context',
           coalesce(profile->'agent_context','{}'::jsonb)||jsonb_build_object(learning.slug,
             right(coalesce(profile->'agent_context'->>learning.slug,'')||E'\\n'||$4::text,12000))),
           updated_at=now() FROM learning WHERE user_id=$1`,
        [user, agent, d.conversation_id, d.task.slice(0, 2000)]);
    }
    return { ...result, agent_id: agent, saved };
  });
}
