import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db/pool.js';
import { requireAuth } from '../middleware/auth.js';
import { email, fullName } from '../utils/validators.js';
import { ah, badRequest, forbidden, notFound, parse } from '../utils/http.js';
import { allowed, groups, manageAdmin, team } from '../services/main-admin.js';
import { audit } from '../services/audit.js';
import { refundStudio } from '../services/studio-billing.js';

export const ownerTeam = Router(),
  operations = Router();
const id = z.string().uuid(),
  text = z.string().trim().min(1).max(3000);
const noCache = (_req, res, next) => {
  res.set('Cache-Control', 'private,no-store');
  next();
};
ownerTeam.use(noCache);
ownerTeam.get(
  '/',
  ah(async (req, res) => {
    const logs = await query(
      `SELECT actor_id,actor_email,action,entity_id,details,ip_address,created_at FROM audit_logs
    WHERE action LIKE 'team.%' OR action LIKE 'ops.%' OR actor_id IN (SELECT user_id FROM main_admins)
    ORDER BY created_at DESC LIMIT 200 OFFSET $1`,
      [parse(z.coerce.number().int().min(0), req.query.offset || 0)],
    );
    res.json({ groups, items: await team(), logs: logs.rows });
  }),
);
ownerTeam.post(
  '/',
  ah(async (req, res) => {
    try {
      const data = parse(
        z
          .object({
            action: z.enum(['create', 'promote', 'edit', 'reset', 'activate', 'suspend', 'revoke', 'demote', 'delete']),
            id: id.optional(),
            full_name: fullName.optional(),
            email: email.optional(),
            permissions: z.array(z.enum(allowed)).max(allowed.length).default([]),
            departments: z.array(z.string().trim().min(1).max(80)).max(30).default([]),
          })
          .strict(),
        req.body,
      );
      if (['create', 'edit', 'promote'].includes(data.action) && (!data.full_name || !data.email))
        throw badRequest('Enter a name and email.');
      if (!['create', 'promote'].includes(data.action) && !data.id) throw badRequest('Select an administrator.');
      res.json(await manageAdmin(req, data));
    } catch (e) {
      await audit(req, 'team.change_failed', 'main_admin', String(req.body?.id || '').slice(0, 40), {
        outcome: 'failure',
        session: req.sessionId,
      });
      throw e;
    }
  }),
);

// No generic passthrough to Super Admin routes. Every view is a safe projection.
const views = {
  'agents.view': 'SELECT id,name,status,description,price_minor,currency FROM ai_agents ORDER BY name',
  'agents.publish': "SELECT id,name,status FROM ai_agents WHERE status IN ('published','disabled') ORDER BY name",
  'agents.listings': "SELECT id,name,description FROM ai_agents WHERE status='published' ORDER BY name",
  'agents.performance':
    "SELECT a.name,count(*) AS tasks,count(*) FILTER(WHERE e.status='failed') AS failed FROM ai_agent_executions e JOIN ai_agents a ON a.id=e.agent_id GROUP BY a.name",
  'subscriptions.view':
    "SELECT p.id,u.email,p.plan->>'name' AS plan,p.starts,p.ends,p.stopped_at FROM studio_passes p JOIN users u ON u.id=p.user_id ORDER BY p.created_at DESC",
  'subscriptions.requests': 'SELECT id,body,status,reply,created_at FROM studio_requests ORDER BY created_at DESC',
  'subscriptions.analytics':
    "SELECT plan->>'name' AS plan,count(*) AS active FROM studio_passes WHERE now() BETWEEN starts AND ends AND stopped_at IS NULL GROUP BY 1",
  'plans.manage': 'SELECT code,name,kind,price,enabled FROM studio_plans WHERE NOT archived ORDER BY name',
  'customers.view':
    "SELECT id,full_name,email,is_active,created_at FROM users WHERE role='member' ORDER BY created_at DESC",
  'customers.support':
    "SELECT id,topic,detail,resolved FROM studio_feedback WHERE topic<>'plugin' ORDER BY created_at DESC",
  'customers.suspend':
    "SELECT id,full_name,email,is_active FROM users WHERE role='member' AND is_active ORDER BY created_at DESC",
  'customers.activity':
    "SELECT u.id,u.full_name,u.last_login_at,count(e.id) AS runs FROM users u LEFT JOIN ai_agent_executions e ON e.user_id=u.id WHERE u.role='member' GROUP BY u.id ORDER BY u.last_login_at DESC NULLS LAST",
  'payments.view':
    "SELECT reference,amount,coalesce(plan->'options'->>'currency','NGN') AS currency,status,created_at FROM studio_invoices UNION ALL SELECT reference,amount_minor,currency,status,created_at FROM agent_billing_records UNION ALL SELECT reference,amount_kobo,currency,status,created_at FROM payments ORDER BY created_at DESC",
  'payments.reports':
    "SELECT coalesce(plan->'options'->>'currency','NGN') AS currency,status,count(*) AS transactions,sum(amount) AS minor_units FROM studio_invoices GROUP BY 1,2",
  'payments.refund':
    "SELECT reference,amount,coalesce(plan->'options'->>'currency','NGN') AS currency,paid_at FROM studio_invoices WHERE status='paid' AND refund_status IS NULL ORDER BY paid_at DESC",
  'ai.usage':
    'SELECT source,sum(input_tokens) AS input_tokens,sum(output_tokens) AS output_tokens FROM ai_agent_executions GROUP BY source',
  'ai.models': 'SELECT t.code AS level,m.healthy,m.checked_at,m.enabled FROM studio_models m JOIN studio_tier_models t ON t.model_id=m.id',
  'ai.errors':
    "SELECT agent_id,error_message,finished_at FROM ai_agent_executions WHERE status='failed' ORDER BY finished_at DESC",
  'ai.reports': 'SELECT operation,outcome,count(*) AS events FROM ai_events GROUP BY operation,outcome',
  'plugins.view':
    'SELECT p.provider,p.enabled,count(c.id) AS accounts FROM studio_plugins p LEFT JOIN studio_connections c USING(provider) GROUP BY p.provider',
  'plugins.manage': 'SELECT provider,enabled FROM studio_plugins',
  'plugins.assist': "SELECT id,detail,resolved FROM studio_feedback WHERE topic='plugin' ORDER BY created_at DESC",
  'support.view': 'SELECT id,question,answer,support_status,created_at FROM member_questions ORDER BY created_at DESC',
  'support.reply': 'SELECT id,question,answer FROM member_questions ORDER BY created_at DESC',
  'support.manage': 'SELECT id,question,support_status FROM member_questions ORDER BY created_at DESC',
};
const changes = {
  'agents.publish': [
    "UPDATE ai_agents SET status=$2 WHERE id=$1 AND status IN ('published','disabled') RETURNING status",
    z.enum(['published', 'disabled']),
  ],
  'agents.listings': [
    "UPDATE ai_agents SET description=$2 WHERE id=$1 AND status='published' RETURNING description",
    text,
  ],
  'subscriptions.requests': [
    "UPDATE studio_requests SET reply=$2,status='answered' WHERE id=$1 RETURNING status",
    text,
  ],
  'plans.manage': [
    'UPDATE studio_plans SET enabled=$2 WHERE code=$1 AND NOT archived AND price>0 RETURNING enabled',
    z.boolean(),
  ],
  'customers.suspend': [
    "UPDATE users SET is_active=false,token_version=token_version+1 WHERE role='member' AND id=$1 AND is_active AND $2 RETURNING is_active",
    z.literal(true),
  ],
  'customers.support': [
    "UPDATE studio_feedback SET resolved=$2 WHERE id=$1 AND topic<>'plugin' RETURNING resolved",
    z.boolean(),
  ],
  'plugins.manage': ['UPDATE studio_plugins SET enabled=$2 WHERE provider=$1 RETURNING enabled', z.boolean()],
  'plugins.assist': [
    "UPDATE studio_feedback SET resolved=$2 WHERE id=$1 AND topic='plugin' RETURNING resolved",
    z.boolean(),
  ],
  'support.manage': [
    'UPDATE member_questions SET support_status=$2 WHERE id=$1 RETURNING support_status',
    z.enum(['open', 'closed']),
  ],
  'support.reply': [
    "UPDATE member_questions SET answer=$2,answered_by=$3,answered_at=now(),support_status='answered' WHERE id=$1 RETURNING support_status",
    text,
  ],
};
operations.use(
  noCache,
  requireAuth,
  ah(async (req, res, next) => {
    if (req.user.role !== 'main_admin' || !req.sessionId) throw forbidden();
    const {
      rows: [profile],
    } = await query("SELECT departments,permissions FROM main_admins WHERE user_id=$1 AND status='active'", [
      req.user.id,
    ]);
    if (!profile) throw forbidden();
    req.staff = profile;
    next();
  }),
);
operations.get(
  '/',
  ah(async (req, res) => {
    const { rows } = await query(
      "SELECT action,created_at,entity_id,details->>'outcome' AS outcome FROM audit_logs WHERE actor_id=$1 ORDER BY created_at DESC LIMIT 80",
      [req.user.id],
    );
    res.json({ ...req.staff, history: rows });
  }),
);
operations.all(
  '/:permission',
  ah(async (req, res) => {
    const key = req.params.permission,
      read = req.method === 'GET',
      action = 'ops.' + (allowed.includes(key) ? key : 'denied') + (read ? '.read' : '.change');
    const meta = { session: req.sessionId, device: String(req.headers['user-agent'] || '').slice(0, 140) };
    const record = String(req.body?.record || '').slice(0, 100);
    try {
      if (!allowed.includes(key) || !req.staff.permissions.includes(key) || !Object.hasOwn(views, key))
        throw forbidden();
      if (read) {
        const { rows } = await query(views[key] + ' LIMIT 100 OFFSET $1', [
          parse(z.coerce.number().int().min(0), req.query.offset || 0),
        ]);
        await audit(req, action, key, null, { ...meta, outcome: 'success' });
        return res.json({ items: rows });
      }
      if (req.method !== 'POST') throw forbidden();
      if (key === 'payments.refund') {
        if (req.body.confirm !== true) throw badRequest('Confirm refund.');
        await refundStudio(record);
        await audit(req, action, key, record, { ...meta, outcome: 'success' });
      } else {
        if (!Object.hasOwn(changes, key)) throw forbidden();
        const [sql, schema] = changes[key],
          value = parse(schema, req.body.value);
        if (!['plans.manage', 'plugins.manage'].includes(key)) parse(id, record);
        await withTransaction(async (c) => {
          const auth = await c.query(
            `SELECT 1 FROM main_admins m JOIN users u ON u.id=m.user_id WHERE u.id=$1 AND u.is_active AND u.token_version=$2
          AND m.status='active' AND $3=ANY(m.permissions) FOR SHARE OF m,u`,
            [req.user.id, req.user.token_version, key],
          );
          if (!auth.rowCount) throw forbidden();
          const field = key === 'plans.manage' ? 'code' : key === 'plugins.manage' ? 'provider' : 'id';
          const before = (await c.query('SELECT * FROM (' + views[key] + ') v WHERE ' + field + '=$1', [record]))
            .rows[0];
          if (!before) throw notFound();
          const {
            rows: [after],
          } = await c.query(sql, key === 'support.reply' ? [record, value, req.user.id] : [record, value]);
          if (!after) throw notFound();
          const old = Object.fromEntries(Object.keys(after).map((k) => [k, before[k]]));
          await c.query(
            `INSERT INTO audit_logs(actor_id,actor_email,action,entity_type,entity_id,details,ip_address) VALUES($1,$2,$3,$4,$5,$6,$7)`,
            [
              req.user.id,
              req.user.email,
              action,
              key,
              record,
              { ...meta, before: old, after, outcome: 'success' },
              req.ip,
            ],
          );
        });
      }
      res.json({ ok: true });
    } catch (e) {
      await audit(req, action, key, record, { ...meta, outcome: 'failure' });
      throw e;
    }
  }),
);
