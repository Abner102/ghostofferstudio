import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { query, withTransaction } from '../db/pool.js';
import { ah, badRequest, conflict, forbidden, notFound, parse } from '../utils/http.js';
import { enqueueAgentExecution, cancelAgentExecution } from '../services/agent-engine.js';
import { passFor } from '../services/studio-billing.js';
import { requireSlot } from '../services/workforce.js';
import { pluginTool } from '../services/studio-plugins.js';
import { startProject } from '../services/projects.js';
import { sendEmail } from '../services/email.js';
import { audit } from '../services/audit.js';
import { routeWorkspaceRequest } from '../services/workspace-router.js';

const router = Router(),
  id = z.string().uuid(),
  offset = z.coerce.number().int().min(0).max(100000).default(0);
const one = async (sql, values, db = { query }) => {
  const record = (await db.query(sql, values)).rows[0];
  if (!record) throw notFound('Chat record unavailable.');
  return record;
};
const title = z.string().trim().min(1).max(100);
const onboarding = [
  ['company', 'What is your business called?'],
  ['description', 'What does your business do?'],
  ['products', 'What products or services do you offer?'],
  ['audience', 'Who are your customers?'],
  ['regions', 'Where do you serve customers?'],
  ['goals', 'What would you most like your business to achieve?'],
  ['challenges', 'What would you like your AI team to help you solve first?'],
];
const owned = `FROM ai_conversations c JOIN ai_agent_subscriptions s ON s.user_id=c.user_id AND s.agent_id=c.agent_id
 WHERE c.user_id=$1 AND ai_access_basis(s.id) IS NOT NULL`;
async function active(user, agent, db = { query }) {
  const pass = await passFor(user, 'workspace', db);
  if (!pass) throw forbidden('An active Workspace subscription is required.');
  await requireSlot(user, agent, pass, db);
  return pass;
}

async function onboardingState(user, db = { query }) {
  const pass = await passFor(user, 'workspace', db);
  if (!pass) throw forbidden('An active Workspace subscription is required.');
  await db.query('INSERT INTO ai_brains(user_id) VALUES($1) ON CONFLICT(user_id) DO NOTHING', [user]);
  await db.query('INSERT INTO studio_chat_onboarding(user_id) VALUES($1) ON CONFLICT(user_id) DO NOTHING', [user]);
  const { rows: [state] } = await db.query('SELECT status,step FROM studio_chat_onboarding WHERE user_id=$1', [user]);
  const { rows: [brain] } = await db.query('SELECT profile FROM ai_brains WHERE user_id=$1', [user]);
  let step = state.step;
  while (step < onboarding.length && String(brain.profile?.[onboarding[step][0]] || '').trim()) step++;
  const status = step >= onboarding.length ? 'complete' : state.status;
  if (step !== state.step || status !== state.status)
    await db.query('UPDATE studio_chat_onboarding SET step=$2,status=$3,updated_at=now() WHERE user_id=$1', [user, step, status]);
  return {
    status,
    step,
    total: onboarding.length,
    question: status === 'complete' ? null : onboarding[step][1],
    field: status === 'complete' ? null : onboarding[step][0],
  };
}

router.get('/onboarding', ah(async (req, res) => {
  res.json(await onboardingState(req.user.id));
}));

router.post('/onboarding', ah(async (req, res) => {
  const data = parse(z.object({
    step: z.number().int().min(0).max(6),
    answer: z.string().trim().max(2000).default(''),
    skip: z.boolean().default(false),
  }).strict(), req.body);
  if (!data.skip && !data.answer) throw badRequest('Write a short answer or skip this question.');
  const state = await withTransaction(async (client) => {
    await client.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [req.user.id]);
    const current = await onboardingState(req.user.id, client);
    if (current.status === 'complete') return current;
    if (current.step !== data.step) throw conflict('Your onboarding moved forward in another tab. Refresh to continue.');
    const [field] = onboarding[current.step];
    if (!data.skip) {
      await client.query(
        `UPDATE ai_brains SET profile=profile||jsonb_build_object($2::text,$3::text),updated_at=now() WHERE user_id=$1`,
        [req.user.id, field, data.answer],
      );
    }
    const next = current.step + 1;
    await client.query(
      `UPDATE studio_chat_onboarding SET step=$2,status=CASE WHEN $2=7 THEN 'complete' ELSE 'in_progress' END,updated_at=now() WHERE user_id=$1`,
      [req.user.id, next],
    );
    return onboardingState(req.user.id, client);
  });
  await audit(req, 'brain.onboarding_answered', 'account', req.user.id, { step: data.step, skipped: data.skip });
  res.json(state);
}));

router.post('/initialize', ah(async (req, res) => {
  const { agent } = parse(z.object({ agent: id }).strict(), req.body);
  await active(req.user.id, agent);
  const { rows: [sub] } = await query(`SELECT s.id,s.interview,a.name FROM ai_agent_subscriptions s
    JOIN ai_agents a ON a.id=s.agent_id WHERE s.user_id=$1 AND s.agent_id=$2
    AND s.execution_status='active' AND ai_access_basis(s.id) IS NOT NULL`, [req.user.id, agent]);
  if (!sub) throw forbidden('This AI employee is not active on your Workspace plan.');
  const onboardingKey = 'agent-onboarding-' + agent;
  const status = sub.interview?.onboarding_status || '';
  if (['ready', 'skipped'].includes(status)) return res.json({ ready: true, status });
  const { rows: [prior] } = await query(`SELECT id,conversation_id,status FROM ai_agent_executions
    WHERE user_id=$1 AND agent_id=$2 AND idempotency_key=$3`, [req.user.id, agent, onboardingKey]);
  if (prior) return res.json({ ...prior, started: true, status: status || 'started' });
  const { rows: [existing] } = await query(`SELECT id FROM ai_conversations WHERE user_id=$1 AND agent_id=$2
    AND archived_at IS NULL ORDER BY updated_at DESC LIMIT 1`, [req.user.id, agent]);
  if (existing) return res.json({ ready: true, status: 'ready', conversation_id: existing.id });
  const task = `Begin your first conversational setup with this customer. Introduce yourself using the role and purpose in your private setup instructions. Use the role-specific onboarding questions, business information requirements, workflows, and permissions from your setup-folder template. Ask only the single most useful first question, in a friendly concise way. Do not present a form or ask a generic questionnaire. Do not perform external actions. Use the conversation to learn the customer's context over time and ask a relevant follow-up only when needed.`;
  const job = await enqueueAgentExecution({
    userId: req.user.id,
    agentId: agent,
    source: 'website',
    task,
    chat: { onboarding: true },
    idempotency_key: onboardingKey,
  });
  await query(`UPDATE ai_agent_subscriptions SET interview=interview||jsonb_build_object('onboarding_status','started'),updated_at=now()
    WHERE user_id=$1 AND agent_id=$2 AND id=$3`, [req.user.id, agent, sub.id]);
  await query(`UPDATE ai_conversations SET title=$3 WHERE id=$1 AND user_id=$2`, [job.conversation_id, req.user.id, sub.name + ' setup']);
  res.status(202).json({ ...job, started: true, status: 'started' });
}));

router.post('/onboarding/complete', ah(async (req, res) => {
  const { agent, skipped = false } = parse(z.object({ agent: id, skipped: z.boolean().default(false) }).strict(), req.body);
  const state = skipped ? 'skipped' : 'ready';
  const { rowCount } = await query(`UPDATE ai_agent_subscriptions SET
    interview=interview||jsonb_build_object('onboarding_status',$3::text,'onboarding_updated_at',now()::text),updated_at=now()
    WHERE user_id=$1 AND agent_id=$2 AND execution_status='active' AND ai_access_basis(id) IS NOT NULL`,
  [req.user.id, agent, state]);
  if (!rowCount) throw forbidden('This AI employee is not active on your Workspace plan.');
  await audit(req, 'workspace.agent_onboarding', 'subscription', agent, { status: state });
  res.json({ status: state });
}));

router.get(
  '/threads',
  ah(async (req, res) => {
    const { agent, q, archive, skip } = parse(
      z.object({
        agent: id.optional(),
        q: z.string().trim().max(160).default(''),
        archive: z.enum(['0', '1']).default('0'),
        skip: offset,
      }),
      req.query,
    );
    const { rows } = await query(
      `SELECT c.id,c.title,c.updated_at,c.archived_at,c.agent_id,a.name AS agent_name
  FROM ai_conversations c JOIN ai_agent_subscriptions s ON s.user_id=c.user_id AND s.agent_id=c.agent_id
  JOIN ai_agents a ON a.id=c.agent_id WHERE c.user_id=$1 AND ai_access_basis(s.id) IS NOT NULL
  AND ($2::uuid IS NULL OR c.agent_id=$2) AND (c.archived_at IS NOT NULL)=$3
  AND ($4='' OR strpos(lower(c.title),lower($4))>0 OR EXISTS(
   SELECT FROM ai_agent_executions e WHERE e.user_id=$1 AND e.conversation_id=c.id AND
    strpos(lower(coalesce(e.request_data->>'task','')||' '||coalesce(e.result_data->>'text','')),lower($4))>0))
  ORDER BY c.updated_at DESC,c.id LIMIT 26 OFFSET $5`,
      [req.user.id, agent || null, archive === '1', q, skip],
    );
    res.json({ items: rows.slice(0, 25), more: rows.length > 25 });
  }),
);

router.get(
  '/threads/:id',
  ah(async (req, res) => {
    const args = [req.user.id, parse(id, req.params.id)];
    const thread = await one(`SELECT c.id,c.title,c.agent_id,c.archived_at ${owned} AND c.id=$2`, args);
    const { rows } = await query(
      `SELECT e.id,e.created_at,e.source,e.status,e.error_message,e.input_tokens,e.output_tokens,
 CASE WHEN e.request_data->'chat'->>'onboarding'='true' THEN NULL
 ELSE coalesce(e.request_data->'chat'->>'objective',e.request_data->>'task') END AS message,
 (e.request_data->'chat'->>'onboarding'='true') AS onboarding,e.result_data->>'text' AS reply,
 e.request_data->'chat'->'documents' AS documents,e.request_data->'chat'->'plugin' AS plugin,e.request_data->>'projectId' AS project,
 e.result_data->'tools' AS tools,e.chat_read_result AS integration,
 (SELECT json_agg(json_build_object('recipient',m.recipient,'subject',m.subject,'status',coalesce(l.delivery_status,l.status,m.status)) ORDER BY m.created_at DESC)
  FROM studio_chat_mail m LEFT JOIN email_logs l ON l.user_id=m.user_id AND l.template='chat:'||m.id
  WHERE m.user_id=$1 AND m.execution_id=e.id AND m.status<>'draft') AS emails
 FROM ai_agent_executions e WHERE user_id=$1 AND conversation_id=$2 ORDER BY created_at DESC,id LIMIT 31 OFFSET $3`,
      [...args, parse(offset, req.query.skip)],
    );
    const projects = (
      await query(
        `SELECT id,objective,state,step,plan,results,issue,execution_id FROM studio_projects WHERE user_id=$1 AND conversation_id=$2 ORDER BY created_at DESC LIMIT 20`,
        args,
      )
    ).rows;
    res.json({ ...thread, turns: rows.slice(0, 30).reverse(), more: rows.length > 30, projects });
  }),
);

router.patch(
  '/threads/:id',
  ah(async (req, res) => {
    const cid = parse(id, req.params.id),
      data = parse(z.union([z.object({ title }).strict(), z.object({ archived: z.boolean() }).strict()]), req.body);
    const args = [req.user.id, cid];
    await withTransaction(async (c) => {
      await one('SELECT c.id ' + owned + ' AND c.id=$2 FOR UPDATE OF c', args, c);
      if (data.archived) await idle(c, args);
      await c.query(
        data.title
          ? 'UPDATE ai_conversations SET title=$3 WHERE user_id=$1 AND id=$2'
          : 'UPDATE ai_conversations SET archived_at=CASE WHEN $3 THEN now() ELSE NULL END WHERE user_id=$1 AND id=$2',
        [...args, data.title || data.archived],
      );
    });
    res.json({ ok: true });
  }),
);

async function idle(c, args) {
  const { rowCount } = await c.query(
    `SELECT 1 FROM ai_agent_executions WHERE user_id=$1 AND conversation_id=$2 AND status IN ('queued','running')
  UNION ALL SELECT 1 FROM studio_projects WHERE user_id=$1 AND conversation_id=$2 AND state='running'`,
    args,
  );
  if (rowCount) throw badRequest('Stop the active task first.');
}
router.delete(
  '/threads/:id',
  ah(async (req, res) => {
    const args = [req.user.id, parse(id, req.params.id)];
    await withTransaction(async (c) => {
      await one('SELECT c.id ' + owned + ' AND c.id=$2 FOR UPDATE OF c', args, c);
      await idle(c, args);
      await c.query(
        `DELETE FROM studio_chat_mail WHERE user_id=$1 AND execution_id IN
     (SELECT id FROM ai_agent_executions WHERE user_id=$1 AND conversation_id=$2)`,
        args,
      );
      // Retain metering and billing records, remove chat content.
      await c.query(
        `UPDATE ai_agent_executions SET request_data='{}',result_data=NULL,chat_read_result=NULL,partial_reply=NULL,conversation_id=NULL
      WHERE user_id=$1 AND conversation_id=$2`,
        args,
      );
      await c.query('DELETE FROM ai_conversations WHERE user_id=$1 AND id=$2', args);
    });
    await audit(req, 'chat.delete', 'conversation', args[1], {});
    res.json({ ok: true });
  }),
);

router.post(
  '/send',
  ah(async (req, res) => {
    const d = parse(
      z
        .object({
          agent: id.optional(),
          conversation_id: id.optional(),
          request_key: id,
          task: z.string().trim().min(1).max(12000),
          documents: z.array(id).max(3).default([]),
          specialists: z.array(id).max(9).default([]),
          plugin: z
            .object({ connection_id: id, operation: z.string().max(50), input: z.string().max(250).optional() })
            .optional(),
        })
        .strict(),
      req.body,
    );
    const user = req.user.id;
    let agent = d.agent;
    if (d.conversation_id) {
      const thread = await one(`SELECT c.agent_id ${owned} AND c.id=$2`, [user, d.conversation_id]);
      if (agent && agent !== thread.agent_id) throw forbidden('Continue this conversation with its assigned specialist.');
      agent = thread.agent_id;
    }
    if (!agent) {
      const route = await routeWorkspaceRequest(user, d.task);
      if (route.unavailable || route.clarification) return res.json(route);
      agent = route.agent_id;
    }
    await active(user, agent);
    if (d.specialists.length) {
      if (d.documents.length || d.plugin) throw badRequest('Share findings with the team through the Business Brain.');
      if (d.task.length > 5000) throw badRequest('Keep a project brief under 5,000 characters.');
      const project = await startProject(user, { ...d, agent, lead: agent, objective: d.task });
      return res.status(202).json({ ...project, team: true, agent_id: agent });
    }
    if (d.plugin) {
      const tools = await pluginTool(user, agent, null, 'workspace');
      if (!tools.some((t) => t.connection_id === d.plugin.connection_id && t.operation === d.plugin.operation))
        throw forbidden('Integration unavailable.');
    }
    const job = await enqueueAgentExecution({
      userId: user,
      agentId: agent,
      source: 'website',
      task: d.task,
      conversation_id: d.conversation_id,
      chat: { documents: d.documents, plugin: d.plugin || null },
      idempotency_key: 'chat-' + d.request_key,
    });
    if (d.conversation_id) {
      const { rows: [initialization] } = await query(`SELECT s.id,s.interview,a.slug FROM ai_conversations c
        JOIN ai_agent_subscriptions s ON s.user_id=c.user_id AND s.agent_id=c.agent_id
        JOIN ai_agents a ON a.id=c.agent_id
        WHERE c.user_id=$1 AND c.id=$2 AND c.agent_id=$3 AND ai_access_basis(s.id) IS NOT NULL
        AND s.interview->>'onboarding_status' IN ('started','learning')
        AND EXISTS(SELECT FROM ai_agent_executions o WHERE o.user_id=c.user_id AND o.agent_id=c.agent_id
          AND o.conversation_id=c.id AND o.request_data->'chat'->>'onboarding'='true')`, [user, d.conversation_id, agent]);
      if (initialization) {
        await withTransaction(async (client) => {
          await client.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [user]);
          const { rows: [locked] } = await client.query('SELECT interview FROM ai_agent_subscriptions WHERE id=$1 AND user_id=$2 FOR UPDATE',
            [initialization.id, user]);
          if (locked?.interview?.onboarding_last_request === d.request_key) return;
          const previous = locked?.interview?.onboarding_context || '';
          const context = (previous + `\nCustomer: ${d.task.slice(0, 2000)}`).slice(-12000);
          await client.query(`UPDATE ai_agent_subscriptions SET interview=interview||jsonb_build_object(
            'onboarding_status','learning','onboarding_context',$3::text,'onboarding_last_request',$4::text),updated_at=now() WHERE id=$1 AND user_id=$2`,
          [initialization.id, user, context, d.request_key]);
          const { rows: [brain] } = await client.query('SELECT profile,memory_enabled FROM ai_brains WHERE user_id=$1 FOR UPDATE', [user]);
          const profile = brain?.profile || {};
          const agentContext = { ...(profile.agent_context || {}), [initialization.slug]: context };
          await client.query(`UPDATE ai_brains SET profile=jsonb_set(profile,'{agent_context}',$2::jsonb,true),updated_at=now()
            WHERE user_id=$1`, [user, JSON.stringify(agentContext)]);
          if (brain?.memory_enabled) {
            await client.query(`INSERT INTO ai_memories(user_id,agent_id,key,value) VALUES($1,$2,'onboarding_context',$3)
              ON CONFLICT(user_id,agent_id,key) DO UPDATE SET value=excluded.value,updated_at=now()`,
            [user, agent, context]);
          }
        });
      }
    }
    res.status(202).json({ ...job, agent_id: agent });
  }),
);

router.post(
  '/stop',
  ah(async (req, res) => {
    res.json(await cancelAgentExecution(req.user.id, parse(id, req.body.id)));
  }),
);

// Short, resumable authenticated streams work across API and worker processes.
// The worker publishes sanitized snapshots, never raw provider events.
router.get(
  '/stream/:id',
  ah(async (req, res) => {
    const args = [req.user.id, parse(id, req.params.id)];
    res.set({
      'Content-Type': 'application/x-ndjson',
      'Cache-Control': 'private,no-store,no-transform',
      'X-Accel-Buffering': 'no',
    });
    const until = Date.now() + 24000;
    let previous = '';
    while (!res.destroyed && Date.now() < until) {
      const {
        rows: [record],
      } = await query(
        `SELECT e.status,CASE WHEN e.status='running' THEN e.partial_reply END AS text
    FROM ai_agent_executions e JOIN users u ON u.id=e.user_id JOIN ai_agent_subscriptions s ON s.id=e.subscription_id
    WHERE e.user_id=$1 AND e.id=$2 AND u.is_active AND s.user_id=u.id AND ai_access_basis(s.id) IS NOT NULL
    AND e.source='website' AND e.conversation_id IS NOT NULL AND s.execution_status='active'
    AND (e.request_data->>'useBrain' IS DISTINCT FROM 'true' OR s.share_brain)
    AND ((u.role='super_admin' AND e.pass_id IS NULL) OR EXISTS(SELECT FROM studio_passes p WHERE p.id=e.pass_id AND p.user_id=e.user_id
      AND p.starts<=now() AND p.ends>now() AND p.stopped_at IS NULL))`,
        args,
      );
      if (!record) {
        if (!res.headersSent) throw notFound();
        break;
      }
      const payload = JSON.stringify(record);
      if (payload !== previous) {
        res.write(payload + '\n');
        previous = payload;
      }
      if (!['queued', 'running'].includes(record.status)) break;
      await new Promise((r) => setTimeout(r, record.status === 'running' ? 300 : 700));
    }
    res.end();
  }),
);

router.post(
  '/draft',
  ah(async (req, res) => {
    const { execution, recipient, subject, body } = parse(
      z
        .object({
          execution: id,
          recipient: z.string().trim().email().max(254),
          subject: z
            .string()
            .trim()
            .min(1)
            .max(160)
            .regex(/^[^\r\n]+$/),
          body: z.string().trim().min(1).max(64000),
        })
        .strict(),
      req.body,
    );
    const { agent_id } = await one(
      `SELECT agent_id FROM ai_agent_executions WHERE user_id=$1 AND id=$2 AND source='website'
    AND status='succeeded' AND conversation_id IS NOT NULL AND ai_access_basis(subscription_id) IS NOT NULL`,
      [req.user.id, execution],
    );
    await active(req.user.id, agent_id);
    const draft = await one(
      `INSERT INTO studio_chat_mail(id,user_id,execution_id,recipient,subject,body) VALUES($1,$2,$3,$4,$5,$6)
   RETURNING id,recipient,subject,body`,
      [randomUUID(), req.user.id, execution, recipient, subject, body],
    );
    res.json(draft);
  }),
);
router.post(
  '/approve',
  ah(async (req, res) => {
    const { draft } = parse(z.object({ draft: id, approved: z.literal(true) }).strict(), req.body);
    const user = req.user.id;
    const mail = await withTransaction(async (c) => {
      await c.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [user]);
      const m = await one(
        `SELECT m.*,e.agent_id FROM studio_chat_mail m JOIN ai_agent_executions e ON e.id=m.execution_id AND e.user_id=m.user_id
    WHERE m.user_id=$1 AND m.id=$2 AND m.status='draft' AND m.created_at>now()-interval '30 minutes' FOR UPDATE OF m`,
        [user, draft],
        c,
      );
      const pass = await active(user, m.agent_id, c);
      if (pass.plan.trial && m.recipient.toLowerCase() !== req.user.email.toLowerCase())
        throw forbidden('Trial briefings can only go to your account.');
      const { n } = await one(
        `SELECT count(*) AS n FROM (SELECT id::text FROM studio_chat_mail WHERE user_id=$1 AND sent_at>now()-interval '24 hours'
       UNION SELECT substring(template FROM 6) FROM email_logs WHERE user_id=$1 AND template LIKE 'chat:%' AND created_at>now()-interval '24 hours') AS recent`,
        [user],
        c,
      );
      if (n >= 20) throw forbidden('Daily Workspace email limit reached.');
      await c.query("UPDATE studio_chat_mail SET status='sending',sent_at=now() WHERE id=$1 AND user_id=$2", [
        draft,
        user,
      ]);
      return m;
    });
    await audit(req, 'chat.email.approved', 'studio_chat_mail', draft, { execution: mail.execution_id });
    let status = 'failed';
    try {
      status = await sendEmail({
        to: mail.recipient,
        subject: mail.subject,
        text: mail.body,
        userId: user,
        template: 'chat:' + draft,
        idempotencyKey: 'chat-' + draft,
      });
    } finally {
      await query("UPDATE studio_chat_mail SET status=$3,body='' WHERE id=$1 AND user_id=$2", [draft, user, status]);
    }
    res.json({ status });
  }),
);
export default router;
