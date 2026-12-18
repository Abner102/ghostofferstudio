// Subscription Renewal Scheduler Service
// Handles scheduling and sending renewal reminders

import { pool } from '../db/pool.js';
import { sendRenewalReminderEmail } from './payment-notifications.js';

/**
 * Check for upcoming renewals and schedule reminders
 * This should be called daily by the scheduler
 */
export async function checkUpcomingRenewals() {
  const client = await pool.connect();
  try {
    // Get all active memberships with their last payment date
    const { rows: memberships } = await client.query(
      `SELECT m.user_id, m.tier, m.updated_at as membership_updated, u.email
       FROM memberships m
       JOIN users u ON m.user_id = u.id
       WHERE m.status = 'active' AND m.tier != 'free'`
    );

    const now = new Date();
    const reminderDays = [7, 3, 1]; // 7 days, 3 days, 24 hours

    for (const membership of memberships) {
      // Calculate renewal date (30 days from last update)
      const lastUpdate = membership.membership_updated || new Date();
      const renewalDate = new Date(lastUpdate);
      renewalDate.setDate(renewalDate.getDate() + 30);

      const daysUntilRenewal = Math.ceil((renewalDate - now) / (1000 * 60 * 60 * 24));

      // Check if we need to send a reminder
      for (const days of reminderDays) {
        if (daysUntilRenewal === days) {
          // Check if reminder was already sent
          const { rows: [existing] } = await client.query(
            `SELECT id FROM renewal_reminders
             WHERE user_id = $1 AND reminder_type = $2 AND status = 'sent'
             AND created_at > NOW() - INTERVAL '30 days'`,
            [membership.user_id, `renewal_reminder_${days}d`]
          );

          if (!existing) {
            // Schedule and send reminder
            const reminderType = days === 7 ? 'renewal_reminder_7d' :
                                  days === 3 ? 'renewal_reminder_3d' :
                                  'renewal_reminder_24h';

            await client.query(
              `SELECT schedule_renewal_reminder($1, 'membership', $2, $3, NOW())`,
              [membership.user_id, membership.user_id, reminderType]
            );

            await sendRenewalReminderEmail(membership.user_id, days);
          }
        }
      }
    }

    return { success: true, processed: memberships.length };
  } finally {
    client.release();
  }
}

/**
 * Process pending renewal reminders
 * This should be called frequently (e.g., every hour)
 */
export async function processPendingReminders() {
  const client = await pool.connect();
  try {
    // Get pending reminders that are due
    const { rows: reminders } = await client.query(
      `SELECT * FROM renewal_reminders
       WHERE status = 'pending' AND scheduled_at <= NOW()
       ORDER BY scheduled_at ASC
       LIMIT 100`
    );

    for (const reminder of reminders) {
      try {
        // Determine days until renewal from reminder type
        const days = reminder.reminder_type === 'renewal_reminder_7d' ? 7 :
                     reminder.reminder_type === 'renewal_reminder_3d' ? 3 : 1;

        await sendRenewalReminderEmail(reminder.user_id, days);

        // Update reminder status
        await client.query(
          `UPDATE renewal_reminders
           SET status = 'sent', sent_at = NOW()
           WHERE id = $1`,
          [reminder.id]
        );
      } catch (err) {
        // Mark as failed
        await client.query(
          `UPDATE renewal_reminders
           SET status = 'failed', error_message = $1
           WHERE id = $1`,
          [err.message, reminder.id]
        );
      }
    }

    return { success: true, processed: reminders.length };
  } finally {
    client.release();
  }
}

/**
 * Schedule renewal reminders for a specific user
 * Called when a membership is activated or renewed
 */
export async function scheduleRenewalReminders(userId) {
  const client = await pool.connect();
  try {
    // Get membership details
    const { rows: [membership] } = await client.query(
      `SELECT m.updated_at FROM memberships m WHERE m.user_id = $1`,
      [userId]
    );

    if (!membership) {
      return { success: false, reason: 'Membership not found' };
    }

    const renewalDate = new Date(membership.updated_at);
    renewalDate.setDate(renewalDate.getDate() + 30);

    const reminderDays = [7, 3, 1];

    for (const days of reminderDays) {
      const scheduledAt = new Date(renewalDate);
      scheduledAt.setDate(scheduledAt.getDate() - days);

      const reminderType = days === 7 ? 'renewal_reminder_7d' :
                            days === 3 ? 'renewal_reminder_3d' :
                            'renewal_reminder_24h';

      await client.query(
        `SELECT schedule_renewal_reminder($1, 'membership', $2, $3, $4)`,
        [userId, userId, reminderType, scheduledAt]
      );
    }

    return { success: true };
  } finally {
    client.release();
  }
}

/**
 * Get renewal status for a user
 */
export async function getRenewalStatus(userId) {
  const client = await pool.connect();
  try {
    const { rows: [membership] } = await client.query(
      `SELECT m.tier, m.updated_at FROM memberships m WHERE m.user_id = $1`,
      [userId]
    );

    if (!membership) {
      return null;
    }

    const lastUpdate = membership.updated_at || new Date();
    const renewalDate = new Date(lastUpdate);
    renewalDate.setDate(renewalDate.getDate() + 30);

    const now = new Date();
    const daysUntilRenewal = Math.ceil((renewalDate - now) / (1000 * 60 * 60 * 24));

    // Get upcoming reminders
    const { rows: reminders } = await client.query(
      `SELECT * FROM renewal_reminders
       WHERE user_id = $1 AND scheduled_at > NOW()
       ORDER BY scheduled_at ASC`,
      [userId]
    );

    return {
      tier: membership.tier,
      renewalDate,
      daysUntilRenewal,
      reminders: reminders.map(r => ({
        type: r.reminder_type,
        scheduledAt: r.scheduled_at,
        status: r.status
      }))
    };
  } finally {
    client.release();
  }
}
