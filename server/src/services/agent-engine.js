import {advanceProject} from './projects.js';
import {requireSlot,checkQueue} from './workforce.js';
import {countExecution,passFor,mcpAgents,recoverHolds} from './studio-billing.js';
import { config } from '../config.js';
import { query, withTransaction } from '../db/pool.js';
import { badRequest, forbidden, notFound } from '../utils/http.js';
import { expandCustomerFileAnswers } from './agent-files.js';
import { runBrain } from './brain-runtime.js';
import { indexDocument, applyRetention } from './business-brain.js';
import { isDeepStrictEqual } from 'node:util';

const activeSql = 'ai_access_basis(s.id) IS NOT NULL';

function questionIsVisible(question, answers, questions) {
  const rule = question.conditional_visibility || {};
  const dependency = rule.questionId || rule.dependsOn || rule.depends_on;
  if (!dependency) return true;
  const parent = questions.find((item) => item.id === dependency || item.title === dependency);
  if (!parent) return true;
  const actual = answers[parent.id];
  const expected = rule.equals ?? rule.value;
  const operator = rule.operator || 'equals';
  if (operator === 'filled') return actual !== undefined && actual !== null && actual !== '' && (!Array.isArray(actual) || actual.length > 0);
  if (operator === 'not_equals') return actual !== undefined && String(actual) !== String(expected);
  if (operator === 'includes') return Array.isArray(actual) ? actual.includes(expected) : String(actual || '').includes(String(expected || ''));
  return expected === undefined ? Boolean(actual) : String(actual) === String(expected);
}

export async function publishedAgents({ search = '', sort = 'name' } = {}) {
  const order = ({ name: 'a.name ASC', price_asc: 'a.price_minor ASC, a.name ASC', price_desc: 'a.price_minor DESC, a.name ASC' })[sort] || 'a.name ASC';
  const params = [];
  const terms = ["a.status = 'published'"];
  if (search) {
    params.push(`%${String(search).slice(0, 100)}%`);
    terms.push(`(a.name ILIKE $1 OR a.description ILIKE $1 OR a.slug ILIKE $1)`);
  }
  const { rows } = await query(
    `SELECT a.id, a.slug, a.name, a.description, a.icon, a.cover_url, a.capabilities, a.price_minor, a.yearly_price_minor, a.currency,
            a.billing_period, a.trial_days, a.usage_limit, f.id AS folder_id, f.name AS folder_name
       FROM ai_agents a LEFT JOIN ai_agent_folders f ON f.id = a.folder_id
      WHERE ${terms.join(' AND ')} ORDER BY ${order}`, params,
  );
  return rows;
}

export async function agentDetailsForMember(agentId, userId) {
  const { rows } = await query(
    `SELECT a.id, a.slug, a.name, a.description, a.icon, a.cover_url, a.capabilities,a.public_skills,a.public_workflows, a.price_minor, a.currency,
            a.billing_period, a.trial_days, a.usage_limit, f.id AS folder_id, f.name AS folder_name,
            s.id AS subscription_id, s.status AS subscription_status, s.current_period_end, s.cancel_at_period_end
       FROM ai_agents a LEFT JOIN ai_agent_folders f ON f.id = a.folder_id
       LEFT JOIN ai_agent_subscriptions s ON s.agent_id = a.id AND s.user_id = $2
      WHERE a.id = $1 AND a.status = 'published'`, [agentId, userId],
  );
  return rows[0] || null;
}

async function validateAnswers(agentId, userId, client, planAssignment = false) {
  const q = await client.query(
    `SELECT qn.id AS questionnaire_id, qn.status, q.id, q.field_type, q.title, q.is_required, q.answer_options, q.validation, q.conditional_visibility
       FROM ai_agent_questionnaires qn LEFT JOIN ai_agent_questions q ON q.questionnaire_id = qn.id
      WHERE qn.agent_id = $1 ORDER BY q.sort_order, q.created_at`, [agentId],
  );
  const published = q.rows.filter((row) => row.status === 'published');
  if (!published.length) return {};
  // Workspace templates are installed and usable automatically. Their setup
  // guidance is part of the conversation, so a legacy form must not block chat.
  if (planAssignment) return {};
  const questionnaireId = published[0].questionnaire_id;
  const { rows } = await client.query('SELECT answers FROM ai_agent_responses WHERE user_id = $1 AND agent_id = $2 AND questionnaire_id = $3', [userId, agentId, questionnaireId]);
  const answers = rows[0]?.answers || {};
  for (const question of published) {
    if (!question.id || !question.is_required || !questionIsVisible(question, answers, published)) continue;
    const value = answers[question.id];
    if (value === undefined || value === null || value === '' || (Array.isArray(value) && !value.length)) {
      throw badRequest(`Complete the required setup question: ${question.title}`);
    }
  }
  return answers;
}

import { switches,requireOn } from './platform-features.js';
export async function enqueueAgentExecution({ userId, agentId, source, task, chat=null, projectId=null, connectionId=null, useBrain=true, conversation_id=null, idempotency_key=null, parameters={}, context="" },transaction=withTransaction) {
  const cleanTask = String(task || '').trim();
  if (!cleanTask || cleanTask.length > 12000) throw badRequest('Enter an instruction up to 12,000 characters.');
  return transaction(async (client) => {
    const features=await switches(client);
    requireOn(features,'ai_chatbot');
    requireOn(features,'ai_agents');
    if(source!=='website')requireOn(features,'mcp_integration');
    useBrain &&= features.ai_brain;
    if(source==='website')await client.query('SELECT id FROM users WHERE id=$1 FOR UPDATE',[userId]);
    const { rows: agentRows } = await client.query('SELECT id, status, usage_limit, live_version FROM ai_agents WHERE id = $1 FOR SHARE', [agentId]);
    const agent = agentRows[0];
    if (!agent || agent.status !== 'published') throw notFound('Agent not found.');
    const { rows: subs } = await client.query(
      `SELECT s.* FROM ai_agent_subscriptions s WHERE s.user_id = $1 AND s.agent_id = $2 AND ${activeSql} AND s.execution_status = 'active' FOR UPDATE`, [userId, agentId],
    );
    const subscription = subs[0];
    if (!subscription) throw forbidden('An active agent subscription is required.');
    useBrain=useBrain && subscription.share_brain;
    if (idempotency_key) {
      const {rows:[past]}=await client.query('SELECT id,conversation_id,status,source,request_data FROM ai_agent_executions WHERE user_id=$1 AND agent_id=$2 AND idempotency_key=$3',[userId,agentId,idempotency_key]);
      if (past) {
        const {request_data:previous,...result}=past;
        if (past.source!==source || previous.useBrain!==useBrain || previous.task!==cleanTask || (conversation_id && conversation_id!==past.conversation_id) ||
            !isDeepStrictEqual(previous.chat??null,chat)||!isDeepStrictEqual(previous.parameters,parameters) || previous.context!==context) throw badRequest('Idempotency key already used for another request.');
        return result;
      }
    }
    if (agent.usage_limit != null) {
      const { rows } = await client.query(`SELECT count(*)::int AS n FROM ai_agent_executions WHERE subscription_id=$1 AND
        (status IN ('queued','running') OR (status='succeeded' AND finished_at>=COALESCE($2::timestamptz, now()-interval '30 days')))`,[subscription.id,subscription.current_period_start]);
      if (rows[0].n >= agent.usage_limit) throw forbidden('This agent has reached its execution limit for the current billing period.');
    }
    const pass=source==='website'?await passFor(userId,'workspace',client)?await countExecution(client,userId,agentId,'workspace'):null:await countExecution(client,userId,agentId,'mcp');
    if(source==='website'){
      await requireSlot(userId,agentId,pass,client);
      if(pass)await checkQueue(client,userId,pass);
    }
    if(chat){
      if(!pass)throw forbidden('A Workspace plan is required for chat.');
      if(chat.media) {
        if ((chat.documents?.length || 0) + 1 > (pass.plan.options?.attachments ?? 3))
          throw forbidden('This request exceeds the attachment limit on your plan.');
        if (!(await client.query('SELECT id FROM studio_chat_media WHERE user_id=$1 AND id=$2',[userId,chat.media])).rowCount)
          throw forbidden('Choose media from your own library.');
      }
      if(chat.documents?.length){
        if(chat.documents.length > (pass.plan.options?.attachments ?? 3))
          throw forbidden('This request exceeds the attachment limit on your plan.');
        if(!useBrain)throw forbidden('Enable Business Brain access to attach documents.');
        const docs=await client.query("SELECT id FROM ai_documents WHERE user_id=$1 AND id=ANY($2::uuid[]) AND status='ready'",[userId,chat.documents]);
        if(docs.rowCount!==chat.documents.length)throw forbidden('Choose ready documents from your library.');
      }
    }
    const included = source==='website' && pass?.id && (await client.query(
      "SELECT 1 FROM studio_selections WHERE pass_id=$1 AND agent_id=$2 AND status='installed'", [pass.id, agentId],
    )).rowCount;
    const answers = await validateAnswers(agentId, userId, client, subscription.plan_assignment || included);
    if (conversation_id) {
      const {rowCount}=await client.query(`UPDATE ai_conversations SET updated_at=now(),
        agent_id=CASE WHEN workspace_chat THEN $3 ELSE agent_id END
        WHERE id=$1 AND user_id=$2 AND archived_at IS NULL
          AND ((workspace_chat AND $4::boolean) OR (NOT workspace_chat AND agent_id=$3))`,
        [conversation_id,userId,agentId,!!chat && source==='website']);
      if (!rowCount) throw notFound('Conversation not found.');
      if(!projectId&&(await client.query("SELECT 1 FROM studio_projects WHERE conversation_id=$1 AND user_id=$2 AND state='running'",[conversation_id,userId])).rowCount) throw badRequest('Wait for your team to finish first.');
      const pending=await client.query("SELECT id FROM ai_agent_executions WHERE conversation_id=$1 AND user_id=$2 AND status IN ('queued','running')",[conversation_id,userId]);
      if (pending.rowCount) throw badRequest('Wait for the current reply or cancel it first.');
    } else if (!projectId) {
      conversation_id=(await client.query('INSERT INTO ai_conversations(user_id,agent_id,title,workspace_chat) VALUES($1,$2,$3,$4) RETURNING id',[userId,agentId,cleanTask.slice(0,100),!!chat && source==='website'])).rows[0].id;
    }
    const {rows}=await client.query(`INSERT INTO ai_agent_executions
      (user_id,agent_id,subscription_id,source,request_data,conversation_id,idempotency_key,version_id,pass_id,connection_id)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id,status,conversation_id`,
      [userId,agentId,subscription.id,source,{task:cleanTask,answers,parameters,context,useBrain,projectId,chat},conversation_id,idempotency_key,subscription.blueprint_version||agent.live_version,pass?.id,connectionId]);
    return rows[0];
  });
}

export async function configureAgentForMember({ userId, agentId, answers }) {
  if (!answers || typeof answers !== 'object' || Array.isArray(answers)) throw badRequest('Answers must be an object.');
  const { rows: sub } = await query(`SELECT s.id FROM ai_agent_subscriptions s WHERE s.user_id = $1 AND s.agent_id = $2 AND ${activeSql}`, [userId, agentId]);
  if (!sub.length) throw forbidden('Subscribe to this agent before configuring it.');
  const { rows: form } = await query(`SELECT id FROM ai_agent_questionnaires WHERE agent_id = $1 AND status = 'published'`, [agentId]);
  if (!form.length) throw badRequest('This agent does not have a published questionnaire.');
  const { rows: questions } = await query('SELECT * FROM ai_agent_questions WHERE questionnaire_id = $1 ORDER BY sort_order, created_at', [form[0].id]);
  const allowedIds = new Set(questions.map((q) => q.id));
  const visibleQuestions = questions.filter((q) => questionIsVisible(q, answers, questions));
  for (const [id, value] of Object.entries(answers)) {
    const question = questions.find((q) => q.id === id);
    if (!question || !allowedIds.has(id)) throw badRequest('Answers include a question that is not in this agent questionnaire.');
    if (!visibleQuestions.includes(question)) continue;
    const empty = value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0);
    if (question.is_required && empty) throw badRequest(`Answer the required question: ${question.title}`);
    if (empty) continue;
    if (question.field_type === 'multiple_choice') {
      if (!Array.isArray(value) || value.some((v) => !question.answer_options.includes(v))) throw badRequest(`Choose valid options for: ${question.title}`);
    } else if (question.field_type === 'single_choice') {
      if (typeof value !== 'string' || !question.answer_options.includes(value)) throw badRequest(`Choose a valid option for: ${question.title}`);
    } else if (question.field_type === 'yes_no') {
      if (typeof value !== 'boolean') throw badRequest(`Enter yes or no for: ${question.title}`);
    } else if (question.field_type === 'number') {
      if (typeof value !== 'number' || !Number.isFinite(value)) throw badRequest(`Enter a number for: ${question.title}`);
    } else if (question.field_type === 'date') {
      if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) throw badRequest(`Enter a valid date for: ${question.title}`);
    } else if (question.field_type === 'url') {
      try { const u = new URL(value); if (!['https:', 'http:'].includes(u.protocol)) throw new Error(); } catch { throw badRequest(`Enter a valid website URL for: ${question.title}`); }
    } else if (question.field_type === 'file_upload') {
      if (typeof value !== 'string' || !value.startsWith('agent-file:')) throw badRequest(`Choose a private uploaded file for: ${question.title}`);
      const fileId = value.slice('agent-file:'.length);
      const { rows: file } = await client.query('SELECT id FROM ai_agent_files WHERE id=$1 AND agent_id=$2 AND uploaded_by=$3', [fileId, agentId, userId]);
      if (!file.length) throw badRequest(`Upload a private file for: ${question.title}`);
    } else if (typeof value !== 'string' || value.length > 12000) throw badRequest(`Enter a text response up to 12,000 characters for: ${question.title}`);
    const rules = question.validation || {};
    if (typeof value === 'string') {
      if (Number.isFinite(Number(rules.minLength)) && value.length < Number(rules.minLength)) throw badRequest(`${question.title} is too short.`);
      if (Number.isFinite(Number(rules.maxLength)) && value.length > Number(rules.maxLength)) throw badRequest(`${question.title} is too long.`);
      if (rules.pattern) {
        try { if (!new RegExp(String(rules.pattern)).test(value)) throw badRequest(`${question.title} does not match the required format.`); }
        catch (err) { if (err?.status) throw err; throw badRequest(`The validation rule for ${question.title} is not valid.`); }
      }
    }
    if (typeof value === 'number') {
      if (Number.isFinite(Number(rules.min)) && value < Number(rules.min)) throw badRequest(`${question.title} is below the minimum.`);
      if (Number.isFinite(Number(rules.max)) && value > Number(rules.max)) throw badRequest(`${question.title} is above the maximum.`);
    }
  }
  for (const q of visibleQuestions) if (q.is_required && (answers[q.id] == null || answers[q.id] === '' || (Array.isArray(answers[q.id]) && !answers[q.id].length))) throw badRequest(`Answer the required question: ${q.title}`);
  const safeAnswers = Object.fromEntries(Object.entries(answers).filter(([id]) => visibleQuestions.some((q) => q.id === id)));
  if (Buffer.byteLength(JSON.stringify(safeAnswers), 'utf8') > 100_000) throw badRequest('Your setup answers exceed the 100 KB limit.');
  const { rows } = await query(
    `INSERT INTO ai_agent_responses (user_id, agent_id, questionnaire_id, answers) VALUES ($1, $2, $3, $4::jsonb)
     ON CONFLICT (user_id, agent_id) DO UPDATE SET questionnaire_id = EXCLUDED.questionnaire_id, answers = EXCLUDED.answers, updated_at = now()
     RETURNING id, updated_at`, [userId, agentId, form[0].id, JSON.stringify(safeAnswers)],
  );
  await query(`UPDATE ai_agent_subscriptions SET execution_status = 'configured', updated_at = now() WHERE id = $1`, [sub[0].id]);
  return rows[0];
}

export async function activateAgentForMember(userId, agentId, active) {
  return withTransaction(async (client) => {
    await client.query('SELECT id FROM users WHERE id=$1 FOR UPDATE',[userId]);
    const { rows: subs } = await client.query(`SELECT s.* FROM ai_agent_subscriptions s WHERE s.user_id = $1 AND s.agent_id = $2 AND ${activeSql} FOR UPDATE`, [userId, agentId]);
    const sub = subs[0];
    if (!sub) throw forbidden('An active subscription is required.');
    if (active) {
      await requireSlot(userId,agentId,await passFor(userId,'workspace',client),client,true);
      const { rows: form } = await client.query(`SELECT id FROM ai_agent_questionnaires WHERE agent_id = $1 AND status = 'published'`, [agentId]);
      if (form.length) {
        const { rows: response } = await client.query('SELECT answers FROM ai_agent_responses WHERE user_id = $1 AND agent_id = $2 AND questionnaire_id = $3', [userId, agentId, form[0].id]);
        if (!response.length) throw badRequest('Complete the agent setup questionnaire before activating it.');
        await validateAnswers(agentId, userId, client);
      }
    }
    const { rows } = await client.query(`UPDATE ai_agent_subscriptions SET execution_status = $2, blueprint_version=coalesce(blueprint_version,(SELECT live_version FROM ai_agents WHERE id=agent_id)), updated_at = now() WHERE id = $1 RETURNING id, status, execution_status`, [sub.id, active ? 'active' : 'paused']);
    return rows[0];
  });
}

export async function getAgentExecution(userId, executionId) {
  const { rows } = await query(
    `SELECT e.id, e.conversation_id, e.agent_id, a.name AS agent_name, e.source, e.status, e.result_data, e.error_message,
            e.input_tokens, e.output_tokens, e.created_at, e.started_at, e.finished_at
       FROM ai_agent_executions e JOIN ai_agents a ON a.id = e.agent_id WHERE e.id = $1 AND e.user_id = $2 AND ai_access_basis(e.subscription_id) IS NOT NULL`, [executionId, userId],
  );
  return rows[0] || null;
}

export async function cancelAgentExecution(userId, executionId) {
  const { rows } = await query(
    `UPDATE ai_agent_executions SET partial_reply=NULL,status='cancelled',cancel_requested=true,finished_at=now()
      WHERE id = $1 AND user_id = $2 AND status IN ('queued', 'running') RETURNING id, status`, [executionId, userId],
  );
  if (!rows.length) throw notFound('Active agent execution not found.');
  return rows[0];
}

async function claimJobs(limit) {
  return withTransaction(async (client) => {
    await client.query(`UPDATE ai_agent_executions SET partial_reply=NULL,status = 'queued', started_at = NULL WHERE status = 'running' AND started_at < now() - interval '4 minutes' AND attempts < 2`);
    await client.query(`UPDATE ai_agent_executions SET partial_reply=NULL,status='failed', error_message='The worker stopped during execution. Please retry.', finished_at=now()
      WHERE status='running' AND started_at < now() - interval '4 minutes' AND attempts >= 2`);
    await client.query(`UPDATE ai_agent_executions SET partial_reply=NULL,status='cancelled', error_message='Queued task expired.', finished_at=now() WHERE status='queued' AND expires_at <= now()`);
    await client.query(`UPDATE ai_agent_executions e SET partial_reply=NULL,status='cancelled', error_message='Subscription is no longer active.', finished_at=now()
      WHERE e.status='queued' AND NOT EXISTS (SELECT 1 FROM ai_agent_subscriptions s WHERE s.id=e.subscription_id AND ${activeSql} AND s.user_id=e.user_id AND s.agent_id=e.agent_id AND s.execution_status='active')`);
    const { rows } = await client.query(`WITH selected AS (
      SELECT e.id FROM ai_agent_executions e JOIN ai_agent_subscriptions s ON s.id=e.subscription_id
      WHERE e.status = 'queued' AND e.expires_at > now() AND ${activeSql} AND s.user_id=e.user_id AND s.agent_id=e.agent_id AND s.execution_status='active'
      ORDER BY EXISTS (SELECT 1 FROM studio_passes p WHERE p.user_id=e.user_id AND p.kind='workspace' AND p.starts<=now() AND p.ends>now() AND p.stopped_at IS NULL AND p.plan->'options'->>'priority'='true') DESC,e.queued_at
      FOR UPDATE OF e SKIP LOCKED LIMIT $1
    ) UPDATE ai_agent_executions e SET status='running',attempts=e.attempts+1,started_at=now()
      FROM selected WHERE e.id=selected.id RETURNING e.*`, [limit]);
    return rows;
  });
}

async function runOne(job) {
  const f=await switches();
  if(!f.ai_chatbot || !f.ai_agents || (job.source!=='website' && !f.mcp_integration) ||
    (!f.ai_brain && job.request_data.chat?.documents?.length) ||
    (!f.voice_input && job.request_data.chat?.media && (await query("SELECT 1 FROM studio_chat_media WHERE user_id=$1 AND id=$2 AND mime LIKE 'audio/%'",[job.user_id,job.request_data.chat.media])).rowCount)){
    await query("UPDATE ai_agent_executions SET status='cancelled',partial_reply=NULL,finished_at=now(),error_message='Platform feature disabled.' WHERE id=$1 AND attempts=$2 AND status='running'",[job.id,job.attempts]);
    return;
  }
  job.request_data.useBrain &&= f.ai_brain;
  if(job.source==='website'){
    const pass=await passFor(job.user_id,'workspace');
    try{await requireSlot(job.user_id,job.agent_id,pass,{query})}catch{
      await query("UPDATE ai_agent_executions SET partial_reply=NULL,status='cancelled',finished_at=now() WHERE id=$1 AND attempts=$2",[job.id,job.attempts]);return;
    }
  }
  if(job.source==='website'&&job.pass_id&&(await passFor(job.user_id,'workspace'))?.id!==job.pass_id){
    await query("UPDATE ai_agent_executions SET partial_reply=NULL,status='cancelled',finished_at=now() WHERE id=$1 AND attempts=$2",[job.id,job.attempts]);return;
  }
  if(job.source!=='website'){
    const pass=await passFor(job.user_id,'mcp');
    if(!pass || pass.id!==job.pass_id || !(await mcpAgents(job.user_id,pass)).some(a=>a.agent_id===job.agent_id)
       || !(await query("SELECT 1 FROM mcp_connections c JOIN users u ON c.user_id=u.id WHERE c.id=$1 AND c.user_id=$2 AND c.status='active' AND c.account_version=u.token_version",[job.connection_id,job.user_id])).rowCount){
      await query("UPDATE ai_agent_executions SET partial_reply=NULL,status='cancelled', finished_at=now() WHERE id=$1 AND status='running' AND attempts=$2",[job.id,job.attempts]);
      return;
    }
  }
  const { rows: agents } = await query(`SELECT a.id,a.name,coalesce(v.prompt,a.system_prompt) AS system_prompt,
    coalesce(v.settings,a.execution_config) AS execution_config FROM ai_agents a LEFT JOIN ai_versions v
    ON v.id=$2 AND v.agent_id=a.id WHERE a.id=$1 AND a.status='published'`,[job.agent_id,job.version_id]);
  const agent = agents[0];
  const { rows: authorized } = await query(`SELECT id,share_brain,interview FROM ai_agent_subscriptions WHERE id=$1 AND user_id=$2 AND agent_id=$3
    AND ai_access_basis(id) IS NOT NULL AND execution_status='active'`, [job.subscription_id,job.user_id,job.agent_id]);
  if (!authorized.length || !agent || !(await query(`SELECT 1 FROM users u JOIN ai_agent_executions e ON e.user_id=u.id WHERE e.id=$1 AND u.is_active AND e.status='running'`,[job.id])).rowCount) {
    await query(`UPDATE ai_agent_executions SET partial_reply=NULL,status='cancelled',error_message='Subscription is no longer active.',finished_at=now() WHERE id=$1 AND status='running' AND attempts=$2`, [job.id,job.attempts]);
    return;
  }
  if (!agent?.system_prompt?.trim()) {
    await query(`UPDATE ai_agent_executions SET partial_reply=NULL,status = 'failed', error_message = $2, finished_at = now() WHERE id = $1`, [job.id, 'Agent private instructions are not configured. Contact the administrator.']);
    return;
  }
  try {
    const { task, answers: storedAnswers } = job.request_data;
    const answers = f.ai_brain ? await expandCustomerFileAnswers(job.user_id, job.agent_id, storedAnswers || {}) : {};
    const eligible=await query(`SELECT 1 FROM ai_agent_executions e JOIN ai_agent_subscriptions s ON s.id=e.subscription_id AND s.user_id=e.user_id AND s.agent_id=e.agent_id
      JOIN users u ON e.user_id=u.id JOIN ai_agents a ON a.id=e.agent_id WHERE e.id=$1 AND e.status='running' AND e.attempts=$2
      AND u.is_active AND a.status='published' AND s.execution_status='active' AND ${activeSql}`,[job.id,job.attempts]);
    if(!eligible.rowCount) {
      await query("UPDATE ai_agent_executions SET partial_reply=NULL,status='cancelled',finished_at=now() WHERE id=$1 AND status='running' AND attempts=$2",[job.id,job.attempts]);
      return;
    }
    if(job.request_data.projectId&&!authorized[0].share_brain)throw Error('Sharing revoked');
    job.request_data.useBrain &&= authorized[0].share_brain;
    const completion = await runBrain(job,agent,{...answers,interview:f.ai_brain?authorized[0].interview:{}});
    await withTransaction(async (client) => {
      const { rows } = await client.query('SELECT cancel_requested,status,attempts,ai_access_basis(subscription_id) AS access FROM ai_agent_executions WHERE id = $1 FOR UPDATE', [job.id]);
      if (rows[0]?.status!=='running' || rows[0].attempts!==job.attempts) return;
      if (rows[0]?.cancel_requested || !rows[0]?.access) {
        await client.query(`UPDATE ai_agent_executions SET partial_reply=NULL,status = 'cancelled', result_data = NULL, finished_at = now() WHERE id = $1`, [job.id]);
        return;
      }
      await client.query(
        `UPDATE ai_agent_executions SET partial_reply=NULL,chat_read_result=$8,status = 'succeeded', result_data = $2::jsonb, model = $3, provider = $4, input_tokens = $5, output_tokens = $6, cost_microusd = $7, finished_at = now() WHERE id = $1`,
        [job.id, JSON.stringify({ text: completion.text, ...completion.trace }), completion.model, completion.provider, completion.inputTokens, completion.outputTokens, completion.costMicrousd,completion.chatRead||null],
      );
      if (job.conversation_id) await client.query(`UPDATE ai_conversations SET
        summary=right(summary||$1,3000),updated_at=now() WHERE id=$2 AND user_id=$3 AND agent_id=$4`,
        ['\nRequest: '+task.slice(0,240)+'\nReply: '+completion.text.slice(0,480),job.conversation_id,job.user_id,job.agent_id]);
      await client.query(
        `INSERT INTO ai_agent_usage (execution_id, user_id, agent_id, subscription_id, input_tokens, output_tokens, cost_microusd)
         VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (execution_id) DO NOTHING`,
        [job.id, job.user_id, job.agent_id, job.subscription_id, completion.inputTokens, completion.outputTokens, completion.costMicrousd],
      );
    });
  } catch (err) {
    const message = err.publicMessage || (/timeout|abort/i.test(err.message) ? 'Agent execution timed out. Please try again.' : 'Agent execution failed. Please try again or contact support.');
    await query(`UPDATE ai_agent_executions SET partial_reply=NULL,status = 'failed', error_message = $2, finished_at = now() WHERE id = $1 AND status='running' AND attempts=$3`, [job.id, message,job.attempts]);
    console.error('[ghost-ai] execution failed', job.id, err.name);
  }
}

let workerRunning = false;
let workerTimer = null;
let documentTimer, retentionTimer;
export async function runAgentWorkerTick() {
  if (workerRunning) return 0;
  workerRunning = true;
  try {
    for (let attempt = 0; ; attempt++) {
      try {
        await recoverHolds();
        await advanceProject(enqueueAgentExecution).catch(err=>console.error('[studio] project transition failed',err.code));
        const claimed = await claimJobs(config.ghostAi.maxConcurrentJobs);
        await Promise.all(claimed.map(runOne));
        return claimed.length;
      } catch (err) {
        if (!['40P01', '55P03'].includes(err?.code) || attempt >= 3) throw err;
        console.warn(`[ghost-ai] worker tick lock contention (${err.code}); retrying (${attempt + 1}/3)`);
        await new Promise((resolve) => setTimeout(resolve, 100 * 2 ** attempt + Math.floor(Math.random() * 100)));
      }
    }
  } finally { workerRunning = false; }
}

export function startAgentWorker() {
  if (workerTimer) return;
  documentTimer=setInterval(()=>indexDocument().catch(()=>console.error('[ghost-ai] indexing failed')),3000);
  const cleanup=()=>applyRetention().catch(()=>console.error('[ghost-ai] retention failed'));
  retentionTimer=setInterval(cleanup,86400000);
  cleanup();
  workerTimer = setInterval(() => runAgentWorkerTick().catch((err) => console.error('[ghost-ai] worker tick failed', err.message)), 2000);
  workerTimer.unref?.();
  setTimeout(() => runAgentWorkerTick().catch((err) => console.error('[ghost-ai] worker startup failed', err.message)), 1500).unref?.();
}

export function stopAgentWorker() { clearInterval(documentTimer);clearInterval(retentionTimer);if (workerTimer) clearInterval(workerTimer); workerTimer = null; }

export async function customerUsage(userId) {
  const { rows } = await query(
    `SELECT a.id AS agent_id, a.name, s.id AS subscription_id, s.status, s.current_period_start, s.current_period_end, a.usage_limit,
            count(u.id)::int AS used, COALESCE(sum(u.input_tokens), 0)::int AS input_tokens,
            COALESCE(sum(u.output_tokens), 0)::int AS output_tokens
       FROM ai_agent_subscriptions s JOIN ai_agents a ON a.id = s.agent_id
       LEFT JOIN ai_agent_usage u ON u.subscription_id = s.id AND u.created_at>=coalesce(s.current_period_start,now()-interval '30 days')
      WHERE s.user_id = $1 GROUP BY a.id, s.id ORDER BY a.name`, [userId],
  );
  return rows;
}
