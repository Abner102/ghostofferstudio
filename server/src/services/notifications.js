import { config } from '../config.js';
import { query } from '../db/pool.js';
import { renderEmail, sendEmail } from './email.js';
import { deliverPush } from './push.js';

const TIMEZONE = process.env.DISPLAY_TIMEZONE || 'Africa/Lagos';

export function formatDateTime(value) {
  if (!value) return 'to be announced';
  return new Date(value).toLocaleString('en-GB', {
    timeZone: TIMEZONE,
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit',
  }) + (TIMEZONE === 'Africa/Lagos' ? ' (WAT)' : '');
}

export function fillTemplate(text, vars) {
  return String(text).replace(/\{\{(\w+)\}\}/g, (match, key) => (key in vars ? String(vars[key]) : match));
}

/** Replace {{name}} with the member's first name. Used for both website and email delivery. */
export function personalize(text, user) {
  const first = (user?.full_name || '').trim().split(/\s+/)[0] || 'there';
  return String(text ?? '').replace(/\{\{name\}\}/g, first);
}

export const audienceForTier = (minTier) => (minTier === 'vvip' ? 'vvip' : minTier === 'vip' ? 'vip_and_above' : 'all');

const AUDIENCE_SQL = {
  all: 'TRUE',
  free: "(COALESCE(m.tier,'free') = 'free' OR m.status <> 'active')",
  vip: "(m.tier = 'vip' AND m.status = 'active')",
  vvip: "(m.tier = 'vvip' AND m.status = 'active')",
  vip_and_above: "(m.tier IN ('vip','vvip') AND m.status = 'active')",
  user: 'u.id = n.target_user_id',
};

/**
 * Creates a notification. If trigger_key is given and already exists, nothing is created (dedupe).
 * Due notifications are delivered right away; future ones wait for the scheduler.
 */
export async function createNotification(input) {
  const {
    title, body, category = 'announcement', linkUrl = null, audience = 'all', targetUserId = null,
    programId = null, sendEmail: withEmail = true, scheduledFor = null, triggerKey = null, createdBy = null,
    sendPush = false, pushCategory = null, imageUrl = null, pushIncludeVisitors = false, inbox = true,
  } = input;
  const { rows } = await query(
    `INSERT INTO notifications (title, body, category, link_url, audience, target_user_id, program_id,
                                send_email, scheduled_for, trigger_key, created_by,
                                send_push, push_category, image_url, push_include_visitors, inbox)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,COALESCE($9, now()),$10,$11,$12,$13,$14,$15,$16)
     ON CONFLICT (trigger_key) DO NOTHING
     RETURNING *`,
    [title, body, category, linkUrl, audience, targetUserId, programId, withEmail, scheduledFor, triggerKey, createdBy,
      Boolean(sendPush), pushCategory, imageUrl, Boolean(pushIncludeVisitors && audience === 'all'), inbox],
  );
  const created = rows[0] || null;
  if (created && new Date(created.scheduled_for) <= new Date()) {
    await deliverNotification(created.id);
  }
  return created;
}

/** Members a notification is meant for, from its audience (and program, if any). */
function recipientSql(n) {
  const where = AUDIENCE_SQL[n.audience] || 'FALSE';
  const programFilter = n.program_id && n.audience !== 'user'
    ? 'AND EXISTS (SELECT 1 FROM program_enrollments pe WHERE pe.user_id = u.id AND pe.program_id = n.program_id)'
    : '';
  return `SELECT n.id, u.id AS user_id
         FROM notifications n
         JOIN users u ON u.is_active AND u.role = 'member'
         LEFT JOIN memberships m ON m.user_id = u.id
        WHERE n.id = $1 AND ${where} ${programFilter}`;
}

export async function audienceRecipients(n) {
  const { rows } = await query(recipientSql(n), [n.id]);
  return rows.map((r) => r.user_id);
}

/** Delivers one notification exactly once: website inbox rows, optional push, optional emails. */
export async function deliverNotification(id) {
  // Claim it so two workers never deliver the same notification.
  const { rows } = await query(
    `UPDATE notifications SET status = 'sending' WHERE id = $1 AND status = 'scheduled' RETURNING *`,
    [id],
  );
  const n = rows[0];
  if (!n) return 0;

  try {
    // inbox = FALSE: a push-only notification (for example the welcome push a minute after sign-up).
    const { rows: recipients } = n.inbox === false
      ? await query(recipientSql(n), [n.id])
      : await query(
        `INSERT INTO user_notifications (notification_id, user_id) ${recipientSql(n)}
         ON CONFLICT DO NOTHING
         RETURNING user_id`,
        [n.id],
      );

    // Push goes out before the emails, so a slow email provider never delays it. It never throws.
    await deliverPush(n, recipients.map((r) => r.user_id));

    if (n.send_email && recipients.length) {
      const { rows: people } = await query(
        `SELECT id, full_name, email FROM users WHERE id = ANY($1::uuid[]) AND email_opt_in`,
        [recipients.map((r) => r.user_id)],
      );
      const ctaUrl = n.link_url?.startsWith('http') ? n.link_url : `${config.frontendUrl}${n.link_url || '/dashboard'}`;
      // Small concurrency to stay friendly with SMTP providers.
      for (let i = 0; i < people.length; i += 5) {
        await Promise.all(people.slice(i, i + 5).map((p) => {
          const subject = personalize(n.title, p);
          const body = personalize(n.body, p);
          return sendEmail({
            to: p.email,
            subject,
            text: `${body}\n\n${ctaUrl}`,
            html: renderEmail({ heading: subject, body, ctaUrl, ctaLabel: 'Open your dashboard' }),
            userId: p.id,
            notificationId: n.id,
            template: n.category,
          });
        }));
      }
    }

    await query(
      `UPDATE notifications SET status = 'sent', sent_at = now(), recipients = $2 WHERE id = $1`,
      [n.id, recipients.length],
    );
    return recipients.length;
  } catch (err) {
    console.error('[notifications] delivery failed', n.id, err);
    await query(`UPDATE notifications SET status = 'failed' WHERE id = $1`, [n.id]);
    return 0;
  }
}

export async function processDueNotifications() {
  const { rows } = await query(
    `SELECT id FROM notifications WHERE status = 'scheduled' AND scheduled_for <= now()
     ORDER BY scheduled_for LIMIT 25`,
  );
  let delivered = 0;
  for (const r of rows) delivered += await deliverNotification(r.id);
  return { processed: rows.length, delivered };
}

export async function getRule(key) {
  const { rows } = await query('SELECT * FROM notification_rules WHERE rule_key = $1', [key]);
  return rows[0] || null;
}

/** Fire a rule-based notification if the rule is enabled. */
export async function notifyFromRule(ruleKey, vars, options) {
  const rule = await getRule(ruleKey);
  if (!rule || !rule.enabled) return null;
  return createNotification({
    ...options,
    category: ruleKey,
    title: fillTemplate(rule.title_template, vars),
    body: fillTemplate(rule.body_template, vars),
    sendEmail: rule.send_email,
    sendPush: options?.sendPush ?? rule.send_push,
  });
}
