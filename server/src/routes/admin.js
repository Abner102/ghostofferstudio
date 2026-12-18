import {ownerPlatform} from './platform.js';
import {ownerTeam} from './main-admin.js';
import {adminStudio} from './studio.js';
import { adminYoutube } from './youtube-live.js';
import { Router } from 'express';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { config, VVIP_PRICE_KOBO } from '../config.js';
import { query, withTransaction } from '../db/pool.js';
import { requireAuth, requireSuperAdmin } from '../middleware/auth.js';
import { ah, badRequest, notFound, parse } from '../utils/http.js';
import { optDate, optImageUrl, optText, optUrl, stringList, tier, uuid } from '../utils/validators.js';
import { audit } from '../services/audit.js';
import { paystackConfigured, verifyTransaction, fulfillPayment } from '../services/paystack.js';
import { audienceRecipients, createNotification, deliverNotification } from '../services/notifications.js';
import {
  PUSH_CATEGORIES, PUSH_CATEGORY_KEYS, deliverPush, missingPushSettings, pushConfigured, pushStats, recipientsOf, sendTestPush,
} from '../services/push.js';
import { emailConfigured, explainEmailError, missingEmailSettings, renderEmail, retryEmailLog, senderAddress, sendEmail, verifyEmailTransport } from '../services/email.js';
import { EMAIL_RE, kickQueue, quotaStatus } from '../services/campaigns.js';
import { runSchedulerTick } from '../services/scheduler.js';
import { sendPaymentEmails } from '../services/receipts.js';
import { invalidateSiteCache } from '../services/cms.js';
import { cloudinaryConfigured } from '../services/cloudinary.js';
import contentRoutes from './admin-content.js';
import cmsRoutes from './admin-cms.js';
import campaignRoutes from './admin-campaigns.js';
import announcementRoutes from './admin-announcements.js';
import videoRoutes from './admin-videos.js';
import featureCardRoutes from './admin-feature-cards.js';
import liveRoutes from './admin-live.js';
import ghostAiRoutes from './admin-ghost-ai.js';

const router = Router();
// Every admin route requires a logged-in Super Admin. Checked on the server for every request.
router.use(requireAuth, requireSuperAdmin);
router.use('/team',ownerTeam);
router.use('/platform',ownerPlatform);
// Any successful admin change may affect the public website, so its short-lived cache is cleared.
router.use((req, res, next) => {
  if (req.method !== 'GET') res.on('finish', () => { if (res.statusCode < 400) invalidateSiteCache(); });
  next();
});

router.use(contentRoutes);
router.use(cmsRoutes);
router.use(campaignRoutes);
router.use(announcementRoutes);
router.use(videoRoutes);
router.use(featureCardRoutes);
router.use('/youtube-live',adminYoutube);
router.use('/studio',adminStudio);
router.use(liveRoutes);
router.use('/ghost-ai', ghostAiRoutes);

const pageParams = (q) => {
  const limit = Math.min(Math.max(Number(q.limit) || 50, 1), 200);
  const page = Math.max(Number(q.page) || 1, 1);
  return { limit, offset: (page - 1) * limit, page };
};

// ---------------------------------------------------------------- Analytics

router.get('/stats', ah(async (_req, res) => {
  const [members, tiers, payments, revenue, signups, content, notifications, recentPayments] = await Promise.all([
    query(`SELECT count(*)::int AS total,
                  count(*) FILTER (WHERE created_at > now() - interval '7 days')::int AS last7,
                  count(*) FILTER (WHERE onboarding_step = 'complete')::int AS onboarded
             FROM users WHERE role = 'member'`),
    query(`SELECT COALESCE(m.tier,'free') AS tier, count(*)::int AS n
             FROM users u LEFT JOIN memberships m ON m.user_id = u.id
            WHERE u.role = 'member' AND COALESCE(m.status,'active') = 'active' GROUP BY 1`),
    query(`SELECT status, count(*)::int AS n FROM payments GROUP BY status`),
    query(`SELECT tier, COALESCE(sum(amount_kobo),0)::bigint AS kobo, count(*)::int AS n
             FROM payments WHERE status = 'success' GROUP BY tier`),
    query(`SELECT to_char(date_trunc('day', created_at), 'YYYY-MM-DD') AS day, count(*)::int AS n
             FROM users WHERE role = 'member' AND created_at > now() - interval '30 days' GROUP BY 1 ORDER BY 1`),
    query(`SELECT (SELECT count(*)::int FROM programs) AS programs,
                  (SELECT count(*)::int FROM sessions) AS sessions,
                  (SELECT count(*)::int FROM videos WHERE slot IS NULL) AS videos,
                  (SELECT count(*)::int FROM recordings) AS recordings,
                  (SELECT count(*)::int FROM resources) AS resources,
                  (SELECT count(*)::int FROM member_questions WHERE answer IS NULL) AS open_questions,
                  (SELECT count(*)::int FROM assignment_submissions WHERE status = 'submitted') AS pending_submissions`),
    query(`SELECT (SELECT count(*)::int FROM notifications WHERE status = 'scheduled') AS scheduled,
                  (SELECT count(*)::int FROM email_logs WHERE status = 'sent' AND created_at > now() - interval '7 days') AS emails_sent_7d,
                  (SELECT count(*)::int FROM email_logs WHERE status = 'failed' AND created_at > now() - interval '7 days') AS emails_failed_7d`),
    query(`SELECT p.reference, p.tier, p.amount_kobo, p.status, p.created_at, u.full_name, u.email
             FROM payments p JOIN users u ON u.id = p.user_id ORDER BY p.created_at DESC LIMIT 8`),
  ]);
  const tierCounts = { free: 0, vip: 0, vvip: 0 };
  for (const r of tiers.rows) tierCounts[r.tier] = r.n;
  const rev = { vip: 0, vvip: 0, total: 0 };
  for (const r of revenue.rows) { rev[r.tier] = r.kobo / 100; rev.total += r.kobo / 100; }
  res.json({
    members: members.rows[0],
    tiers: tierCounts,
    payments: Object.fromEntries(payments.rows.map((r) => [r.status, r.n])),
    revenue: rev,
    signups: signups.rows,
    content: content.rows[0],
    notifications: notifications.rows[0],
    recentPayments: recentPayments.rows,
  });
}));

// ---------------------------------------------------------------- Members

router.get('/users', ah(async (req, res) => {
  const { limit, offset, page } = pageParams(req.query);
  const params = [];
  const where = [];
  if (req.query.search) {
    params.push(`%${String(req.query.search).slice(0, 100).toLowerCase()}%`);
    where.push(`(lower(u.full_name) LIKE $${params.length} OR lower(u.email) LIKE $${params.length} OR u.whatsapp LIKE $${params.length})`);
  }
  if (['free', 'vip', 'vvip'].includes(req.query.tier)) {
    params.push(req.query.tier);
    where.push(`COALESCE(m.tier,'free') = $${params.length}`);
  }
  if (req.query.role === 'super_admin' || req.query.role === 'member') {
    params.push(req.query.role);
    where.push(`u.role = $${params.length}`);
  }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [{ rows }, { rows: total }] = await Promise.all([
    query(
      `SELECT u.id, u.full_name, u.email, u.whatsapp, u.role, u.onboarding_step, u.is_active, u.created_at, u.last_login_at,
              COALESCE(m.tier,'free') AS tier, COALESCE(m.status,'active') AS membership_status, m.source AS membership_source,
              m.activated_at, m.notes
         FROM users u LEFT JOIN memberships m ON m.user_id = u.id ${w}
        ORDER BY u.created_at DESC LIMIT ${limit} OFFSET ${offset}`,
      params,
    ),
    query(`SELECT count(*)::int AS n FROM users u LEFT JOIN memberships m ON m.user_id = u.id ${w}`, params),
  ]);
  res.json({ items: rows, total: total[0].n, page, limit });
}));

router.get('/users/export.csv', ah(async (_req, res) => {
  const { rows } = await query(
    `SELECT u.full_name, u.email, u.whatsapp, COALESCE(m.tier,'free') AS tier, COALESCE(m.status,'active') AS status,
            u.onboarding_step, u.created_at
       FROM users u LEFT JOIN memberships m ON m.user_id = u.id WHERE u.role = 'member' ORDER BY u.created_at`,
  );
  // Prefix cells that start with formula characters so spreadsheets do not execute them.
  const cell = (v) => {
    let s = v instanceof Date ? v.toISOString() : String(v ?? '');
    if (/^[=+\-@]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  };
  const csv = ['Full name,Email,WhatsApp,Tier,Status,Onboarding step,Registered']
    .concat(rows.map((r) => [r.full_name, r.email, r.whatsapp, r.tier, r.status, r.onboarding_step, r.created_at].map(cell).join(',')))
    .join('\n');
  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.set('Content-Disposition', 'attachment; filename="members.csv"');
  res.send(csv);
}));

router.get('/users/:id', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const { rows } = await query(
    `SELECT u.id, u.full_name, u.email, u.whatsapp, u.role, u.onboarding_step, u.is_active, u.email_opt_in, u.created_at, u.last_login_at,
            COALESCE(m.tier,'free') AS tier, COALESCE(m.status,'active') AS membership_status, m.source AS membership_source,
            m.activated_at, m.notes
       FROM users u LEFT JOIN memberships m ON m.user_id = u.id WHERE u.id = $1`,
    [id],
  );
  if (!rows.length) throw notFound('Member not found.');
  const [payments, submissions, questions, progress] = await Promise.all([
    query('SELECT * FROM payments WHERE user_id = $1 ORDER BY created_at DESC', [id]),
    query(`SELECT s.*, a.title AS assignment_title FROM assignment_submissions s JOIN assignments a ON a.id = s.assignment_id
            WHERE s.user_id = $1 ORDER BY s.submitted_at DESC`, [id]),
    query('SELECT * FROM member_questions WHERE user_id = $1 ORDER BY created_at DESC', [id]),
    query('SELECT count(*)::int AS started, count(completed_at)::int AS completed FROM learning_progress WHERE user_id = $1', [id]),
  ]);
  res.json({ item: rows[0], payments: payments.rows, submissions: submissions.rows, questions: questions.rows, progress: progress.rows[0] });
}));

const membershipSchema = z.object({
  tier,
  status: z.enum(['active', 'suspended']).default('active'),
  notes: optText(1000),
  notify: z.boolean().default(true),
});

/** Manual membership management. Super Admin may grant or remove any tier, including VVIP. */
router.patch('/users/:id/membership', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const data = parse(membershipSchema, req.body);
  const before = await query('SELECT tier, status FROM memberships WHERE user_id = $1', [id]);
  const { rows } = await query(
    `INSERT INTO memberships (user_id, tier, status, source, notes, activated_at, updated_at)
     VALUES ($1, $2, $3, 'admin', $4, now(), now())
     ON CONFLICT (user_id) DO UPDATE
       SET tier = EXCLUDED.tier, status = EXCLUDED.status, source = 'admin', notes = EXCLUDED.notes,
           activated_at = CASE WHEN memberships.tier <> EXCLUDED.tier THEN now() ELSE memberships.activated_at END,
           updated_at = now()
     RETURNING *`,
    [id, data.tier, data.status, data.notes],
  );
  const prev = before.rows[0];
  if (data.tier !== 'free' && data.status === 'active' && (prev?.tier !== data.tier || prev?.status !== 'active')) {
    await query(`UPDATE users SET onboarding_step = 'vip_welcome' WHERE id = $1 AND onboarding_step = 'complete'`, [id]);
    if (data.notify) {
      await createNotification({
        title: `Your ${data.tier.toUpperCase()} membership is active`,
        body: `Hello {{name}}, your ${data.tier.toUpperCase()} membership has been activated by the Ghost Offers Studio team.`,
        category: 'membership', audience: 'user', targetUserId: id, linkUrl: '/dashboard', createdBy: req.user.id, sendPush: true,
      });
    }
  }
  await audit(req, 'membership.changed_by_admin', 'user', id, { from: prev || null, to: { tier: data.tier, status: data.status } });
  res.json({ item: rows[0] });
}));

router.patch('/users/:id', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const data = parse(z.object({
    is_active: z.boolean().optional(),
    role: z.enum(['member', 'super_admin']).optional(),
  }), req.body);
  if (id === req.user.id && (data.is_active === false || data.role === 'member')) {
    throw badRequest('You cannot deactivate or demote your own account.');
  }
  const { rows } = await query(
    `UPDATE users SET is_active = COALESCE($2, is_active), role = COALESCE($3, role),
            token_version = CASE WHEN $2 = FALSE OR $3 IS NOT NULL THEN token_version + 1 ELSE token_version END,
            updated_at = now()
      WHERE id = $1 AND role<>'main_admin' RETURNING id, is_active, role`,
    [id, data.is_active ?? null, data.role ?? null],
  );
  if (!rows.length) throw notFound('Member not found.');
  await audit(req, 'user.updated_by_admin', 'user', id, data);
  res.json({ item: rows[0] });
}));

/** Generates a one-time temporary password. It is shown once and never stored in plain text. */
router.post('/users/:id/reset-password', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const temp = `Gop-${crypto.randomBytes(6).toString('base64url')}${crypto.randomInt(10, 100)}`;
  const hash = await bcrypt.hash(temp, 12);
  const { rowCount } = await query(
    'UPDATE users SET password_hash = $2, token_version = token_version + 1, updated_at = now() WHERE id = $1 AND role<>\'main_admin\'',
    [id, hash],
  );
  if (!rowCount) throw notFound('Member not found.');
  await audit(req, 'user.password_reset_by_admin', 'user', id);
  res.json({ temporaryPassword: temp });
}));

// ---------------------------------------------------------------- Payments

router.get('/payments', ah(async (req, res) => {
  const { limit, offset, page } = pageParams(req.query);
  const params = [];
  const where = [];
  if (['pending', 'success', 'failed', 'abandoned', 'review'].includes(req.query.status)) {
    params.push(req.query.status);
    where.push(`p.status = $${params.length}`);
  }
  if (req.query.search) {
    params.push(`%${String(req.query.search).slice(0, 100).toLowerCase()}%`);
    where.push(`(lower(p.reference) LIKE $${params.length} OR lower(u.email) LIKE $${params.length} OR lower(u.full_name) LIKE $${params.length})`);
  }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [{ rows }, { rows: total }] = await Promise.all([
    query(
      `SELECT p.id, p.reference, p.tier, p.amount_kobo, p.currency, p.status, p.channel, p.verified_via, p.review_reason,
              p.paystack_transaction_id, p.paid_at, p.created_at, u.id AS user_id, u.full_name, u.email
         FROM payments p JOIN users u ON u.id = p.user_id ${w}
        ORDER BY p.created_at DESC LIMIT ${limit} OFFSET ${offset}`,
      params,
    ),
    query(`SELECT count(*)::int AS n FROM payments p JOIN users u ON u.id = p.user_id ${w}`, params),
  ]);
  res.json({ items: rows, total: total[0].n, page, limit });
}));

/** Ask Paystack again about a payment, e.g. when the member closed the page before returning. */
router.post('/payments/:id/reverify', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const { rows } = await query('SELECT reference FROM payments WHERE id = $1', [id]);
  if (!rows.length) throw notFound('Payment not found.');
  const verified = await verifyTransaction(rows[0].reference);
  const outcome = await fulfillPayment(rows[0].reference, verified, 'admin');
  await audit(req, 'payment.reverified', 'payment', id, { status: outcome.payment.status });
  res.json({ item: outcome.payment });
}));

/** Approve a payment held for review and grant its tier. */
router.post('/payments/:id/approve', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const payment = await withTransaction(async (client) => {
    const { rows } = await client.query('SELECT * FROM payments WHERE id = $1 FOR UPDATE', [id]);
    const p = rows[0];
    if (!p) throw notFound('Payment not found.');
    if (p.status !== 'review') throw badRequest('Only payments held for review can be approved.');
    await client.query(
      `UPDATE payments SET status = 'success', fulfilled_at = now(), verified_via = 'admin', updated_at = now() WHERE id = $1`,
      [id],
    );
    await client.query(
      `INSERT INTO memberships (user_id, tier, status, source) VALUES ($1, $2, 'active', 'admin')
       ON CONFLICT (user_id) DO UPDATE SET tier = CASE
           WHEN memberships.tier = 'vvip' THEN 'vvip' WHEN EXCLUDED.tier = 'vvip' THEN 'vvip' ELSE EXCLUDED.tier END,
         status = 'active', source = 'admin', activated_at = now(), updated_at = now()`,
      [p.user_id, p.tier],
    );
    return p;
  });
  await createNotification({
    title: `Your ${payment.tier.toUpperCase()} membership is active`,
    body: 'Hello {{name}}, your payment has been reviewed and your membership is now active.',
    category: 'payment', audience: 'user', targetUserId: payment.user_id, linkUrl: '/dashboard', createdBy: req.user.id,
    sendPush: true, sendEmail: false, triggerKey: `payment-success:${payment.id}`,
  });
  await sendPaymentEmails(payment, 'success', { alertAdmins: false });
  await audit(req, 'payment.approved', 'payment', id, { tier: payment.tier });
  res.json({ ok: true });
}));

// ---------------------------------------------------------------- VVIP activation

router.get('/vvip', ah(async (_req, res) => {
  const [feature, members, plan] = await Promise.all([
    query(`SELECT f.enabled, f.updated_at, u.email AS updated_by FROM feature_settings f
             LEFT JOIN users u ON u.id = f.updated_by WHERE f.feature_key = 'vvip_purchase'`),
    query(`SELECT u.id, u.full_name, u.email, u.whatsapp, m.status, m.source, m.activated_at
             FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.tier = 'vvip' ORDER BY m.activated_at DESC`),
    query(`SELECT * FROM membership_plans WHERE tier = 'vvip'`),
  ]);
  res.json({
    active: feature.rows[0]?.enabled === true,
    updatedAt: feature.rows[0]?.updated_at,
    updatedBy: feature.rows[0]?.updated_by,
    priceNaira: VVIP_PRICE_KOBO / 100,
    plan: plan.rows[0],
    members: members.rows,
  });
}));

router.post('/vvip/:action(activate|deactivate)', ah(async (req, res) => {
  const enabled = req.params.action === 'activate';
  await query(
    `UPDATE feature_settings SET enabled = $1, updated_by = $2, updated_at = now() WHERE feature_key = 'vvip_purchase'`,
    [enabled, req.user.id],
  );
  await audit(req, enabled ? 'vvip.activated' : 'vvip.deactivated', 'feature', 'vvip_purchase');
  res.json({ active: enabled });
}));

// ---------------------------------------------------------------- Plans, permissions, features

router.get('/plans', ah(async (_req, res) => {
  const { rows } = await query('SELECT * FROM membership_plans ORDER BY price_kobo');
  res.json({ items: rows, vvipPriceFixed: true });
}));

router.patch('/plans/:tier', ah(async (req, res) => {
  const t = parse(z.enum(['vip', 'vvip']), req.params.tier);
  const data = parse(z.object({
    name: z.string().trim().min(2).max(100).optional(),
    tagline: optText(300),
    benefits: stringList.optional(),
    image_url: optUrl,
    price_naira: z.number().int().min(100).max(10_000_000).optional(),
  }), req.body);
  if (t === 'vvip' && data.price_naira !== undefined && data.price_naira * 100 !== VVIP_PRICE_KOBO) {
    throw badRequest('The VVIP price is fixed at ₦325,000.');
  }
  const { rows } = await query(
    `UPDATE membership_plans SET name = COALESCE($2, name), tagline = CASE WHEN $3::boolean THEN $4 ELSE tagline END,
            benefits = COALESCE($5::jsonb, benefits), image_url = CASE WHEN $6::boolean THEN $7 ELSE image_url END,
            price_kobo = COALESCE($8, price_kobo), updated_at = now()
      WHERE tier = $1 RETURNING *`,
    [t, data.name ?? null, 'tagline' in req.body, data.tagline ?? null,
      data.benefits ? JSON.stringify(data.benefits) : null, 'image_url' in req.body, data.image_url ?? null,
      t === 'vip' && data.price_naira ? data.price_naira * 100 : null],
  );
  await audit(req, 'plan.updated', 'membership_plan', t, data);
  res.json({ item: rows[0] });
}));

router.get('/permissions', ah(async (_req, res) => {
  const { rows } = await query('SELECT * FROM membership_permissions ORDER BY permission_key, tier');
  res.json({ items: rows });
}));

router.put('/permissions', ah(async (req, res) => {
  const data = parse(z.object({ tier, permission_key: z.string().min(1).max(60), allowed: z.boolean() }), req.body);
  const { rows } = await query(
    `UPDATE membership_permissions SET allowed = $3, updated_at = now() WHERE tier = $1 AND permission_key = $2 RETURNING *`,
    [data.tier, data.permission_key, data.allowed],
  );
  if (!rows.length) throw notFound('Permission not found.');
  await audit(req, 'permission.updated', 'permission', `${data.tier}:${data.permission_key}`, { allowed: data.allowed });
  res.json({ item: rows[0] });
}));

router.get('/features', ah(async (_req, res) => {
  const { rows } = await query('SELECT * FROM feature_settings ORDER BY feature_key');
  res.json({ items: rows });
}));

router.patch('/features/:key', ah(async (req, res) => {
  const key = String(req.params.key).slice(0, 60);
  const { enabled } = parse(z.object({ enabled: z.boolean() }), req.body);
  const { rows } = await query(
    `UPDATE feature_settings SET enabled = $2, updated_by = $3, updated_at = now() WHERE feature_key = $1 RETURNING *`,
    [key, enabled, req.user.id],
  );
  if (!rows.length) throw notFound('Feature not found.');
  await audit(req, `feature.${enabled ? 'enabled' : 'disabled'}`, 'feature', key);
  res.json({ item: rows[0] });
}));

// ---------------------------------------------------------------- Integrations status

const mask = (v) => (v ? `${v.slice(0, 8)}…${v.slice(-4)}` : '');

router.get('/integrations', ah(async (_req, res) => {
  const { rows } = await query('SELECT * FROM membership_plans ORDER BY price_kobo');
  res.json({
    paystack: {
      configured: paystackConfigured(),
      mode: config.paystack.secretKey.startsWith('sk_live') ? 'live' : config.paystack.secretKey ? 'test' : 'not configured',
      publicKey: mask(config.paystack.publicKey),
      callbackUrl: `${config.frontendUrl}/payment/callback`,
      webhookUrl: `${config.publicApiUrl}/api/payments/webhook`,
      plans: rows.map((p) => ({ tier: p.tier, price_naira: p.price_kobo / 100 })),
    },
    email: {
      provider: 'resend', configured: emailConfigured(), missing: missingEmailSettings(), from: config.email.from || null,
      apiKeySet: Boolean(config.resend.apiKey), webhookConfigured: Boolean(config.resend.webhookSecret),
      webhookUrl: `${config.publicApiUrl}/api/webhooks/resend`, testMode: config.email.transport === 'json',
    },
    cloudinary: { configured: cloudinaryConfigured(), cloudName: config.cloudinary.cloudName || null },
    scheduler: { enabled: config.scheduler.enabled, intervalSeconds: config.scheduler.intervalMs / 1000 },
  });
}));

// ---------------------------------------------------------------- Notifications and email

router.get('/notifications', ah(async (req, res) => {
  const { limit, offset } = pageParams(req.query);
  const { rows } = await query(
    `SELECT n.*, u.email AS created_by_email,
            (SELECT count(*)::int FROM user_notifications un WHERE un.notification_id = n.id AND un.read_at IS NOT NULL) AS read_count,
            (SELECT count(*)::int FROM email_logs e WHERE e.notification_id = n.id AND e.status = 'sent') AS emails_sent,
            (SELECT count(*)::int FROM email_logs e WHERE e.notification_id = n.id AND e.status = 'failed') AS emails_failed
       FROM notifications n LEFT JOIN users u ON u.id = n.created_by
      ORDER BY n.scheduled_for DESC LIMIT ${limit} OFFSET ${offset}`,
  );
  res.json({ items: rows });
}));

const notificationSchema = z.object({
  title: z.string().trim().min(2).max(200),
  body: z.string().trim().min(2).max(5000),
  category: z.enum(['announcement', 'program', 'session', 'recording', 'reminder']).default('announcement'),
  link_url: z.union([z.string().trim().regex(/^\/[A-Za-z0-9/_-]*$/), optUrl]).optional().transform((v) => v || null),
  audience: z.enum(['all', 'free', 'vip', 'vvip', 'vip_and_above']).default('all'),
  program_id: z.union([uuid, z.literal(''), z.null()]).optional().transform((v) => v || null),
  send_email: z.boolean().default(true),
  scheduled_for: optDate,
  send_push: z.boolean().default(false),
  push_category: z.enum(PUSH_CATEGORY_KEYS).optional().nullable(),
  image_url: optImageUrl,
  // Only with "All members": also every browser that subscribed without an account.
  push_include_visitors: z.boolean().default(false),
});

router.post('/notifications', ah(async (req, res) => {
  const d = parse(notificationSchema, req.body);
  const n = await createNotification({
    title: d.title, body: d.body, category: d.category, linkUrl: d.link_url, audience: d.audience,
    programId: d.program_id, sendEmail: d.send_email, scheduledFor: d.scheduled_for, createdBy: req.user.id,
    sendPush: d.send_push, pushCategory: d.push_category || null, imageUrl: d.image_url || null,
    pushIncludeVisitors: d.push_include_visitors && d.audience === 'all' && !d.program_id,
  });
  await audit(req, 'notification.created', 'notification', n.id, { audience: d.audience, scheduled_for: d.scheduled_for, push: d.send_push });
  const { rows } = await query('SELECT * FROM notifications WHERE id = $1', [n.id]);
  res.status(201).json({ item: rows[0] });
}));

// ---------------------------------------------------------------- Push (OneSignal)

router.get('/push/status', ah(async (_req, res) => {
  const { rows: [t] } = await query(
    `SELECT count(*) FILTER (WHERE send_push)::int AS total,
            count(*) FILTER (WHERE push_status = 'sent')::int AS sent,
            count(*) FILTER (WHERE push_status = 'failed')::int AS failed
       FROM notifications WHERE created_at > now() - interval '30 days'`,
  );
  res.json({ configured: pushConfigured(), missing: missingPushSettings(), categories: PUSH_CATEGORIES, last30: t });
}));

router.post('/push/test', ah(async (req, res) => {
  try {
    const r = await sendTestPush(req.user);
    await audit(req, 'push.test_sent', 'user', req.user.id, { sent: r.sent });
    res.json(r);
  } catch (err) {
    throw badRequest(err.message);
  }
}));

router.get('/notifications/:id/push-stats', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const { rows: [n] } = await query('SELECT * FROM notifications WHERE id = $1', [id]);
  if (!n) throw notFound('Notification not found.');
  try {
    res.json({ stats: await pushStats(n) });
  } catch (err) {
    throw badRequest(err.message);
  }
}));

// A failed push can be sent again; OneSignal's idempotency key prevents duplicates of what already went out.
router.post('/notifications/:id/retry-push', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const { rows: [n] } = await query(
    `UPDATE notifications SET push_status = NULL, push_error = NULL
      WHERE id = $1 AND send_push AND push_status = 'failed' AND status = 'sent' AND audience <> 'custom' RETURNING *`,
    [id],
  );
  if (!n) throw badRequest('Only a failed push of a sent notification can be retried.');
  const users = n.inbox ? await recipientsOf(n.id) : await audienceRecipients(n);
  await deliverPush(n, users);
  await audit(req, 'push.retried', 'notification', id);
  const { rows: [after] } = await query('SELECT * FROM notifications WHERE id = $1', [id]);
  res.json({ item: after });
}));

router.post('/notifications/:id/cancel', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const { rows } = await query(
    `UPDATE notifications SET status = 'cancelled' WHERE id = $1 AND status = 'scheduled' RETURNING *`,
    [id],
  );
  if (!rows.length) throw badRequest('Only scheduled notifications can be cancelled.');
  await audit(req, 'notification.cancelled', 'notification', id);
  res.json({ item: rows[0] });
}));

router.post('/notifications/:id/send-now', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const { rowCount } = await query(
    `UPDATE notifications SET scheduled_for = now() WHERE id = $1 AND status = 'scheduled'`,
    [id],
  );
  if (!rowCount) throw badRequest('Only scheduled notifications can be sent.');
  const recipients = await deliverNotification(id);
  await audit(req, 'notification.sent_now', 'notification', id, { recipients });
  res.json({ recipients });
}));

router.get('/notification-rules', ah(async (_req, res) => {
  const { rows } = await query('SELECT * FROM notification_rules ORDER BY label');
  res.json({ items: rows });
}));

router.patch('/notification-rules/:key', ah(async (req, res) => {
  const key = String(req.params.key).slice(0, 60);
  const d = parse(z.object({
    enabled: z.boolean().optional(),
    send_email: z.boolean().optional(),
    send_push: z.boolean().optional(),
    title_template: z.string().trim().min(2).max(200).optional(),
    body_template: z.string().trim().min(2).max(5000).optional(),
  }), req.body);
  const { rows } = await query(
    `UPDATE notification_rules SET enabled = COALESCE($2, enabled), send_email = COALESCE($3, send_email),
            title_template = COALESCE($4, title_template), body_template = COALESCE($5, body_template),
            send_push = COALESCE($6, send_push), updated_at = now()
      WHERE rule_key = $1 RETURNING *`,
    [key, d.enabled ?? null, d.send_email ?? null, d.title_template ?? null, d.body_template ?? null, d.send_push ?? null],
  );
  if (!rows.length) throw notFound('Rule not found.');
  await audit(req, 'notification_rule.updated', 'notification_rule', key, d);
  res.json({ item: rows[0] });
}));

// One delivery log for every email: account/system emails (email_logs), campaign and announcement emails
// (email_campaign_recipients) and campaigns still waiting for their scheduled time.
const BOUNCED = `('hard_bounce', 'soft_bounce', 'blocked', 'invalid', 'spam', 'error')`;
const shownStatus = (status, delivery) => `CASE
  WHEN ${delivery} IN ${BOUNCED} THEN 'bounced'
  WHEN ${delivery} IN ('delivered', 'opened', 'clicked') THEN 'delivered'
  WHEN ${status} IN ('pending', 'sending') THEN 'pending'
  ELSE ${status} END`;
const TIER = `CASE WHEN m.status = 'suspended' THEN 'free' ELSE COALESCE(m.tier, 'free') END`;
const EMAIL_LOG_UNION = `
  SELECT 'log' AS source, l.id, l.to_email AS email, u.full_name AS name, l.subject, NULL::text AS campaign, NULL::uuid AS campaign_id,
         l.template, l.created_at AS date, ${shownStatus('l.status', 'l.delivery_status')} AS status, l.status AS send_status,
         l.delivery_status, l.error, CASE WHEN u.role = 'member' THEN ${TIER} ELSE u.role END AS membership,
         sb.full_name AS sent_by, (l.status <> 'sent' AND l.provider_message_id IS NULL AND (l.body_html IS NOT NULL OR l.body_text IS NOT NULL)) AS retryable
    FROM email_logs l
    LEFT JOIN users u ON u.id = l.user_id LEFT JOIN memberships m ON m.user_id = u.id LEFT JOIN users sb ON sb.id = l.sent_by
  UNION ALL
  SELECT CASE WHEN c.kind = 'announcement' THEN 'announcement' ELSE 'campaign' END, r.id, r.email, COALESCE(u.full_name, r.full_name), c.subject, c.name, c.id,
         c.kind, COALESCE(r.sent_at, r.created_at), ${shownStatus('r.status', 'r.delivery_status')}, r.status,
         r.delivery_status, r.error, CASE WHEN u.id IS NULL THEN 'external' WHEN u.role = 'member' THEN ${TIER} ELSE u.role END,
         sb.full_name, (r.status = 'failed' AND r.provider_message_id IS NULL)
    FROM email_campaign_recipients r JOIN email_campaigns c ON c.id = r.campaign_id
    LEFT JOIN users u ON u.id = r.user_id LEFT JOIN memberships m ON m.user_id = u.id
    LEFT JOIN users sb ON sb.id = COALESCE(c.sent_by, c.created_by)
  UNION ALL
  SELECT 'scheduled', c.id, array_to_string(c.audiences, ', ') || CASE WHEN jsonb_array_length(c.individuals) > 0
           THEN CASE WHEN cardinality(c.audiences) > 0 THEN ' + ' ELSE '' END || jsonb_array_length(c.individuals) || ' selected' ELSE '' END,
         NULL, c.subject, c.name, c.id, c.kind, c.scheduled_for, 'scheduled', c.status, NULL, NULL, NULL,
         cb.full_name, false
    FROM email_campaigns c LEFT JOIN users cb ON cb.id = c.created_by
   WHERE c.status = 'scheduled'`;
const LOG_STATUSES = ['sent', 'delivered', 'failed', 'bounced', 'pending', 'scheduled', 'skipped'];

router.get('/email-logs', ah(async (req, res) => {
  const { limit, offset, page } = pageParams(req.query);
  const params = [];
  const where = [];
  if (LOG_STATUSES.includes(req.query.status)) {
    params.push(req.query.status);
    where.push(`status = $${params.length}`);
  }
  if (['log', 'campaign', 'announcement'].includes(req.query.source)) {
    params.push(req.query.source);
    where.push(`source = $${params.length}`);
  }
  const search = String(req.query.search || '').trim().toLowerCase().slice(0, 100);
  if (search) {
    params.push(`%${search}%`);
    const p = `$${params.length}`;
    where.push(`(lower(email) LIKE ${p} OR lower(COALESCE(name, '')) LIKE ${p} OR lower(subject) LIKE ${p} OR lower(COALESCE(campaign, '')) LIKE ${p})`);
  }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [{ rows }, { rows: [t] }, { rows: counts }] = await Promise.all([
    query(`SELECT * FROM (${EMAIL_LOG_UNION}) x ${w} ORDER BY date DESC NULLS LAST, id LIMIT ${limit} OFFSET ${offset}`, params),
    query(`SELECT count(*)::int AS n FROM (${EMAIL_LOG_UNION}) x ${w}`, params),
    query(`SELECT status, count(*)::int AS n FROM (${EMAIL_LOG_UNION}) x GROUP BY status`),
  ]);
  const items = rows.map((r) => ({ ...r, error: explainEmailError(r.error), error_detail: r.error }));
  res.json({ items, total: t.n, page, limit, counts: Object.fromEntries(counts.map((c) => [c.status, c.n])) });
}));

// Deletes email log rows. Scheduled campaigns are not log rows (cancel them in the campaign instead),
// and campaign emails still being sent are kept so the queue is not disturbed.
const logItem = z.object({ source: z.enum(['log', 'campaign', 'announcement', 'scheduled']), id: uuid });
async function deleteLogItems(items) {
  const logIds = items.filter((i) => i.source === 'log').map((i) => i.id);
  const recipientIds = items.filter((i) => i.source === 'campaign' || i.source === 'announcement').map((i) => i.id);
  let deleted = 0;
  if (logIds.length) deleted += (await query('DELETE FROM email_logs WHERE id = ANY($1::uuid[])', [logIds])).rowCount;
  if (recipientIds.length) {
    deleted += (await query(
      `DELETE FROM email_campaign_recipients WHERE id = ANY($1::uuid[]) AND status NOT IN ('pending', 'sending')`, [recipientIds],
    )).rowCount;
  }
  const skipped = items.length - deleted;
  return { deleted, skipped };
}

router.post('/email-logs/delete', ah(async (req, res) => {
  const d = parse(z.object({ items: z.array(logItem).min(1).max(500) }), req.body || {});
  const r = await deleteLogItems(d.items);
  await audit(req, 'email_log.deleted', 'email', null, r);
  res.json({ ok: true, ...r });
}));

// Clears every log row matching a status (e.g. all failed, or everything). Emails in progress and scheduled campaigns stay.
router.post('/email-logs/clear', ah(async (req, res) => {
  const d = parse(z.object({ status: z.enum(['all', ...LOG_STATUSES]) }), req.body || {});
  const params = d.status === 'all' ? [] : [d.status];
  const { rows } = await query(
    `SELECT source, id FROM (${EMAIL_LOG_UNION}) x WHERE source <> 'scheduled' ${d.status === 'all' ? '' : 'AND status = $1'}`, params,
  );
  const r = rows.length ? await deleteLogItems(rows) : { deleted: 0, skipped: 0 };
  await audit(req, 'email_log.cleared', 'email', null, { status: d.status, ...r });
  res.json({ ok: true, ...r });
}));

// Retries one failed email. Only emails Resend never accepted are sent again, so nobody gets a duplicate.
router.post('/email-logs/:source/:id/retry', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  if (req.params.source === 'log') {
    const r = await retryEmailLog(id);
    await audit(req, 'email.retried', 'email_log', id, { ok: r.ok });
    if (!r.ok) throw badRequest(explainEmailError(r.error));
    return res.json({ ok: true, message: 'Sent again: Resend accepted the email.' });
  }
  if (!['campaign', 'announcement'].includes(req.params.source)) throw notFound('Unknown email.');
  const { rows } = await query(
    `UPDATE email_campaign_recipients SET status = 'pending', attempts = 0, next_attempt_at = now(), error = NULL
      WHERE id = $1 AND status = 'failed' AND provider_message_id IS NULL RETURNING campaign_id`,
    [id],
  );
  if (!rows[0]) throw badRequest('Only a failed email that Resend never accepted can be retried.');
  await query(
    `UPDATE email_campaigns SET status = 'sending', completed_at = NULL, pause_reason = NULL, updated_at = now()
      WHERE id = $1 AND status = 'completed'`,
    [rows[0].campaign_id],
  );
  kickQueue();
  await audit(req, 'email.retried', 'email_campaign_recipient', id);
  res.json({ ok: true, message: 'Queued to send again.' });
}));

// Retries every failed email that Resend never accepted (system emails now, campaign emails through the queue).
router.post('/email-logs/retry-failed', ah(async (req, res) => {
  const problems = missingEmailSettings();
  if (problems.length) throw badRequest(`Email is not configured on the server. Missing: ${problems.join(', ')}.`);
  const { rows: logs } = await query(
    `SELECT id FROM email_logs WHERE status = 'failed' AND provider_message_id IS NULL
        AND (body_html IS NOT NULL OR body_text IS NOT NULL) ORDER BY created_at LIMIT 200`,
  );
  let resent = 0;
  for (const l of logs) if ((await retryEmailLog(l.id)).ok) resent += 1;
  const { rows: queued } = await query(
    `UPDATE email_campaign_recipients SET status = 'pending', attempts = 0, next_attempt_at = now(), error = NULL
      WHERE status = 'failed' AND provider_message_id IS NULL RETURNING campaign_id`,
  );
  const ids = [...new Set(queued.map((q) => q.campaign_id))];
  if (ids.length) {
    await query(
      `UPDATE email_campaigns SET status = 'sending', completed_at = NULL, pause_reason = NULL, updated_at = now()
        WHERE id = ANY($1::uuid[]) AND status = 'completed'`,
      [ids],
    );
    kickQueue();
  }
  await audit(req, 'email.retry_failed', 'email', null, { system: logs.length, resent, queued: queued.length });
  res.json({ ok: true, systemTried: logs.length, systemResent: resent, campaignQueued: queued.length });
}));

/** Checks the Resend API key and that the EMAIL_FROM domain is verified, without sending anything. */
router.post('/email/verify', ah(async (req, res) => {
  const result = await verifyEmailTransport();
  await audit(req, 'email.connection_checked', 'email', null, { ok: result.ok });
  res.json(result);
}));

// Resend status for the settings page: never includes the API key or webhook secret.
router.get('/email/status', ah(async (_req, res) => {
  const [quota, { rows: [last] }, { rows: [counts] }] = await Promise.all([
    quotaStatus(),
    query(`SELECT status, error, created_at FROM email_logs ORDER BY created_at DESC LIMIT 1`),
    query(`SELECT count(*) FILTER (WHERE status = 'sent')::int AS sent, count(*) FILTER (WHERE status = 'failed')::int AS failed
             FROM email_logs WHERE created_at > now() - interval '24 hours'`),
  ]);
  res.json({
    provider: 'resend', configured: emailConfigured(), missing: missingEmailSettings(), from: config.email.from || null,
    sender: senderAddress() || null, apiKeySet: Boolean(config.resend.apiKey), webhookConfigured: Boolean(config.resend.webhookSecret),
    webhookUrl: `${config.publicApiUrl}/api/webhooks/resend`, testMode: config.email.transport === 'json',
    quota, last24h: counts, lastEmail: last ? { ...last, error: explainEmailError(last.error) } : null,
  });
}));

router.post('/email/test', ah(async (req, res) => {
  const d = parse(z.object({ to: z.string().trim().toLowerCase().max(254).optional() }), req.body || {});
  const to = d.to || req.user.email;
  if (!EMAIL_RE.test(to)) throw badRequest('Enter a valid email address.');
  const status = await sendEmail({
    to,
    sentBy: req.user.id,
    subject: 'Ghost Offers Studio test email',
    text: 'This is a test email from your Ghost Offers Studio admin dashboard. Email delivery works.',
    html: renderEmail({ heading: 'Email delivery works', body: 'This is a test email from your Ghost Offers Studio admin dashboard.' }),
    userId: to === req.user.email.toLowerCase() ? req.user.id : null,
    template: 'test',
  });
  const { rows } = await query('SELECT * FROM email_logs WHERE to_email = $1 AND template = $2 ORDER BY created_at DESC LIMIT 1', [to, 'test']);
  await audit(req, 'email.test_sent', 'email', to, { status });
  res.json({ status, log: rows[0] ? { id: rows[0].id, status: rows[0].status, error: explainEmailError(rows[0].error), provider_message_id: rows[0].provider_message_id } : null });
}));

router.post('/scheduler/run', ah(async (req, res) => {
  const result = await runSchedulerTick();
  await audit(req, 'scheduler.run_manually', 'scheduler', null, result);
  res.json(result);
}));

// ---------------------------------------------------------------- Audit logs

router.get('/audit-logs', ah(async (req, res) => {
  const { limit, offset, page } = pageParams(req.query);
  const params = [];
  let w = '';
  if (req.query.search) {
    params.push(`%${String(req.query.search).slice(0, 100).toLowerCase()}%`);
    w = `WHERE lower(action) LIKE $1 OR lower(COALESCE(actor_email,'')) LIKE $1 OR lower(COALESCE(entity_type,'')) LIKE $1`;
  }
  const [{ rows }, { rows: total }] = await Promise.all([
    query(`SELECT * FROM audit_logs ${w} ORDER BY created_at DESC LIMIT ${limit} OFFSET ${offset}`, params),
    query(`SELECT count(*)::int AS n FROM audit_logs ${w}`, params),
  ]);
  res.json({ items: rows, total: total[0].n, page, limit });
}));

export default router;
