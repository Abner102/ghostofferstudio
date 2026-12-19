import workspaceChat from './workspace-chat.js';
import { startProject, decideProject } from '../services/projects.js';
import { workforce } from '../services/workforce.js';
import { brand, tierFor } from '../services/intelligence.js';
import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db/pool.js';
import { ah, badRequest, parse, notFound, forbidden } from '../utils/http.js';
import { audit } from '../services/audit.js';
import {
  AI_PROVIDERS,
  workspaceModel,
  nativeModels,
  testModel,
  modelCredentials,
  enabledProviders,
  selectUsableNativeModel,
  invokeStudioModel,
} from '../services/ai-provider.js';
import {
  mcpAgents,
  storefront,
  checkout,
  verifyStudio,
  passFor,
  addSelection,
  refundStudio,
  provisionSuperAdminAgents,
  provision,
  paymentEnforcement,
  quote,
} from '../services/studio-billing.js';
import { catalog, begin, finish, permissions, plugins } from '../services/studio-plugins.js';
import { analyze, metrics } from '../services/studio-advisor.js';

export const studio = Router(),
  adminStudio = Router();
const id = z.string().uuid(),
  code = z.string().regex(/^[a-z][a-z0-9-]{1,48}$/);
const provider = z.enum(Object.keys(plugins)),
  name = z.string().trim().min(1).max(100);
const count = z.number().int().min(0).max(1000000000),
  positive = count.min(1);
const rows = async (sql, args = []) => (await query(sql, args)).rows;
const one = async (sql, args) => {
  const [r] = await rows(sql, args);
  if (!r) throw notFound();
  return r;
};
for (const router of [studio, adminStudio])
  router.use((req, res, next) => {
    res.set('Cache-Control', 'private,no-store');
    next();
  });
studio.use('/chat',workspaceChat);
adminStudio.post('/assistant', ah(async (req, res) => {
  if (req.user.role !== 'super_admin') throw forbidden();
  const { message, history } = parse(z.object({
    message: z.string().trim().min(1).max(3000),
    history: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().max(3000) }).strict()).max(10).default([]),
  }).strict(), req.body);
  const configuredModels = await rows(`${nativeModels} AND m.enabled ORDER BY CASE t.code WHEN 'basic' THEN 0 WHEN 'pro' THEN 1 ELSE 2 END,m.priority`);
  const model = selectUsableNativeModel(configuredModels, await enabledProviders());
  if (!model) throw forbidden('Chat is temporarily unavailable. Please try again later.');
  const usage = await withTransaction(async (client) => {
    await client.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [req.user.id]);
    const { rows: [usage] } = await client.query(`INSERT INTO studio_admin_chat_usage(user_id,usage_date,requests)
      VALUES($1,current_date,1) ON CONFLICT(user_id,usage_date) DO UPDATE SET requests=studio_admin_chat_usage.requests+1
      RETURNING requests`, [req.user.id]);
    if (Number(usage.requests) > 20) throw forbidden('Your free Admin Assistant limit is 20 messages per day. Try again tomorrow.');
    return usage.requests;
  });
  const system = `You are the private Ghost Offers Studio chatbot. Speak naturally and help with general questions, writing, explanations, planning and problem solving. Also help the Super Admin understand the Ghost Offers Studio dashboard in plain language. You cannot see or change live account settings, access customer data, send messages, or perform external actions; explain when the admin needs to take an action. Never request passwords, API keys or tokens. Platform guide: Admin People manages accounts and memberships; Subscription Management contains existing customer billing controls; AI Model Management configures the model used by this chatbot; Business Brain Management administers the knowledge system; Plugin Management configures external account connections; MCP Management handles approved external AI clients; Admin Training manages learning resources; Admin Website manages public site content. Keep replies clear and concise.`;
  const prompt = [...history, { role: 'user', content: message }].map((turn) => `${turn.role === 'user' ? 'Admin' : 'Assistant'}: ${turn.content}`).join('\n\n');
  if (prompt.length > 9000) throw badRequest('Shorten the conversation and try again.');
  const answer = await invokeStudioModel(model, system, prompt, { id: null, user_id: req.user.id, reserveCredits: false }, 900);
  await audit(req, 'studio.admin_assistant_message', 'studio_admin_chat', null, { requests_today: usage });
  res.json({ reply: answer.text, remaining_today: Math.max(0, 20 - Number(usage)) });
}));
function post(router, path, schema, fn) {
  router.post(
    path,
    ah(async (req, res) => {
      const result = await fn(parse(schema, req.body), req.user, req);
      await audit(req, 'studio.' + path.slice(1), 'studio', path === '/decision' ? req.body.id : null, {
        operation: path,
        ...(path === '/decision' ? { action: req.body.action } : {}),
      });
      res.json(result || { ok: true });
    }),
  );
}
studio.get(
  '/',
  ah(async (req, res) => {
    const user = req.user.id;
    const superAdminWorkspace = await provisionSuperAdminAgents(user);
    const info = await storefront(user);
    const remote = await passFor(user, 'mcp');
    const enabled = await enabledProviders();
    const active = await passFor(user, 'workspace');
    const assigned = await workspaceModel(active);
    function publicPlan({ request_cost, storage_cost, tool_cost, backend_model, premium, options = {}, ...plan }) {
      const { intelligence, ...visible } = options;
      return { ...plan, options: visible, intelligence: brand(tierFor({ ...plan, options, premium })) };
    }
    const defaults = (await rows('SELECT profile FROM ai_brains WHERE user_id=$1', [user]))[0]?.profile || {};
    const agents = await rows(
      `SELECT s.agent_id,s.interview,s.execution_status,s.share_brain,s.mcp_enabled,a.name,a.integrations,a.use_cases,a.instructions_public
    FROM ai_agent_subscriptions s JOIN ai_agents a ON s.agent_id=a.id WHERE s.user_id=$1 AND ai_access_basis(s.id) IS NOT NULL ORDER BY s.created_at,s.id`,
      [user],
    );
    const accounts = await rows(
      `SELECT c.id,c.provider,c.label,c.status,c.created_at,ARRAY(SELECT agent_id FROM studio_grants WHERE user_id=c.user_id AND connection_id=c.id) AS agents
    FROM studio_connections c WHERE user_id=$1 ORDER BY created_at,id`,
      [user],
    );
    const invoices = await rows(
      "SELECT reference,plan->>'name' AS name,coalesce(plan->'options'->>'currency','NGN') AS currency,amount,status,created_at,paid_at FROM studio_invoices WHERE user_id=$1 ORDER BY created_at DESC LIMIT 100",
      [user],
    );
    const usage = await rows(
      `SELECT source,agent_id,count(*) AS runs,sum(input_tokens) AS input,sum(output_tokens) AS output FROM ai_agent_executions
    WHERE user_id=$1 AND status='succeeded' GROUP BY 1,2`,
      [user],
    );
    const ledger = await rows(
      'SELECT amount,reason,valid_from FROM studio_ledger WHERE user_id=$1 AND valid_from<=now() ORDER BY created_at DESC LIMIT 50',
      [user],
    );
    const testPlans = req.user.role === 'super_admin'
      ? (await rows(`SELECT p.*,ARRAY(SELECT a.id FROM studio_plan_agents x JOIN ai_agents a ON a.id=x.agent_id
          WHERE x.code=p.code AND a.status='published' AND a.sales_mode<>'hidden'
          ORDER BY CASE WHEN a.name ILIKE '%personal assistant%' THEN 0 ELSE 1 END,a.name) AS agents
          FROM studio_plans p WHERE p.kind='workspace' AND p.code IN ('basic','pro','premium') AND NOT p.archived ORDER BY p.price`))
        .map((p) => ({ ...publicPlan(p), total: quote(p), annual_total: p.options?.annual ? quote(p, 'annual') : null }))
      : undefined;
    res.json({
      ...info,
      paymentRequired: req.user.role === 'super_admin' || await paymentEnforcement(),
      superAdmin: req.user.role === 'super_admin',
      ...(testPlans ? { testPlans } : {}),
      running: await rows(
        `SELECT e.id,a.name,e.status,left(coalesce(e.request_data->'chat'->>'objective',e.request_data->>'task'),120) AS title
        FROM ai_agent_executions e JOIN ai_agents a ON a.id=e.agent_id
        WHERE e.user_id=$1 AND e.status IN ('queued','running') AND ai_access_basis(e.subscription_id) IS NOT NULL
        ORDER BY e.created_at DESC LIMIT 25`,[user]),
      projects: await rows(
        'SELECT id,objective,state,plan,step,results,issue,email_status,created_at FROM studio_projects WHERE user_id=$1 ORDER BY created_at DESC LIMIT 20',
        [user],
      ),
      workforce: await workforce(user, active),
      plans: info.plans.map(publicPlan),
      passes: [
        ...info.passes.map((p) => ({ ...p, plan: publicPlan(p.plan) })),
        ...(superAdminWorkspace && active?.is_admin_access
          ? [{ id: 'admin-workspace', kind: 'workspace', active: true, admin_access: true,
              starts: active.starts, ends: active.ends, requests: 0, executions: 0, remote_executions: 0,
              collaborations: 0, selected: agents.map((a) => a.agent_id), plan: publicPlan(active.plan) }]
          : []),
      ],
      adminWorkspace: !!active?.is_admin_access,
      authorizedAgents: remote ? (await mcpAgents(user, remote)).map((a) => a.agent_id) : [],
      assigned: assigned
        ? {
            label: brand(assigned.code),
            ready: !!(assigned.enabled && enabled.includes(assigned.provider) && modelCredentials(assigned)),
          }
        : null,
      requests: await rows(
        'SELECT body,reply,status FROM studio_requests WHERE user_id=$1 ORDER BY created_at DESC LIMIT 30',
        [user],
      ),
      agents: agents.map((a) => ({
        ...a,
        interview: a.share_brain
          ? {
              company: defaults.company || '',
              products: defaults.products || '',
              audience: defaults.audience || '',
              ...a.interview,
            }
          : a.interview,
      })),
      accounts,
      invoices,
      usage,
      ledger,
      plugins: (await catalog()).map(({ name, provider, operation, hint, configured, enabled }) => ({
        name,
        provider,
        operation,
        hint,
        configured,
        enabled,
      })),
    });
  }),
);
post(
  studio,
  '/checkout',
  z.object({
    code,
    oauth: z.boolean().default(false),
    selected: z.array(id).max(1000).default([]),
    period: z.enum(['monthly', 'annual']).default('monthly'),
    trial: z.boolean().default(false),
  }),
  (d, u) => checkout(u, d.code, d.oauth, d),
);
post(
  studio,
  '/project',
  z.object({ objective: z.string().trim().min(5).max(5000), lead: id, specialists: z.array(id).max(9).default([]) }),
  (d, u) => startProject(u.id, d),
);
post(studio, '/decision', z.object({ id, action: z.enum(['approve', 'reject', 'cancel', 'email']) }), (d, u) =>
  decideProject(u, d),
);
post(studio, '/select', z.object({ id, agents: z.array(id).min(1).max(1000) }), (d, u) =>
  addSelection(u.id, d.id, d.agents),
);
post(studio, '/request', z.object({ body: z.string().trim().min(2).max(1000) }), async (d, u) => {
  await query('INSERT INTO studio_requests(user_id,body) VALUES($1,$2)', [u.id, d.body]);
});
post(studio, '/cancel', z.object({ id }), async (d, u) => {
  await one(
    'UPDATE studio_passes SET cancelled_at=now() WHERE user_id=$1 AND id=$2 AND ends>now() AND stopped_at IS NULL RETURNING id',
    [u.id, d.id],
  );
});
studio.get(
  '/verify/:ref',
  ah(async (req, res) =>
    res.json(await verifyStudio(parse(z.string().regex(/^GOSP-[0-9a-f-]{36}$/), req.params.ref), req.user.id)),
  ),
);
post(
  studio,
  '/feedback',
  z.object({
    topic: z.enum(['plugin', 'feature', 'cancellation', 'pricing', 'other']),
    detail: z.string().trim().min(1).max(1500),
  }),
  async (d, u) => {
    await query('INSERT INTO studio_feedback(user_id,topic,detail) VALUES($1,$2,$3)', [u.id, d.topic, d.detail]);
  },
);
post(
  studio,
  '/settings',
  z.object({
    agent_id: id,
    chosen_model: z.null().default(null),
    share_brain: z.boolean(),
    mcp_enabled: z.boolean(),
    interview: z.record(z.string().max(100), z.string().max(2000)).refine((v) => Object.keys(v).length < 25),
  }),
  async (d, u) => {
    await withTransaction(async (c) => {
      const result = await c.query(
        `UPDATE ai_agent_subscriptions SET chosen_model=$3,share_brain=$4,mcp_enabled=$5,interview=$6
      WHERE user_id=$1 AND agent_id=$2 AND ai_access_basis(id) IS NOT NULL`,
        [u.id, d.agent_id, d.chosen_model, d.share_brain, d.mcp_enabled, d.interview],
      );
      if (!result.rowCount) throw forbidden();
      if (d.share_brain && d.interview.company)
        await c.query(`UPDATE ai_brains SET profile=$2::jsonb||profile,updated_at=now() WHERE user_id=$1`, [
          u.id,
          { company: d.interview.company, products: d.interview.products || '', audience: d.interview.audience || '' },
        ]);
    });
  },
);
post(studio, '/connect', z.object({ provider, id: id.optional() }), (d, u) => begin(u, d.provider, d.id));
post(studio, '/callback', z.object({ state: z.string().max(160), code: z.string().min(1).max(4096) }), (d, u) =>
  finish(u, d),
);
post(studio, '/permissions', z.object({ id, agents: z.array(id).max(500) }), (d, u) =>
  permissions(u.id, d.id, d.agents),
);
post(studio, '/disconnect', z.object({ id }), async (d, u) => {
  await one('DELETE FROM studio_connections WHERE id=$1 AND user_id=$2 RETURNING id', [d.id, u.id]);
});

adminStudio.get(
  '/',
  ah(async (req, res) => {
    const models = await rows(nativeModels + ' ORDER BY m.priority,m.label');
    res.json({
      plans: await rows(
        'SELECT p.*,ARRAY(SELECT agent_id FROM studio_plan_agents WHERE code=p.code) AS agents FROM studio_plans p ORDER BY kind,price',
      ),
      providers: await enabledProviders(),
      models: models.map((m) => ({ ...m, configured: !!modelCredentials(m) })),
      policy: await one('SELECT * FROM studio_policy'),
      paymentControl: await one('SELECT enforcement_enabled,updated_by,updated_at,reason FROM studio_payment_control WHERE singleton=true'),
      testSubscription: (await rows(`SELECT id,plan->>'code' AS code,plan->>'name' AS name,ends,
        ARRAY(SELECT a.name FROM ai_agents a JOIN studio_selections x ON x.agent_id=a.id WHERE x.pass_id=p.id) AS agents
        FROM studio_passes p WHERE user_id=$1 AND kind='workspace' AND access_source='admin_test'
          AND starts<=now() AND ends>now() AND stopped_at IS NULL ORDER BY starts DESC LIMIT 1`, [req.user.id]))[0] || null,
      paymentControlAudit: await rows(`SELECT a.previous_enabled,a.new_enabled,a.reason,a.created_at,u.email AS admin
        FROM studio_payment_control_audit a LEFT JOIN users u ON u.id=a.admin_id ORDER BY a.created_at DESC LIMIT 50`),
      promotionalAccounts: await rows(`SELECT DISTINCT ON (u.id) u.id,u.email,p.plan->>'name' AS plan,p.ends,p.created_at
        FROM studio_passes p JOIN users u ON u.id=p.user_id WHERE p.kind='workspace' AND p.access_source='promotional'
        AND p.starts<=now() AND p.ends>now() AND p.stopped_at IS NULL ORDER BY u.id,p.created_at DESC`),
      plugins: await catalog(),
      agents: await rows(
        'SELECT id,name,specialty,status,currency,price_minor,sales_mode,addon_price,studio_models,integrations,use_cases,instructions_public FROM ai_agents ORDER BY name',
      ),
      metrics: await metrics(),
      ideas: await rows('SELECT * FROM studio_ideas ORDER BY created_at DESC LIMIT 100'),
      feedback: await rows('SELECT topic,detail,created_at FROM studio_feedback ORDER BY created_at DESC LIMIT 50'),
      invoices: await rows(
        "SELECT reference,plan->>'name' AS name,coalesce(plan->'options'->>'currency','NGN') AS currency,amount,status,refund_status,created_at FROM studio_invoices ORDER BY created_at DESC LIMIT 200",
      ),
      customers:
        await rows(`SELECT p.id,u.email,p.kind,p.access_source,ARRAY(SELECT name FROM ai_agents a JOIN studio_selections x ON x.agent_id=a.id WHERE x.pass_id=p.id) AS agents,p.plan->>'name' AS name,p.ends,p.stopped_at,p.requests,p.executions,
      (SELECT coalesce(sum(l.amount),0)::bigint FROM studio_ledger l WHERE l.user_id=u.id AND l.valid_from<=now()) AS balance
      FROM studio_passes p JOIN users u ON p.user_id=u.id ORDER BY p.created_at DESC LIMIT 300`),
    });
  }),
);
post(adminStudio, '/payment-control', z.object({
  enforcement_enabled: z.boolean(), reason: z.string().trim().max(500).default(''),
}), async (d, u, req) => {
  const result = await withTransaction(async (c) => {
    const { rows: [old] } = await c.query('SELECT enforcement_enabled FROM studio_payment_control WHERE singleton=true FOR UPDATE');
    if (!old) throw notFound('Payment control setting is unavailable.');
    if (old.enforcement_enabled === d.enforcement_enabled) return { changed: false, enforcement_enabled: old.enforcement_enabled };
    await c.query('UPDATE studio_payment_control SET enforcement_enabled=$1,updated_by=$2,updated_at=now(),reason=$3 WHERE singleton=true',
      [d.enforcement_enabled, u.id, d.reason || null]);
    await c.query('INSERT INTO studio_payment_control_audit(previous_enabled,new_enabled,admin_id,reason) VALUES($1,$2,$3,$4)',
      [old.enforcement_enabled, d.enforcement_enabled, u.id, d.reason || null]);
    return { changed: true, previous_enabled: old.enforcement_enabled, enforcement_enabled: d.enforcement_enabled };
  });
  if (result.changed) await audit(req, 'studio.payment_enforcement', 'studio_payment_control', null, result);
  return result;
});

post(adminStudio, '/test-subscription', z.object({ code }), async (d, u) => {
  if (u.role !== 'super_admin') throw forbidden();
  return withTransaction(async (c) => {
    const { rows: [owner] } = await c.query("SELECT id FROM users WHERE id=$1 AND role='super_admin' AND is_active FOR UPDATE", [u.id]);
    if (!owner) throw forbidden();
    const { rows: [current] } = await c.query(`SELECT id FROM studio_passes WHERE user_id=$1 AND kind='workspace'
      AND starts<=now() AND ends>now() AND stopped_at IS NULL FOR UPDATE`, [u.id]);
    if (current) throw conflict('End the active Workspace pass before starting a Super Admin test subscription.');
    const { rows: [plan] } = await c.query(`SELECT p.*,ARRAY(SELECT a.id FROM studio_plan_agents x JOIN ai_agents a ON a.id=x.agent_id
      WHERE x.code=p.code AND a.status='published' AND a.sales_mode<>'hidden' ORDER BY a.name) AS agents
      FROM studio_plans p WHERE p.code=$1 AND p.kind='workspace' AND NOT p.archived`, [d.code]);
    if (!plan) throw notFound('Workspace plan not found.');
    const selection = (plan.agents || []).slice(0, plan.agent_limit);
    if (!selection.length) throw conflict('Assign and publish agents to this plan before testing it.');
    const snapshot = { ...plan, simulated: true, payment_status: 'not_charged' };
    const { rows: [pass] } = await c.query(`INSERT INTO studio_passes(user_id,kind,plan,ends,access_source)
      VALUES($1,'workspace',$2,now()+interval '1 day','admin_test') RETURNING *`, [u.id, snapshot]);
    await provision(c, u.id, pass, selection);
    if (Number(plan.tokens) > 0) await c.query(`INSERT INTO studio_ledger(entry,user_id,amount,reason)
      VALUES($1,$2,$3,'Super Admin simulated plan allowance')`, [`admin-test:${pass.id}:grant`, u.id, plan.tokens]);
    return { id: pass.id, code: plan.code, name: plan.name, ends: pass.ends, agents: selection.length, simulated: true };
  });
});
post(adminStudio, '/test-subscription/stop', z.object({ id }), async (d, u) => {
  if (u.role !== 'super_admin') throw forbidden();
  return withTransaction(async (c) => {
    const { rows: [pass] } = await c.query(`SELECT id FROM studio_passes WHERE id=$1 AND user_id=$2
      AND access_source='admin_test' AND stopped_at IS NULL FOR UPDATE`, [d.id, u.id]);
    if (!pass) throw notFound('Active Super Admin test subscription not found.');
    const entry = `admin-test:${pass.id}:grant`;
    const { rows: [usage] } = await c.query(`SELECT greatest(coalesce(sum(amount),0),0)::bigint AS remaining
      FROM studio_ledger l WHERE l.user_id=$1 AND (l.entry=$2 OR l.execution_id IN
        (SELECT id FROM ai_agent_executions WHERE pass_id=$3))`, [u.id, entry, pass.id]);
    if (Number(usage.remaining) > 0) await c.query(`INSERT INTO studio_ledger(entry,user_id,amount,reason)
      VALUES($1,$2,$3,'Revoke unused Super Admin simulated plan allowance') ON CONFLICT DO NOTHING`,
      [`admin-test:${pass.id}:revoke`, u.id, -usage.remaining]);
    await c.query('UPDATE studio_passes SET stopped_at=now() WHERE id=$1', [pass.id]);
    return { stopped: true, id: pass.id };
  });
});
const plan = z.object({
  code,
  name,
  agents: z.array(id).max(1000).default([]),
  archived: z.boolean().default(false),
  options: z
    .object({
      concurrent: positive.max(100).optional(),
      team_size: positive.min(2).max(10).optional(),
      collaboration: z.boolean().optional(),
      collaborations: count.optional(),
      categories: z.string().max(500).optional(),
      automations: z.boolean().optional(),
      intelligence: z.enum(['basic', 'pro', 'premium']).optional(),
      currency: z.enum(['NGN', 'USD', 'GHS', 'KES', 'ZAR']).default('NGN'),
      annual: count.default(0),
      tax: count.max(10000).default(0),
      discount: count.max(99).default(0),
      until: z.string().date().or(z.literal('')).default(''),
      trial: count.max(60).default(0),
      storage: count.max(100000).default(50),
      file_limit: count.max(100).default(100),
      attachments: count.max(3).default(3),
      integration_reads: z.boolean().default(true),
      chat_email: z.boolean().default(true),
      grace: count.max(60).default(7),
      support: name.default('Standard'),
      features: z.string().max(2000).default(''),
      include_mcp: z.boolean().default(false),
      upgrade: z.boolean().default(true),
      downgrade: z.boolean().default(true),
      priority: z.boolean().default(false),
    })
    .default({}),
  kind: z.enum(['workspace', 'topup', 'mcp']),
  price: count,
  enabled: z.boolean(),
  days: positive.max(366),
  tokens: count,
  agent_limit: positive.max(1000),
  plugin_limit: count,
  request_limit: positive,
  execution_limit: positive,
  rpm: positive.max(10000),
  premium: z.boolean(),
  backend_model: z.boolean(),
  request_cost: count,
  tool_cost: count,
  storage_cost: count,
});
post(adminStudio, '/plan', plan, async (d) => {
  d.backend_model = false;
  if (d.kind === 'workspace') {
    d.options.intelligence = tierFor(d);
    d.premium = d.options.intelligence === 'premium';
  }
  if (d.enabled && !d.price) throw badRequest('Set a price before enabling sales.');
  if (d.kind !== 'mcp' && !d.tokens) throw badRequest('Enter a token allocation.');
  if (d.kind === 'mcp') d.tokens = 0;
  // Identifiers come only from the fixed schema. Values always use bindings.
  if (d.archived) d.enabled = false;
  if (d.kind !== 'workspace') {
    d.agents = [];
    d.options.include_mcp = false;
  }
  const fields = Object.keys(plan.shape).filter((k) => k !== 'agents');
  await withTransaction(async (c) => {
    const r = await c.query(
      `INSERT INTO studio_plans(${fields.join(',')}) VALUES(${fields.map((_, i) => '$' + (i + 1)).join(',')})
    ON CONFLICT(code) DO UPDATE SET ${fields
      .slice(1)
      .map((k) => k + '=excluded.' + k)
      .join(',')} WHERE studio_plans.kind=excluded.kind RETURNING code`,
      fields.map((k) => d[k]),
    );
    if (!r.rowCount) throw badRequest('Plan code belongs to another service.');
    await c.query('DELETE FROM studio_plan_agents WHERE code=$1', [d.code]);
    await c.query('INSERT INTO studio_plan_agents(code,agent_id) SELECT $1,id FROM unnest($2::uuid[]) AS id', [
      d.code,
      d.agents,
    ]);
  });
});
post(adminStudio, '/refund', z.object({ reference: z.string().max(100) }), (d) => refundStudio(d.reference));
post(adminStudio, '/stop', z.object({ id }), async (d) => {
  await one('UPDATE studio_passes SET stopped_at=now() WHERE id=$1 AND stopped_at IS NULL RETURNING id', [d.id]);
});
post(adminStudio, '/policy', z.object({ byok: z.literal(false).default(false), advisor: id.nullable() }), async (d) => {
  if (d.advisor) await one(nativeModels + ' AND m.id=$1', [d.advisor]);
  await query('UPDATE studio_policy SET byok=$1,advisor=$2', [d.byok, d.advisor]);
});
post(adminStudio, '/plugin', z.object({ provider, enabled: z.boolean(), cost: count }), async (d) => {
  await query('UPDATE studio_plugins SET enabled=$2,cost=$3 WHERE provider=$1', [d.provider, d.enabled, d.cost]);
});
post(
  adminStudio,
  '/model',
  z.object({
    id,
    monthly_limit: count.default(0),
    label: name,
    provider: z.enum(Object.keys(AI_PROVIDERS)),
    model: z.string().trim().min(1).max(200),
    priority: count,
    input_cost: count,
    output_cost: count,
    rpm: positive,
    premium: z.boolean(),
    enabled: z.boolean(),
  }),
  async (d, user, req) => {
    const old = await one(nativeModels + ' AND m.id=$1', [d.id]);
    if (d.enabled && !modelCredentials(d)) throw badRequest('Configure the server key first.');
    const updated = await rows(
      `UPDATE studio_models m SET label=$1,model=$2,input_cost=$3,output_cost=$4,rpm=$5,enabled=$6,monthly_limit=$7,
      healthy=null,checked_at=null,probe_version=null FROM studio_tier_models t
      WHERE m.id=$8 AND m.id=t.model_id AND m.provider=$9 AND tier_model_valid(t.code,m.provider,$2) RETURNING m.id`,
      [d.label, d.model, d.input_cost, d.output_cost, d.rpm, d.enabled, d.monthly_limit, d.id, d.provider],
    );
    if (!updated.length) throw badRequest('Keep the assigned provider and model family.');
    await audit(req, 'studio.model_config', 'studio_models', d.id, { previous: old, updated: d });
    return updated[0];
  },
);
post(adminStudio, '/health', z.object({ id }), async (d) =>
  testModel(await one(nativeModels + ' AND m.id=$1 AND m.enabled', [d.id])),
);
post(adminStudio, '/models/health', z.object({}), async () => {
  const models = await rows(nativeModels);
  const results = await Promise.all(models.map(testModel));
  return { results, healthy: results.length === 3 && results.every((r) => r.healthy) };
});
post(
  adminStudio,
  '/agent',
  z.object({
    id,
    specialty: name.default('General'),
    sales_mode: z.enum(['individual', 'exclusive', 'addon', 'hidden']).default('individual'),
    addon_price: count.nullish(),
    studio_models: z.array(id).max(50),
    integrations: z.array(provider),
    instructions_public: z.string().max(2000),
    use_cases: z.string().max(1600),
  }),
  async (d) => {
    await one(
      'UPDATE ai_agents SET studio_models=$2,integrations=$3,instructions_public=$4,use_cases=$5,sales_mode=$6,addon_price=$7,specialty=$8 WHERE id=$1 RETURNING id',
      [
        d.id,
        d.studio_models,
        d.integrations,
        d.instructions_public,
        d.use_cases,
        d.sales_mode,
        d.addon_price,
        d.specialty,
      ],
    );
  },
);
post(adminStudio, '/analyze', z.object({}), () => analyze(true));
post(adminStudio, '/review', z.object({ id, status: z.enum(['approved', 'rejected']) }), async (d, u) => {
  await one(
    "UPDATE studio_ideas SET status=$2,reviewed_by=$3,reviewed_at=now() WHERE id=$1 AND status='pending' RETURNING id",
    [d.id, d.status, u.id],
  );
});
adminStudio.get(
  '/analytics',
  ah(async (req, res) => {
    const {
      from,
      to,
      code: plan,
      agent,
    } = parse(
      z.object({
        from: z.string().date().optional(),
        to: z.string().date().optional(),
        code: code.optional(),
        agent: id.optional(),
      }),
      req.query,
    );
    const args = [from, to, plan, agent];
    const where = `i.created_at>=coalesce($1::date,'-infinity'::date) AND i.created_at<coalesce($2::date+1,'infinity'::date)
 AND ($3::text IS NULL OR i.plan->>'code'=$3) AND ($4::uuid IS NULL OR (i.plan->'selected') ? $4::text)`;
    const items = await rows(
      `SELECT i.plan->>'name' AS name,coalesce(i.plan->'options'->>'currency','NGN') AS currency,
 count(*) AS checkouts,count(*) FILTER (WHERE i.status='paid') AS paid,
 count(*) FILTER(WHERE p.starts<=now() AND p.ends>now() AND p.stopped_at IS NULL) AS active,
 count(*) FILTER(WHERE p.cancelled_at IS NOT NULL) AS cancellations,
 round(coalesce(sum(CASE WHEN i.plan->>'period'='annual' THEN amount::numeric/12 ELSE amount END)
 FILTER(WHERE p.starts<=now() AND p.ends>now() AND p.stopped_at IS NULL),0)) AS mrr,
 coalesce(sum(i.amount) FILTER(WHERE i.status='paid'),0) AS revenue
 FROM studio_invoices i LEFT JOIN studio_passes p USING(reference) WHERE ${where} GROUP BY 1,2`,
      args,
    );
    const agents = await rows(
      `SELECT a.name,a.currency,
 (SELECT count(*) FROM studio_selections x JOIN studio_passes p ON p.id=x.pass_id WHERE x.agent_id=a.id AND p.access_source<>'admin_test' AND ($3::text IS NULL OR p.plan->>'code'=$3)
 AND p.created_at>=coalesce($1::date,'-infinity'::date) AND p.created_at<coalesce($2::date+1,'infinity'::date)) AS included,
 (SELECT count(*) FROM agent_billing_records b WHERE b.agent_id=a.id AND b.status='paid' AND b.created_at>=coalesce($1::date,'-infinity'::date) AND b.created_at<coalesce($2::date+1,'infinity'::date)) AS purchased,
 (SELECT coalesce(sum(amount_minor),0) FROM agent_billing_records b WHERE b.agent_id=a.id AND b.status='paid' AND b.is_addon AND b.created_at>=coalesce($1::date,'-infinity'::date) AND b.created_at<coalesce($2::date+1,'infinity'::date)) AS addon_revenue,
 count(e.id) AS runs,coalesce(sum(e.input_tokens+e.output_tokens),0) AS tokens,coalesce(sum(e.cost_microusd),0) AS cost FROM ai_agents a
 LEFT JOIN ai_agent_executions e ON a.id=e.agent_id AND e.created_at>=coalesce($1::date,'-infinity'::date) AND e.created_at<coalesce($2::date+1,'infinity'::date)
 AND ($3::text IS NULL OR EXISTS(SELECT FROM studio_passes p WHERE p.id=e.pass_id AND p.access_source<>'admin_test' AND p.plan->>'code'=$3))
 WHERE ($4::uuid IS NULL OR a.id=$4) GROUP BY a.id ORDER BY purchased DESC,included DESC`,
      args,
    );
    res.json({ items, agents });
  }),
);
