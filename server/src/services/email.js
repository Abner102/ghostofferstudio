// Email delivery through the Resend API (https://resend.com/docs/api-reference/emails/send-email).
// Every email the platform sends goes through deliver(): account and payment emails, notifications,
// announcements, video-release notices and marketing campaigns. The API key never leaves the server.
import crypto from 'node:crypto';
import { config } from '../config.js';
import { query } from '../db/pool.js';
import { isFeatureEnabled } from './settings.js';

/** Only used with EMAIL_TRANSPORT=json (automated tests): the last emails "sent", for inspection. */
export const jsonOutbox = [];

/** Which settings are missing. Resend needs RESEND_API_KEY and EMAIL_FROM (on a verified domain). */
export function missingEmailSettings() {
  if (config.email.transport === 'json') return [];
  const required = { RESEND_API_KEY: config.resend.apiKey, EMAIL_FROM: config.email.from };
  return Object.entries(required).filter(([, v]) => !v).map(([k]) => k);
}

export const emailConfigured = () => missingEmailSettings().length === 0;

/** Removes the API key from any text before it is logged, stored or shown. */
function hideSecrets(text) {
  let msg = String(text ?? '');
  if (config.resend.apiKey) msg = msg.split(config.resend.apiKey).join('[hidden]');
  return msg.slice(0, 500);
}

/**
 * Turns a stored technical email error (e.g. "Resend 403 validation_error: ...") into a short sentence an
 * admin can act on. The original text is kept in the database and can still be shown as the detail.
 */
export function explainEmailError(raw) {
  const text = String(raw || '').trim();
  if (!text) return null;
  const t = text.toLowerCase();
  const domain = senderAddress().split('@')[1] || 'your domain';
  if (/smtp_user|smtp_pass/.test(t)) return 'Not sent: email was not set up on the server yet when this was sent. Retry it now that email works.';
  if (/not configured on the server/.test(t)) {
    return `Not sent: email is not set up on the server. Add ${/resend_api_key/.test(t) ? 'RESEND_API_KEY' : 'EMAIL_FROM'} in Render → Environment.`;
  }
  if (/turned off in feature settings/.test(t)) return 'Not sent: email delivery is switched off in Feature controls.';
  if (/invalid `?from`? field/.test(t)) return 'The sender address (EMAIL_FROM) is written wrongly. Use: Ghost Offers Partner <noreply@' + domain + '> with no quote marks.';
  if (/only send testing emails/.test(t)) return `Resend blocked this: the sender must use your verified domain (${domain}) and the API key must come from the same Resend team.`;
  if (/domain is not verified|not verified/.test(t)) return `Resend blocked this: the domain ${domain} is not verified in Resend yet.`;
  if (/401|api key is invalid|invalid_api_key|missing_api_key|restricted_api_key/.test(t)) return 'Resend refused the API key. Create a new key in Resend and update RESEND_API_KEY in Render.';
  if (/quota|daily_quota|monthly_quota/.test(t)) return 'Your Resend plan\'s sending limit is reached. Sending continues automatically when it resets.';
  if (/429|rate_limit|too many requests/.test(t)) return 'Too many emails at once. It is retried automatically.';
  if (/invalid `?to`? field|invalid.*(recipient|email address)/.test(t)) return 'The recipient\'s email address is not valid.';
  if (/network|fetch failed|econn|etimedout|enotfound/.test(t)) return 'Could not reach Resend (network problem). Try again.';
  if (/resend 5\d\d/.test(t)) return 'Resend had a temporary problem. Try again in a few minutes.';
  if (/already accepted|content is not available|email not found/.test(t)) return text;
  // Anything else: drop the "Resend 422 validation_error:" prefix and keep Resend's own sentence.
  return text.replace(/^resend\s+\S+\s+[a-z_]+:\s*/i, '').replace(/^resend\s+\S+:\s*/i, '');
}

/** The address part of EMAIL_FROM, e.g. hello@yourdomain.com. */
export function senderAddress() {
  const m = String(config.email.from || '').match(/<([^>]+)>/);
  return (m ? m[1] : String(config.email.from || '')).trim().replace(/^"|"$/g, '');
}

// Resend accepts a limited number of requests per second. Every request takes the next free slot.
let nextSlotAt = 0;
async function waitForSlot() {
  const gap = Math.ceil(1000 / config.resend.requestsPerSecond);
  const now = Date.now();
  const at = Math.max(now, nextSlotAt);
  nextSlotAt = at + gap;
  if (at > now) await new Promise((r) => setTimeout(r, at - now));
}
export const resetRateLimiter = () => { nextSlotAt = 0; };

/** One request to the Resend API. Never throws: network problems come back as status 0. */
async function resendRequest(method, path, body, { idempotencyKey } = {}) {
  await waitForSlot();
  try {
    const res = await fetch(`${config.resend.apiUrl}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${config.resend.apiKey}`,
        'Content-Type': 'application/json',
        'User-Agent': 'ghost-offers-partner',
        ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20_000),
    });
    const json = await res.json().catch(() => ({}));
    return { status: res.status, ok: res.ok, body: json };
  } catch (err) {
    return { status: 0, ok: false, body: { name: 'network_error', message: `Could not reach Resend: ${err.message}` } };
  }
}

/**
 * Sends one email through Resend. Never throws.
 * Returns { ok, id } when Resend accepted it (ok is never true when Resend refused), otherwise
 * { ok: false, error, retryable, quota, configError, status }.
 *   retryable    a later attempt may succeed (network, Resend error, rate limit)
 *   quota        the plan's daily or monthly sending limit is used up
 *   configError  the API key or sender is wrong; nothing will send until it is fixed
 * idempotencyKey makes Resend return the first result instead of sending again (kept 24 hours).
 */
export async function deliver({ to, subject, html, text, headers, attachments, tags, idempotencyKey }) {
  if (config.email.transport === 'json') {
    const id = `json-${crypto.randomUUID()}`;
    jsonOutbox.push({ id, from: config.email.from, to: [].concat(to), subject, html, text, headers: headers || {}, attachments, tags, idempotencyKey });
    if (jsonOutbox.length > 200) jsonOutbox.shift();
    return { ok: true, id };
  }
  const missing = missingEmailSettings();
  if (missing.length) {
    return { ok: false, configError: true, retryable: false, error: `Email is not configured on the server. Missing: ${missing.join(', ')}.` };
  }
  const r = await resendRequest('POST', '/emails', {
    from: config.email.from,
    to: [].concat(to),
    subject,
    html,
    text,
    ...(headers && Object.keys(headers).length ? { headers } : {}),
    ...(attachments?.length ? { attachments } : {}),
    ...(tags?.length ? { tags } : {}),
  }, { idempotencyKey });
  if (r.ok && r.body?.id) return { ok: true, id: r.body.id };

  const name = String(r.body?.name || r.body?.error || '').toLowerCase();
  const error = hideSecrets(`Resend ${r.status || 'network'}${name ? ` ${name}` : ''}: ${r.body?.message || 'the email was not accepted'}`);
  if (r.ok) return { ok: false, retryable: true, error: 'Resend did not return an email id, so the email is not counted as sent.' };
  if (r.status === 401 || r.status === 403) return { ok: false, configError: true, retryable: false, status: r.status, error };
  if (r.status === 429 && /quota/.test(name)) return { ok: false, quota: true, retryable: true, status: r.status, error };
  if (r.status === 429 || r.status === 0 || r.status >= 500 || name === 'concurrent_idempotent_requests') {
    return { ok: false, retryable: true, status: r.status, error };
  }
  // 400/422 (invalid address, bad attachment...) and anything else: this email will not work as it is.
  return { ok: false, retryable: false, status: r.status, error };
}

/**
 * Checks the API key and the sending domain without sending an email.
 * Returns { ok, message, domain } and never throws.
 */
export async function verifyEmailTransport() {
  const missing = missingEmailSettings();
  if (missing.length) return { ok: false, message: `Email is not configured. Missing: ${missing.join(', ')}.` };
  if (config.email.transport === 'json') return { ok: true, message: 'Test mode: emails are recorded, not sent.' };
  const address = senderAddress();
  const domainName = address.split('@')[1]?.toLowerCase();
  if (!domainName) return { ok: false, message: 'EMAIL_FROM does not contain an email address, e.g. "Ghost Offers Partner <hello@yourdomain.com>".' };
  const r = await resendRequest('GET', '/domains');
  const name = String(r.body?.name || '').toLowerCase();
  if (r.status === 401 && name === 'restricted_api_key') {
    return { ok: true, message: `The API key works, but it is a "sending access" key, so the domain status of ${domainName} cannot be checked here. Send a test email to confirm.` };
  }
  if (!r.ok) {
    const message = hideSecrets(`Resend ${r.status || 'network'}${name ? ` ${name}` : ''}: ${r.body?.message || 'request failed'}`);
    console.error('[email] Resend check failed:', message);
    return { ok: false, message };
  }
  const domain = (r.body?.data || []).find((d) => String(d.name).toLowerCase() === domainName);
  if (!domain) return { ok: false, message: `The API key works, but ${domainName} (from EMAIL_FROM) is not a domain in this Resend account. Add and verify it under Resend -> Domains.` };
  if (domain.status !== 'verified') return { ok: false, message: `The API key works, but ${domainName} is "${domain.status}" in Resend, not verified yet. Finish the DNS records under Resend -> Domains.`, domain: domain.status };
  return { ok: true, message: `Connected to Resend. Sending domain ${domainName} is verified.`, domain: domain.status };
}

const escapeHtml = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function renderEmail({ heading, body, ctaLabel, ctaUrl }) {
  const paragraphs = String(body || '')
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 14px;line-height:1.6;color:#334155">${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
    .join('');
  const cta = ctaUrl
    ? `<p style="margin:24px 0"><a href="${escapeHtml(ctaUrl)}" style="background:#16a34a;color:#fff;text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:600;display:inline-block">${escapeHtml(ctaLabel || 'Open dashboard')}</a></p>`
    : '';
  return `<!doctype html><html><body style="margin:0;background:#f8fafc;font-family:Arial,Helvetica,sans-serif">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 12px">
  <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border-radius:12px;border-top:4px solid #d4a017">
  <tr><td style="padding:28px 32px 8px">
    <div style="font-weight:800;letter-spacing:.08em;color:#0f172a">GHOST OFFERS PARTNER</div>
    <div style="font-size:11px;letter-spacing:.12em;color:#1d4ed8;margin-top:2px">POWERED BY EASYSALESEXPORT</div>
  </td></tr>
  <tr><td style="padding:16px 32px 28px">
    <h1 style="font-size:20px;color:#0f172a;margin:0 0 16px">${escapeHtml(heading)}</h1>
    ${paragraphs}${cta}
  </td></tr>
  <tr><td style="padding:16px 32px;border-top:1px solid #e2e8f0;font-size:12px;color:#94a3b8">
    You receive this email because you registered with Ghost Offers Partner. You can turn off email updates in your profile settings.
  </td></tr></table></td></tr></table></body></html>`;
}

/**
 * Sends one account or notification email and records the attempt in email_logs. Never throws.
 * Returns the log status: sent (Resend accepted it) | failed | skipped.
 * A failed or skipped email keeps its content so it can be retried from the delivery log.
 */
export async function sendEmail({
  to, subject, text, html, headers, attachments, userId = null, notificationId = null, template = null, sentBy = null, idempotencyKey,
}) {
  let status = 'sent';
  let error = null;
  let messageId = null;

  if (!(await isFeatureEnabled('email_notifications'))) {
    status = 'skipped';
    error = 'Email delivery is turned off in feature settings.';
  } else {
    const r = await deliver({ to, subject, html, text, headers, attachments, idempotencyKey, tags: [{ name: 'category', value: 'account' }] });
    if (r.ok) {
      messageId = r.id;
    } else {
      status = r.configError && /not configured/.test(r.error) ? 'skipped' : 'failed';
      error = r.error;
      console.error(`[email] "${subject}" to ${to} was not sent: ${error}`);
    }
  }

  const keep = status !== 'sent'; // content kept only for emails that may be retried
  try {
    await query(
      `INSERT INTO email_logs (user_id, notification_id, to_email, subject, template, status, error, provider_message_id,
                               provider, attempts, sent_by, body_html, body_text, headers)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'resend', 1, $9, $10, $11, $12)`,
      [userId, notificationId, to, subject, template, status, error, messageId, sentBy,
        keep ? html || null : null, keep ? text || null : null, keep && headers ? JSON.stringify(headers) : null],
    );
  } catch (err) {
    console.error('[email] could not write log', err.message);
  }
  return status;
}

/**
 * Sends a failed or skipped account email again. Only emails Resend never accepted can be retried,
 * and the same idempotency key is used for every retry of one log row, so nobody gets it twice.
 */
export async function retryEmailLog(id) {
  const { rows: [log] } = await query('SELECT * FROM email_logs WHERE id = $1', [id]);
  if (!log) return { ok: false, error: 'Email not found.' };
  if (log.status === 'sent' || log.provider_message_id) return { ok: false, error: 'This email was already accepted by Resend, so it is not sent again.' };
  if (!log.body_html && !log.body_text) return { ok: false, error: 'This email was recorded before retries were possible, so its content is not available.' };
  const r = await deliver({
    to: log.to_email, subject: log.subject, html: log.body_html, text: log.body_text, headers: log.headers || undefined,
    idempotencyKey: `email-log-${log.id}`, tags: [{ name: 'category', value: 'account' }],
  });
  await query(
    `UPDATE email_logs SET status = $2, error = $3, provider_message_id = $4, attempts = attempts + 1,
            body_html = CASE WHEN $2 = 'sent' THEN NULL ELSE body_html END,
            body_text = CASE WHEN $2 = 'sent' THEN NULL ELSE body_text END
      WHERE id = $1`,
    [id, r.ok ? 'sent' : 'failed', r.ok ? null : r.error, r.ok ? r.id : null],
  );
  return r.ok ? { ok: true, id: r.id } : { ok: false, error: r.error };
}

/**
 * Sends one test email directly, without the database (used by `npm run email:test`).
 * Returns { ok, message, id } and never throws.
 */
export async function sendTestEmail(to) {
  const check = await verifyEmailTransport();
  if (!check.ok) return check;
  const r = await deliver({
    to,
    subject: 'Ghost Offers Partner: Resend test email',
    text: 'This test email was sent through Resend from your Ghost Offers Partner server. If you are reading it, email delivery works.',
    html: renderEmail({
      heading: 'Resend email delivery works',
      body: 'This test email was sent through Resend from your Ghost Offers Partner server. If you are reading it, email delivery works.',
    }),
  });
  return r.ok
    ? { ok: true, id: r.id, message: `Resend accepted the email for ${to} (id ${r.id}). It is delivered once it arrives: check the inbox and the spam folder.` }
    : { ok: false, message: r.error };
}

// ---------------------------------------------------------------- Webhook signatures

/**
 * Verifies a Resend webhook (Resend signs with Svix): HMAC-SHA256 over "id.timestamp.body" with the
 * base64 secret after "whsec_". Rejects events older or newer than 5 minutes (replays).
 */
export function verifyWebhookSignature(rawBody, headers, secret = config.resend.webhookSecret) {
  const id = headers['svix-id'];
  const timestamp = headers['svix-timestamp'];
  const signatures = String(headers['svix-signature'] || '');
  if (!secret || !id || !timestamp || !signatures) return false;
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > 300) return false;
  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
  const expected = crypto.createHmac('sha256', key).update(`${id}.${timestamp}.${rawBody}`).digest();
  return signatures.split(' ').some((part) => {
    const [version, sig] = part.split(',');
    if (version !== 'v1' || !sig) return false;
    const given = Buffer.from(sig, 'base64');
    return given.length === expected.length && crypto.timingSafeEqual(given, expected);
  });
}
