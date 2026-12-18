import crypto from 'node:crypto';
import { config } from '../config.js';
import { withTransaction, query } from '../db/pool.js';
import { HttpError, notFound } from '../utils/http.js';
import { isFeatureEnabled } from './settings.js';
import { tierRank } from './access.js';
import { createNotification } from './notifications.js';
import { sendPaymentEmails } from './receipts.js';
import { sendPaymentConfirmationEmail } from './payment-notifications.js';

export const paystackConfigured = () => Boolean(config.paystack.secretKey);

async function paystackRequest(path, { method = 'GET', body } = {}) {
  if (!paystackConfigured()) throw new HttpError(503, 'Online payments are not configured yet. Please contact support.');
  const res = await fetch(`${config.paystack.baseUrl}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${config.paystack.secretKey}`,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    /* non-JSON response */
  }
  if (!res.ok || !json?.status) {
    const msg = json?.message || `Paystack request failed (${res.status})`;
    throw new HttpError(502, `Payment provider error: ${msg}`);
  }
  return json.data;
}

export function newReference(tier) {
  return `GOP-${tier.toUpperCase()}-${Date.now().toString(36)}-${crypto.randomBytes(6).toString('hex')}`.toUpperCase();
}

export function initializeTransaction({ email, currency='NGN',amountKobo, reference, callbackUrl, metadata, planCode }) {
  return paystackRequest('/transaction/initialize', {
    method: 'POST',
    body: { email, amount: amountKobo, currency, reference, callback_url: callbackUrl, metadata, ...(planCode ? { plan: planCode } : {}) },
  });
}

export function createRecurringPlan({ name, amountMinor, currency, interval, description }) {
  return paystackRequest('/plan', { method: 'POST', body: { name, amount: amountMinor, currency, interval, description, send_invoices: false, send_sms: false } });
}

export function disableRecurringSubscription(code, token) {
  return paystackRequest('/subscription/disable', { method: 'POST', body: { code, token } });
}

export function subscriptionManagementLink(code) {
  return paystackRequest(`/subscription/${encodeURIComponent(code)}/manage/link`);
}

export function verifyTransaction(reference) {
  return paystackRequest(`/transaction/verify/${encodeURIComponent(reference)}`);
}

/** Constant-time check of the x-paystack-signature header against the raw request body. */
export function isValidWebhookSignature(rawBody, signature) {
  if (!paystackConfigured() || !signature || !rawBody) return false;
  const expected = crypto.createHmac('sha512', config.paystack.secretKey).update(rawBody).digest('hex');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(String(signature), 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * Applies a verified Paystack transaction to our records. Idempotent: the payment row is
 * locked, and a payment that was already processed is never processed twice.
 * `data` must come from Paystack's verify endpoint, never from the browser.
 */
export async function fulfillPayment(reference, data, via) {
  const outcome = await withTransaction(async (client) => {
    const { rows } = await client.query('SELECT * FROM payments WHERE reference = $1 FOR UPDATE', [reference]);
    const payment = rows[0];
    if (!payment) throw notFound('Payment reference not found.');

    if (payment.fulfilled_at || payment.status === 'success' || payment.status === 'review') {
      return { payment, alreadyProcessed: true };
    }

    const base = {
      txId: data?.id != null ? String(data.id) : null,
      channel: data?.channel || null,
      gatewayResponse: data?.gateway_response || null,
      raw: JSON.stringify(data ?? {}),
    };

    if (data?.status !== 'success') {
      const status = data?.status === 'failed' ? 'failed' : data?.status === 'abandoned' ? 'abandoned' : 'pending';
      const { rows: upd } = await client.query(
        `UPDATE payments SET status = $2, gateway_response = $3, raw = $4::jsonb, updated_at = now()
          WHERE id = $1 RETURNING *`,
        [payment.id, status, base.gatewayResponse, base.raw],
      );
      return { payment: upd[0], paid: false };
    }

    let reviewReason = null;
    if (data.reference !== payment.reference) reviewReason = 'Reference returned by Paystack does not match.';
    else if (Number(data.amount) !== Number(payment.amount_kobo)) reviewReason = `Amount paid (${data.amount}) does not match the expected amount (${payment.amount_kobo}).`;
    else if ((data.currency || 'NGN') !== payment.currency) reviewReason = `Currency ${data.currency} does not match.`;
    else if (payment.tier === 'vvip' && !(await isFeatureEnabled('vvip_purchase', client))) {
      reviewReason = 'VVIP sales were turned off before this payment was confirmed. VVIP was not granted automatically.';
    }

    const status = reviewReason ? 'review' : 'success';
    const { rows: upd } = await client.query(
      `UPDATE payments
          SET status = $2, paystack_transaction_id = $3, channel = $4, gateway_response = $5, raw = $6::jsonb,
              verified_via = $7, review_reason = $8, paid_at = COALESCE($9::timestamptz, now()),
              fulfilled_at = CASE WHEN $2 = 'success' THEN now() ELSE NULL END, updated_at = now()
        WHERE id = $1 RETURNING *`,
      [payment.id, status, base.txId, base.channel, base.gatewayResponse, base.raw, via, reviewReason, data.paid_at || null],
    );

    if (reviewReason) return { payment: upd[0], paid: true, review: true };

    // Upgrade, but never downgrade (a VVIP member who also pays for VIP stays VVIP).
    const { rows: mem } = await client.query('SELECT tier FROM memberships WHERE user_id = $1 FOR UPDATE', [payment.user_id]);
    const current = mem[0]?.tier || 'free';
    if (tierRank(payment.tier) >= tierRank(current)) {
      await client.query(
        `INSERT INTO memberships (user_id, tier, status, source, activated_at, updated_at)
         VALUES ($1, $2, 'active', 'payment', now(), now())
         ON CONFLICT (user_id) DO UPDATE
           SET tier = EXCLUDED.tier, status = 'active', source = 'payment', activated_at = now(), updated_at = now()`,
        [payment.user_id, payment.tier],
      );
    }
    // Members who pay during onboarding move on to the program introduction.
    // Members who upgrade later are shown the exclusive welcome on their next visit.
    await client.query(
      `UPDATE users SET updated_at = now(), onboarding_step = CASE
          WHEN onboarding_step IN ('intro', 'membership') THEN 'program_intro'
          WHEN onboarding_step = 'complete' THEN 'vip_welcome'
          ELSE onboarding_step END
        WHERE id = $1`,
      [payment.user_id],
    );
    return { payment: upd[0], paid: true, upgraded: true };
  });

  if (outcome.upgraded) {
    const label = outcome.payment.tier.toUpperCase();
    await createNotification({
      title: `Your ${label} membership is active`,
      body: `Thank you, {{name}}. Your payment was confirmed and your ${label} membership is now active. Your exclusive welcome, private sessions and resources are waiting on your dashboard.`,
      category: 'payment',
      audience: 'user',
      targetUserId: outcome.payment.user_id,
      linkUrl: '/dashboard',
      sendEmail: false, // the receipt below is the email
      // Only reached after Paystack verified the payment and the membership was granted, once per payment.
      sendPush: true,
      triggerKey: `payment-success:${outcome.payment.id}`,
    }).catch((err) => console.error('[payments] notify failed', err.message));
    await sendPaymentEmails(outcome.payment, 'success');
    await sendPaymentConfirmationEmail(outcome.payment.id).catch((err) => console.error('[payments] confirmation email failed', err.message));
    await query(
      `INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details)
       VALUES ($1, 'membership.upgraded_by_payment', 'payment', $2, $3::jsonb)`,
      [outcome.payment.user_id, outcome.payment.id, JSON.stringify({ tier: outcome.payment.tier, via, reference })],
    );
  } else if (outcome.review) {
    // The money arrived but something did not match: tell the member we are checking it (no false confirmation).
    await createNotification({
      title: 'Your payment needs a quick check',
      body: 'Hello {{name}}, we received your payment and our team is checking it. Your membership will be activated as soon as the check is done. You do not need to pay again.',
      category: 'payment_review',
      audience: 'user',
      targetUserId: outcome.payment.user_id,
      linkUrl: '/dashboard',
      sendEmail: false,
      sendPush: true,
      triggerKey: `payment-review:${outcome.payment.id}`,
    }).catch((err) => console.error('[payments] review notify failed', err.message));
    await sendPaymentEmails(outcome.payment, 'review');
    await query(
      `INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details)
       VALUES ($1, 'payment.needs_review', 'payment', $2, $3::jsonb)`,
      [outcome.payment.user_id, outcome.payment.id, JSON.stringify({ reason: outcome.payment.review_reason, reference })],
    );
  }
  return outcome;
}
export function requestRefund(reference){return paystackRequest('/refund',{method:'POST',body:{transaction:reference}});}
