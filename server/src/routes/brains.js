import { previewBlueprint } from '../services/brain-runtime.js';
import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import { query } from '../db/pool.js';
import { ah, badRequest, notFound, parse } from '../utils/http.js';
import { audit } from '../services/audit.js';
import { changeVersion, ingest } from '../services/brain-registry.js';
import { brain, entitlement } from '../services/business-brain.js';
import { runTool, toolSet, logEvent } from '../services/brain-tools.js';
import { AI_PROVIDERS, enabledProviders } from '../services/ai-provider.js';
import { cancelAgentExecution } from '../services/agent-engine.js';

// Mounted behind member auth and super-admin auth respectively.
export const memberBrain = Router(),
  adminBrain = Router();
const id = z.string().uuid();
const file = z.object({ path: z.string().min(1).max(240), data: z.string().max(6990508) });
const rows = async (sql, params = []) => (await query(sql, params)).rows;
const noCache = (_req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
};
memberBrain.use(noCache);
adminBrain.use(noCache);

memberBrain.post(
  '/tools/:name',
  ah(async (req, res) => {
    const name = req.params.name;
    if (!toolSet.some((t) => t.name === name)) throw notFound();
    const result = await runTool(name, req.body, req.user.id);
    await logEvent(name, 'ok', { user_id: req.user.id });
    res.json(result);
  }),
);
memberBrain.get(
  '/',
  ah(async (req, res) => {
    await entitlement(req.user.id);
    res.json(await brain(req.user.id));
  }),
);
memberBrain.put(
  '/',
  ah(async (req, res) => {
    await entitlement(req.user.id);
    const fields = [
      'company',
      'description',
      'products',
      'pricing',
      'audience',
      'brand',
      'policies',
      'marketing',
      'customers',
      'operations',
      'faq',
      'instructions',
    ];
    const profile = z.object(Object.fromEntries(fields.map((k) => [k, z.string().max(2000).optional()]))).strict();
    const data = parse(
      z.object({ profile, memory_enabled: z.boolean(), allow_support: z.boolean().default(false) }),
      req.body,
    );
    await query(
      `INSERT INTO ai_brains(user_id,profile,memory_enabled,allow_support) VALUES($1,$2,$3,$4)
    ON CONFLICT(user_id) DO UPDATE SET profile=excluded.profile,memory_enabled=excluded.memory_enabled,allow_support=excluded.allow_support,updated_at=now()`,
      [req.user.id, data.profile, data.memory_enabled, data.allow_support],
    );
    await audit(req, 'brain.updated', 'account', req.user.id, {
      memory: data.memory_enabled,
      support: data.allow_support,
    });
    res.json(data);
  }),
);
memberBrain.put(
  '/model/:id',
  ah(async (req, res) => {
    const approval = parse(z.object({ model: z.string().max(260).nullable() }), req.body);
    if (approval.model !== null) throw badRequest('Refresh provider settings.');
    const result = await query(
      'UPDATE ai_agent_subscriptions SET server_model=$3 WHERE user_id=$1 AND id=$2 AND (ai_access_basis(id) IS NOT NULL OR $3::text IS NULL)',
      [req.user.id, parse(id, req.params.id), approval.model],
    );
    if (!result.rowCount) throw notFound();
    await audit(req, 'brain.model', 'subscription', req.params.id, approval);
    res.json({ ok: true });
  }),
);

adminBrain.post(
  '/import',
  ah(async (req, res) => {
    const files = parse(z.array(file).min(1).max(200), req.body.files);
    const items = await ingest(files, req.user.id);
    await audit(req, 'brain.import', 'ai_versions', null, { items });
    res.status(201).json({ items });
  }),
);
adminBrain.get(
  '/agents/:id',
  ah(async (req, res) => {
    const agentId = parse(id, req.params.id);
    const items = await rows(
      `SELECT v.id,v.revision,v.created_at,v.author,v.id=a.live_version AS active,
    (SELECT count(*) FROM ai_agent_subscriptions x WHERE x.agent_id=a.id AND x.blueprint_version IS DISTINCT FROM v.id) AS previous_instances,
    coalesce(sum(octet_length(s.body)),0) AS bytes,
    coalesce(json_agg(json_build_object('path',s.path,'kind',s.kind,'digest',s.digest,'bytes',octet_length(s.body))
      ORDER BY s.path) FILTER(WHERE s.path IS NOT NULL),'[]') AS files
    FROM ai_versions v JOIN ai_agents a ON a.id=v.agent_id LEFT JOIN ai_sources s ON s.version_id=v.id
    WHERE v.agent_id=$1 GROUP BY v.id,a.id,a.live_version ORDER BY v.revision DESC`,
      [agentId],
    );
    res.json({ items });
  }),
);
adminBrain.get(
  '/versions/:id',
  ah(async (req, res) => {
    const version = parse(id, req.params.id);
    const [item] = req.query.path
      ? await rows(`SELECT body FROM ai_sources WHERE version_id=$1 AND path=$2 AND kind<>'attachment'`, [
          version,
          String(req.query.path),
        ])
      : await rows('SELECT prompt,settings,backend_id FROM ai_versions WHERE id=$1', [version]);
    if (!item) throw notFound();
    await audit(req, 'brain.inspect', 'ai_version', version);
    res.json(item.body ? { text: item.body.toString('utf8') } : item);
  }),
);
adminBrain.post(
  '/versions/:id/preview',
  ah(async (req, res) => {
    const version = parse(id, req.params.id);
    const { tier, task } = parse(
      z.object({ tier: z.enum(['basic', 'pro', 'premium']), task: z.string().trim().min(1).max(3000) }),
      req.body,
    );
    await audit(req, 'brain.preview', 'ai_version', version, { tier });
    try {
      res.json(await previewBlueprint(version, tier, task));
    } catch {
      throw badRequest('Preview unavailable. Check revision and model health.');
    }
  }),
);
adminBrain.post(
  '/versions/:id/migrate',
  ah(async (req, res) => {
    const version = parse(id, req.params.id);
    const changed = await query(
      `UPDATE ai_agent_subscriptions s SET blueprint_version=v.id
   FROM ai_versions v JOIN ai_agents a ON a.live_version=v.id AND a.id=v.agent_id
   WHERE v.id=$1 AND a.status='published' AND s.agent_id=a.id AND s.blueprint_version IS DISTINCT FROM v.id
   AND length(trim(v.prompt))>0 AND NOT EXISTS(SELECT FROM ai_agent_executions e WHERE e.subscription_id=s.id AND e.status IN ('running','queued'))
   AND NOT EXISTS(SELECT FROM ai_versions prior WHERE prior.id=s.blueprint_version AND
     (prior.backend_id IS DISTINCT FROM v.backend_id OR prior.settings->'required_integrations' IS DISTINCT FROM v.settings->'required_integrations'
      OR prior.settings->'onboarding_questions' IS DISTINCT FROM v.settings->'onboarding_questions'))`,
      [version],
    );
    await audit(req, 'brain.migrate', 'ai_version', version, { instances: changed.rowCount });
    res.json({ updated: changed.rowCount });
  }),
);
for (const operation of ['edit', 'restore']) {
  adminBrain.post(
    '/versions/:id/' + operation,
    ah(async (req, res) => {
      const version = parse(id, req.params.id);
      const agent = parse(id, req.body.agent_id);
      const edit = operation === 'edit' ? parse(file.extend({ data: file.shape.data.nullable() }), req.body) : null;
      const item = await changeVersion(agent, version, req.user.id, edit);
      await audit(req, 'brain.' + operation, 'ai_version', version, { agent, version: item.id });
      res.json(item);
    }),
  );
}

adminBrain.post(
  '/grant',
  ah(async (req, res) => {
    const data = parse(
      z.object({ email: z.string().email(), agent_id: id, days: z.number().int().min(1).max(3650) }),
      req.body,
    );
    const [item] = await rows(
      `INSERT INTO ai_agent_subscriptions(user_id,agent_id,status,billing_period,price_minor,currency,
    current_period_start,current_period_end,provider)
    SELECT u.id,a.id,'active','one_time',0,a.currency,now(),now()+$3::int*interval '1 day','admin'
    FROM users u,ai_agents a WHERE lower(u.email)=lower($1) AND u.is_active AND a.id=$2 AND a.status='published'
    ON CONFLICT(user_id,agent_id) DO UPDATE SET status='active',plan_assignment=false,current_period_end=excluded.current_period_end,
      current_period_start=now(),updated_at=now() WHERE ai_agent_subscriptions.provider='admin' RETURNING id`,
      [data.email, data.agent_id, data.days],
    );
    if (!item)
      throw badRequest('Select a published agent and an active user without an existing Paystack subscription.');
    await audit(req, 'brain.grant', 'subscription', item.id, { days: data.days });
    res.json(item);
  }),
);
adminBrain.post(
  '/cancel/:id',
  ah(async (req, res) => {
    const task = parse(id, req.params.id);
    const [job] = await rows('SELECT user_id FROM ai_agent_executions WHERE id=$1', [task]);
    if (!job) throw notFound();
    const result = await cancelAgentExecution(job.user_id, task);
    await audit(req, 'brain.cancel', 'execution', task);
    res.json(result);
  }),
);
adminBrain.put(
  '/policy',
  ah(async (req, res) => {
    const policy = parse(
      z.union([
        z.object({ days: z.number().int().min(30).max(3650).nullable() }),
        z.object({ provider: z.enum(Object.keys(AI_PROVIDERS)), enabled: z.boolean() }),
      ]),
      req.body,
    );
    if (policy.provider)
      await query(
        `INSERT INTO ai_provider_policy(provider,enabled) VALUES($1,$2)
    ON CONFLICT(provider) DO UPDATE SET enabled=excluded.enabled`,
        [policy.provider, policy.enabled],
      );
    else
      await query(
        `INSERT INTO ai_retention(singleton,days) VALUES(true,$1) ON CONFLICT(singleton) DO UPDATE SET days=excluded.days`,
        [policy.days],
      );
    await audit(req, 'brain.policy', 'ai', null, policy);
    res.json(policy);
  }),
);
adminBrain.get(
  '/support/:id',
  ah(async (req, res) => {
    const owner = parse(id, req.params.id);
    const [item] = await rows(`SELECT profile FROM ai_brains WHERE user_id=$1 AND allow_support`, [owner]);
    if (!item) throw notFound();
    const documents = await rows(
      `SELECT d.name,d.status,octet_length(d.body) AS bytes,left(c.content,500) AS preview
    FROM ai_documents d JOIN ai_brains b ON b.user_id=d.user_id AND b.allow_support
    LEFT JOIN ai_chunks c ON c.document_id=d.id AND c.user_id=d.user_id AND c.position=1
    WHERE d.user_id=$1`,
      [owner],
    );
    await audit(req, 'brain.support.inspected', 'account', owner);
    res.json({ ...item, documents });
  }),
);
adminBrain.get(
  '/operations',
  ah(async (req, res) => {
    const enabled = await enabledProviders();
    const usage =
      await rows(`SELECT provider,count(*) AS runs,sum(input_tokens+output_tokens) AS tokens,sum(cost_microusd) AS cost
    FROM ai_agent_executions WHERE provider IS NOT NULL GROUP BY provider`);
    const providers = Object.entries(AI_PROVIDERS).map(([provider, p]) => ({
      provider,
      label: p.label,
      enabled: enabled.includes(provider),
      usage: usage.find((u) => u.provider === provider),
    }));
    const events =
      await rows(`SELECT e.operation,e.outcome,e.created_at,u.email,c.provider FROM ai_events e LEFT JOIN users u ON u.id=e.user_id
    LEFT JOIN mcp_connections c ON c.id=e.connection_id ORDER BY e.created_at DESC LIMIT 100`);
    const businesses =
      await rows(`SELECT u.email,u.id,exists(SELECT 1 FROM ai_brains b WHERE b.user_id=u.id AND allow_support) AS support,coalesce(sum(octet_length(d.body)),0) AS bytes,count(d.id) AS documents,
    count(*) FILTER(WHERE d.status='ready') AS indexed,count(*) FILTER(WHERE d.status='failed') AS failed
    FROM users u LEFT JOIN ai_documents d ON d.user_id=u.id WHERE EXISTS (SELECT 1 FROM ai_agent_subscriptions s WHERE s.user_id=u.id)
    GROUP BY u.id ORDER BY u.email LIMIT 500`);
    const jobs = await rows(`SELECT e.id,u.email,a.name,e.status,e.error_message,e.result_data->'tools' AS tools,
    round(extract(epoch from coalesce(e.finished_at,now())-e.started_at),1) AS duration FROM ai_agent_executions e
    JOIN users u ON u.id=e.user_id JOIN ai_agents a ON a.id=e.agent_id
    ORDER BY (e.status IN ('queued','running')) DESC,e.created_at DESC LIMIT 100`);
    const [policy] = await rows('SELECT days FROM ai_retention');
    res.json({
      providers,
      events,
      jobs,
      businesses,
      days: policy?.days,
      endpoint: config.mcp.issuerUrl + '/mcp',
      tools: toolSet.map((t) => t.name),
    });
  }),
);
