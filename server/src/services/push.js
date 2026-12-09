// Web push notifications through OneSignal.
//
// Push is one more delivery channel of a notification (next to the dashboard inbox and email):
//  - Who receives it is decided here, on the server, from the notification's audience and each
//    member's push categories. The browser never decides who gets a push.
//  - Members are addressed by their OneSignal external ID, a random value that is not their email
//    or database id. One member can have several subscribed devices: OneSignal delivers to all of them.
//  - Each notification is claimed once (push_status) and every OneSignal request carries an
//    idempotency key derived from the notification, so a retry can never send the same push twice.
//  - The REST API key is only read from the server environment and never leaves this file.
import crypto from 'node:crypto';
import { config } from '../config.js';
import { query } from '../db/pool.js';

export const PUSH_CATEGORIES = [
  { key: 'offers', label: 'New offers', description: 'New lessons, programs, live sessions and opportunities.' },
  { key: 'payments', label: 'Payment updates', description: 'Payment confirmations and payments that need your attention.' },
  { key: 'account', label: 'Account security', description: 'Your account, password changes and replies from the team.' },
  { key: 'rewards', label: 'Rewards and bonuses', description: 'Rewards, bonuses and special access for you.' },
  { key: 'announcements', label: 'Important announcements', description: 'Platform news, new features and maintenance.' },
  { key: 'promotional', label: 'Promotional notifications', description: 'Special offers and promotions.' },
];
export const PUSH_CATEGORY_KEYS = PUSH_CATEGORIES.map((c) => c.key);

/** Which push category a notification belongs to, from its internal category. */
export function pushCategoryFor(category = '') {
  if (PUSH_CATEGORY_KEYS.includes(category)) return category;
  if (['payment', 'membership', 'payment_review'].includes(category)) return 'payments';
  if (['registration_confirmation', 'security', 'assignment', 'question'].includes(category)) return 'account';
  if (['reward', 'bonus'].includes(category)) return 'rewards';
  if (category === 'announcement') return 'announcements';
  if (/^(program|session|recording|content|reminder|offer)/.test(category)) return 'offers';
  return 'announcements';
}

/** Push can be sent only when both the App ID and the REST API key are set on the server. */
export const pushConfigured = () => Boolean(config.onesignal.appId && config.onesignal.restApiKey);

export function missingPushSettings() {
  return [
    !config.onesignal.appId && 'ONESIGNAL_APP_ID',
    !config.onesignal.restApiKey && 'ONESIGNAL_REST_API_KEY',
  ].filter(Boolean);
}

/** A stable UUID (v4 layout) from a string, used as OneSignal's idempotency key. */
function stableUuid(seed) {
  const h = crypto.createHash('sha256').update(seed).digest('hex').slice(0, 32).split('');
  h[12] = '4';
  h[16] = ((parseInt(h[16], 16) & 0x3) | 0x8).toString(16);
  const s = h.join('');
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
}

class OneSignalError extends Error {}

async function oneSignal(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(`${config.onesignal.apiUrl}${path}`, {
      method,
      headers: {
        Accept: 'application/json',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        Authorization: `Key ${config.onesignal.restApiKey}`,
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20_000),
    });
  } catch (err) {
    throw new OneSignalError(`OneSignal could not be reached (${err.name === 'TimeoutError' ? 'timeout' : err.message}).`);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    // OneSignal error bodies describe the problem; they never contain our key.
    const detail = data?.errors ? JSON.stringify(data.errors).slice(0, 300) : `HTTP ${res.status}`;
    const err = new OneSignalError(`OneSignal rejected the request: ${detail}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

const plain = (text, max) => {
  const t = String(text ?? '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
};

/** Where a click on the push opens: a page of this website, or an https link the admin entered. */
export function pushUrl(link) {
  if (link && /^https:\/\//i.test(link)) return link;
  if (link && link.startsWith('/')) return `${config.frontendUrl}${link}`;
  return `${config.frontendUrl}/dashboard`;
}

const firstName = (fullName) => (fullName || '').trim().split(/\s+/)[0] || 'there';

function message({ title, body, link, imageUrl, idempotencyKey, name }) {
  const fill = (t) => String(t ?? '').replace(/\{\{name\}\}/g, name || 'there');
  return {
    app_id: config.onesignal.appId,
    target_channel: 'push',
    headings: { en: plain(fill(title), 100) },
    contents: { en: plain(fill(body), 300) || plain(fill(title), 100) },
    web_url: pushUrl(link),
    ...(imageUrl && /^https:\/\//i.test(imageUrl) ? { chrome_web_image: imageUrl } : {}),
    idempotency_key: idempotencyKey,
  };
}

/**
 * Sends one push to the given OneSignal external IDs (chunks of 2,000, OneSignal's limit per request).
 * Returns { ids, targeted, noDevices }.
 */
async function sendToExternalIds(externalIds, content, seed) {
  const ids = [];
  let noDevices = 0;
  for (let i = 0; i < externalIds.length; i += 2000) {
    const chunk = externalIds.slice(i, i + 2000);
    const r = await oneSignal('/notifications?c=push', {
      method: 'POST',
      body: { ...message({ ...content, idempotencyKey: stableUuid(`${seed}:${i}`) }), include_aliases: { external_id: chunk } },
    });
    if (r?.id) ids.push(r.id);
    else noDevices += chunk.length; // none of these people has a subscribed device yet
  }
  return { ids, targeted: externalIds.length, noDevices };
}

async function finish(id, fields) {
  await query(
    `UPDATE notifications SET push_status = $2, push_message_ids = $3, push_targeted = $4, push_error = $5,
            push_sent_at = CASE WHEN $2 = 'sent' THEN now() ELSE push_sent_at END
      WHERE id = $1`,
    [id, fields.status, fields.ids || [], fields.targeted || 0, fields.error || null],
  );
}

/**
 * Delivers the push channel of notification `n` to the members in `userIds` (already filtered by
 * audience). Runs at most once per notification. Never throws: failures are recorded on the row.
 */
export async function deliverPush(n, userIds = []) {
  if (!n?.send_push) return null;
  const { rows } = await query(
    `UPDATE notifications SET push_status = 'sending' WHERE id = $1 AND push_status IS NULL RETURNING id`,
    [n.id],
  );
  if (!rows.length) return null; // already sent, or being sent by another worker

  if (!pushConfigured()) {
    await finish(n.id, { status: 'skipped', error: `Push is off: ${missingPushSettings().join(', ')} not set on the server.` });
    return null;
  }

  const category = n.push_category || pushCategoryFor(n.category);
  const content = { title: n.title, body: n.body, link: n.link_url, imageUrl: n.image_url };
  try {
    // "Everyone, including visitors": every subscribed browser, except people who turned this category off.
    if (n.push_include_visitors && n.audience === 'all') {
      const r = await oneSignal('/notifications?c=push', {
        method: 'POST',
        body: {
          ...message({ ...content, idempotencyKey: stableUuid(`push:${n.id}:visitors`) }),
          filters: [{ field: 'tag', key: `off_${category}`, relation: 'not_exists' }],
        },
      });
      await finish(n.id, { status: r?.id ? 'sent' : 'skipped', ids: r?.id ? [r.id] : [], error: r?.id ? null : 'No subscribed devices.' });
      return r;
    }

    const { rows: people } = await query(
      `SELECT push_external_id::text AS xid, full_name FROM users
        WHERE id = ANY($1::uuid[]) AND is_active AND $2 = ANY(push_categories)`,
      [userIds, category],
    );
    if (!people.length) {
      await finish(n.id, { status: 'skipped', error: userIds.length ? `Recipients turned off "${category}" push notifications.` : 'No recipients.' });
      return null;
    }
    // A push to one person greets them by name; a push to many uses a neutral greeting.
    const name = people.length === 1 ? firstName(people[0].full_name) : 'there';
    const r = await sendToExternalIds(people.map((p) => p.xid), { ...content, name }, `push:${n.id}`);
    await finish(n.id, {
      status: r.ids.length ? 'sent' : 'skipped',
      ids: r.ids,
      targeted: r.targeted,
      error: r.ids.length ? null : 'None of the recipients has a subscribed device yet.',
    });
    return r;
  } catch (err) {
    console.error('[push] delivery failed', n.id, err.message);
    await finish(n.id, { status: 'failed', error: err.message.slice(0, 500) });
    return null;
  }
}

/** Members who should receive notification `n` (used to retry a failed push). */
export async function recipientsOf(notificationId) {
  const { rows } = await query('SELECT user_id FROM user_notifications WHERE notification_id = $1', [notificationId]);
  return rows.map((r) => r.user_id);
}

/** Delivery and click figures from OneSignal for one of our notifications. */
export async function pushStats(n) {
  if (!pushConfigured() || !n.push_message_ids?.length) return null;
  const totals = { successful: 0, failed: 0, errored: 0, converted: 0, remaining: 0 };
  for (const id of n.push_message_ids.slice(0, 10)) {
    const r = await oneSignal(`/notifications/${encodeURIComponent(id)}?app_id=${encodeURIComponent(config.onesignal.appId)}`);
    for (const k of Object.keys(totals)) totals[k] += Number(r?.[k] || 0);
  }
  return totals;
}

/**
 * Mirrors a member's category choices to OneSignal as tags (off_<category> = 1), so broadcasts to
 * every subscriber also respect them. Best effort: a member without a device yet has no OneSignal user.
 */
export async function syncPushTags(externalId, categories) {
  if (!pushConfigured()) return false;
  const tags = Object.fromEntries(PUSH_CATEGORY_KEYS.map((k) => [`off_${k}`, categories.includes(k) ? '' : '1']));
  try {
    await oneSignal(`/apps/${encodeURIComponent(config.onesignal.appId)}/users/by/external_id/${encodeURIComponent(externalId)}`, {
      method: 'PATCH',
      body: { properties: { tags } },
    });
    return true;
  } catch (err) {
    if (err.status !== 404) console.warn('[push] tag sync failed:', err.message);
    return false;
  }
}

/** A test push to one user's own devices (admin "send test"). */
export async function sendTestPush(user) {
  if (!pushConfigured()) throw new OneSignalError(`Push is off: ${missingPushSettings().join(', ')} not set on the server.`);
  const { rows: [u] } = await query('SELECT push_external_id::text AS xid, full_name FROM users WHERE id = $1', [user.id]);
  const r = await oneSignal('/notifications?c=push', {
    method: 'POST',
    body: {
      ...message({
        title: 'Test notification',
        body: 'Push notifications are working on this device.',
        link: '/admin/notifications',
        name: firstName(u.full_name),
        idempotencyKey: crypto.randomUUID(),
      }),
      include_aliases: { external_id: [u.xid] },
    },
  });
  return { sent: Boolean(r?.id), id: r?.id || null, errors: r?.errors || null };
}

// ---------------------------------------------------------------- Announcements

const TIER_SQL = `CASE WHEN m.status = 'active' THEN COALESCE(m.tier, 'free') ELSE 'free' END`;

/**
 * Sends the push for every live announcement that asked for one and has not had it yet
 * (published now, or a scheduled one whose time has come). Audience rules are the same as on the
 * dashboard: a Free member never gets a VIP or VVIP announcement, a VIP member never a VVIP one.
 */
export async function processAnnouncementPushes() {
  const { rows: due } = await query(
    `SELECT a.id, a.title, a.body_html, a.image_url, a.link_url FROM announcements a
      WHERE a.send_push AND a.push_notification_id IS NULL AND a.is_enabled
        AND (a.status = 'published' OR (a.status = 'scheduled' AND a.publish_at <= now()))
        AND (a.expires_at IS NULL OR a.expires_at > now())
      ORDER BY a.created_at LIMIT 10`,
  );
  let sent = 0;
  for (const a of due) {
    // Claim: the notification row (unique trigger key) is created once, then linked to the announcement.
    const { rows: [n] } = await query(
      `INSERT INTO notifications (title, body, category, link_url, audience, inbox, send_email, send_push, push_category,
                                  image_url, status, trigger_key, sent_at, scheduled_for)
       VALUES ($1, $2, 'announcement', $3, 'custom', FALSE, FALSE, TRUE, 'announcements', $4, 'sent', $5, now(), now())
       ON CONFLICT (trigger_key) DO NOTHING RETURNING *`,
      [a.title, plain(a.body_html, 300), a.link_url && /^(\/|https:\/\/)/.test(a.link_url) ? a.link_url : '/dashboard/announcements',
        a.image_url, `announcement-push:${a.id}`],
    );
    if (!n) continue;
    await query('UPDATE announcements SET push_notification_id = $2 WHERE id = $1', [a.id, n.id]);
    const { rows: people } = await query(
      `SELECT u.id FROM announcements a
         JOIN users u ON u.is_active AND u.role = 'member'
         LEFT JOIN memberships m ON m.user_id = u.id
        WHERE a.id = $1
          AND ('everyone' = ANY(a.audiences) OR (${TIER_SQL}) = ANY(a.audiences)
               OR EXISTS (SELECT 1 FROM announcement_members am WHERE am.announcement_id = a.id AND am.user_id = u.id))`,
      [a.id],
    );
    await query('UPDATE notifications SET recipients = $2 WHERE id = $1', [n.id, people.length]);
    await deliverPush(n, people.map((p) => p.id));
    sent++;
  }
  return sent;
}
