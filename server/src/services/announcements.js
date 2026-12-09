// Announcements: messages shown on the member dashboard, optionally also sent by email.
// Who can see one is always decided here, on the server, from the member's CURRENT membership,
// so an upgrade or downgrade changes what they see on the next request.
import { config } from '../config.js';
import { query, withTransaction } from '../db/pool.js';
import { kickQueue, sanitizeCampaignHtml } from './campaigns.js';

export const ANNOUNCEMENT_AUDIENCES = ['everyone', 'free', 'vip', 'vvip'];
export const PRIORITIES = ['normal', 'important', 'urgent'];

export const sanitizeAnnouncementHtml = sanitizeCampaignHtml;

/** The same effective tier as access control: super admin = vvip, suspended or missing membership = free. */
export const TIER_SQL = `CASE WHEN u.role = 'super_admin' THEN 'vvip'
  WHEN m.status = 'active' THEN COALESCE(m.tier, 'free') ELSE 'free' END`;

/**
 * SQL condition: announcement `a` is live and its audience includes the user whose id is in
 * parameter $userParam and whose effective tier is in parameter $tierParam.
 * Tier audiences are exact: a Free member never matches 'vip' or 'vvip'; a VIP member never matches 'vvip'.
 */
export const liveSql = (a = 'a') => `${a}.is_enabled
  AND (${a}.status = 'published' OR (${a}.status = 'scheduled' AND ${a}.publish_at <= now()))
  AND (${a}.expires_at IS NULL OR ${a}.expires_at > now())`;

export const audienceSql = (a, tierParam, userParam) => `('everyone' = ANY(${a}.audiences)
  OR ${tierParam}::text = ANY(${a}.audiences)
  OR EXISTS (SELECT 1 FROM announcement_members am WHERE am.announcement_id = ${a}.id AND am.user_id = ${userParam}))`;

const MEMBER_FIELDS = `a.id, a.title, a.body_html, a.image_url, a.link_url, a.link_label, a.category, a.priority, a.is_pinned,
  COALESCE(CASE WHEN a.status = 'published' THEN a.published_at END, a.publish_at, a.created_at) AS date, a.expires_at`;

/** Announcements this member can see, newest first, pinned on top, with read state. */
export async function listForMember(userId, tier, { limit = 20, offset = 0, unreadOnly = false } = {}) {
  const where = `${liveSql()} AND ${audienceSql('a', '$1', '$2')}${unreadOnly ? ' AND r.read_at IS NULL' : ''}`;
  const [{ rows }, { rows: [t] }] = await Promise.all([
    query(
      `SELECT ${MEMBER_FIELDS}, r.read_at, (r.read_at IS NOT NULL) AS is_read
         FROM announcements a
         LEFT JOIN announcement_reads r ON r.announcement_id = a.id AND r.user_id = $2
        WHERE ${where}
        ORDER BY a.is_pinned DESC, date DESC, a.id
        LIMIT ${Number(limit)} OFFSET ${Number(offset)}`,
      [tier, userId],
    ),
    query(
      `SELECT count(*)::int AS total, count(*) FILTER (WHERE r.read_at IS NULL)::int AS unread
         FROM announcements a
         LEFT JOIN announcement_reads r ON r.announcement_id = a.id AND r.user_id = $2
        WHERE ${liveSql()} AND ${audienceSql('a', '$1', '$2')}`,
      [tier, userId],
    ),
  ]);
  return { items: rows, total: unreadOnly ? t.unread : t.total, unread: t.unread };
}

export async function unreadCount(userId, tier) {
  const { rows: [t] } = await query(
    `SELECT count(*)::int AS n FROM announcements a
       LEFT JOIN announcement_reads r ON r.announcement_id = a.id AND r.user_id = $2
      WHERE ${liveSql()} AND ${audienceSql('a', '$1', '$2')} AND r.read_at IS NULL`,
    [tier, userId],
  );
  return t.n;
}

/** One announcement, or null when it does not exist OR this member may not see it (never reveals which). */
export async function getForMember(id, userId, tier) {
  const { rows: [row] } = await query(
    `SELECT ${MEMBER_FIELDS}, r.read_at, (r.read_at IS NOT NULL) AS is_read
       FROM announcements a
       LEFT JOIN announcement_reads r ON r.announcement_id = a.id AND r.user_id = $2
      WHERE a.id = $3 AND ${liveSql()} AND ${audienceSql('a', '$1', '$2')}`,
    [tier, userId, id],
  );
  return row || null;
}

/** Marks as read only announcements the member can actually see. Returns how many were marked. */
export async function markRead(userId, tier, ids = null) {
  const params = [tier, userId];
  let only = '';
  if (ids) {
    params.push(ids);
    only = ' AND a.id = ANY($3::uuid[])';
  }
  const { rowCount } = await query(
    `INSERT INTO announcement_reads (announcement_id, user_id)
     SELECT a.id, $2 FROM announcements a
      WHERE ${liveSql()} AND ${audienceSql('a', '$1', '$2')}${only}
     ON CONFLICT DO NOTHING`,
    params,
  );
  return rowCount;
}

// ---------------------------------------------------------------- Email copy

const escapeHtml = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/**
 * Creates the email campaign for an announcement exactly once (locked row + "email_campaign_id IS NULL"),
 * so retries, double clicks and the scheduler can never send it twice. Only members are emailed; the
 * campaign queue skips people who opted out, unsubscribed or bounced, and re-checks the audience per email.
 */
export async function queueAnnouncementEmail(id, userId = null) {
  const result = await withTransaction(async (client) => {
    const { rows: [a] } = await client.query('SELECT * FROM announcements WHERE id = $1 FOR UPDATE', [id]);
    if (!a) return { ok: false, reason: 'not_found' };
    if (a.email_campaign_id) return { ok: true, already: true, campaignId: a.email_campaign_id };
    if (!a.send_email || !a.is_enabled || a.status !== 'published') return { ok: false, reason: 'not_published' };
    const { rows: picked } = await client.query(
      `SELECT u.id, lower(u.email) AS email, u.full_name FROM announcement_members am JOIN users u ON u.id = am.user_id
        WHERE am.announcement_id = $1`,
      [id],
    );
    const prefix = a.priority === 'urgent' ? '[Urgent] ' : a.priority === 'important' ? '[Important] ' : '';
    const image = a.image_url
      ? `<p><img src="${escapeHtml(a.image_url)}" alt="" style="max-width:100%;border-radius:8px"></p>`
      : '';
    const { rows: [c] } = await client.query(
      `INSERT INTO email_campaigns (name, subject, heading, body_html, cta_label, cta_url, audiences, individuals,
                                    kind, status, scheduled_for, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, 'announcement', 'scheduled', now(), $9) RETURNING id`,
      [
        `Announcement: ${a.title}`.slice(0, 150),
        `${prefix}${a.title}`.slice(0, 200),
        a.title.slice(0, 200),
        sanitizeCampaignHtml(image + a.body_html),
        a.link_url ? (a.link_label || 'Open link') : 'View on your dashboard',
        a.link_url || `${config.frontendUrl}/dashboard/announcements`,
        a.audiences.filter((x) => ANNOUNCEMENT_AUDIENCES.includes(x)),
        JSON.stringify(picked.map((u) => ({ email: u.email, userId: u.id, name: u.full_name, consent: false }))),
        userId || a.updated_by || a.created_by,
      ],
    );
    await client.query('UPDATE announcements SET email_campaign_id = $2 WHERE id = $1 AND email_campaign_id IS NULL', [id, c.id]);
    return { ok: true, campaignId: c.id };
  });
  if (result.ok && !result.already) kickQueue();
  return result;
}

/** Is this user still allowed to see the announcement behind campaign `campaignId`? Checked before each email. */
export async function announcementEmailAllowed(campaignId, userId) {
  if (!userId) return false;
  const { rows } = await query(
    `SELECT 1 FROM announcements a, users u LEFT JOIN memberships m ON m.user_id = u.id
      WHERE a.email_campaign_id = $1 AND u.id = $2 AND ${liveSql()}
        AND ${audienceSql('a', `(${TIER_SQL})`, 'u.id')}`,
    [campaignId, userId],
  );
  return rows.length > 0;
}

/** Scheduler: publishes announcements whose time has come and queues their email once. */
export async function processAnnouncements() {
  const { rows } = await query(
    `UPDATE announcements SET status = 'published', published_at = COALESCE(publish_at, now()), updated_at = now()
      WHERE status = 'scheduled' AND publish_at <= now() RETURNING id`,
  );
  // Also picks up any published announcement whose email was not queued (e.g. the server stopped mid-way).
  const { rows: pending } = await query(
    `SELECT id FROM announcements WHERE status = 'published' AND send_email AND is_enabled AND email_campaign_id IS NULL
        AND (expires_at IS NULL OR expires_at > now()) LIMIT 20`,
  );
  let emailed = 0;
  for (const p of pending) {
    try {
      if ((await queueAnnouncementEmail(p.id)).ok) emailed++;
    } catch (err) {
      console.error('[announcements] could not queue email', p.id, err.message);
    }
  }
  return { published: rows.length, emailed };
}
