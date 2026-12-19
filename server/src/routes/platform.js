import { limits, requireSlot } from '../services/workforce.js';
import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import { query, withTransaction } from '../db/pool.js';
import { ah, parse, badRequest, notFound, forbidden } from '../utils/http.js';
import { audit } from '../services/audit.js';
import { passFor } from '../services/studio-billing.js';
import { catalog } from '../services/studio-plugins.js';
import { emailConfigured } from '../services/email.js';
import { cloudinaryConfigured } from '../services/cloudinary.js';
export const ownerPlatform = Router(),
  customerPlatform = Router();
const list = async (sql, args = []) => (await query(sql, args)).rows;
const uuid = z.string().uuid();
for (const router of [ownerPlatform, customerPlatform]) {
  const admin = router === ownerPlatform;
  router.use((req, res, next) => {
    res.set('Cache-Control', 'private,no-store');
    next();
  });
  router.get(
    '/automation',
    ah(async (req, res) => {
      const owner = admin ? null : req.user.id;
      const items = await list(
        `SELECT w.id,w.name,w.enabled,w.status,w.trigger_type,(SELECT coalesce(l.delivery_status,l.status,h.output_data->>'email') FROM workflow_executions h
        LEFT JOIN email_logs l ON l.user_id=h.user_id AND l.template='briefing:'||h.id WHERE h.workflow_id=w.id ORDER BY h.created_at DESC LIMIT 1) AS delivery,w.last_run_at,w.next_run_at,w.total_runs,w.last_error,a.name AS agent,
 CASE WHEN $1::uuid IS NULL THEN u.email ELSE w.description END AS detail,
 (SELECT e.status FROM workflow_executions h JOIN ai_agent_executions e ON e.id=h.agent_execution_id WHERE h.workflow_id=w.id ORDER BY h.created_at DESC LIMIT 1) AS latest
 FROM workflows w JOIN users u ON u.id=w.user_id LEFT JOIN ai_agents a ON a.id=w.agent_id WHERE w.type='agent_task' AND ($1::uuid IS NULL OR w.user_id=$1) ORDER BY w.created_at DESC`,
        [owner],
      );
      res.json({
        items,
        scheduler: config.scheduler.enabled,
        active: !admin && limits((await passFor(owner, 'workspace'))?.plan).automations,
        agents: admin
          ? []
          : await list(
              `SELECT a.id,a.name FROM ai_agents a JOIN ai_agent_subscriptions s ON s.agent_id=a.id WHERE s.user_id=$1 AND s.execution_status='active' AND ai_access_basis(s.id) IS NOT NULL`,
              [owner],
            ),
      });
    }),
  );
  router.post(
    '/automation/state',
    ah(async (req, res) => {
      const { id, enabled } = parse(z.object({ id: uuid, enabled: z.boolean() }), req.body);
      if (admin && enabled) throw forbidden('Customers must resume their own tasks.');
      if (enabled && !limits((await passFor(req.user.id, 'workspace'))?.plan).automations)
        throw forbidden('Workspace access required.');
      const r = await query(
        `UPDATE workflows SET enabled=$2,status=CASE WHEN $2 THEN 'active' ELSE 'paused' END,last_error=NULL WHERE id=$1 AND type='agent_task' AND status<>'completed' AND ($3::uuid IS NULL OR user_id=$3)`,
        [id, enabled, admin ? null : req.user.id],
      );
      if (!r.rowCount) throw notFound();
      await audit(req, 'automation.state', 'workflows', id, { enabled });
      res.json({ ok: true });
    }),
  );
}
customerPlatform.post(
  '/automation',
  ah(async (req, res) => {
    const d = parse(
      z.object({
        name: z.string().trim().min(1).max(80),
        task: z.string().trim().min(1).max(12000),
        agent: uuid,
        start: z.string().datetime(),
        repeat: z.enum(['once', 'daily', 'weekly']),
        email: z.boolean().default(false),
      }),
      req.body,
    );
    if (new Date(d.start) <= new Date()) throw badRequest('Choose a future start time.');
    if (!config.scheduler.enabled) throw badRequest('Scheduling is disabled.');
    if (!limits((await passFor(req.user.id, 'workspace'))?.plan).automations)
      throw forbidden('Workspace access required.');
    await requireSlot(req.user.id, d.agent, await passFor(req.user.id, 'workspace'), { query });
    const r = await query(
      `INSERT INTO workflows(user_id,name,description,type,trigger_type,agent_id,status,next_run_at,timezone,trigger_config)
 SELECT user_id,$2,$3,'agent_task',$4,agent_id,'active',$5,'UTC',$7 FROM ai_agent_subscriptions WHERE user_id=$1 AND agent_id=$6 AND execution_status='active' AND ai_access_basis(id) IS NOT NULL RETURNING id`,
      [req.user.id, d.name, d.task, d.repeat, d.start, d.agent, { email: d.email }],
    );
    if (!r.rowCount) throw forbidden('Activate your agent first.');
    res.json(r.rows[0]);
  }),
);
ownerPlatform.get(
  '/summary',
  ah(async (req, res) => {
    const [counts] =
      await list(`SELECT (SELECT count(*) FROM ai_agents WHERE status='published') AS published,(SELECT count(*) FROM ai_brains) AS brains,
 (SELECT count(*) FROM studio_passes WHERE starts<=now() AND ends>now() AND stopped_at IS NULL AND access_source<>'admin_test') AS terms,
 (SELECT count(*) FROM mcp_connections c JOIN users u ON u.id=c.user_id WHERE c.status='active' AND c.account_version=u.token_version AND u.is_active) AS connected,
 (SELECT count(*) FROM ai_agent_executions WHERE status='queued') AS queued,
 (SELECT count(*) FROM ai_agent_executions WHERE status='failed' AND created_at>now()-interval '24 hours') AS failed`);
    res.json({
      counts,
      revision: process.env.RENDER_GIT_COMMIT || null,
      setup: {
        Scheduler: config.scheduler.enabled,
        Resend: emailConfigured(),
        Cloudinary: cloudinaryConfigured(),
        OneSignal: !!(config.onesignal.appId && config.onesignal.restApiKey),
        Paystack: !!config.paystack.secretKey,
        OpenRouter: !!config.ghostAi.providers.openrouter.apiKey,
        Anthropic: !!config.ghostAi.providers.anthropic.apiKey,
        'Credential encryption': !!config.ghostAi.credentialEncryptionKey,
      },
      events: await list(
        "SELECT operation,outcome,count(*) AS events FROM ai_events WHERE created_at>now()-interval '24 hours' GROUP BY 1,2 ORDER BY 3 DESC LIMIT 40",
      ),
    });
  }),
);
ownerPlatform.get(
  '/brains',
  ah(async (req, res) => {
    const items = await list(`SELECT u.email,b.user_id,b.memory_enabled,b.updated_at,
 (SELECT count(*) FROM ai_memories WHERE user_id=b.user_id) AS memories,
 (SELECT count(*) FROM ai_documents WHERE user_id=b.user_id) AS documents,
 (SELECT count(*) FROM ai_documents WHERE user_id=b.user_id AND status='failed') AS failed
 FROM ai_brains b JOIN users u ON u.id=b.user_id WHERE u.role='member' ORDER BY b.updated_at DESC`);
    res.json({ items });
  }),
);
ownerPlatform.post(
  '/brains',
  ah(async (req, res) => {
    const id = parse(uuid, req.body.id);
    const r = await query(
      "UPDATE ai_documents SET status='queued',started_at=NULL WHERE user_id=$1 AND status='failed'",
      [id],
    );
    await audit(req, 'brain.retry', 'ai_brains', id, { count: r.rowCount });
    res.json({ ok: true });
  }),
);
ownerPlatform.get(
  '/mcp',
  ah(async (req, res) => {
    res.json({
      endpoint: config.mcp.issuerUrl + '/mcp',
      items: await list(`SELECT c.id,u.email,c.provider,c.scopes,c.last_seen_at,
 CASE WHEN c.account_version<>u.token_version OR NOT u.is_active THEN 'revoked' ELSE c.status END AS status FROM mcp_connections c JOIN users u ON u.id=c.user_id ORDER BY c.created_at DESC`),
    });
  }),
);
ownerPlatform.post(
  '/mcp',
  ah(async (req, res) => {
    const id = parse(uuid, req.body.id);
    await withTransaction(async (c) => {
      if (
        !(
          await c.query(
            "UPDATE mcp_connections SET status='revoked',revoked_at=now() WHERE id=$1 AND status='active'",
            [id],
          )
        ).rowCount
      )
        throw notFound();
      await c.query('UPDATE oauth_refresh_tokens SET revoked_at=now() WHERE connection_id=$1 AND revoked_at IS NULL', [
        id,
      ]);
    });
    await audit(req, 'oauth.revoked', 'mcp_connection', id);
    res.json({ ok: true });
  }),
);
ownerPlatform.get(
  '/credits',
  ah(async (req, res) => {
    res.json({
      items: await list(
        `SELECT u.id,u.email,coalesce(sum(l.amount),0) AS balance FROM users u LEFT JOIN studio_ledger l ON l.user_id=u.id AND valid_from<=now() WHERE u.role='member' GROUP BY u.id ORDER BY u.email`,
      ),
    });
  }),
);
ownerPlatform.post(
  '/credits',
  ah(async (req, res) => {
    const d = parse(
      z.object({
        id: uuid,
        request: uuid,
        amount: z.number().int().positive().max(100000000),
        reason: z.string().trim().min(4).max(150),
      }),
      req.body,
    );
    const r = await query(
      `INSERT INTO studio_ledger(entry,user_id,amount,reason) SELECT $1,id,$3,$4 FROM users WHERE role='member' AND id=$2 ON CONFLICT DO NOTHING`,
      ['grant:' + d.request, d.id, d.amount, 'Admin grant · ' + d.reason],
    );
    if (r.rowCount) await audit(req, 'credit.grant', 'user', d.id, d);
    res.json({ ok: true });
  }),
);
ownerPlatform.get(
  '/finance',
  ah(async (req, res) => {
    res.json({
      items: await list(`SELECT currency,product,status,count(*) AS receipts,sum(amount) AS total FROM (
 SELECT currency,'Membership' AS product,status,amount_kobo AS amount FROM payments UNION ALL SELECT currency,'Agent',status,amount_minor FROM agent_billing_records UNION ALL
 SELECT coalesce(plan->'options'->>'currency','NGN'),plan->>'kind',status,amount FROM studio_invoices) receipts GROUP BY 1,2,3 ORDER BY 1,2,3`),
      expenses: await list(
        'SELECT m.label,sum(c.cost) AS cost,count(c.id) AS calls FROM studio_models m JOIN studio_model_calls c ON m.id=c.model_id GROUP BY m.id ORDER BY cost DESC',
      ),
    });
  }),
);
ownerPlatform.get(
  '/plugins',
  ah(async (req, res) => {
    const connections = await list('SELECT provider,count(*) AS accounts FROM studio_connections GROUP BY provider');
    res.json({
      items: (await catalog()).map((p) => ({
        ...p,
        accounts: connections.find((c) => c.provider === p.provider)?.accounts || 0,
      })),
    });
  }),
);
