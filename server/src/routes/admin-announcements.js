// Announcements admin API. Mounted inside the admin router, so every route requires a Super Admin.
import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db/pool.js';
import { ah, badRequest, conflict, notFound, parse } from '../utils/http.js';
import { optDate, optImageUrl, optText, optUrl, uuid } from '../utils/validators.js';
import { audit } from '../services/audit.js';
import { processAnnouncementPushes } from '../services/push.js';
import {
  ANNOUNCEMENT_AUDIENCES, PRIORITIES, TIER_SQL, audienceSql, queueAnnouncementEmail, sanitizeAnnouncementHtml,
} from '../services/announcements.js';

const router = Router();

/** Sends the push of announcements that just went live (each one only once; scheduled ones go from the scheduler). */
const pushNow = () => processAnnouncementPushes().catch((err) => console.error('[push] announcement push failed', err.message));

const schema = z.object({
  title: z.string().trim().min(2, 'Enter a title').max(200),
  bodyHtml: z.string().max(100_000).default(''),
  imageUrl: optImageUrl,
  linkUrl: optUrl,
  linkLabel: optText(60),
  category: z.string().trim().max(40).optional().transform((v) => (v || 'general').toLowerCase()),
  priority: z.enum(PRIORITIES).default('normal'),
  audiences: z.array(z.enum(ANNOUNCEMENT_AUDIENCES)).max(4).default([]),
  memberIds: z.array(z.string().uuid()).max(5000).default([]),
  // draft = save only; now = publish immediately; schedule = publish at publishAt.
  action: z.enum(['draft', 'now', 'schedule']).default('draft'),
  publishAt: optDate,
  expiresAt: optDate,
  isPinned: z.boolean().default(false),
  isEnabled: z.boolean().default(true),
  sendEmail: z.boolean().default(false),
  sendPush: z.boolean().default(false),
});

function checkTimes(d) {
  if (!d.audiences.length && !d.memberIds.length) throw badRequest('Audience: choose at least one group or member.');
  if (d.action === 'schedule') {
    if (!d.publishAt) throw badRequest('Publish at: choose when to publish.');
    if (new Date(d.publishAt) <= new Date()) throw badRequest('Publish at: choose a time in the future, or publish now.');
  }
  const start = d.action === 'schedule' ? new Date(d.publishAt) : new Date();
  if (d.expiresAt && new Date(d.expiresAt) <= start) throw badRequest('Expires at: must be after the publish time.');
}

const statusFor = (action) => (action === 'now' ? 'published' : action === 'schedule' ? 'scheduled' : 'draft');

// What the admin sees: disabled / expired / published (also when a schedule's time has passed) / scheduled / draft.
const shown = (status) => `CASE
  WHEN NOT a.is_enabled THEN 'disabled'
  WHEN a.expires_at IS NOT NULL AND a.expires_at <= now() THEN 'expired'
  WHEN a.status = 'scheduled' AND a.publish_at <= now() THEN 'published'
  ELSE ${status} END`;

// Counts: targeted = members who can see it now (current tier or picked), read / unread among them.
const LIST_SQL = `
  SELECT a.*, ${shown('a.status')} AS state, cu.full_name AS created_by_name,
         (SELECT count(*)::int FROM announcement_members am WHERE am.announcement_id = a.id) AS member_count,
         t.targeted, t.read_count, (t.targeted - t.read_count) AS unread_count,
         c.status AS email_status,
         (SELECT count(*)::int FROM email_campaign_recipients r WHERE r.campaign_id = c.id AND r.status = 'sent') AS email_sent,
         (SELECT count(*)::int FROM email_campaign_recipients r WHERE r.campaign_id = c.id AND r.status = 'failed') AS email_failed
    FROM announcements a
    LEFT JOIN users cu ON cu.id = a.created_by
    LEFT JOIN email_campaigns c ON c.id = a.email_campaign_id
    LEFT JOIN LATERAL (
      SELECT count(*)::int AS targeted, count(rd.user_id)::int AS read_count
        FROM users u
        LEFT JOIN memberships m ON m.user_id = u.id
        LEFT JOIN announcement_reads rd ON rd.announcement_id = a.id AND rd.user_id = u.id
       WHERE u.role = 'member' AND u.is_active AND ${audienceSql('a', `(${TIER_SQL})`, 'u.id')}
    ) t ON true`;

async function loadOne(id) {
  const { rows: [a] } = await query(`${LIST_SQL} WHERE a.id = $1`, [id]);
  if (!a) throw notFound('Announcement not found.');
  const { rows: members } = await query(
    `SELECT u.id, u.full_name, lower(u.email) AS email FROM announcement_members am JOIN users u ON u.id = am.user_id
      WHERE am.announcement_id = $1 ORDER BY u.full_name LIMIT 5000`,
    [id],
  );
  return { ...a, members };
}

router.get('/announcements', ah(async (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 20, 1), 100);
  const page = Math.max(Number(req.query.page) || 1, 1);
  const params = [];
  const where = [];
  const search = String(req.query.search || '').trim().toLowerCase().slice(0, 100);
  if (search) { params.push(`%${search}%`); where.push(`(lower(a.title) LIKE $${params.length} OR lower(a.category) LIKE $${params.length})`); }
  const state = String(req.query.status || '');
  if (['draft', 'scheduled', 'published', 'expired', 'disabled'].includes(state)) {
    params.push(state); where.push(`${shown('a.status')} = $${params.length}`);
  }
  if (req.query.pinned === 'true') where.push('a.is_pinned');
  if (PRIORITIES.includes(req.query.priority)) { params.push(req.query.priority); where.push(`a.priority = $${params.length}`); }
  if (ANNOUNCEMENT_AUDIENCES.includes(req.query.audience)) { params.push(req.query.audience); where.push(`$${params.length} = ANY(a.audiences)`); }
  if (req.query.audience === 'selected') where.push('EXISTS (SELECT 1 FROM announcement_members am WHERE am.announcement_id = a.id)');
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [{ rows }, { rows: [t] }, { rows: counts }] = await Promise.all([
    query(
      `SELECT x.* FROM (${LIST_SQL} ${w}) x
        ORDER BY x.is_pinned DESC, COALESCE(x.published_at, x.publish_at, x.created_at) DESC, x.id
        LIMIT ${limit} OFFSET ${(page - 1) * limit}`,
      params,
    ),
    query(`SELECT count(*)::int AS n FROM announcements a ${w}`, params),
    query(`SELECT ${shown('a.status')} AS state, count(*)::int AS n FROM announcements a GROUP BY 1`),
  ]);
  res.json({ items: rows, total: t.n, page, limit, counts: Object.fromEntries(counts.map((c) => [c.state, c.n])) });
}));

router.get('/announcements/:id', ah(async (req, res) => {
  res.json({ announcement: await loadOne(parse(uuid, req.params.id)) });
}));

async function saveMembers(client, id, memberIds) {
  await client.query('DELETE FROM announcement_members WHERE announcement_id = $1', [id]);
  if (memberIds.length) {
    await client.query(
      `INSERT INTO announcement_members (announcement_id, user_id)
       SELECT $1, u.id FROM users u WHERE u.id = ANY($2::uuid[]) ON CONFLICT DO NOTHING`,
      [id, [...new Set(memberIds)]],
    );
  }
}

router.post('/announcements', ah(async (req, res) => {
  const d = parse(schema, req.body);
  checkTimes(d);
  const status = statusFor(d.action);
  const id = await withTransaction(async (client) => {
    const { rows: [a] } = await client.query(
      `INSERT INTO announcements (title, body_html, image_url, link_url, link_label, category, priority, audiences, status,
                                  publish_at, published_at, expires_at, is_pinned, is_enabled, send_email, created_by, updated_by, send_push)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, CASE WHEN $9 = 'published' THEN now() END, $11, $12, $13, $14, $15, $15, $16)
       RETURNING id`,
      [d.title, sanitizeAnnouncementHtml(d.bodyHtml), d.imageUrl, d.linkUrl, d.linkLabel, d.category, d.priority,
        [...new Set(d.audiences)], status, d.action === 'schedule' ? d.publishAt : null, d.expiresAt, d.isPinned, d.isEnabled,
        d.sendEmail, req.user.id, d.sendPush],
    );
    await saveMembers(client, a.id, d.memberIds);
    return a.id;
  });
  await audit(req, 'announcement.created', 'announcement', id, { title: d.title, status, audiences: d.audiences, members: d.memberIds.length });
  if (status === 'published' && d.sendEmail && d.isEnabled) await queueAnnouncementEmail(id, req.user.id);
  if (status === 'published' && d.sendPush && d.isEnabled) await pushNow();
  res.status(201).json({ announcement: await loadOne(id) });
}));

router.put('/announcements/:id', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const d = parse(schema, req.body);
  checkTimes(d);
  const status = statusFor(d.action);
  await withTransaction(async (client) => {
    const { rows: [old] } = await client.query('SELECT * FROM announcements WHERE id = $1 FOR UPDATE', [id]);
    if (!old) throw notFound('Announcement not found.');
    // Once the email went out, the audience and email setting stay as they were (the email cannot be unsent).
    if (old.email_campaign_id && !d.sendEmail) throw conflict('This announcement was already emailed, so "Also send by email" cannot be turned off.');
    await client.query(
      `UPDATE announcements SET title = $2, body_html = $3, image_url = $4, link_url = $5, link_label = $6, category = $7,
              priority = $8, audiences = $9, status = $10, publish_at = $11,
              published_at = CASE WHEN $10 = 'published' THEN COALESCE(published_at, now()) ELSE NULL END,
              expires_at = $12, is_pinned = $13, is_enabled = $14, send_email = $15, updated_by = $16, updated_at = now(),
              send_push = $17
        WHERE id = $1`,
      [id, d.title, sanitizeAnnouncementHtml(d.bodyHtml), d.imageUrl, d.linkUrl, d.linkLabel, d.category, d.priority,
        [...new Set(d.audiences)], status, d.action === 'schedule' ? d.publishAt : null, d.expiresAt, d.isPinned,
        d.isEnabled, d.sendEmail, req.user.id, d.sendPush],
    );
    await saveMembers(client, id, d.memberIds);
  });
  await audit(req, 'announcement.updated', 'announcement', id, { status });
  if (status === 'published' && d.sendEmail && d.isEnabled) await queueAnnouncementEmail(id, req.user.id);
  if (status === 'published' && d.sendPush && d.isEnabled) await pushNow();
  res.json({ announcement: await loadOne(id) });
}));

// Quick actions from the list.
const ACTIONS = {
  publish: `status = 'published', published_at = COALESCE(published_at, now()), publish_at = NULL`,
  unpublish: `status = 'draft', published_at = NULL, publish_at = NULL`,
  cancel_schedule: `status = 'draft', publish_at = NULL`,
  pin: 'is_pinned = true',
  unpin: 'is_pinned = false',
  enable: 'is_enabled = true',
  disable: 'is_enabled = false',
};

router.post('/announcements/:id/:action', ah(async (req, res, next) => {
  const action = req.params.action.replace(/-/g, '_');
  if (action === 'schedule') {
    const id = parse(uuid, req.params.id);
    const d = parse(z.object({ publishAt: optDate }), req.body);
    if (!d.publishAt || new Date(d.publishAt) <= new Date()) throw badRequest('Publish at: choose a time in the future.');
    const { rowCount } = await query(
      `UPDATE announcements SET status = 'scheduled', publish_at = $2, published_at = NULL, updated_by = $3, updated_at = now()
        WHERE id = $1 AND (expires_at IS NULL OR expires_at > $2)`,
      [id, d.publishAt, req.user.id],
    );
    if (!rowCount) throw badRequest('Not found, or it expires before that time.');
    await audit(req, 'announcement.scheduled', 'announcement', id, { publishAt: d.publishAt });
    return res.json({ announcement: await loadOne(id) });
  }
  if (!ACTIONS[action]) return next();
  const id = parse(uuid, req.params.id);
  const extra = action === 'cancel_schedule' ? ` AND status = 'scheduled'` : '';
  const { rowCount } = await query(
    `UPDATE announcements SET ${ACTIONS[action]}, updated_by = $2, updated_at = now() WHERE id = $1${extra}`,
    [id, req.user.id],
  );
  if (!rowCount) throw action === 'cancel_schedule' ? conflict('This announcement is not scheduled.') : notFound('Announcement not found.');
  await audit(req, `announcement.${action}`, 'announcement', id);
  const a = await loadOne(id);
  if (['publish', 'enable'].includes(action) && a.status === 'published' && a.send_email && a.is_enabled) {
    await queueAnnouncementEmail(id, req.user.id);
  }
  res.json({ announcement: await loadOne(id) });
}));

router.delete('/announcements/:id', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const { rows } = await query('DELETE FROM announcements WHERE id = $1 RETURNING title', [id]);
  if (!rows[0]) throw notFound('Announcement not found.');
  await audit(req, 'announcement.deleted', 'announcement', id, { title: rows[0].title });
  res.json({ ok: true });
}));

export default router;
