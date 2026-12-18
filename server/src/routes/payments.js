import { reverseStudio, verifyStudio } from '../services/studio-billing.js';
import express, { Router } from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import { query } from '../db/pool.js';
import { requireAuth } from '../middleware/auth.js';
import { ah, badRequest, conflict, forbidden, notFound, parse } from '../utils/http.js';
import { paidTier } from '../utils/validators.js';
import { accessContext, tierRank } from '../services/access.js';
import { isFeatureEnabled } from '../services/settings.js';
import {
  fulfillPayment,
  initializeTransaction,
  isValidWebhookSignature,
  newReference,
  verifyTransaction,
} from '../services/paystack.js';
import { audit } from '../services/audit.js';
import { fulfillAgentBilling, handleAgentSubscriptionWebhook, verifyAgentBilling } from '../services/agent-billing.js';

const router = Router();

/**
 * Paystack webhook. Must receive the raw body to check the signature, so it is mounted
 * before express.json(). Every event is re-verified against the Paystack API.
 */
export const webhookHandler = [
  express.raw({ type: '*/*', limit: '1mb' }),
  ah(async (req, res) => {
    const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
    if (!isValidWebhookSignature(raw, req.headers['x-paystack-signature'])) {
      return res.status(401).json({ error: 'Invalid signature' });
    }
    let event;
    try {
      event = JSON.parse(raw.toString('utf8'));
    } catch {
      return res.status(400).json({ error: 'Invalid JSON' });
    }
    if (['refund.processed','refund.failed','charge.dispute.create'].includes(event?.event)) {
      const data=event.data || {};
      let ref=data.transaction_reference || data.transaction?.reference;
      const transaction=data.transaction?.id ?? data.transaction_id ?? data.transaction;
      if(!ref && ['string','number'].includes(typeof transaction)){
        const {rows}=await query(`SELECT reference FROM studio_invoices WHERE transaction_id=$1
          UNION SELECT reference FROM agent_billing_records WHERE provider_reference=$1`,[String(transaction)]);
        if(rows.length===1)ref=rows[0].reference;
      }
      if(typeof ref!=='string')return res.sendStatus(200);
      if(ref.startsWith('GOSP-')){
        if(event.event==='refund.failed'){
          await query("UPDATE studio_invoices SET refund_status='review' WHERE reference=$1 AND status='paid'",[ref]);
        }else if(event.event==='refund.processed' && data.amount!=null &&
          (await query("UPDATE studio_invoices SET refund_status='review' WHERE reference=$1 AND amount<>$2 AND status='paid'",[ref,data.amount])).rowCount===1){
          // A partial refund needs a manual entitlement decision.
          return res.sendStatus(200);
        }else await reverseStudio(ref,event.event==='refund.processed'?'refunded':'disputed');
      }
      if(ref.startsWith('GOSA-')&&event.event!=='refund.failed'){
        await query("UPDATE agent_billing_records SET status='refunded' WHERE reference=$1 AND status IN ('paid','pending','failed')",[ref]);
      }
      return res.sendStatus(200);
    }
    if (event?.event === 'charge.success' && event.data?.reference) {
      const reference = String(event.data.reference);
      if(String(reference).startsWith('GOSP-')){
        await verifyStudio(reference,null);
        return res.sendStatus(200);
      }
      const { rows: agentRows } = await query('SELECT id FROM agent_billing_records WHERE reference = $1', [reference]);
      if (agentRows.length) {
        const verified = await verifyTransaction(reference);
        await fulfillAgentBilling(reference, verified, 'webhook');
      } else {
        const { rows } = await query('SELECT id FROM payments WHERE reference = $1', [reference]);
        if (rows.length) {
        // Do not trust the webhook body for the amount: ask Paystack directly.
          const verified = await verifyTransaction(reference);
          await fulfillPayment(reference, verified, 'webhook');
        } else {
          const verified = await verifyTransaction(reference);
          const subscriptionCode = verified.subscription?.subscription_code || verified.subscription_code;
          if (verified.status === 'success' && subscriptionCode) {
            const { rows: subscriptions } = await query(`SELECT id,user_id,agent_id,price_minor,currency FROM ai_agent_subscriptions
              WHERE provider_subscription_code=$1 AND status IN ('active','trialing','past_due')`, [subscriptionCode]);
            if (subscriptions.length) {
              const sub = subscriptions[0];
              await query(`INSERT INTO agent_billing_records (user_id,agent_id,subscription_id,reference,provider_reference,billing_kind,amount_minor,currency)
                VALUES ($1,$2,$3,$4,$5,'renewal',$6,$7) ON CONFLICT (reference) DO NOTHING`,
              [sub.user_id,sub.agent_id,sub.id,reference,verified.id != null ? String(verified.id) : null,sub.price_minor,sub.currency]);
              const { rows: renewal } = await query('SELECT id FROM agent_billing_records WHERE reference=$1', [reference]);
              if (renewal.length) await fulfillAgentBilling(reference, verified, 'webhook');
            }
          }
        }
      }
    }
    if (['subscription.create', 'subscription.disable', 'subscription.not_renew', 'invoice.payment_failed', 'invoice.update'].includes(event?.event)) {
      await handleAgentSubscriptionWebhook(event.event, event.data || {});
    }
    res.sendStatus(200);
  }),
];

router.use(requireAuth);

router.get('/agent/verify/:reference', ah(async (req, res) => {
  const reference = String(req.params.reference).slice(0, 100);
  const result=await verifyAgentBilling(req.user.id, reference);
  const {status,agent_id,amount_minor,currency,paid_at}=result.billing;
  res.json({paid:status==='paid',alreadyProcessed:result.alreadyProcessed,review:result.review,billing:{status,agent_id,reference,amount_minor,currency,paid_at}});
}));

router.post('/initialize', ah(async (req, res) => {
  const { tier } = parse(z.object({ tier: paidTier }), req.body);

  const featureKey = tier === 'vvip' ? 'vvip_purchase' : 'vip_purchase';
  if (!(await isFeatureEnabled(featureKey))) {
    throw forbidden(tier === 'vvip'
      ? 'VVIP membership is not available yet. Please check back when it is announced.'
      : 'VIP membership is not available for purchase right now.');
  }
  if (req.user.role === 'super_admin') throw badRequest('Super Admin accounts do not need a membership.');

  const ctx = await accessContext(req.user);
  if (tierRank(ctx.tier) >= tierRank(tier)) throw conflict(`You already have ${ctx.tier.toUpperCase()} access.`);

  // The price always comes from the database, never from the browser.
  const { rows: plans } = await query('SELECT price_kobo, currency, name FROM membership_plans WHERE tier = $1', [tier]);
  const plan = plans[0];
  if (!plan) throw notFound('Membership plan not found.');

  const reference = newReference(tier);
  await query(
    `INSERT INTO payments (user_id, reference, tier, amount_kobo, currency) VALUES ($1, $2, $3, $4, $5)`,
    [req.user.id, reference, tier, plan.price_kobo, plan.currency],
  );

  const data = await initializeTransaction({
    email: req.user.email,
    amountKobo: plan.price_kobo,
    reference,
    callbackUrl: req.body.oauth===true ? `${config.frontendUrl}/oauth/authorize?reference=${encodeURIComponent(reference)}` : `${config.frontendUrl}/payment/callback`,
    metadata: {
      user_id: req.user.id,
      tier,
      custom_fields: [
        { display_name: 'Membership', variable_name: 'membership', value: plan.name },
        { display_name: 'Member', variable_name: 'member', value: req.user.full_name },
      ],
    },
  }).catch(async (err) => {
    await query(`UPDATE payments SET status = 'failed', gateway_response = $2, updated_at = now() WHERE reference = $1`, [reference, err.message]);
    throw err;
  });

  await audit(req, 'payment.initialized', 'payment', reference, { tier, amount_kobo: plan.price_kobo });
  res.status(201).json({ reference, authorizationUrl: data.authorization_url, accessCode: data.access_code });
}));

router.get('/verify/:reference', ah(async (req, res) => {
  const reference = String(req.params.reference).slice(0, 100);
  const { rows } = await query('SELECT * FROM payments WHERE reference = $1', [reference]);
  const payment = rows[0];
  if (!payment || (payment.user_id !== req.user.id && req.user.role !== 'super_admin')) {
    throw notFound('Payment not found.');
  }

  let outcome = { payment, alreadyProcessed: true };
  if (!payment.fulfilled_at && payment.status !== 'review') {
    const verified = await verifyTransaction(reference);
    outcome = await fulfillPayment(reference, verified, 'callback');
  }
  const p = outcome.payment;
  const { rows: m } = await query('SELECT tier, status FROM memberships WHERE user_id = $1', [p.user_id]);
  res.json({
    reference: p.reference,
    status: p.status,
    tier: p.tier,
    amount_naira: p.amount_kobo / 100,
    paid_at: p.paid_at,
    review_reason: p.status === 'review' ? 'Your payment was received and is being reviewed by our team. We will contact you shortly.' : null,
    membership: m[0] || null,
  });
}));

router.get('/history', ah(async (req, res) => {
  const { rows } = await query(
    `SELECT reference, tier, amount_kobo, currency, status, channel, paid_at, created_at
       FROM payments WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50`,
    [req.user.id],
  );
  res.json({ payments: rows });
}));

export default router;
