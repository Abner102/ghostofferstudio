// Email Campaign Manager: audiences, rendering, the sending queue, daily quota and delivery events.
// Marketing emails only. Transactional emails (registration, payments, reminders) use services/email.js.
import crypto from 'node:crypto';
import sanitizeHtml from 'sanitize-html';
import { config } from '../config.js';
import { query, withTransaction } from '../db/pool.js';
import { isFeatureEnabled } from './settings.js';
import { deliver, missingEmailSettings } from './email.js';

// everyone = every registered account; free/vip/vvip = members at that level (active membership);
// active = members whose membership is active; incomplete = members who have not finished registration.
export const AUDIENCES = ['everyone', 'free', 'vip', 'vvip', 'active', 'incomplete'];
export const EMAIL_RE = /^[^@\s<>"',;]+@[^@\s<>"',;]+\.[^@\s<>"',;]{2,}$/;
const MAX_ATTEMPTS = 3;
const RETRY_MINUTES = [1, 5, 15];

export const EXCLUSION_LABELS = {
  unsubscribed: 'Unsubscribed',
  hard_bounce: 'Bounced',
  blocked: 'Blocked',
  spam: 'Marked as spam',
  invalid: 'Invalid email address',
  manual: 'Blocked by admin',
  opted_out: 'Turned off email updates',
  inactive: 'Account deactivated',
  no_consent: 'External address without consent',
};

// ---------------------------------------------------------------- Provider (Resend)

// Campaigns, announcements, account emails and video-release notifications all go through Resend.
export const campaignProvider = () => 'resend';

/** What is missing before campaigns can be sent. */
export function campaignSetupProblems() {
  if (config.email.transport === 'json') return [];
  return missingEmailSettings();
}

const normalizeId = (id) => (id ? String(id).trim().replace(/^<|>$/g, '') : null);

// When Resend refuses more emails because of the plan's limit, sending waits this long before trying again.
const PROVIDER_PAUSE_MS = 15 * 60_000;
let providerPausedUntil = 0;
export const resetProviderPause = () => { providerPausedUntil = 0; };

const startOf = (unit) => `date_trunc('${unit}', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'`;

/**
 * How many more campaign emails may go out now, within the daily and monthly limits of the
 * Resend plan. Account and notification emails count too. remaining is null when there is no limit.
 */
export async function quotaStatus() {
  const { rows: [u] } = await query(
    `SELECT (SELECT count(*) FROM email_campaign_recipients WHERE sent_at >= ${startOf('day')})::int AS campaign,
            (SELECT count(*) FROM email_logs WHERE status = 'sent' AND created_at >= ${startOf('day')})::int AS transactional,
            (SELECT count(*) FROM email_campaign_recipients WHERE sent_at >= ${startOf('month')})::int
              + (SELECT count(*) FROM email_logs WHERE status = 'sent' AND created_at >= ${startOf('month')})::int AS month`,
  );
  const { dailyLimit, monthlyLimit, transactionalReserve } = config.campaigns;
  const used = u.campaign + u.transactional;
  const dayLeft = dailyLimit > 0 ? Math.max(0, dailyLimit - transactionalReserve - used) : null;
  const monthLeft = monthlyLimit > 0 ? Math.max(0, monthlyLimit - transactionalReserve - u.month) : null;
  const providerPaused = Date.now() < providerPausedUntil;
  const left = [dayLeft, monthLeft].filter((x) => x !== null);
  const remaining = providerPaused ? 0 : left.length ? Math.min(...left) : null;
  // Which limit stopped sending: the provider refused, or our daily or monthly count.
  const limitReached = providerPaused ? 'provider' : dayLeft === 0 ? 'day' : monthLeft === 0 ? 'month' : null;
  const resets = new Date();
  resets.setUTCHours(24, 0, 0, 0);
  return {
    provider: campaignProvider(),
    dailyLimit: dailyLimit > 0 ? dailyLimit : null,
    monthlyLimit: monthlyLimit > 0 ? monthlyLimit : null,
    usedToday: used,
    usedThisMonth: u.month,
    usedByCampaigns: u.campaign,
    usedByTransactional: u.transactional,
    transactionalReserve,
    providerPausedUntil: providerPaused ? new Date(providerPausedUntil).toISOString() : null,
    remaining,
    limitReached,
    resetsAt: resets.toISOString(),
  };
}

// ---------------------------------------------------------------- Unsubscribe

const unsubscribeToken = (email) =>
  crypto.createHmac('sha256', config.jwtSecret).update(`unsubscribe:${email.toLowerCase()}`).digest('base64url').slice(0, 32);

export function checkUnsubscribe(e, t) {
  let email = '';
  try {
    email = Buffer.from(String(e || ''), 'base64url').toString('utf8').trim().toLowerCase();
  } catch {
    return null;
  }
  if (!EMAIL_RE.test(email) || typeof t !== 'string') return null;
  const expected = Buffer.from(unsubscribeToken(email));
  const given = Buffer.from(t);
  return given.length === expected.length && crypto.timingSafeEqual(given, expected) ? email : null;
}

export function unsubscribeLinks(email) {
  const q = `e=${Buffer.from(email.toLowerCase()).toString('base64url')}&t=${unsubscribeToken(email)}`;
  return { page: `${config.frontendUrl}/unsubscribe?${q}`, oneClick: `${config.publicApiUrl}/api/public/unsubscribe?${q}` };
}

/** Adds an address to the marketing suppression list. The first reason is kept. */
export async function suppress(email, reason, source = null, note = null) {
  await query(
    `INSERT INTO email_suppressions (email, reason, source, note) VALUES (lower($1), $2, $3, $4)
     ON CONFLICT (email) DO NOTHING`,
    [email, reason, source, note],
  );
}

// ---------------------------------------------------------------- Content

const CAMPAIGN_HTML = {
  allowedTags: ['p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'ul', 'ol', 'li', 'a', 'h2', 'h3', 'h4', 'blockquote', 'img', 'hr'],
  allowedAttributes: { a: ['href'], img: ['src', 'alt', 'width'] },
  allowedSchemes: ['https', 'http', 'mailto', 'tel'],
  allowedSchemesByTag: { img: ['https'] },
};

export const sanitizeCampaignHtml = (html) => sanitizeHtml(String(html || '').slice(0, 100_000), CAMPAIGN_HTML);

const escapeHtml = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Email clients ignore stylesheets, so styles are written onto each tag of the sanitized HTML.
const styleForEmail = (html) => html
  .replace(/<p>/g, '<p style="margin:0 0 14px;line-height:1.6;color:#334155;font-size:15px">')
  .replace(/<h2>/g, '<h2 style="font-size:20px;line-height:1.3;color:#0f172a;margin:22px 0 10px">')
  .replace(/<h3>/g, '<h3 style="font-size:17px;line-height:1.3;color:#0f172a;margin:20px 0 8px">')
  .replace(/<h4>/g, '<h4 style="font-size:15px;color:#0f172a;margin:16px 0 6px">')
  .replace(/<(ul|ol)>/g, '<$1 style="margin:0 0 14px;padding-left:22px;color:#334155;line-height:1.6;font-size:15px">')
  .replace(/<li>/g, '<li style="margin:0 0 6px">')
  .replace(/<blockquote>/g, '<blockquote style="margin:0 0 14px;padding:8px 14px;border-left:4px solid #d4a017;color:#475569">')
  .replace(/<hr \/>/g, '<hr style="border:0;border-top:1px solid #e2e8f0;margin:20px 0" />')
  .replace(/<a /g, '<a style="color:#1d4ed8;text-decoration:underline" target="_blank" rel="noopener" ')
  .replace(/<img /g, '<img style="display:block;max-width:100%;height:auto;border:0;border-radius:8px;margin:0 0 14px" ');

const htmlToText = (html) => sanitizeHtml(
  String(html)
    .replace(/<a [^>]*href="([^"]*)"[^>]*>(.*?)<\/a>/gi, '$2 ($1)')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|h2|h3|h4|li|blockquote)>/gi, '\n\n')
    .replace(/<li>/gi, '- '),
  { allowedTags: [], allowedAttributes: {} },
).replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/\n{3,}/g, '\n\n').trim();

/** Builds the final email for one recipient: subject, HTML, plain text and unsubscribe headers. */
const MEMBERSHIP_NAMES = { free: 'Free', vip: 'VIP', vvip: 'VVIP' };

/**
 * Personal values for one recipient: {{name}} (first name), {{full_name}}, {{email}}, {{membership}}
 * and {{registration_date}}. Unknown values (people who are not registered) get a neutral word.
 */
export function placeholderValues({ name, email, membership, registeredAt }) {
  const full = String(name || '').trim();
  return {
    name: full.split(/\s+/)[0] || 'there',
    full_name: full || 'there',
    email: email || '',
    membership: MEMBERSHIP_NAMES[membership] || (membership ? String(membership) : 'Guest'),
    registration_date: registeredAt
      ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: process.env.DISPLAY_TIMEZONE || 'Africa/Lagos' }).format(new Date(registeredAt))
      : '',
  };
}

export function renderCampaign(c, { name, email, external = false, membership = null, registeredAt = null }) {
  const values = placeholderValues({ name, email, membership, registeredAt });
  const PLACEHOLDER = /\{\{\s*(name|full_name|email|membership|registration_date)\s*\}\}/gi;
  const fill = (s) => String(s || '').replace(PLACEHOLDER, (_, k) => values[k.toLowerCase()]);
  const fillHtml = (s) => String(s || '').replace(PLACEHOLDER, (_, k) => escapeHtml(values[k.toLowerCase()]));
  const links = unsubscribeLinks(email);
  const body = styleForEmail(fillHtml(c.body_html));
  const cta = c.cta_url
    ? `<p style="margin:24px 0"><a href="${escapeHtml(c.cta_url)}" target="_blank" rel="noopener" style="background:#16a34a;color:#fff;text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:600;display:inline-block">${escapeHtml(fill(c.cta_label) || 'Learn more')}</a></p>`
    : '';
  const why = external
    ? 'You are receiving this email because you agreed to hear from Ghost Offers Partner.'
    : 'You are receiving this email because you registered with Ghost Offers Partner.';
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;background:#f8fafc;font-family:Arial,Helvetica,sans-serif">
  ${c.preheader ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(fill(c.preheader))}</div>` : ''}
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 12px">
  <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#fff;border-radius:12px;border-top:4px solid #d4a017">
  <tr><td style="padding:28px 32px 8px">
    <div style="font-weight:800;letter-spacing:.08em;color:#0f172a">GHOST OFFERS PARTNER</div>
    <div style="font-size:11px;letter-spacing:.12em;color:#1d4ed8;margin-top:2px">POWERED BY EASYSALESEXPORT</div>
  </td></tr>
  <tr><td style="padding:16px 32px 28px">
    ${c.heading ? `<h1 style="font-size:22px;line-height:1.3;color:#0f172a;margin:0 0 16px">${escapeHtml(fill(c.heading))}</h1>` : ''}
    ${body}${cta}
  </td></tr>
  <tr><td style="padding:16px 32px;border-top:1px solid #e2e8f0;font-size:12px;line-height:1.5;color:#94a3b8">
    ${why} <a href="${escapeHtml(links.page)}" style="color:#64748b;text-decoration:underline">Unsubscribe from marketing emails</a>.
    You will still receive emails about your account and payments.
  </td></tr></table></td></tr></table></body></html>`;
  const text = [
    c.heading ? fill(c.heading) : null,
    htmlToText(fillHtml(c.body_html)),
    c.cta_url ? `${fill(c.cta_label) || 'Learn more'}: ${c.cta_url}` : null,
    `---\n${why}\nUnsubscribe from marketing emails: ${links.page}`,
  ].filter(Boolean).join('\n\n');
  return {
    subject: fill(c.subject),
    html,
    text,
    headers: { 'List-Unsubscribe': `<${links.oneClick}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
  };
}

/** Files attached to a campaign: Resend downloads each one from its address in the media library. */
const attachmentsFor = (c) => (Array.isArray(c.attachments) ? c.attachments : [])
  .filter((a) => a?.url && a?.filename)
  .map((a) => ({ filename: a.filename, path: a.url }));

/**
 * Renders and sends one campaign email through Resend, to this one person only (nobody sees other
 * recipients). Never throws. idempotencyKey stops a retried send from reaching the person twice.
 */
export async function sendCampaignEmail(c, { email, name, external = false, subjectPrefix = '', membership = null, registeredAt = null, idempotencyKey }) {
  const msg = renderCampaign(c, { name, email, external, membership, registeredAt });
  msg.subject = `${subjectPrefix}${msg.subject}`;
  const tags = [{ name: 'category', value: c.kind === 'announcement' ? 'announcement' : 'marketing' }, ...(c.id ? [{ name: 'campaign', value: c.id }] : [])];
  return deliver({ to: email, ...msg, attachments: attachmentsFor(c), tags, idempotencyKey });
}

// ---------------------------------------------------------------- Audiences

async function loadUsers() {
  const { rows } = await query(
    `SELECT u.id, u.full_name, lower(u.email) AS email, u.role, u.is_active, u.email_opt_in, u.onboarding_step, u.created_at,
            COALESCE(m.status, 'active') AS membership_status,
            CASE WHEN m.status = 'suspended' THEN 'free' ELSE COALESCE(m.tier, 'free') END AS tier,
            s.reason AS suppressed
       FROM users u
       LEFT JOIN memberships m ON m.user_id = u.id
       LEFT JOIN email_suppressions s ON s.email = lower(u.email)`,
  );
  return rows;
}

// Everyone = every registered account. Tier audiences = members whose membership is active at that tier
// (a suspended membership counts as Free, matching access control; VVIP means activated VVIP only).
function inAudience(u, a) {
  if (a === 'everyone') return true;
  if (u.role !== 'member') return false;
  if (a === 'active') return u.membership_status === 'active' && u.is_active;
  if (a === 'incomplete') return u.onboarding_step !== 'complete';
  return u.tier === a;
}

function exclusionReason(u) {
  if (!EMAIL_RE.test(u.email)) return 'invalid';
  if (!u.is_active) return 'inactive';
  if (u.suppressed) return u.suppressed;
  if (!u.email_opt_in) return 'opted_out';
  return null;
}

/** Counts for the Audience Management page. */
export async function audienceOverview() {
  const users = await loadUsers();
  const members = users.filter((u) => u.role === 'member' && u.is_active);
  const { rows: sup } = await query('SELECT reason, count(*)::int AS n FROM email_suppressions GROUP BY reason');
  return {
    totalRegistered: users.length,
    free: members.filter((u) => u.tier === 'free').length,
    vip: members.filter((u) => u.tier === 'vip').length,
    vvip: members.filter((u) => u.tier === 'vvip').length,
    active: members.filter((u) => inAudience(u, 'active')).length,
    incomplete: members.filter((u) => inAudience(u, 'incomplete')).length,
    everyoneEligible: users.filter((u) => !exclusionReason(u)).length,
    optedOut: users.filter((u) => !u.email_opt_in).length,
    suppressions: Object.fromEntries(sup.map((r) => [r.reason, r.n])),
  };
}

/**
 * Turns audiences and individual picks into a deduplicated recipient list,
 * leaving out unsubscribed, bounced, blocked, opted-out, deactivated and invalid addresses.
 */
export async function buildAudience({ audiences = [], individuals = [] }) {
  const users = await loadUsers();
  const byEmail = new Map(users.map((u) => [u.email, u]));
  const byId = new Map(users.map((u) => [u.id, u]));
  const externalEmails = individuals
    .filter((i) => !(i.userId && byId.has(i.userId)) && !byEmail.has(String(i.email || '').trim().toLowerCase()))
    .map((i) => String(i.email || '').trim().toLowerCase());
  const { rows: sup } = externalEmails.length
    ? await query('SELECT email, reason FROM email_suppressions WHERE email = ANY($1::text[])', [externalEmails])
    : { rows: [] };
  const externalSuppressed = new Map(sup.map((s) => [s.email, s.reason]));

  const picked = new Map();
  const excludedEmails = new Set();
  const excluded = {};
  const perAudience = {};
  let considered = 0;
  let duplicates = 0;
  const add = (r) => {
    considered++;
    if (picked.has(r.email) || excludedEmails.has(r.email)) { duplicates++; return; }
    if (r.reason) {
      excludedEmails.add(r.email);
      excluded[r.reason] = (excluded[r.reason] || 0) + 1;
      return;
    }
    picked.set(r.email, r);
  };

  for (const a of audiences) {
    let n = 0;
    for (const u of users) {
      if (!inAudience(u, a)) continue;
      n++;
      add({ userId: u.id, email: u.email, name: u.full_name, source: a, reason: exclusionReason(u) });
    }
    perAudience[a] = n;
  }
  for (const i of individuals) {
    const email = String(i.email || '').trim().toLowerCase();
    const u = (i.userId && byId.get(i.userId)) || byEmail.get(email);
    if (u) {
      add({ userId: u.id, email: u.email, name: u.full_name, source: 'individual', reason: exclusionReason(u) });
    } else {
      const reason = !EMAIL_RE.test(email) ? 'invalid' : !i.consent ? 'no_consent' : externalSuppressed.get(email) || null;
      add({ userId: null, email, name: i.name || null, source: 'external', reason });
    }
  }
  const excludedTotal = Object.values(excluded).reduce((a, b) => a + b, 0);
  return {
    recipients: [...picked.values()],
    stats: { selected: picked.size, considered, duplicatesRemoved: duplicates, excluded, excludedTotal, perAudience },
  };
}

// ---------------------------------------------------------------- Queue

/**
 * Moves a draft or scheduled campaign into the sending queue. The recipient list is fixed at this
 * moment. The status check and the unique (campaign, email) key make a double start harmless.
 */
export async function startCampaign(id, userId = null) {
  const { rows: [c] } = await query('SELECT * FROM email_campaigns WHERE id = $1', [id]);
  if (!c || !['draft', 'scheduled'].includes(c.status)) return { ok: false, reason: 'not_startable', campaign: c };
  if (c.audiences.length && !(await isFeatureEnabled('bulk_email_campaigns'))) {
    if (c.status === 'scheduled') {
      await query(
        `UPDATE email_campaigns SET status = 'paused', pause_reason = $2, updated_at = now() WHERE id = $1 AND status = 'scheduled'`,
        [id, 'Bulk email campaigns are turned off in Feature controls. Turn them on, then resume this campaign.'],
      );
    }
    return { ok: false, reason: 'bulk_off', campaign: c };
  }
  const { recipients, stats } = await buildAudience({ audiences: c.audiences, individuals: c.individuals });
  return withTransaction(async (client) => {
    const { rows: [locked] } = await client.query(
      `UPDATE email_campaigns
          SET status = $3, started_at = now(), sent_by = COALESCE($2, sent_by, created_by), total_recipients = $4,
              audience_stats = $5::jsonb, pause_reason = NULL, updated_at = now(),
              completed_at = CASE WHEN $4 = 0 THEN now() ELSE NULL END
        WHERE id = $1 AND status IN ('draft', 'scheduled')
        RETURNING *`,
      [id, userId, recipients.length ? 'sending' : 'completed', recipients.length, JSON.stringify(stats)],
    );
    if (!locked) return { ok: false, reason: 'not_startable', campaign: c };
    for (let i = 0; i < recipients.length; i += 1000) {
      const part = recipients.slice(i, i + 1000);
      await client.query(
        `INSERT INTO email_campaign_recipients (campaign_id, user_id, email, full_name, source)
         SELECT $1, * FROM unnest($2::uuid[], $3::text[], $4::text[], $5::text[])
         ON CONFLICT (campaign_id, email) DO NOTHING`,
        [id, part.map((r) => r.userId), part.map((r) => r.email), part.map((r) => r.name), part.map((r) => r.source)],
      );
    }
    return { ok: true, campaign: locked, stats };
  });
}

async function claim(campaignId, n) {
  const { rows } = await query(
    `UPDATE email_campaign_recipients SET status = 'sending', attempts = attempts + 1, claimed_at = now()
      WHERE id IN (
        SELECT id FROM email_campaign_recipients
         WHERE campaign_id = $1 AND status = 'pending' AND next_attempt_at <= now()
         ORDER BY created_at LIMIT $2 FOR UPDATE SKIP LOCKED)
      RETURNING *`,
    [campaignId, n],
  );
  return rows;
}

const release = (ids) => ids.length && query(
  `UPDATE email_campaign_recipients SET status = 'pending', attempts = GREATEST(attempts - 1, 0), claimed_at = NULL
    WHERE id = ANY($1::uuid[]) AND status = 'sending'`,
  [ids],
);

async function deliverOne(c, r) {
  // Re-checked right before sending, in case the person unsubscribed after the campaign was queued.
  const { rows: [check] } = await query(
    `SELECT s.reason AS suppressed, u.is_active, u.email_opt_in, u.created_at,
            CASE WHEN m.status = 'suspended' THEN 'free' ELSE COALESCE(m.tier, 'free') END AS tier
       FROM (SELECT 1) x
       LEFT JOIN email_suppressions s ON s.email = $1
       LEFT JOIN users u ON u.id = $2
       LEFT JOIN memberships m ON m.user_id = u.id`,
    [r.email, r.user_id],
  );
  let skipWhy = check.suppressed
    ? EXCLUSION_LABELS[check.suppressed] || check.suppressed
    : r.user_id && check.is_active === false ? EXCLUSION_LABELS.inactive
      : r.user_id && check.email_opt_in === false ? EXCLUSION_LABELS.opted_out : null;
  // Announcement emails follow the announcement's audience at the moment of sending (membership may have changed).
  if (!skipWhy && c.kind === 'announcement') {
    const { announcementEmailAllowed } = await import('./announcements.js');
    if (!(await announcementEmailAllowed(c.id, r.user_id))) skipWhy = 'No longer in this announcement\'s audience, or the announcement was unpublished.';
  }
  if (skipWhy) {
    await query(`UPDATE email_campaign_recipients SET status = 'skipped', error = $2 WHERE id = $1`, [r.id, skipWhy]);
    return { status: 'skipped' };
  }

  const provider = campaignProvider();
  const result = await sendCampaignEmail(c, {
    email: r.email, name: r.full_name, external: r.source === 'external',
    membership: r.user_id ? check.tier : null, registeredAt: r.user_id ? check.created_at : null,
    // The same key for every attempt at this recipient: Resend sends it at most once.
    idempotencyKey: `campaign-recipient-${r.id}`,
  });

  if (result.ok) {
    await query(
      `UPDATE email_campaign_recipients
          SET status = 'sent', sent_at = now(), provider = $2, provider_message_id = $3, error = NULL,
              delivery_status = COALESCE(delivery_status, 'accepted'), delivery_updated_at = now()
        WHERE id = $1`,
      [r.id, provider, normalizeId(result.id)],
    );
    return { status: 'sent' };
  }
  if (result.quota || result.configError) {
    await release([r.id]);
    await query('UPDATE email_campaign_recipients SET error = $2 WHERE id = $1', [r.id, result.error]);
    return { status: 'stopped', quota: result.quota, configError: result.configError, error: result.error };
  }
  if (result.retryable && r.attempts < MAX_ATTEMPTS) {
    await query(
      `UPDATE email_campaign_recipients SET status = 'pending', error = $2,
              next_attempt_at = now() + make_interval(mins => $3) WHERE id = $1`,
      [r.id, result.error, RETRY_MINUTES[r.attempts - 1] || 15],
    );
    return { status: 'retry' };
  }
  await query(`UPDATE email_campaign_recipients SET status = 'failed', error = $2, provider = $3 WHERE id = $1`, [r.id, result.error, provider]);
  console.error(`[campaigns] ${c.id}: failed to send to ${r.email}: ${result.error}`);
  return { status: 'failed' };
}

async function setCampaignStatus(id, status, reason) {
  await query('UPDATE email_campaigns SET status = $2, pause_reason = $3, updated_at = now() WHERE id = $1', [id, status, reason]);
}

async function finishIfDone(id) {
  await query(
    `UPDATE email_campaigns SET status = 'completed', completed_at = now(), pause_reason = NULL, updated_at = now()
      WHERE id = $1 AND status = 'sending'
        AND NOT EXISTS (SELECT 1 FROM email_campaign_recipients WHERE campaign_id = $1 AND status IN ('pending', 'sending'))`,
    [id],
  );
}

let working = false;

/**
 * One run of the sending queue (called by the scheduler every minute and right after "Send now").
 * Sends at most CAMPAIGN_BATCH_SIZE emails per run, CAMPAIGN_CONCURRENCY at a time, within today's quota.
 */
export async function processCampaigns() {
  if (working) return { busy: true };
  working = true;
  const summary = { started: 0, sent: 0, failed: 0, skipped: 0, retrying: 0 };
  try {
    const { rows: due } = await query(
      `SELECT id FROM email_campaigns WHERE status = 'scheduled' AND scheduled_for <= now() ORDER BY scheduled_for LIMIT 5`,
    );
    for (const d of due) {
      try {
        if ((await startCampaign(d.id)).ok) summary.started++;
      } catch (err) {
        console.error('[campaigns] could not start scheduled campaign', d.id, err.message);
      }
    }

    // A send that was cut off (server restart mid-send) may or may not have gone out. It is marked
    // failed with an explanation instead of being retried, so nobody gets the email twice.
    await query(
      `UPDATE email_campaign_recipients
          SET status = 'failed', error = 'Sending was interrupted, so the result is unknown. Not retried automatically to avoid sending twice.'
        WHERE status = 'sending' AND claimed_at < now() - interval '15 minutes'`,
    );

    const setup = campaignSetupProblems();
    const { rows: active } = await query(
      `SELECT * FROM email_campaigns WHERE status IN ('sending', 'quota_wait') ORDER BY started_at`,
    );
    let budget = config.campaigns.batchSize;
    for (const c of active) {
      if (budget <= 0) break;
      if (setup.length) {
        await setCampaignStatus(c.id, 'paused', `Email is not configured on the server. Missing: ${setup.join(', ')}.`);
        continue;
      }
      const quota = await quotaStatus();
      if (quota.remaining !== null && quota.remaining <= 0) {
        if (c.status !== 'quota_wait') {
          const why = quota.limitReached === 'month' ? 'Monthly sending limit reached. Sending continues automatically next month, or when the limit is raised.'
            : quota.limitReached === 'provider' ? 'Resend refused more emails for now. Sending tries again automatically in a few minutes.'
              : 'Daily sending limit reached. Sending continues automatically after the limit resets.';
          await setCampaignStatus(c.id, 'quota_wait', why);
        }
        continue;
      }
      if (c.status === 'quota_wait') await setCampaignStatus(c.id, 'sending', null);

      const claimed = await claim(c.id, Math.min(budget, quota.remaining ?? budget));
      budget -= claimed.length;
      let stop = null;
      for (let i = 0; i < claimed.length; i += config.campaigns.concurrency) {
        if (stop) { await release(claimed.slice(i).map((r) => r.id)); break; }
        const results = await Promise.all(claimed.slice(i, i + config.campaigns.concurrency).map((r) => deliverOne(c, r)));
        for (const res of results) {
          if (res.status === 'sent') summary.sent++;
          else if (res.status === 'failed') summary.failed++;
          else if (res.status === 'skipped') summary.skipped++;
          else if (res.status === 'retry') summary.retrying++;
          else if (res.status === 'stopped' && !stop) stop = res;
        }
      }
      if (stop?.quota) {
        providerPausedUntil = Date.now() + PROVIDER_PAUSE_MS;
        await setCampaignStatus(c.id, 'quota_wait', `Resend refused more emails for now (${stop.error}). Sending tries again automatically in 15 minutes.`);
      } else if (stop?.configError) {
        await setCampaignStatus(c.id, 'paused', `Resend refused the API key or sender: ${stop.error}. Check RESEND_API_KEY and that the EMAIL_FROM domain is verified, then resume.`);
      } else {
        await finishIfDone(c.id);
      }
    }
    return summary;
  } finally {
    working = false;
  }
}

/** Starts a queue run in the background without making the request wait for it. */
export function kickQueue() {
  setImmediate(() => processCampaigns().catch((err) => console.error('[campaigns]', err.message)));
}

/** Waits until any queue run in progress has finished (used by tests). */
export async function waitForQueue() {
  while (working) await new Promise((r) => setTimeout(r, 20));
}

// ---------------------------------------------------------------- Delivery events (Resend webhook)

// Resend webhook event types, mapped to our delivery statuses. "email.sent" only means Resend accepted it.
const EVENT_STATUS = {
  'email.sent': 'accepted',
  'email.delivered': 'delivered',
  'email.delivery_delayed': 'deferred',
  'email.opened': 'opened',
  'email.clicked': 'clicked',
  'email.complained': 'spam',
  'email.failed': 'error',
};
const PROGRESS = ['accepted', 'deferred', 'delivered', 'opened', 'clicked'];
const SUPPRESS_ON = { hard_bounce: 'hard_bounce', blocked: 'blocked', spam: 'spam', invalid: 'invalid', unsubscribed: 'unsubscribed' };

/** Our status for one Resend event. A bounce is hard when Resend calls it "Permanent". */
function eventStatus(evt) {
  const type = String(evt?.type || '').toLowerCase();
  if (type === 'email.bounced') {
    const kind = String(evt.data?.bounce?.type || '').toLowerCase();
    return kind && kind !== 'permanent' ? 'soft_bounce' : 'hard_bounce';
  }
  return EVENT_STATUS[type] || null;
}

/**
 * Records one Resend event (already signature-checked) against the email it belongs to, matched by
 * Resend's email id. Each event id is processed once. Progress events never overwrite a later stage;
 * problems always do. Hard bounces and spam complaints keep the address out of future marketing.
 */
export async function handleDeliveryEvent(evt, eventId = null) {
  if (eventId) {
    const { rowCount } = await query(
      `INSERT INTO email_webhook_events (id, type, email_id) VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING`,
      [String(eventId).slice(0, 100), String(evt?.type || '').slice(0, 60), evt?.data?.email_id || null],
    );
    if (!rowCount) return { duplicate: true, matched: false };
  }
  try {
    return await applyDeliveryEvent(evt);
  } catch (err) {
    // Let Resend's retry of this event be processed instead of being skipped as a duplicate.
    if (eventId) await query('DELETE FROM email_webhook_events WHERE id = $1', [String(eventId).slice(0, 100)]).catch(() => {});
    throw err;
  }
}

async function applyDeliveryEvent(evt) {
  const status = eventStatus(evt);
  if (!status) return { ignored: true, matched: false };
  const emailId = evt.data?.email_id ? String(evt.data.email_id) : null;
  const email = String([].concat(evt.data?.to || [])[0] || '').trim().toLowerCase();
  const reason = String(evt.data?.bounce?.message || evt.data?.failed?.reason || evt.data?.reason || '').slice(0, 300) || null;
  const problem = PROGRESS.includes(status) ? null : reason || status.replace(/_/g, ' ');
  // Keeps a later progress stage (e.g. opened) when an earlier one (delivered) arrives late.
  const notBackwards = `NOT (array_position($4::text[], $2) IS NOT NULL
                          AND array_position($4::text[], delivery_status) IS NOT NULL
                          AND array_position($4::text[], $2) <= array_position($4::text[], delivery_status))`;

  let matched = false;
  if (emailId) {
    const a = await query(
      `UPDATE email_campaign_recipients SET delivery_status = $2, delivery_updated_at = now(),
              error = CASE WHEN $3::text IS NOT NULL THEN $3 ELSE error END
        WHERE provider_message_id = $1 AND ${notBackwards}`,
      [emailId, status, problem, PROGRESS],
    );
    const b = await query(
      `UPDATE email_logs SET delivery_status = $2, delivery_updated_at = now(),
              error = CASE WHEN $3::text IS NOT NULL THEN $3 ELSE error END
        WHERE provider_message_id = $1 AND ${notBackwards}`,
      [emailId, status, problem, PROGRESS],
    );
    matched = a.rowCount + b.rowCount > 0;
    if (!matched) {
      // Known email, but this event was older than its current stage: still a match.
      const { rows } = await query(
        `SELECT 1 FROM email_campaign_recipients WHERE provider_message_id = $1
          UNION ALL SELECT 1 FROM email_logs WHERE provider_message_id = $1 LIMIT 1`,
        [emailId],
      );
      matched = rows.length > 0;
    }
  }
  if (SUPPRESS_ON[status] && EMAIL_RE.test(email)) {
    await suppress(email, SUPPRESS_ON[status], 'resend', reason);
  }
  return { matched, status };
}
