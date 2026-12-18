// Subscription Renewal Service
// Handles automatic and manual subscription renewals

import { pool } from '../db/pool.js';
import { withTransaction } from '../db/pool.js';
import { initializeTransaction, verifyTransaction } from './paystack.js';
import { sendPaymentFailureEmail, sendSubscriptionExpirationEmail } from './payment-notifications.js';
import { log_subscription_status_change } from '../db/renewals.js';

/**
 * Process automatic subscription renewal
 * Called by the scheduler when a renewal is due
 */
export async function processAutomaticRenewal(renewalId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Get renewal details
    const { rows: [renewal] } = await client.query(
      `SELECT * FROM subscription_renewals WHERE id = $1 FOR UPDATE`,
      [renewalId]
    );

    if (!renewal) {
      throw new Error('Renewal not found');
    }

    if (renewal.status !== 'pending') {
      await client.query('ROLLBACK');
      return { success: false, reason: 'Renewal already processed', status: renewal.status };
    }

    // Update status to processing
    await client.query(
      `UPDATE subscription_renewals SET status = 'processing', processed_at = NOW() WHERE id = $1`,
      [renewalId]
    );

    // Get user details
    const { rows: [user] } = await client.query(
      `SELECT * FROM users WHERE id = $1`,
      [renewal.user_id]
    );

    // Get membership details
    const { rows: [membership] } = await client.query(
      `SELECT * FROM memberships WHERE user_id = $1`,
      [renewal.user_id]
    );

    if (!membership) {
      await client.query('ROLLBACK');
      return { success: false, reason: 'Membership not found' };
    }

    // Get plan price
    const { rows: [plan] } = await client.query(
      `SELECT price_kobo FROM membership_plans WHERE tier = $1`,
      [membership.tier]
    );

    const amount = plan ? plan.price_kobo : 0;

    // Initialize Paystack transaction
    const reference = `RENEWAL-${membership.tier.toUpperCase()}-${Date.now()}`;
    const { authorization_url } = await initializeTransaction({
      email: user.email,
      amountKobo: amount,
      currency: 'NGN',
      reference,
      callbackUrl: `${process.env.PUBLIC_API_URL}/api/payments/callback`,
      metadata: { renewal_id: renewalId, user_id: renewal.user_id, tier: membership.tier }
    });

    // For automatic renewal, we would need a saved payment method
    // For now, we'll mark as failed if no payment method is available
    if (!renewal.payment_method_id) {
      await client.query(
        `UPDATE subscription_renewals SET status = 'failed', failure_reason = 'No payment method saved', processed_at = NOW() WHERE id = $1`,
        [renewalId]
      );

      await sendPaymentFailureEmail(renewal.user_id, 'No payment method saved for automatic renewal');

      await client.query('COMMIT');
      return { success: false, reason: 'No payment method saved' };
    }

    // In a full implementation, we would use Paystack's recurring billing API
    // For now, we'll mark as pending manual action
    await client.query(
      `UPDATE subscription_renewals SET status = 'pending', payment_reference = $1 WHERE id = $1`,
      [reference, renewalId]
    );

    await client.query('COMMIT');
    return { success: true, reference, authorization_url };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Handle manual subscription renewal
 * Called when customer initiates renewal from dashboard
 */
export async function initiateManualRenewal(userId) {
  const client = await pool.connect();
  try {
    // Get membership details
    const { rows: [membership] } = await client.query(
      `SELECT * FROM memberships WHERE user_id = $1`,
      [userId]
    );

    if (!membership) {
      throw new Error('Membership not found');
    }

    // Get plan price
    const { rows: [plan] } = await client.query(
      `SELECT price_kobo FROM membership_plans WHERE tier = $1`,
      [membership.tier]
    );

    const amount = plan ? plan.price_kobo : 0;

    // Initialize Paystack transaction
    const reference = `RENEWAL-${membership.tier.toUpperCase()}-${Date.now()}`;
    const { authorization_url } = await initializeTransaction({
      email: membership.email,
      amountKobo: amount,
      currency: 'NGN',
      reference,
      callbackUrl: `${process.env.PUBLIC_API_URL}/api/payments/callback`,
      metadata: { user_id: userId, tier: membership.tier, is_renewal: true }
    });

    // Create renewal record
    await client.query(
      `INSERT INTO subscription_renewals (user_id, subscription_type, subscription_id, scheduled_at, amount_kobo, currency, payment_reference, status)
       VALUES ($1, 'membership', $2, NOW(), $3, 'NGN', $4, 'pending')`,
      [userId, userId, amount, reference]
    );

    return { success: true, reference, authorization_url };
  } finally {
    client.release();
  }
}

/**
 * Handle renewal payment verification
 * Called after Paystack webhook or manual verification
 */
export async function verifyRenewalPayment(reference) {
  const outcome = await withTransaction(async (client) => {
    // Get payment
    const { rows: [payment] } = await client.query(
      `SELECT * FROM payments WHERE reference = $1 FOR UPDATE`,
      [reference]
    );

    if (!payment) {
      throw new Error('Payment not found');
    }

    if (payment.status !== 'success') {
      return { success: false, reason: 'Payment not successful' };
    }

    // Get renewal record
    const { rows: [renewal] } = await client.query(
      `SELECT * FROM subscription_renewals WHERE payment_reference = $1 FOR UPDATE`,
      [reference]
    );

    if (!renewal) {
      return { success: false, reason: 'Renewal record not found' };
    }

    // Update renewal status
    await client.query(
      `UPDATE subscription_renewals SET status = 'succeeded', payment_status = 'success', processed_at = NOW() WHERE id = $1`,
      [renewal.id]
    );

    // Update membership
    await client.query(
      `UPDATE memberships SET updated_at = NOW() WHERE user_id = $1`,
      [renewal.user_id]
    );

    // Log status change
    await client.query(
      `SELECT log_subscription_status_change($1, 'membership', $2, 'active', 'active', 'Renewal successful', 'system')`,
      [renewal.user_id, renewal.user_id]
    );

    // Schedule next renewal reminders
    await client.query(
      `SELECT schedule_renewal_reminders($1, 'membership', $2, 'renewal_reminder_7d', NOW() + INTERVAL '23 days')`,
      [renewal.user_id, renewal.user_id]
    );
    await client.query(
      `SELECT schedule_renewal_reminders($1, 'membership', $2, 'renewal_reminder_3d', NOW() + INTERVAL '27 days')`,
      [renewal.user_id, renewal.user_id]
    );
    await client.query(
      `SELECT schedule_renewal_reminders($1, 'membership', $2, 'renewal_reminder_24h', NOW() + INTERVAL '29 days')`,
      [renewal.user_id, renewal.user_id]
    );

    return { success: true, renewal };
  });

  return outcome;
}

/**
 * Handle renewal payment failure
 */
export async function handleRenewalFailure(renewalId, reason) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Get renewal details
    const { rows: [renewal] } = await client.query(
      `SELECT * FROM subscription_renewals WHERE id = $1 FOR UPDATE`,
      [renewalId]
    );

    if (!renewal) {
      throw new Error('Renewal not found');
    }

    // Update renewal status
    await client.query(
      `UPDATE subscription_renewals SET status = 'failed', failure_reason = $1, processed_at = NOW() WHERE id = $2`,
      [reason, renewalId]
    );

    // Increment retry count
    const newRetryCount = renewal.retry_count + 1;
    const maxRetries = renewal.max_retries || 3;

    if (newRetryCount < maxRetries) {
      // Schedule retry
      const retryDelay = Math.pow(2, newRetryCount) * 24 * 60 * 60 * 1000; // 1 day, 2 days, 4 days
      const nextRetryAt = new Date(Date.now() + retryDelay);

      await client.query(
        `UPDATE subscription_renewals SET retry_count = $1, next_retry_at = $2, status = 'pending' WHERE id = $3`,
        [newRetryCount, nextRetryAt, renewalId]
      );
    } else {
      // Max retries reached, apply grace period
      const graceUntil = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days grace

      await client.query(
        `UPDATE subscription_renewals SET grace_period_until = $1 WHERE id = $2`,
        [graceUntil, renewalId]
      );

      // Update membership status
      await client.query(
        `UPDATE memberships SET status = 'past_due' WHERE user_id = $1`,
        [renewal.user_id]
      );

      await client.query(
        `SELECT log_subscription_status_change($1, 'membership', $2, 'active', 'past_due', $3, 'system')`,
        [renewal.user_id, renewal.user_id, reason]
      );
    }

    // Send failure notification
    await sendPaymentFailureEmail(renewal.user_id, reason);

    await client.query('COMMIT');
    return { success: true, retryCount: newRetryCount, maxRetries };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Process expired subscriptions
 * Called by the scheduler
 */
export async function processExpiredSubscriptions() {
  const client = await pool.connect();
  try {
    // Find subscriptions past grace period
    const { rows: expired } = await client.query(
      `SELECT m.user_id, m.tier, r.grace_period_until
       FROM memberships m
       LEFT JOIN subscription_renewals r ON r.user_id = m.user_id AND r.status = 'failed'
       WHERE m.status = 'past_due'
       AND (r.grace_period_until IS NULL OR r.grace_period_until < NOW())`
    );

    for (const sub of expired) {
      // Update membership status to expired
      await client.query(
        `UPDATE memberships SET status = 'expired' WHERE user_id = $1`,
        [sub.user_id]
      );

      await client.query(
        `SELECT log_subscription_status_change($1, 'membership', $2, 'past_due', 'expired', 'Grace period expired', 'system')`,
        [sub.user_id, sub.user_id]
      );

      // Send expiration email
      await sendSubscriptionExpirationEmail(sub.user_id);
    }

    return { success: true, processed: expired.length };
  } finally {
    client.release();
  }
}

/**
 * Get subscription status for a user
 */
export async function getSubscriptionStatus(userId) {
  const client = await pool.connect();
  try {
    const { rows: [membership] } = await client.query(
      `SELECT m.*, p.price_kobo, p.name as plan_name
       FROM memberships m
       LEFT JOIN membership_plans p ON m.tier = p.tier
       WHERE m.user_id = $1`,
      [userId]
    );

    if (!membership) {
      return null;
    }

    // Get latest renewal
    const { rows: [renewal] } = await client.query(
      `SELECT * FROM subscription_renewals
       WHERE user_id = $1 AND subscription_type = 'membership'
       ORDER BY created_at DESC LIMIT 1`,
      [userId]
    );

    // Calculate renewal date
    const lastUpdate = membership.updated_at || new Date();
    const renewalDate = new Date(lastUpdate);
    renewalDate.setDate(renewalDate.getDate() + 30);

    const now = new Date();
    const daysUntilRenewal = Math.ceil((renewalDate - now) / (1000 * 60 * 60 * 24));

    return {
      tier: membership.tier,
      status: membership.status,
      planName: membership.plan_name,
      price: membership.price_kobo,
      renewalDate,
      daysUntilRenewal,
      lastRenewal: renewal,
      isAutoRenewal: !!renewal?.payment_method_id
    };
  } finally {
    client.release();
  }
}
