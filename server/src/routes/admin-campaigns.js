// Email Campaign Manager API. Mounted inside the admin router, so every route requires a Super Admin.
import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import { query } from '../db/pool.js';
import { ah, badRequest, conflict, notFound, parse } from '../utils/http.js';
import { optText, optUrl, uuid } from '../utils/validators.js';
import { audit } from '../services/audit.js';
import { isFeatureEnabled } from '../services/settings.js';
import { explainEmailError } from '../services/email.js';
import {
  AUDIENCES, EMAIL_RE, EXCLUSION_LABELS, audienceOverview, buildAudience, campaignProvider, campaignSetupProblems,
  kickQueue, quotaStatus, renderCampaign, sanitizeCampaignHtml, sendCampaignEmail, startCampaign, suppress,
} from '../services/campaigns.js';

const router = Router();

const pageParams = (q) => {
  const limit = Math.min(Math.max(Number(q.limit) || 50, 1), 200);
  const page = Math.max(Number(q.page) || 1, 1);
  return { limit, offset: (page - 1) * limit, page };
};

const individual = z.object({
  email: z.string().trim().toLowerCase().max(254),
  userId: z.string().uuid().nullable().optional(),
  name: z.string().trim().max(120).nullable().optional(),
  consent: z.boolean().optional(),
});

const contentSchema = z.object({
  name: z.string().trim().min(2, 'Give the campaign a name').max(150),
  subject: z.string().trim().min(2, 'Enter an email subject').max(200),
  preheader: optText(200),
  heading: optText(200),
  bodyHtml: z.string().max(100_000).default(''),
  ctaLabel: optText(60),
  ctaUrl: optUrl,
  audiences: z.array(z.enum(AUDIENCES)).max(AUDIENCES.length).default([]),
  individuals: z.array(individual).max(5000, 'You can pick at most 5000 people. Use a group instead.').default([]),
  attachments: z.array(z.object({
    filename: z.string().trim().min(1).max(150),
    url: z.string().trim().url().max(2000),
  })).max(5, 'At most 5 attachments').default([]),
});

// Attachments must come from the site's own media library, so an email can never pull a file from an unknown server.
async function checkAttachments(list) {
  if (!list?.length) return;
  const { rows } = await query('SELECT url FROM media_assets WHERE url = ANY($1::text[])', [list.map((a) => a.url)]);
  const known = new Set(rows.map((r) => r.url));
  const bad = list.find((a) => !known.has(a.url));
  if (bad) throw badRequest(`Attachment "${bad.filename}" is not in the media library. Upload it there first.`);
}

const toRow = (d) => ({
  name: d.name,
  subject: d.subject,
  preheader: d.preheader,
  heading: d.heading,
  body_html: sanitizeCampaignHtml(d.bodyHtml),
  cta_label: d.ctaLabel,
  cta_url: d.ctaUrl,
  audiences: [...new Set(d.audiences)],
  individuals: d.individuals.map((i) => ({
    email: i.email, userId: i.userId || null, name: i.name || null, consent: Boolean(i.consent),
  })),
  attachments: (d.attachments || []).map((a) => ({ filename: a.filename, url: a.url })),
});

const COUNTS = `
  count(r.id) FILTER (WHERE r.status = 'sent')::int AS sent,
  count(r.id) FILTER (WHERE r.status = 'failed')::int AS failed,
  count(r.id) FILTER (WHERE r.status IN ('pending', 'sending'))::int AS pending,
  count(r.id) FILTER (WHERE r.status = 'skipped')::int AS skipped,
  count(r.id) FILTER (WHERE r.delivery_status IN ('delivered', 'opened', 'clicked'))::int AS delivered,
  count(r.id) FILTER (WHERE r.delivery_status IN ('opened', 'clicked'))::int AS opened,
  count(r.id) FILTER (WHERE r.delivery_status IN ('hard_bounce', 'soft_bounce', 'blocked', 'invalid', 'spam', 'error'))::int AS bounced`;

async function loadCampaign(id) {
  const { rows } = await query(
    `SELECT c.*, cu.full_name AS created_by_name, su.full_name AS sent_by_name, ${COUNTS}
       FROM email_campaigns c
       LEFT JOIN email_campaign_recipients r ON r.campaign_id = c.id
       LEFT JOIN users cu ON cu.id = c.created_by
       LEFT JOIN users su ON su.id = c.sent_by
      WHERE c.id = $1
      GROUP BY c.id, cu.full_name, su.full_name`,
    [id],
  );
  if (!rows[0]) throw notFound('Campaign not found.');
  return rows[0];
}

async function assertSendable(c) {
  const problems = campaignSetupProblems();
  if (problems.length) throw badRequest(`Email is not configured on the server. Missing: ${problems.join(', ')}.`);
  if (!c.audiences.length && !c.individuals.length) throw badRequest('Choose at least one audience or person.');
  if (c.audiences.length && !(await isFeatureEnabled('bulk_email_campaigns'))) {
    throw badRequest('Bulk email campaigns are turned off. Send a test to a few people first, then turn on "Bulk email campaigns" in Feature controls.');
  }
}

// ---------------------------------------------------------------- Overview, audience, reports

router.get('/campaigns/overview', ah(async (_req, res) => {
  const [quota, bulkEnabled, { rows: [totals] }, { rows: recent }] = await Promise.all([
    quotaStatus(),
    isFeatureEnabled('bulk_email_campaigns'),
    query(
      `SELECT (SELECT count(*) FROM email_campaigns)::int AS campaigns,
              (SELECT count(*) FROM email_campaigns WHERE status IN ('sending', 'quota_wait'))::int AS active,
              (SELECT count(*) FROM email_campaigns WHERE status = 'scheduled')::int AS scheduled,
              (SELECT count(*) FROM email_campaign_recipients WHERE status = 'sent' AND sent_at > now() - interval '30 days')::int AS sent30,
              (SELECT count(*) FROM email_campaign_recipients WHERE status = 'failed' AND created_at > now() - interval '30 days')::int AS failed30,
              (SELECT count(*) FROM email_campaign_recipients WHERE status IN ('pending', 'sending'))::int AS pending`,
    ),
    query(
      `SELECT c.id, c.name, c.subject, c.status, c.total_recipients, c.started_at, c.scheduled_for, c.created_at, ${COUNTS}
         FROM email_campaigns c LEFT JOIN email_campaign_recipients r ON r.campaign_id = c.id
        GROUP BY c.id ORDER BY c.created_at DESC LIMIT 5`,
    ),
  ]);
  res.json({
    quota,
    provider: campaignProvider(),
    setupProblems: campaignSetupProblems(),
    bulkEnabled,
    webhook: {
      configured: Boolean(config.resend.webhookSecret),
      // The signing secret itself is never sent to the browser.
      url: `${config.publicApiUrl}/api/webhooks/resend`,
    },
    totals,
    recent,
  });
}));

router.get('/campaigns/audience', ah(async (_req, res) => {
  res.json(await audienceOverview());
}));

router.post('/campaigns/estimate', ah(async (req, res) => {
  const d = parse(contentSchema.pick({ audiences: true, individuals: true }), req.body);
  const [{ stats }, overview, quota] = await Promise.all([buildAudience(d), audienceOverview(), quotaStatus()]);
  res.json({ ...stats, overview, quota, labels: EXCLUSION_LABELS });
}));

router.get('/campaigns/recipient-search', ah(async (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase().slice(0, 100);
  if (q.length < 2) return res.json({ items: [] });
  const { rows } = await query(
    `SELECT u.id, u.full_name, u.email, u.is_active, u.email_opt_in, u.role,
            CASE WHEN m.status = 'suspended' THEN 'free' ELSE COALESCE(m.tier, 'free') END AS tier,
            s.reason AS suppressed
       FROM users u
       LEFT JOIN memberships m ON m.user_id = u.id
       LEFT JOIN email_suppressions s ON s.email = lower(u.email)
      WHERE lower(u.full_name) LIKE $1 OR lower(u.email) LIKE $1
      ORDER BY u.full_name LIMIT 10`,
    [`%${q}%`],
  );
  res.json({
    items: rows.map((u) => ({
      id: u.id, full_name: u.full_name, email: u.email, tier: u.tier, role: u.role,
      blocked: u.suppressed ? EXCLUSION_LABELS[u.suppressed] : !u.is_active ? EXCLUSION_LABELS.inactive
        : !u.email_opt_in ? EXCLUSION_LABELS.opted_out : null,
    })),
  });
}));

// Paginated member list for the "Selected members" checkbox picker. Same filters as the groups.
function memberFilter(q) {
  const where = [];
  const params = [];
  const search = String(q.search || '').trim().toLowerCase().slice(0, 100);
  if (search) { params.push(`%${search}%`); where.push(`(lower(u.full_name) LIKE $${params.length} OR lower(u.email) LIKE $${params.length})`); }
  const group = String(q.group || 'all');
  if (['free', 'vip', 'vvip'].includes(group)) {
    params.push(group);
    where.push(`u.role = 'member' AND (CASE WHEN m.status = 'suspended' THEN 'free' ELSE COALESCE(m.tier, 'free') END) = $${params.length}`);
  } else if (group === 'active') {
    where.push(`u.role = 'member' AND COALESCE(m.status, 'active') = 'active' AND u.is_active`);
  } else if (group === 'incomplete') {
    where.push(`u.role = 'member' AND u.onboarding_step IS DISTINCT FROM 'complete'`);
  }
  return { where: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
}

const MEMBER_FROM = `FROM users u
  LEFT JOIN memberships m ON m.user_id = u.id
  LEFT JOIN email_suppressions s ON s.email = lower(u.email)`;

const blockedLabel = (u) => (u.suppressed ? EXCLUSION_LABELS[u.suppressed] : !u.is_active ? EXCLUSION_LABELS.inactive
  : !u.email_opt_in ? EXCLUSION_LABELS.opted_out : null);

router.get('/campaigns/members', ah(async (req, res) => {
  const { limit, offset, page } = pageParams({ ...req.query, limit: req.query.limit || 25 });
  const { where, params } = memberFilter(req.query);
  const [{ rows }, { rows: [t] }] = await Promise.all([
    query(
      `SELECT u.id, u.full_name, lower(u.email) AS email, u.role, u.is_active, u.email_opt_in, u.created_at,
              CASE WHEN m.status = 'suspended' THEN 'free' ELSE COALESCE(m.tier, 'free') END AS tier,
              s.reason AS suppressed
         ${MEMBER_FROM} ${where} ORDER BY u.full_name, u.email LIMIT ${limit} OFFSET ${offset}`,
      params,
    ),
    query(`SELECT count(*)::int AS n ${MEMBER_FROM} ${where}`, params),
  ]);
  res.json({
    items: rows.map((u) => ({ id: u.id, full_name: u.full_name, email: u.email, tier: u.tier, role: u.role, created_at: u.created_at, blocked: blockedLabel(u) })),
    total: t.n, page, limit,
  });
}));

// "Select all" across every page of the current filter (capped at the campaign maximum).
router.get('/campaigns/members/all', ah(async (req, res) => {
  const { where, params } = memberFilter(req.query);
  const { rows } = await query(
    `SELECT u.id, u.full_name, lower(u.email) AS email ${MEMBER_FROM} ${where} ORDER BY u.full_name, u.email LIMIT 5001`,
    params,
  );
  if (rows.length > 5000) throw badRequest('More than 5000 people match. Use a group audience instead of selecting everyone.');
  res.json({ items: rows.map((u) => ({ userId: u.id, name: u.full_name, email: u.email })) });
}));

// Validate a pasted list: split on commas, semicolons, spaces or new lines; dedupe; report invalid entries.
router.post('/campaigns/parse-list', ah(async (req, res) => {
  const d = parse(z.object({ text: z.string().max(500_000) }), req.body);
  const tokens = d.text.split(/[\s,;]+/).map((t) => t.trim().replace(/^<|>$/g, '').toLowerCase()).filter(Boolean);
  const seen = new Set();
  const valid = [];
  const invalid = [];
  let duplicates = 0;
  for (const t of tokens) {
    if (!EMAIL_RE.test(t) || t.length > 254) { if (!invalid.includes(t)) invalid.push(t); continue; }
    if (seen.has(t)) { duplicates += 1; continue; }
    seen.add(t);
    valid.push(t);
  }
  if (valid.length > 5000) throw badRequest(`That list has ${valid.length} addresses. The maximum is 5000.`);
  const { rows } = valid.length
    ? await query(
      `SELECT u.id, u.full_name, lower(u.email) AS email, u.is_active, u.email_opt_in, s.reason AS suppressed
         FROM users u LEFT JOIN email_suppressions s ON s.email = lower(u.email) WHERE lower(u.email) = ANY($1::text[])`,
      [valid],
    )
    : { rows: [] };
  const members = new Map(rows.map((u) => [u.email, u]));
  const { rows: supp } = valid.length
    ? await query('SELECT email, reason FROM email_suppressions WHERE email = ANY($1::text[])', [valid])
    : { rows: [] };
  const suppressed = new Map(supp.map((s) => [s.email, s.reason]));
  res.json({
    items: valid.map((email) => {
      const u = members.get(email);
      return {
        email, userId: u?.id || null, name: u?.full_name || null, member: Boolean(u),
        blocked: u ? blockedLabel(u) : suppressed.has(email) ? EXCLUSION_LABELS[suppressed.get(email)] : null,
      };
    }),
    invalid: invalid.slice(0, 200),
    invalidCount: invalid.length,
    duplicates,
  });
}));

router.get('/campaigns/reports', ah(async (_req, res) => {
  const [{ rows: byStatus }, { rows: byDelivery }, { rows: campaigns }, { rows: problems }] = await Promise.all([
    query(`SELECT status, count(*)::int AS n FROM email_campaign_recipients WHERE created_at > now() - interval '90 days' GROUP BY status`),
    query(`SELECT COALESCE(delivery_status, 'not sent') AS status, count(*)::int AS n FROM email_campaign_recipients
            WHERE created_at > now() - interval '90 days' GROUP BY 1`),
    query(
      `SELECT c.id, c.name, c.status, c.total_recipients, c.started_at, ${COUNTS}
         FROM email_campaigns c LEFT JOIN email_campaign_recipients r ON r.campaign_id = c.id
        WHERE c.started_at IS NOT NULL GROUP BY c.id ORDER BY c.started_at DESC LIMIT 25`,
    ),
    query(
      `SELECT r.email, r.status, r.delivery_status, r.error, r.attempts, r.created_at, r.delivery_updated_at, c.id AS campaign_id, c.name AS campaign
         FROM email_campaign_recipients r JOIN email_campaigns c ON c.id = r.campaign_id
        WHERE r.status = 'failed' OR r.delivery_status IN ('hard_bounce', 'soft_bounce', 'blocked', 'invalid', 'spam', 'error')
        ORDER BY COALESCE(r.delivery_updated_at, r.created_at) DESC LIMIT 50`,
    ),
  ]);
  res.json({
    byStatus: Object.fromEntries(byStatus.map((r) => [r.status, r.n])),
    byDelivery: Object.fromEntries(byDelivery.map((r) => [r.status, r.n])),
    campaigns,
    problems: problems.map((p) => ({ ...p, error: explainEmailError(p.error), error_detail: p.error })),
    webhookConfigured: Boolean(config.resend.webhookSecret),
  });
}));

// ---------------------------------------------------------------- Suppression list

router.get('/campaigns/suppressions', ah(async (req, res) => {
  const { limit, offset, page } = pageParams(req.query);
  const search = `%${String(req.query.search || '').trim().toLowerCase().slice(0, 100)}%`;
  const [{ rows }, { rows: [t] }] = await Promise.all([
    query(`SELECT * FROM email_suppressions WHERE email LIKE $1 ORDER BY created_at DESC LIMIT $2 OFFSET $3`, [search, limit, offset]),
    query(`SELECT count(*)::int AS n FROM email_suppressions WHERE email LIKE $1`, [search]),
  ]);
  res.json({ items: rows, total: t.n, page, limit });
}));

router.post('/campaigns/suppressions', ah(async (req, res) => {
  const d = parse(z.object({ email: z.string().trim().toLowerCase().max(254), note: optText(300) }), req.body);
  if (!EMAIL_RE.test(d.email)) throw badRequest('Enter a valid email address.');
  await suppress(d.email, 'manual', 'admin', d.note);
  await audit(req, 'campaign.suppression_added', 'email', d.email);
  res.status(201).json({ ok: true });
}));

router.post('/campaigns/suppressions/remove', ah(async (req, res) => {
  const d = parse(z.object({ email: z.string().trim().toLowerCase().max(254) }), req.body);
  const { rowCount } = await query('DELETE FROM email_suppressions WHERE email = $1', [d.email]);
  if (!rowCount) throw notFound('That address is not on the list.');
  await audit(req, 'campaign.suppression_removed', 'email', d.email);
  res.json({ ok: true });
}));

// ---------------------------------------------------------------- Preview and test

router.post('/campaigns/preview', ah(async (req, res) => {
  const d = parse(contentSchema.partial({ name: true, subject: true }), req.body);
  const c = { ...toRow({ name: '', subject: '', ...d }), subject: d.subject || '(no subject)' };
  const msg = renderCampaign(c, { name: req.user.full_name || req.user.fullName, email: req.user.email });
  res.json({ subject: msg.subject, html: msg.html, text: msg.text });
}));

router.post('/campaigns/test', ah(async (req, res) => {
  const d = parse(contentSchema.extend({ to: z.string().trim().toLowerCase().max(254).optional() }), req.body);
  const to = d.to || req.user.email.toLowerCase();
  if (!EMAIL_RE.test(to)) throw badRequest('Enter a valid test email address.');
  const problems = campaignSetupProblems();
  if (problems.length) throw badRequest(`Email is not configured on the server. Missing: ${problems.join(', ')}.`);
  const c = { id: null, ...toRow(d) };
  await checkAttachments(c.attachments);
  const isSelf = to === req.user.email.toLowerCase();
  const result = await sendCampaignEmail(c, {
    email: to, name: isSelf ? (req.user.full_name || req.user.fullName) : null, subjectPrefix: '[TEST] ',
    membership: isSelf ? 'Super Admin' : null, registeredAt: isSelf ? req.user.created_at : null,
  });
  await query(
    `INSERT INTO email_logs (user_id, to_email, subject, template, status, error, provider_message_id, provider, sent_by)
     VALUES ($1, $2, $3, 'campaign_test', $4, $5, $6, 'resend', $7)`,
    [isSelf ? req.user.id : null, to, `[TEST] ${d.subject}`, result.ok ? 'sent' : 'failed', result.ok ? null : result.error, result.id || null, req.user.id],
  ).catch(() => {});
  await audit(req, 'campaign.test_sent', 'email', to, { ok: result.ok });
  if (!result.ok) throw badRequest(`The test email was not accepted. ${explainEmailError(result.error)}`);
  res.json({ ok: true, to, messageId: result.id || null, provider: campaignProvider(), message: `Resend accepted the email for ${to}. It is only delivered once it arrives: check the inbox and the spam folder.` });
}));

// ---------------------------------------------------------------- Campaign CRUD

router.get('/campaigns', ah(async (req, res) => {
  const { limit, offset, page } = pageParams(req.query);
  const params = [];
  const where = [];
  if (req.query.status) { params.push(String(req.query.status)); where.push(`c.status = $${params.length}`); }
  if (req.query.search) {
    params.push(`%${String(req.query.search).toLowerCase().slice(0, 100)}%`);
    where.push(`(lower(c.name) LIKE $${params.length} OR lower(c.subject) LIKE $${params.length})`);
  }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [{ rows }, { rows: [t] }] = await Promise.all([
    query(
      `SELECT c.id, c.name, c.subject, c.audiences, jsonb_array_length(c.individuals) AS individual_count, c.status, c.pause_reason,
              c.total_recipients, c.scheduled_for, c.started_at, c.completed_at, c.created_at, ${COUNTS}
         FROM email_campaigns c LEFT JOIN email_campaign_recipients r ON r.campaign_id = c.id
         ${w} GROUP BY c.id ORDER BY c.created_at DESC LIMIT ${limit} OFFSET ${offset}`,
      params,
    ),
    query(`SELECT count(*)::int AS n FROM email_campaigns c ${w}`, params),
  ]);
  res.json({ items: rows, total: t.n, page, limit });
}));

router.get('/campaigns/:id', ah(async (req, res) => {
  res.json({ campaign: await loadCampaign(parse(uuid, req.params.id)) });
}));

router.get('/campaigns/:id/recipients', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const { limit, offset, page } = pageParams(req.query);
  const params = [id];
  const where = ['campaign_id = $1'];
  if (['pending', 'sending', 'sent', 'failed', 'skipped'].includes(req.query.status)) {
    params.push(req.query.status);
    where.push(`status = $${params.length}`);
  }
  if (req.query.search) {
    params.push(`%${String(req.query.search).toLowerCase().slice(0, 100)}%`);
    where.push(`(email LIKE $${params.length} OR lower(COALESCE(full_name, '')) LIKE $${params.length})`);
  }
  const w = where.join(' AND ');
  const [{ rows }, { rows: [t] }] = await Promise.all([
    query(
      `SELECT id, email, full_name, source, status, attempts, provider, provider_message_id, error, delivery_status,
              delivery_updated_at, sent_at, next_attempt_at
         FROM email_campaign_recipients WHERE ${w} ORDER BY created_at LIMIT ${limit} OFFSET ${offset}`,
      params,
    ),
    query(`SELECT count(*)::int AS n FROM email_campaign_recipients WHERE ${w}`, params),
  ]);
  res.json({ items: rows.map((r) => ({ ...r, error: explainEmailError(r.error), error_detail: r.error })), total: t.n, page, limit });
}));

router.post('/campaigns', ah(async (req, res) => {
  const r = toRow(parse(contentSchema, req.body));
  await checkAttachments(r.attachments);
  const { rows } = await query(
    `INSERT INTO email_campaigns (name, subject, preheader, heading, body_html, cta_label, cta_url, audiences, individuals, attachments, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::jsonb, $11) RETURNING id`,
    [r.name, r.subject, r.preheader, r.heading, r.body_html, r.cta_label, r.cta_url, r.audiences, JSON.stringify(r.individuals), JSON.stringify(r.attachments), req.user.id],
  );
  await audit(req, 'campaign.created', 'email_campaign', rows[0].id, { name: r.name });
  res.status(201).json({ campaign: await loadCampaign(rows[0].id) });
}));

router.put('/campaigns/:id', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const r = toRow(parse(contentSchema, req.body));
  await checkAttachments(r.attachments);
  const { rowCount } = await query(
    `UPDATE email_campaigns SET name = $2, subject = $3, preheader = $4, heading = $5, body_html = $6, cta_label = $7,
            cta_url = $8, audiences = $9, individuals = $10::jsonb, attachments = $11::jsonb, updated_at = now()
      WHERE id = $1 AND (status IN ('draft', 'scheduled') OR (status = 'paused' AND started_at IS NULL))`,
    [id, r.name, r.subject, r.preheader, r.heading, r.body_html, r.cta_label, r.cta_url, r.audiences, JSON.stringify(r.individuals), JSON.stringify(r.attachments)],
  );
  if (!rowCount) throw conflict('This campaign has already started sending, so it can no longer be edited. Duplicate it instead.');
  await audit(req, 'campaign.updated', 'email_campaign', id);
  res.json({ campaign: await loadCampaign(id) });
}));

router.post('/campaigns/:id/duplicate', ah(async (req, res) => {
  const c = await loadCampaign(parse(uuid, req.params.id));
  const { rows } = await query(
    `INSERT INTO email_campaigns (name, subject, preheader, heading, body_html, cta_label, cta_url, audiences, individuals, attachments, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::jsonb, $11) RETURNING id`,
    [`${c.name} (copy)`.slice(0, 150), c.subject, c.preheader, c.heading, c.body_html, c.cta_label, c.cta_url, c.audiences, JSON.stringify(c.individuals), JSON.stringify(c.attachments || []), req.user.id],
  );
  await audit(req, 'campaign.duplicated', 'email_campaign', rows[0].id, { from: c.id });
  res.status(201).json({ campaign: await loadCampaign(rows[0].id) });
}));

router.delete('/campaigns/:id', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const { rowCount } = await query(`DELETE FROM email_campaigns WHERE id = $1 AND status IN ('draft', 'cancelled') AND started_at IS NULL`, [id]);
  if (!rowCount) throw conflict('Only drafts that were never sent can be deleted. Cancel the campaign instead.');
  await audit(req, 'campaign.deleted', 'email_campaign', id);
  res.json({ ok: true });
}));

// ---------------------------------------------------------------- Sending

const confirmSchema = z.object({
  confirm: z.literal(true, { errorMap: () => ({ message: 'Please confirm before sending.' }) }),
  expectedRecipients: z.number().int().min(0).optional(),
});

router.post('/campaigns/:id/send', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const d = parse(confirmSchema, req.body);
  const c = await loadCampaign(id);
  if (!['draft', 'scheduled'].includes(c.status)) throw conflict(`This campaign is ${c.status.replace('_', ' ')} and cannot be sent again.`);
  await assertSendable(c);
  const { stats } = await buildAudience(c);
  if (d.expectedRecipients !== undefined && d.expectedRecipients !== stats.selected) {
    throw conflict(`The number of recipients changed from ${d.expectedRecipients} to ${stats.selected}. Check the list and confirm again.`);
  }
  if (!stats.selected) throw badRequest('No one would receive this campaign. Everyone selected is unsubscribed, blocked or invalid.');
  const result = await startCampaign(id, req.user.id);
  if (!result.ok) throw conflict('This campaign has already been started.');
  await audit(req, 'campaign.sent', 'email_campaign', id, { recipients: stats.selected, audiences: c.audiences, individuals: c.individuals.length });
  kickQueue();
  res.json({ campaign: await loadCampaign(id), stats: result.stats });
}));

router.post('/campaigns/:id/schedule', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const d = parse(confirmSchema.extend({ scheduledFor: z.string().datetime({ offset: true }) }), req.body);
  const when = new Date(d.scheduledFor);
  if (when.getTime() < Date.now() + 60_000) throw badRequest('Choose a time at least one minute from now.');
  const c = await loadCampaign(id);
  await assertSendable(c);
  const { rowCount } = await query(
    `UPDATE email_campaigns SET status = 'scheduled', scheduled_for = $2, pause_reason = NULL, sent_by = $3, updated_at = now()
      WHERE id = $1 AND (status IN ('draft', 'scheduled') OR (status = 'paused' AND started_at IS NULL))`,
    [id, when, req.user.id],
  );
  if (!rowCount) throw conflict('This campaign has already started and cannot be scheduled.');
  await audit(req, 'campaign.scheduled', 'email_campaign', id, { scheduledFor: when.toISOString() });
  res.json({ campaign: await loadCampaign(id) });
}));

router.post('/campaigns/:id/unschedule', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const { rowCount } = await query(
    `UPDATE email_campaigns SET status = 'draft', scheduled_for = NULL, pause_reason = NULL, updated_at = now()
      WHERE id = $1 AND (status = 'scheduled' OR (status = 'paused' AND started_at IS NULL))`,
    [id],
  );
  if (!rowCount) throw conflict('This campaign is not scheduled.');
  await audit(req, 'campaign.unscheduled', 'email_campaign', id);
  res.json({ campaign: await loadCampaign(id) });
}));

router.post('/campaigns/:id/pause', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const { rowCount } = await query(
    `UPDATE email_campaigns SET status = 'paused', pause_reason = 'Paused by Super Admin.', updated_at = now()
      WHERE id = $1 AND status IN ('sending', 'quota_wait')`,
    [id],
  );
  if (!rowCount) throw conflict('Only a campaign that is sending can be paused.');
  await audit(req, 'campaign.paused', 'email_campaign', id);
  res.json({ campaign: await loadCampaign(id) });
}));

router.post('/campaigns/:id/resume', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const c = await loadCampaign(id);
  if (c.status !== 'paused') throw conflict('Only a paused campaign can be resumed.');
  await assertSendable(c);
  if (!c.started_at) {
    // Never started (for example, bulk sending was off at its scheduled time): start it now.
    await query(`UPDATE email_campaigns SET status = 'scheduled', scheduled_for = now(), pause_reason = NULL WHERE id = $1`, [id]);
    const result = await startCampaign(id, req.user.id);
    if (!result.ok) throw conflict('The campaign could not be started.');
  } else {
    await query(`UPDATE email_campaigns SET status = 'sending', pause_reason = NULL, updated_at = now() WHERE id = $1 AND status = 'paused'`, [id]);
  }
  await audit(req, 'campaign.resumed', 'email_campaign', id);
  kickQueue();
  res.json({ campaign: await loadCampaign(id) });
}));

router.post('/campaigns/:id/cancel', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const { rowCount } = await query(
    `UPDATE email_campaigns SET status = 'cancelled', pause_reason = NULL, completed_at = now(), updated_at = now()
      WHERE id = $1 AND status IN ('draft', 'scheduled', 'sending', 'quota_wait', 'paused')`,
    [id],
  );
  if (!rowCount) throw conflict('This campaign has already finished.');
  await query(
    `UPDATE email_campaign_recipients SET status = 'skipped', error = 'Campaign cancelled before this email was sent.'
      WHERE campaign_id = $1 AND status = 'pending'`,
    [id],
  );
  await audit(req, 'campaign.cancelled', 'email_campaign', id);
  res.json({ campaign: await loadCampaign(id) });
}));

// Only emails Resend never accepted (no message ID) are retried, so nobody gets a second copy.
router.post('/campaigns/:id/retry-failed', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const c = await loadCampaign(id);
  if (!['completed', 'sending', 'paused', 'quota_wait'].includes(c.status) || !c.started_at) {
    throw conflict('Only a campaign that has been sent can retry failed emails.');
  }
  const problems = campaignSetupProblems();
  if (problems.length) throw badRequest(`Email is not configured on the server. Missing: ${problems.join(', ')}.`);
  const { rowCount } = await query(
    `UPDATE email_campaign_recipients SET status = 'pending', attempts = 0, next_attempt_at = now(), error = NULL
      WHERE campaign_id = $1 AND status = 'failed' AND provider_message_id IS NULL`,
    [id],
  );
  if (rowCount) {
    // A paused campaign stays paused until the admin resumes it.
    await query(
      `UPDATE email_campaigns SET status = 'sending', completed_at = NULL, pause_reason = NULL, updated_at = now()
        WHERE id = $1 AND status = 'completed'`,
      [id],
    );
    kickQueue();
  }
  await audit(req, 'campaign.retry_failed', 'email_campaign', id, { count: rowCount });
  res.json({ retried: rowCount, campaign: await loadCampaign(id) });
}));

export default router;
