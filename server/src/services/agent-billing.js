import {passFor} from './studio-billing.js';
import crypto from 'node:crypto';
import { config } from '../config.js';
import { query, withTransaction } from '../db/pool.js';
import { badRequest, conflict, forbidden, notFound } from '../utils/http.js';
import { audit } from './audit.js';
import { createRecurringPlan, disableRecurringSubscription, initializeTransaction, subscriptionManagementLink, verifyTransaction } from './paystack.js';

const addPeriod = (date, period) => {
  const next = new Date(date);
  if (period === 'yearly') next.setUTCFullYear(next.getUTCFullYear() + 1);
  else if (period === 'monthly') next.setUTCMonth(next.getUTCMonth() + 1);
  return next;
};
const hash = (value) => crypto.createHash('sha256').update(value).digest('hex');
function encrypt(value) {
  if (!value) return null;
  const key = crypto.createHash('sha256').update(config.mcp.tokenSecret).digest();
  const iv = crypto.randomBytes(12); const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return `${iv.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${ciphertext.toString('base64url')}`;
}
function decrypt(value) {
  if (!value) return null;
  const [iv, tag, cipherText] = value.split('.');
  const key = crypto.createHash('sha256').update(config.mcp.tokenSecret).digest();
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(cipherText, 'base64url')), decipher.final()]).toString('utf8');
}

async function ensurePlan(agentId, period) {
  if (!['monthly', 'yearly'].includes(period)) return null;
  return withTransaction(async (client) => {
    const { rows } = await client.query('SELECT * FROM ai_agents WHERE id = $1 FOR UPDATE', [agentId]);
    const agent = rows[0];
    if (!agent || agent.status !== 'published') throw notFound('Agent not found.');
    const yearly = period === 'yearly';
    const amount = yearly ? (agent.yearly_price_minor ?? agent.price_minor) : agent.price_minor;
    if (amount == null || Number(amount) <= 0) throw badRequest(`This agent does not have a paid ${period} price.`);
    const codeColumn = yearly ? 'paystack_yearly_plan_code' : 'paystack_monthly_plan_code';
    const priceColumn = yearly ? 'paystack_yearly_plan_price' : 'paystack_monthly_plan_price';
    if (agent[codeColumn] && Number(agent[priceColumn]) === Number(amount)) return { code: agent[codeColumn], amount: Number(amount) };
    const plan = await createRecurringPlan({
      name: `${agent.name.slice(0, 70)} ${yearly ? 'Yearly' : 'Monthly'}`,
      amountMinor: Number(amount), currency: agent.currency, interval: yearly ? 'annually' : 'monthly',
      description: `Ghost Offers Studio access to ${agent.name}`,
    });
    if (!plan?.plan_code) throw new Error('Paystack did not return a plan code.');
    await client.query(`UPDATE ai_agents SET ${codeColumn} = $2, ${priceColumn} = $3, updated_at = now() WHERE id = $1`, [agentId, plan.plan_code, amount]);
    return { code: plan.plan_code, amount: Number(amount) };
  });
}

export async function startAgentCheckout({ user, agentId, period,oauth=false }) {
  const { rows } = await query('SELECT * FROM ai_agents WHERE id = $1 AND status = \'published\'', [agentId]);
  const agent = rows[0];
  if (!agent) throw notFound('Agent not found.');
  const owned=await query('SELECT id FROM ai_agent_subscriptions WHERE user_id=$1 AND agent_id=$2 AND ai_access_basis(id) IS NOT NULL',[user.id,agentId]);
  if(owned.rowCount) throw conflict('You already have access to this agent.');
  if(['exclusive','hidden'].includes(agent.sales_mode))throw forbidden('This agent is not available separately.');
  if(agent.sales_mode==='addon'){
    if(!await passFor(user.id,'workspace'))throw forbidden('Activate a Workspace package before adding this agent.');
    period='one_time';agent.billing_period='one_time';agent.price_minor=agent.addon_price;
    if(!agent.price_minor)throw forbidden('No add-on price configured.');
  }
  if(agent.plan_only) throw forbidden('This agent requires an eligible membership.');
  if (!['monthly', 'yearly', 'one_time'].includes(period)) throw badRequest('Choose a valid billing period.');
  const amount = period === 'yearly' ? (agent.yearly_price_minor ?? (agent.billing_period === 'yearly' ? agent.price_minor : null)) : agent.price_minor;
  if (period === 'monthly' && agent.billing_period !== 'monthly') throw badRequest('Monthly billing is not available for this agent.');
  if (period === 'yearly' && amount == null) throw badRequest('Yearly billing is not available for this agent.');
  if (period === 'one_time' && agent.billing_period !== 'one_time') throw badRequest('One-time billing is not available for this agent.');
  if (Number(amount) === 0) {
    const now = new Date();
    const { rows: sub } = await query(
      `INSERT INTO ai_agent_subscriptions (user_id, agent_id, status, execution_status, billing_period, price_minor, currency, current_period_start)
       VALUES ($1, $2, 'active', 'needs_setup', $3, 0, $4, $5)
       ON CONFLICT (user_id, agent_id) DO UPDATE SET status = 'active', execution_status = 'needs_setup', billing_period = EXCLUDED.billing_period,
         provider='paystack',plan_assignment=false,payment_id=NULL,price_minor = 0, currency = EXCLUDED.currency, current_period_start = EXCLUDED.current_period_start, current_period_end = NULL,
         cancel_at_period_end = FALSE, cancelled_at = NULL, updated_at = now() WHERE ai_access_basis(ai_agent_subscriptions.id) IS NULL RETURNING id,status,agent_id`, [user.id, agentId, period, agent.currency, now],
    );
    if(!sub.length)throw conflict('You already have access.');
    return { free: true, subscription: sub[0] };
  }
  if (agent.currency !== 'NGN' && !config.paystack.secretKey) throw forbidden('Online payments are not configured.');
  const ref = `GOSA-${crypto.randomUUID()}`;
  const plan = period === 'one_time' ? null : await ensurePlan(agentId, period);
  const billingKind = period === 'one_time' ? 'one_time' : 'initial';
  const { rows: created } = await query(
    `INSERT INTO ai_agent_subscriptions (user_id, agent_id, status, billing_period, price_minor, currency, provider)
     VALUES ($1, $2, 'pending', $3, $4, $5, 'paystack') ON CONFLICT (user_id, agent_id) DO UPDATE SET status = 'pending',provider='paystack',plan_assignment=false,payment_id=NULL,provider_subscription_code=NULL,provider_cancel_token=NULL,
       execution_status = 'needs_setup', billing_period = EXCLUDED.billing_period, price_minor = EXCLUDED.price_minor, currency = EXCLUDED.currency,
       current_period_start = NULL, current_period_end = NULL, cancel_at_period_end = FALSE, cancelled_at = NULL, updated_at = now()
     WHERE ai_access_basis(ai_agent_subscriptions.id) IS NULL RETURNING id`, [user.id, agentId, period, Number(amount), agent.currency],
  );
  if (!created.length) throw conflict('You already have an active subscription to this agent.');
  await query(
    `INSERT INTO agent_billing_records (user_id, agent_id, subscription_id, reference, billing_kind, amount_minor, currency,checkout_period,is_addon)
     VALUES ($1, $2, $3, $4, $5, $6, $7,$8,$9)`, [user.id, agentId, created[0].id, ref, billingKind, Number(amount), agent.currency,period,agent.sales_mode==='addon'],
  );
  const transaction = await initializeTransaction({
    email: user.email, currency:agent.currency,amountKobo: Number(amount), reference: ref,
    callbackUrl: `${config.frontendUrl}${oauth?'/oauth/authorize':'/dashboard/agents'}?reference=${encodeURIComponent(ref)}`,
    planCode: plan?.code,
    metadata: { purpose: 'ghost_ai_agent', user_id: user.id, agent_id: agentId, billing_period: period },
  });
  return { free: false, reference: ref, authorizationUrl: transaction.authorization_url, amountMinor: Number(amount), currency: agent.currency };
}

export async function fulfillAgentBilling(reference, data, via) {
  const outcome = await withTransaction(async (client) => {
    const { rows } = await client.query('SELECT * FROM agent_billing_records WHERE reference = $1 FOR UPDATE', [reference]);
    const billing = rows[0];
    if (!billing) throw notFound('Agent payment reference not found.');
    if (['paid','review','refunded'].includes(billing.status)) return { billing, alreadyProcessed: true };
    let reason = null;
    if (data?.status !== 'success') {
      const { rows: failed } = await client.query(`UPDATE agent_billing_records SET status = 'failed', gateway_response = $2, raw = $3::jsonb, updated_at = now() WHERE id = $1 RETURNING *`, [billing.id, data?.gateway_response || 'Payment was not successful.', JSON.stringify(data || {})]);
      await client.query(`UPDATE ai_agent_subscriptions SET status = 'pending', updated_at = now() WHERE id = $1 AND status = 'pending'`, [billing.subscription_id]);
      return { billing: failed[0], paid: false };
    }
    if (data.reference !== reference) reason = 'Payment reference does not match.';
    else if (Number(data.amount) !== Number(billing.amount_minor)) reason = 'Paid amount does not match the agent price.';
    else if (String(data.currency || '') !== billing.currency) reason = 'Payment currency does not match the agent price.';
    const {rows:[current]}=await client.query('SELECT * FROM ai_agent_subscriptions WHERE id=$1 AND user_id=$2 AND agent_id=$3 FOR UPDATE',[billing.subscription_id,billing.user_id,billing.agent_id]);
    if(!current || current.provider!=='paystack' || current.currency!==billing.currency || current.price_minor!==billing.amount_minor ||
       (billing.checkout_period && billing.checkout_period!==current.billing_period) ||
       (billing.billing_kind!=='renewal' && current.status!=='pending') ||
       (billing.billing_kind==='renewal' && !['active','past_due','trialing'].includes(current.status))) reason='This transaction no longer matches the subscription.';
    const status = reason ? 'review' : 'paid';
    const { rows: paid } = await client.query(
      `UPDATE agent_billing_records SET status = $2, provider_reference = $3, verified_via = $4, gateway_response = $5, raw = $6::jsonb,
          paid_at = CASE WHEN $2 = 'paid' THEN now() ELSE NULL END, updated_at = now() WHERE id = $1 RETURNING *`,
      [billing.id, status, data.id != null ? String(data.id) : null, via, data.gateway_response || null, JSON.stringify(data)],
    );
    if (!reason) {
      const { rows: existing } = await client.query('SELECT billing_period, provider_subscription_code, execution_status FROM ai_agent_subscriptions WHERE id = $1 FOR UPDATE', [billing.subscription_id]);
      const period = existing[0]?.billing_period || 'one_time';
      const now = new Date();
      const nextPay = data.next_payment_date ? new Date(data.next_payment_date) : period === 'one_time' ? null : addPeriod(now, period);
      const providerCode = data.subscription_code || data.subscription?.subscription_code || existing[0]?.provider_subscription_code || null;
      const cancelToken = data.subscription?.email_token || data.email_token || null;
      await client.query(
        `UPDATE ai_agent_subscriptions SET status = 'active',payment_id=$8, current_period_start = $2, current_period_end = $3,
          provider_customer_code = COALESCE($4, provider_customer_code), provider_subscription_code = COALESCE($5, provider_subscription_code),
          provider_cancel_token = COALESCE($6, provider_cancel_token), execution_status = $7, updated_at = now() WHERE id = $1`,
        [billing.subscription_id, now, nextPay, data.customer?.customer_code || null, providerCode, encrypt(cancelToken), billing.billing_kind === 'renewal' ? existing[0]?.execution_status : 'needs_setup',billing.id],
      );
    }
    return { billing: paid[0], paid: !reason, review: reason };
  });
  if (outcome.paid) await audit(null, 'ghost_ai.subscription.activated', 'ai_agent_subscription', outcome.billing.subscription_id, { agent_id: outcome.billing.agent_id, reference });
  return outcome;
}

export async function verifyAgentBilling(userId, reference) {
  const { rows } = await query('SELECT * FROM agent_billing_records WHERE reference = $1 AND user_id = $2', [reference, userId]);
  if (!rows.length) throw notFound('Agent payment not found.');
  if (!['paid','review','refunded'].includes(rows[0].status)) {
    const verified = await verifyTransaction(reference);
    return fulfillAgentBilling(reference, verified, 'callback');
  }
  return { billing: rows[0], alreadyProcessed: true };
}

export async function handleAgentSubscriptionWebhook(event, data) {
  const code = data.subscription?.subscription_code || data.subscription_code;
  if (event === 'subscription.create' && code) {
    const customerEmail = String(data.customer?.email || '').toLowerCase();
    const planCode = data.plan?.plan_code || data.plan_code;
    if (customerEmail && planCode) {
      await query(
        `WITH candidate AS (SELECT s.id FROM ai_agent_subscriptions s JOIN users u ON u.id=s.user_id JOIN ai_agents a ON a.id=s.agent_id
          WHERE u.email=$4 AND (a.paystack_monthly_plan_code=$5 OR a.paystack_yearly_plan_code=$5) AND s.status IN ('pending','active')
            AND (s.provider_subscription_code IS NULL OR s.provider_subscription_code=$1)
          ORDER BY (s.status='pending') DESC,s.created_at DESC LIMIT 1)
         UPDATE ai_agent_subscriptions s SET provider_subscription_code=$1,provider_cancel_token=COALESCE($2,provider_cancel_token),
           provider_customer_code=COALESCE($3,provider_customer_code),updated_at=now() FROM candidate c WHERE s.id=c.id`,
        [code, encrypt(data.email_token || data.subscription?.email_token), data.customer?.customer_code || null, customerEmail, planCode],
      );
    }
    return;
  }
  if (!code) return;
  if (event === 'invoice.payment_failed') {
    await query(`UPDATE ai_agent_subscriptions SET status = 'past_due', updated_at = now() WHERE provider_subscription_code = $1`, [code]);
  // Only a verified charge may renew paid access.
  } else if (event === 'subscription.not_renew') {
    await query(`UPDATE ai_agent_subscriptions SET cancel_at_period_end = TRUE, provider_cancel_token = COALESCE($2, provider_cancel_token), updated_at = now() WHERE provider_subscription_code = $1`, [code, encrypt(data.email_token || null)]);
  } else if (event === 'subscription.disable') {
    await query(`UPDATE ai_agent_subscriptions SET status = CASE WHEN current_period_end > now() THEN 'active' ELSE 'cancelled' END,
      execution_status = CASE WHEN current_period_end > now() THEN execution_status ELSE 'paused' END, cancel_at_period_end = TRUE, cancelled_at = now(), updated_at = now()
      WHERE provider_subscription_code = $1`, [code]);
  }
}

export async function cancelAgentSubscription(userId, subscriptionId) {
  const { rows } = await query('SELECT * FROM ai_agent_subscriptions WHERE id = $1 AND user_id = $2', [subscriptionId, userId]);
  const sub = rows[0];
  if (!sub) throw notFound('Subscription not found.');
  if(sub.plan_assignment)throw badRequest('Included agents can be paused in agent settings.');
  if (!['active', 'trialing', 'past_due'].includes(sub.status)) throw conflict('This subscription is not active.');
  if (sub.provider_subscription_code && !sub.provider_cancel_token) {
    const manage = await subscriptionManagementLink(sub.provider_subscription_code);
    return { action_required: true, manage_url: manage.link, message: 'Use Paystack’s secure subscription page to stop renewal.' };
  }
  if (sub.provider_subscription_code) await disableRecurringSubscription(sub.provider_subscription_code, decrypt(sub.provider_cancel_token));
  const { rows: updated } = await query(
    `UPDATE ai_agent_subscriptions SET status = CASE WHEN provider_subscription_code IS NULL THEN 'cancelled' ELSE status END,
       execution_status = CASE WHEN provider_subscription_code IS NULL THEN 'paused' ELSE execution_status END,
       cancel_at_period_end = provider_subscription_code IS NOT NULL, cancelled_at = now(), updated_at = now()
      WHERE id = $1 RETURNING id, status, execution_status, current_period_end, cancel_at_period_end`, [subscriptionId],
  );
  return updated[0];
}

export async function customerSubscriptions(userId) {
  const { rows } = await query(
    `SELECT s.id, s.agent_id, a.slug, a.name, a.description, a.icon, a.cover_url,a.capabilities, a.included_tier,a.plan_only, ai_access_basis(s.id) AS access_basis,s.plan_assignment, s.status, s.execution_status,
            s.billing_period, s.price_minor, s.currency, s.current_period_start, s.current_period_end, s.cancel_at_period_end, s.created_at
       FROM ai_agent_subscriptions s JOIN ai_agents a ON a.id = s.agent_id WHERE s.user_id = $1 ORDER BY s.created_at DESC`, [userId],
  );
  return rows;
}
