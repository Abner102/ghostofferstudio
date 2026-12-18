// Payment Notification Service
// Handles payment confirmation emails, renewal reminders, and payment failure notifications

import { pool } from '../db/pool.js';
import { sendEmail } from './email.js';
import { create_dashboard_notification } from '../db/notifications-templates.js';

/**
 * Send payment confirmation email after successful payment verification
 */
export async function sendPaymentConfirmationEmail(paymentId) {
  const client = await pool.connect();
  try {
    // Get payment details
    const { rows: [payment] } = await client.query(
      `SELECT p.*, u.email, u.full_name, m.tier as membership_tier
       FROM payments p
       JOIN users u ON p.user_id = u.id
       LEFT JOIN memberships m ON p.user_id = m.user_id
       WHERE p.id = $1`,
      [paymentId]
    );

    if (!payment) {
      throw new Error('Payment not found');
    }

    if (payment.status !== 'success') {
      throw new Error('Payment is not successful');
    }

    // Get template
    const { rows: [template] } = await client.query(
      `SELECT * FROM notification_templates WHERE name = 'payment_success' AND is_active = true`
    );

    if (!template) {
      throw new Error('Payment success template not found');
    }

    // Prepare email content
    const subject = template.subject
      .replace('{{customer_name}}', payment.full_name || 'Customer')
      .replace('{{subscription_plan}}', payment.membership_tier || 'Standard');

    const amount = (payment.amount_kobo / 100).toFixed(2);
    const currency = payment.currency || 'NGN';

    const bodyHtml = template.body_html
      .replace('{{customer_name}}', payment.full_name || 'Customer')
      .replace('{{amount}}', amount)
      .replace('{{currency}}', currency)
      .replace('{{subscription_plan}}', payment.membership_tier || 'Standard')
      .replace('{{reference}}', payment.reference)
      .replace('{{payment_date}}', payment.paid_at ? payment.paid_at.toLocaleDateString() : new Date().toLocaleDateString())
      .replace('{{next_renewal_date}}', 'N/A')
      .replace('{{dashboard_url}}', process.env.FRONTEND_URL + '/dashboard');

    const bodyText = template.body_text
      .replace('{{customer_name}}', payment.full_name || 'Customer')
      .replace('{{amount}}', amount)
      .replace('{{currency}}', currency)
      .replace('{{subscription_plan}}', payment.membership_tier || 'Standard')
      .replace('{{reference}}', payment.reference)
      .replace('{{payment_date}}', payment.paid_at ? payment.paid_at.toLocaleDateString() : new Date().toLocaleDateString())
      .replace('{{next_renewal_date}}', 'N/A')
      .replace('{{dashboard_url}}', process.env.FRONTEND_URL + '/dashboard');

    // Send email
    await sendEmail({
      to: payment.email,
      subject,
      html: bodyHtml,
      text: bodyText
    });

    // Create notification history record
    await client.query(
      `INSERT INTO notification_history (user_id, template_id, type, subject, body_html, body_text, recipient_email, status, sent_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'sent', NOW())`,
      [payment.user_id, template.id, template.type, subject, bodyHtml, bodyText, payment.email]
    );

    // Create dashboard notification
    await client.query(
      `SELECT create_dashboard_notification($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        payment.user_id,
        'payment_success',
        'Payment Successful',
        `Your payment of ${amount} ${currency} was successful. Your subscription is now active.`,
        '/dashboard/subscription',
        'View Subscription',
        'payment',
        paymentId
      ]
    );

    return { success: true };
  } finally {
    client.release();
  }
}

/**
 * Send renewal reminder email
 */
export async function sendRenewalReminderEmail(userId, daysUntilRenewal) {
  const client = await pool.connect();
  try {
    // Get user and subscription details
    const { rows: [user] } = await client.query(
      `SELECT u.*, m.tier, m.updated_at as membership_updated
       FROM users u
       LEFT JOIN memberships m ON u.id = m.user_id
       WHERE u.id = $1`,
      [userId]
    );

    if (!user) {
      throw new Error('User not found');
    }

    // Get template based on days
    const templateName = daysUntilRenewal === 7 ? 'subscription_renewal_7d' :
                        daysUntilRenewal === 3 ? 'subscription_renewal_3d' :
                        daysUntilRenewal === 1 ? 'subscription_renewal_24h' : null;

    if (!templateName) {
      throw new Error('Invalid renewal reminder period');
    }

    const { rows: [template] } = await client.query(
      `SELECT * FROM notification_templates WHERE name = $1 AND is_active = true`,
      [templateName]
    );

    if (!template) {
      throw new Error('Renewal reminder template not found');
    }

    // Calculate renewal date
    const renewalDate = new Date();
    renewalDate.setDate(renewalDate.getDate() + daysUntilRenewal);

    // Get plan price
    const { rows: [plan] } = await client.query(
      `SELECT price_kobo FROM membership_plans WHERE tier = $1`,
      [user.tier]
    );

    const amount = plan ? (plan.price_kobo / 100).toFixed(2) : '0.00';

    // Prepare email content
    const subject = template.subject
      .replace('{{customer_name}}', user.full_name || 'Customer')
      .replace('{{subscription_plan}}', user.tier || 'Standard');

    const bodyHtml = template.body_html
      .replace('{{customer_name}}', user.full_name || 'Customer')
      .replace('{{subscription_plan}}', user.tier || 'Standard')
      .replace('{{amount}}', amount)
      .replace('{{currency}}', 'NGN')
      .replace('{{renewal_date}}', renewalDate.toLocaleDateString())
      .replace('{{renew_url}}', process.env.FRONTEND_URL + '/dashboard/subscription')
      .replace('{{manage_url}}', process.env.FRONTEND_URL + '/dashboard/subscription');

    const bodyText = template.body_text
      .replace('{{customer_name}}', user.full_name || 'Customer')
      .replace('{{subscription_plan}}', user.tier || 'Standard')
      .replace('{{amount}}', amount)
      .replace('{{currency}}', 'NGN')
      .replace('{{renewal_date}}', renewalDate.toLocaleDateString())
      .replace('{{renew_url}}', process.env.FRONTEND_URL + '/dashboard/subscription')
      .replace('{{manage_url}}', process.env.FRONTEND_URL + '/dashboard/subscription');

    // Send email
    await sendEmail({
      to: user.email,
      subject,
      html: bodyHtml,
      text: bodyText
    });

    // Create notification history record
    await client.query(
      `INSERT INTO notification_history (user_id, template_id, type, subject, body_html, body_text, recipient_email, status, sent_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'sent', NOW())`,
      [user.id, template.id, template.type, subject, bodyHtml, bodyText, user.email]
    );

    // Create dashboard notification
    await client.query(
      `SELECT create_dashboard_notification($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        user.id,
        'renewal_due',
        'Subscription Renewal Due',
        `Your ${user.tier || 'Standard'} subscription will renew in ${daysUntilRenewal} day${daysUntilRenewal > 1 ? 's' : ''}.`,
        '/dashboard/subscription',
        'Manage Subscription',
        'subscription',
        user.id
      ]
    );

    return { success: true };
  } finally {
    client.release();
  }
}

/**
 * Send payment failure email
 */
export async function sendPaymentFailureEmail(userId, reason) {
  const client = await pool.connect();
  try {
    // Get user details
    const { rows: [user] } = await client.query(
      `SELECT * FROM users WHERE id = $1`,
      [userId]
    );

    if (!user) {
      throw new Error('User not found');
    }

    // Get template
    const { rows: [template] } = await client.query(
      `SELECT * FROM notification_templates WHERE name = 'payment_failed' AND is_active = true`
    );

    if (!template) {
      throw new Error('Payment failed template not found');
    }

    // Prepare email content
    const subject = template.subject.replace('{{customer_name}}', user.full_name || 'Customer');

    const bodyHtml = template.body_html
      .replace('{{customer_name}}', user.full_name || 'Customer')
      .replace('{{amount}}', 'N/A')
      .replace('{{currency}}', 'NGN')
      .replace('{{reason}}', reason || 'Payment processing failed')
      .replace('{{update_payment_url}}', process.env.FRONTEND_URL + '/dashboard/subscription');

    const bodyText = template.body_text
      .replace('{{customer_name}}', user.full_name || 'Customer')
      .replace('{{amount}}', 'N/A')
      .replace('{{currency}}', 'NGN')
      .replace('{{reason}}', reason || 'Payment processing failed')
      .replace('{{update_payment_url}}', process.env.FRONTEND_URL + '/dashboard/subscription');

    // Send email
    await sendEmail({
      to: user.email,
      subject,
      html: bodyHtml,
      text: bodyText
    });

    // Create notification history record
    await client.query(
      `INSERT INTO notification_history (user_id, template_id, type, subject, body_html, body_text, recipient_email, status, sent_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'sent', NOW())`,
      [user.id, template.id, template.type, subject, bodyHtml, bodyText, user.email]
    );

    // Create dashboard notification
    await client.query(
      `SELECT create_dashboard_notification($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        user.id,
        'payment_failed',
        'Payment Failed',
        `Your subscription payment could not be completed. ${reason || 'Please update your payment method.'}`,
        '/dashboard/subscription',
        'Update Payment Method',
        'payment',
        null
      ]
    );

    return { success: true };
  } finally {
    client.release();
  }
}

/**
 * Send subscription expiration email
 */
export async function sendSubscriptionExpirationEmail(userId) {
  const client = await pool.connect();
  try {
    // Get user and subscription details
    const { rows: [user] } = await client.query(
      `SELECT u.*, m.tier
       FROM users u
       LEFT JOIN memberships m ON u.id = m.user_id
       WHERE u.id = $1`,
      [userId]
    );

    if (!user) {
      throw new Error('User not found');
    }

    // Get template
    const { rows: [template] } = await client.query(
      `SELECT * FROM notification_templates WHERE name = 'subscription_expiration' AND is_active = true`
    );

    if (!template) {
      throw new Error('Subscription expiration template not found');
    }

    // Prepare email content
    const subject = template.subject
      .replace('{{customer_name}}', user.full_name || 'Customer')
      .replace('{{subscription_plan}}', user.tier || 'Standard');

    const bodyHtml = template.body_html
      .replace('{{customer_name}}', user.full_name || 'Customer')
      .replace('{{subscription_plan}}', user.tier || 'Standard')
      .replace('{{expiration_date}}', new Date().toLocaleDateString())
      .replace('{{renew_url}}', process.env.FRONTEND_URL + '/dashboard/subscription');

    const bodyText = template.body_text
      .replace('{{customer_name}}', user.full_name || 'Customer')
      .replace('{{subscription_plan}}', user.tier || 'Standard')
      .replace('{{expiration_date}}', new Date().toLocaleDateString())
      .replace('{{renew_url}}', process.env.FRONTEND_URL + '/dashboard/subscription');

    // Send email
    await sendEmail({
      to: user.email,
      subject,
      html: bodyHtml,
      text: bodyText
    });

    // Create notification history record
    await client.query(
      `INSERT INTO notification_history (user_id, template_id, type, subject, body_html, body_text, recipient_email, status, sent_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'sent', NOW())`,
      [user.id, template.id, template.type, subject, bodyHtml, bodyText, user.email]
    );

    // Create dashboard notification
    await client.query(
      `SELECT create_dashboard_notification($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        user.id,
        'subscription_expired',
        'Subscription Expired',
        `Your ${user.tier || 'Standard'} subscription has expired. Renew now to restore access.`,
        '/dashboard/subscription',
        'Renew Now',
        'subscription',
        user.id
      ]
    );

    return { success: true };
  } finally {
    client.release();
  }
}
