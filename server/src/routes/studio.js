import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db/pool.js';
import { ah, badRequest, parse, notFound, forbidden } from '../utils/http.js';
import { audit } from '../services/audit.js';
import {
  workspaceModel,
  AI_PROVIDERS,
  invokeStudioModel,
  modelCredentials,
  enabledProviders,
} from '../services/ai-provider.js';
import {
  mcpAgents,
  storefront,
  checkout,
  verifyStudio,
  passFor,
  addSelection,
  refundStudio,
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
function post(router, path, schema, fn) {
  router.post(
    path,
    ah(async (req, res) => {
      const result = await fn(parse(schema, req.body), req.user, req);
      await audit(req, 'studio.' + path.slice(1), 'studio', null, { operation: path });
      res.json(result || { ok: true });
    }),
  );
}
studio.get(
  '/',
  ah(async (req, res) => {
    const user = req.user.id;
    const info = await storefront(user);
    const remote = await passFor(user, 'mcp');
    const enabled = await enabledProviders();
    const assigned = await workspaceModel(info.passes.find((p) => p.active && p.kind === 'workspace'));
    const premium = info.passes.some((p) => p.active && p.kind === 'workspace' && p.plan.premium);
    const models = await rows('SELECT * FROM studio_models WHERE enabled ORDER BY priority,label');
    const agents = await rows(
      `SELECT s.agent_id,s.chosen_model,s.interview,s.execution_status,s.share_brain,s.mcp_enabled,a.name,a.studio_models,a.integrations,a.use_cases,a.instructions_public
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
      `SELECT source,model,provider,agent_id,count(*) AS runs,sum(input_tokens) AS input,sum(output_tokens) AS output FROM ai_agent_executions
    WHERE user_id=$1 AND status='succeeded' GROUP BY 1,2,3,4`,
      [user],
    );
    const ledger = await rows(
      'SELECT amount,reason,valid_from FROM studio_ledger WHERE user_id=$1 ORDER BY created_at DESC LIMIT 50',
      [user],
    );
    res.json({
      ...info,
      authorizedAgents: remote ? (await mcpAgents(user, remote)).map((a) => a.agent_id) : [],
      assigned: assigned
        ? {
            id: assigned.id,
            label: assigned.label,
            provider: assigned.provider,
            model: assigned.model,
            ready: !!(assigned.enabled && enabled.includes(assigned.provider) && modelCredentials(assigned)),
          }
        : null,
      requests: await rows(
        'SELECT body,reply,status FROM studio_requests WHERE user_id=$1 ORDER BY created_at DESC LIMIT 30',
        [user],
      ),
      agents,
      accounts,
      invoices,
      usage,
      ledger,
      models: assigned
        ? []
        : models
            .filter((m) => enabled.includes(m.provider) && modelCredentials(m) && (!m.premium || premium))
            .map(({ id, label, provider }) => ({ id, label, provider })),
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
    chosen_model: id.nullable(),
    share_brain: z.boolean(),
    mcp_enabled: z.boolean(),
    interview: z.record(z.string().max(100), z.string().max(2000)).refine((v) => Object.keys(v).length < 25),
  }),
  async (d, u) => {
    const pass = await passFor(u.id, 'workspace');
    if (
      d.chosen_model &&
      !(
        await rows(
          `SELECT m.id FROM studio_models m JOIN ai_agents a ON m.id=ANY(a.studio_models) WHERE a.id=$1 AND m.id=$2 AND m.enabled AND (NOT m.premium OR $3)`,
          [d.agent_id, d.chosen_model, !!pass?.plan.premium],
        )
      ).length
    )
      throw forbidden('Choose a model on your plan.');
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
  ah(async (_req, res) => {
    const models = await rows('SELECT * FROM studio_models ORDER BY priority,label');
    res.json({
      plans: await rows(
        'SELECT p.*,ARRAY(SELECT agent_id FROM studio_plan_agents WHERE code=p.code) AS agents FROM studio_plans p ORDER BY kind,price',
      ),
      providers: await enabledProviders(),
      models: models.map((m) => ({ ...m, configured: !!modelCredentials(m) })),
      policy: await one('SELECT * FROM studio_policy'),
      plugins: await catalog(),
      agents: await rows(
        'SELECT id,name,status,currency,price_minor,sales_mode,addon_price,studio_models,integrations,use_cases,instructions_public FROM ai_agents ORDER BY name',
      ),
      metrics: await metrics(),
      ideas: await rows('SELECT * FROM studio_ideas ORDER BY created_at DESC LIMIT 100'),
      feedback: await rows('SELECT topic,detail,created_at FROM studio_feedback ORDER BY created_at DESC LIMIT 50'),
      invoices: await rows(
        "SELECT reference,plan->>'name' AS name,coalesce(plan->'options'->>'currency','NGN') AS currency,amount,status,refund_status,created_at FROM studio_invoices ORDER BY created_at DESC LIMIT 200",
      ),
      customers:
        await rows(`SELECT p.id,u.email,p.kind,ARRAY(SELECT name FROM ai_agents a JOIN studio_selections x ON x.agent_id=a.id WHERE x.pass_id=p.id) AS agents,p.plan->>'name' AS name,p.ends,p.stopped_at,p.requests,p.executions,
      (SELECT coalesce(sum(l.amount),0)::bigint FROM studio_ledger l WHERE l.user_id=u.id AND l.valid_from<=now()) AS balance
      FROM studio_passes p JOIN users u ON p.user_id=u.id ORDER BY p.created_at DESC LIMIT 300`),
    });
  }),
);
const plan = z.object({
  code,
  name,
  agents: z.array(id).max(1000).default([]),
  archived: z.boolean().default(false),
  options: z
    .object({
      currency: z.enum(['NGN', 'USD', 'GHS', 'KES', 'ZAR']).default('NGN'),
      annual: count.default(0),
      tax: count.max(10000).default(0),
      discount: count.max(99).default(0),
      until: z.string().date().or(z.literal('')).default(''),
      trial: count.max(60).default(0),
      storage: count.max(100000).default(50),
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
post(adminStudio, '/policy', z.object({ byok: z.boolean(), advisor: id.nullable() }), async (d) => {
  await query('UPDATE studio_policy SET byok=$1,advisor=$2', [d.byok, d.advisor]);
});
post(adminStudio, '/plugin', z.object({ provider, enabled: z.boolean(), cost: count }), async (d) => {
  await query('UPDATE studio_plugins SET enabled=$2,cost=$3 WHERE provider=$1', [d.provider, d.enabled, d.cost]);
});
post(
  adminStudio,
  '/model',
  z.object({
    id: id.optional(),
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
  async (d) => {
    if (
      d.id &&
      (
        await rows('SELECT 1 FROM studio_tier_models WHERE model_id=$1 AND NOT tier_model_valid(code,$2,$3)', [
          d.id,
          d.provider,
          d.model,
        ])
      ).length
    )
      throw badRequest('Keep the assigned provider and model family.');
    if (d.enabled && !modelCredentials(d))
      throw badRequest('Configure provider credentials or the server endpoint first.');
    const args = [d.label, d.provider, d.model, d.priority, d.input_cost, d.output_cost, d.rpm, d.premium, d.enabled];
    return d.id
      ? one(
          'UPDATE studio_models SET label=$1,provider=$2,model=$3,priority=$4,input_cost=$5,output_cost=$6,rpm=$7,premium=$8,enabled=$9,healthy=null,checked_at=null WHERE id=$10 RETURNING id',
          [...args, d.id],
        )
      : one(
          'INSERT INTO studio_models(label,provider,model,priority,input_cost,output_cost,rpm,premium,enabled) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id',
          args,
        );
  },
);
post(adminStudio, '/health', z.object({ id }), async (d) => {
  const model = await one('SELECT * FROM studio_models WHERE id=$1 AND enabled', [d.id]);
  let healthy = false;
  try {
    await invokeStudioModel(model, 'Health check', 'Reply OK', null, 12);
    healthy = true;
  } catch {}
  await query('UPDATE studio_models SET healthy=$2,checked_at=now() WHERE id=$1', [d.id, healthy]);
  return { healthy };
});
// Testing incurs provider usage and requires an explicit action.
adminStudio.post(
  '/models/health',
  ah(async (req, res) => {
    const enabled = await enabledProviders();
    const models = await rows('SELECT * FROM studio_models WHERE enabled ORDER BY priority,label');
    const results = [];
    for (const model of models) {
      if (!enabled.includes(model.provider) || !modelCredentials(model)) {
        results.push({
          id: model.id,
          label: model.label,
          provider: model.provider,
          healthy: null,
          error: 'Provider disabled or not configured',
        });
        continue;
      }
      let healthy = false;
      let error = null;
      try {
        await invokeStudioModel(model, 'Health check', 'Reply OK', null, 12);
        healthy = true;
      } catch (e) {
        error = e.message;
      }
      results.push({ id: model.id, label: model.label, provider: model.provider, model: model.model, healthy, error });
      await query('UPDATE studio_models SET healthy=$2,checked_at=now() WHERE id=$1', [model.id, healthy]);
    }
    res.json({ results });
  }),
);
post(
  adminStudio,
  '/agent',
  z.object({
    id,
    sales_mode: z.enum(['individual', 'exclusive', 'addon', 'hidden']).default('individual'),
    addon_price: count.nullish(),
    studio_models: z.array(id).max(50),
    integrations: z.array(provider),
    instructions_public: z.string().max(2000),
    use_cases: z.string().max(1600),
  }),
  async (d) => {
    await one(
      'UPDATE ai_agents SET studio_models=$2,integrations=$3,instructions_public=$4,use_cases=$5,sales_mode=$6,addon_price=$7 WHERE id=$1 RETURNING id',
      [d.id, d.studio_models, d.integrations, d.instructions_public, d.use_cases, d.sales_mode, d.addon_price],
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
 (SELECT count(*) FROM studio_selections x JOIN studio_passes p ON p.id=x.pass_id WHERE x.agent_id=a.id AND ($3::text IS NULL OR p.plan->>'code'=$3)
 AND p.created_at>=coalesce($1::date,'-infinity'::date) AND p.created_at<coalesce($2::date+1,'infinity'::date)) AS included,
 (SELECT count(*) FROM agent_billing_records b WHERE b.agent_id=a.id AND b.status='paid' AND b.created_at>=coalesce($1::date,'-infinity'::date) AND b.created_at<coalesce($2::date+1,'infinity'::date)) AS purchased,
 (SELECT coalesce(sum(amount_minor),0) FROM agent_billing_records b WHERE b.agent_id=a.id AND b.status='paid' AND b.is_addon AND b.created_at>=coalesce($1::date,'-infinity'::date) AND b.created_at<coalesce($2::date+1,'infinity'::date)) AS addon_revenue,
 count(e.id) AS runs,coalesce(sum(e.input_tokens+e.output_tokens),0) AS tokens,coalesce(sum(e.cost_microusd),0) AS cost FROM ai_agents a
 LEFT JOIN ai_agent_executions e ON a.id=e.agent_id AND e.created_at>=coalesce($1::date,'-infinity'::date) AND e.created_at<coalesce($2::date+1,'infinity'::date)
 AND ($3::text IS NULL OR EXISTS(SELECT FROM studio_passes p WHERE p.id=e.pass_id AND p.plan->>'code'=$3))
 WHERE ($4::uuid IS NULL OR a.id=$4) GROUP BY a.id ORDER BY purchased DESC,included DESC`,
      args,
    );
    res.json({ items, agents });
  }),
);
