import { config } from '../config.js';
import { query, withTransaction } from '../db/pool.js';
import { badRequest, forbidden, notFound } from '../utils/http.js';
import { expandCustomerFileAnswers } from './agent-files.js';
import { executeWithModelProvider } from './ai-provider.js';

const activeSql = `s.status IN ('active', 'trialing') AND (s.current_period_end IS NULL OR s.current_period_end > now())`;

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
    `SELECT a.id, a.slug, a.name, a.description, a.icon, a.cover_url, a.capabilities, a.price_minor, a.currency,
            a.billing_period, a.trial_days, a.usage_limit, f.id AS folder_id, f.name AS folder_name,
            s.id AS subscription_id, s.status AS subscription_status, s.current_period_end, s.cancel_at_period_end
       FROM ai_agents a LEFT JOIN ai_agent_folders f ON f.id = a.folder_id
       LEFT JOIN ai_agent_subscriptions s ON s.agent_id = a.id AND s.user_id = $2
      WHERE a.id = $1 AND a.status = 'published'`, [agentId, userId],
  );
  return rows[0] || null;
}

async function validateAnswers(agentId, userId, client) {
  const q = await client.query(
    `SELECT qn.id AS questionnaire_id, qn.status, q.id, q.field_type, q.title, q.is_required, q.answer_options, q.validation, q.conditional_visibility
       FROM ai_agent_questionnaires qn LEFT JOIN ai_agent_questions q ON q.questionnaire_id = qn.id
      WHERE qn.agent_id = $1 ORDER BY q.sort_order, q.created_at`, [agentId],
  );
  const published = q.rows.filter((row) => row.status === 'published');
  if (!published.length) return {};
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

export async function enqueueAgentExecution({ userId, agentId, source, task }) {
  const cleanTask = String(task || '').trim();
  if (!cleanTask || cleanTask.length > 12000) throw badRequest('Enter an instruction up to 12,000 characters.');
  const id = await withTransaction(async (client) => {
    const { rows: agentRows } = await client.query('SELECT id, status, usage_limit FROM ai_agents WHERE id = $1 FOR SHARE', [agentId]);
    const agent = agentRows[0];
    if (!agent || agent.status !== 'published') throw notFound('Agent not found.');
    const { rows: subs } = await client.query(
      `SELECT s.* FROM ai_agent_subscriptions s WHERE s.user_id = $1 AND s.agent_id = $2 AND ${activeSql} AND s.execution_status = 'active' FOR UPDATE`, [userId, agentId],
    );
    const subscription = subs[0];
    if (!subscription) throw forbidden('An active agent subscription is required.');
    if (agent.usage_limit != null) {
      const { rows } = await client.query('SELECT count(*)::int AS n FROM ai_agent_usage WHERE subscription_id = $1 AND created_at >= COALESCE($2::timestamptz, now() - interval \'30 days\')', [subscription.id, subscription.current_period_start]);
      if (rows[0].n >= agent.usage_limit) throw forbidden('This agent has reached its execution limit for the current billing period.');
    }
    const answers = await validateAnswers(agentId, userId, client);
    const { rows } = await client.query(
      `INSERT INTO ai_agent_executions (user_id, agent_id, subscription_id, source, request_data)
       VALUES ($1, $2, $3, $4, $5::jsonb) RETURNING id`,
      [userId, agentId, subscription.id, source, JSON.stringify({ task: cleanTask, answers })],
    );
    return rows[0].id;
  });
  return { id, status: 'queued' };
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
    const { rows: subs } = await client.query(`SELECT s.* FROM ai_agent_subscriptions s WHERE s.user_id = $1 AND s.agent_id = $2 AND ${activeSql} FOR UPDATE`, [userId, agentId]);
    const sub = subs[0];
    if (!sub) throw forbidden('An active subscription is required.');
    if (active) {
      const { rows: form } = await client.query(`SELECT id FROM ai_agent_questionnaires WHERE agent_id = $1 AND status = 'published'`, [agentId]);
      if (form.length) {
        const { rows: response } = await client.query('SELECT answers FROM ai_agent_responses WHERE user_id = $1 AND agent_id = $2 AND questionnaire_id = $3', [userId, agentId, form[0].id]);
        if (!response.length) throw badRequest('Complete the agent setup questionnaire before activating it.');
        await validateAnswers(agentId, userId, client);
      }
    }
    const { rows } = await client.query(`UPDATE ai_agent_subscriptions SET execution_status = $2, updated_at = now() WHERE id = $1 RETURNING id, status, execution_status`, [sub.id, active ? 'active' : 'paused']);
    return rows[0];
  });
}

export async function getAgentExecution(userId, executionId) {
  const { rows } = await query(
    `SELECT e.id, e.agent_id, a.name AS agent_name, e.source, e.status, e.result_data, e.error_message, e.model,
            e.input_tokens, e.output_tokens, e.created_at, e.started_at, e.finished_at
       FROM ai_agent_executions e JOIN ai_agents a ON a.id = e.agent_id WHERE e.id = $1 AND e.user_id = $2`, [executionId, userId],
  );
  return rows[0] || null;
}

export async function cancelAgentExecution(userId, executionId) {
  const { rows } = await query(
    `UPDATE ai_agent_executions SET status = CASE WHEN status = 'queued' THEN 'cancelled' ELSE status END,
       cancel_requested = TRUE, finished_at = CASE WHEN status = 'queued' THEN now() ELSE finished_at END
      WHERE id = $1 AND user_id = $2 AND status IN ('queued', 'running') RETURNING id, status`, [executionId, userId],
  );
  if (!rows.length) throw notFound('Active agent execution not found.');
  return rows[0];
}

async function claimOne() {
  return withTransaction(async (client) => {
    await client.query(`UPDATE ai_agent_executions SET status = 'queued', started_at = NULL WHERE status = 'running' AND started_at < now() - interval '4 minutes' AND attempts < 2`);
    await client.query(`UPDATE ai_agent_executions SET status='failed', error_message='The worker stopped during execution. Please retry.', finished_at=now()
      WHERE status='running' AND started_at < now() - interval '4 minutes' AND attempts >= 2`);
    await client.query(`UPDATE ai_agent_executions SET status='cancelled', error_message='Queued task expired.', finished_at=now() WHERE status='queued' AND expires_at <= now()`);
    await client.query(`UPDATE ai_agent_executions e SET status='cancelled', error_message='Subscription is no longer active.', finished_at=now()
      WHERE e.status='queued' AND NOT EXISTS (SELECT 1 FROM ai_agent_subscriptions s WHERE s.id=e.subscription_id AND s.status IN ('active','trialing')
        AND (s.current_period_end IS NULL OR s.current_period_end > now()) AND s.execution_status='active')`);
    const { rows } = await client.query(`SELECT e.id FROM ai_agent_executions e JOIN ai_agent_subscriptions s ON s.id=e.subscription_id
      WHERE e.status = 'queued' AND e.expires_at > now() AND s.status IN ('active','trialing')
        AND (s.current_period_end IS NULL OR s.current_period_end > now()) AND s.execution_status='active'
      ORDER BY e.queued_at FOR UPDATE OF e SKIP LOCKED LIMIT 1`);
    if (!rows.length) return null;
    const { rows: claimed } = await client.query(`UPDATE ai_agent_executions SET status = 'running', attempts = attempts + 1, started_at = now() WHERE id = $1 RETURNING *`, [rows[0].id]);
    return claimed[0];
  });
}

async function runOne(job) {
  const { rows: agents } = await query('SELECT id, name, system_prompt, execution_config FROM ai_agents WHERE id = $1', [job.agent_id]);
  const agent = agents[0];
  const { rows: authorized } = await query(`SELECT id FROM ai_agent_subscriptions WHERE id=$1 AND user_id=$2 AND agent_id=$3
    AND status IN ('active','trialing') AND (current_period_end IS NULL OR current_period_end>now()) AND execution_status='active'`, [job.subscription_id,job.user_id,job.agent_id]);
  if (!authorized.length) {
    await query(`UPDATE ai_agent_executions SET status='cancelled',error_message='Subscription is no longer active.',finished_at=now() WHERE id=$1`, [job.id]);
    return;
  }
  if (!agent?.system_prompt?.trim()) {
    await query(`UPDATE ai_agent_executions SET status = 'failed', error_message = $2, finished_at = now() WHERE id = $1`, [job.id, 'Agent private instructions are not configured. Contact the administrator.']);
    return;
  }
  try {
    const { task, answers: storedAnswers } = job.request_data;
    const answers = await expandCustomerFileAnswers(job.user_id, job.agent_id, storedAnswers || {});
    const completion = await executeWithModelProvider({ job, agent, task, setup: answers });
    await withTransaction(async (client) => {
      const { rows } = await client.query('SELECT cancel_requested FROM ai_agent_executions WHERE id = $1 FOR UPDATE', [job.id]);
      if (rows[0]?.cancel_requested) {
        await client.query(`UPDATE ai_agent_executions SET status = 'cancelled', result_data = NULL, finished_at = now() WHERE id = $1`, [job.id]);
        return;
      }
      await client.query(
        `UPDATE ai_agent_executions SET status = 'succeeded', result_data = $2::jsonb, model = $3, provider = $4, input_tokens = $5, output_tokens = $6, cost_microusd = $7, finished_at = now() WHERE id = $1`,
        [job.id, JSON.stringify({ text: completion.text }), completion.model, completion.provider, completion.inputTokens, completion.outputTokens, completion.costMicrousd],
      );
      await client.query(
        `INSERT INTO ai_agent_usage (execution_id, user_id, agent_id, subscription_id, input_tokens, output_tokens, cost_microusd)
         VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (execution_id) DO NOTHING`,
        [job.id, job.user_id, job.agent_id, job.subscription_id, completion.inputTokens, completion.outputTokens, completion.costMicrousd],
      );
    });
  } catch (err) {
    const message = /timeout|abort/i.test(err.message) ? 'Agent execution timed out. Please try again.' : 'Agent execution failed. Please try again or contact support.';
    await query(`UPDATE ai_agent_executions SET status = 'failed', error_message = $2, finished_at = now() WHERE id = $1`, [job.id, message]);
    console.error('[ghost-ai] execution failed', job.id, err.message);
  }
}

let workerRunning = false;
let workerTimer = null;
export async function runAgentWorkerTick() {
  if (workerRunning) return 0;
  workerRunning = true;
  try {
    const jobs = await Promise.all(Array.from({ length: config.ghostAi.maxConcurrentJobs }, () => claimOne()));
    const claimed = jobs.filter(Boolean);
    await Promise.all(claimed.map(runOne));
    return claimed.length;
  } finally { workerRunning = false; }
}

export function startAgentWorker() {
  if (workerTimer) return;
  workerTimer = setInterval(() => runAgentWorkerTick().catch((err) => console.error('[ghost-ai] worker tick failed', err.message)), 2000);
  workerTimer.unref?.();
  setTimeout(() => runAgentWorkerTick().catch((err) => console.error('[ghost-ai] worker startup failed', err.message)), 1500).unref?.();
}

export function stopAgentWorker() { if (workerTimer) clearInterval(workerTimer); workerTimer = null; }

export async function customerUsage(userId) {
  const { rows } = await query(
    `SELECT a.id AS agent_id, a.name, s.id AS subscription_id, s.status, s.current_period_start, s.current_period_end, a.usage_limit,
            count(u.id)::int AS used, COALESCE(sum(u.input_tokens), 0)::int AS input_tokens,
            COALESCE(sum(u.output_tokens), 0)::int AS output_tokens
       FROM ai_agent_subscriptions s JOIN ai_agents a ON a.id = s.agent_id
       LEFT JOIN ai_agent_usage u ON u.subscription_id = s.id AND (s.current_period_start IS NULL OR u.created_at >= s.current_period_start)
      WHERE s.user_id = $1 GROUP BY a.id, s.id ORDER BY a.name`, [userId],
  );
  return rows;
}
