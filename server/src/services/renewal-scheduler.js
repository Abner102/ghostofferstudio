import { query } from '../db/pool.js';
import { sendRenewalReminderEmail } from './payment-notifications.js';
// Remind only for actual prepaid terms. A VIP purchase has no implied expiry.
const eligible = `p.starts<=now() AND p.ends>now() AND p.stopped_at IS NULL AND p.cancelled_at IS NULL AND u.is_active
 AND NOT EXISTS (SELECT FROM studio_passes f WHERE f.user_id=p.user_id AND f.kind=p.kind AND f.starts>=p.ends AND f.stopped_at IS NULL)`;
export async function checkUpcomingRenewals() {
  const { rowCount } =
    await query(`INSERT INTO renewal_reminders(user_id,subscription_type,subscription_id,reminder_type,scheduled_at)
 SELECT p.user_id,'workspace_term',p.id,ceil(extract(epoch from (p.ends-now()))/86400)::int::text,now()
 FROM studio_passes p JOIN users u ON u.id=p.user_id WHERE ${eligible} AND ceil(extract(epoch from (p.ends-now()))/86400) IN (1,3,7)
 ON CONFLICT DO NOTHING`);
  return rowCount;
}
export async function processPendingReminders() {
  const { rows } = await query(`WITH due AS (
 SELECT r.id,u.email,p.kind,p.ends FROM renewal_reminders r JOIN studio_passes p ON p.id=r.subscription_id JOIN users u ON u.id=p.user_id
 WHERE r.subscription_type='workspace_term' AND r.scheduled_at<=now() AND r.status IN ('pending','sending') AND ${eligible}
 ORDER BY r.scheduled_at LIMIT 10 FOR UPDATE OF r SKIP LOCKED)
 UPDATE renewal_reminders r SET status='sending',scheduled_at=now()+interval '15 minutes' FROM due d WHERE d.id=r.id RETURNING r.id,r.user_id,d.email,d.ends,d.kind`);
  for (const row of rows) {
    const status = await sendRenewalReminderEmail(row);
    await query("UPDATE renewal_reminders SET status=$2,sent_at=CASE WHEN $2='sent' THEN now() END WHERE id=$1", [
      row.id,
      status,
    ]);
  }
  return rows.length;
}
