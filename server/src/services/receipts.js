// Emails about payments: a receipt to the member, and an alert to every Super Admin.
// A receipt is sent even to members who turned off email updates: it confirms their own purchase.
import { config } from '../config.js';
import { query } from '../db/pool.js';
import { renderEmail, sendEmail } from './email.js';
import { formatDateTime } from './notifications.js';

const money = (kobo, currency) => (currency === 'NGN'
  ? `₦${(Number(kobo) / 100).toLocaleString('en-NG')}`
  : `${currency} ${(Number(kobo) / 100).toLocaleString('en-NG')}`);

/** kind: success (paid and upgraded) | review (paid, but the team must check it). Never throws. */
export async function sendPaymentEmails(payment, kind, { alertAdmins = true } = {}) {
  try {
    const { rows: [member] } = await query('SELECT id, full_name, email FROM users WHERE id = $1', [payment.user_id]);
    if (!member) return;
    const first = member.full_name.trim().split(/\s+/)[0] || 'there';
    const plan = `${payment.tier.toUpperCase()} membership`;
    const details = [
      `Item: ${plan}`,
      `Amount paid: ${money(payment.raw?.amount ?? payment.amount_kobo, payment.raw?.currency || payment.currency)}`,
      `Date: ${formatDateTime(payment.paid_at || new Date())}`,
      ...(payment.channel ? [`Paid with: ${payment.channel.replace(/_/g, ' ')}`] : []),
      `Payment reference: ${payment.reference}`,
    ].join('\n');

    const memberMail = kind === 'review'
      ? { subject: 'We received your payment and are checking it', body: `Hello ${first}, we received your payment. Our team is checking it and will activate your membership as soon as that is done. You do not need to pay again.\n\n${details}` }
      : { subject: `Payment receipt: ${plan}`, body: `Thank you, ${first}. Your payment was confirmed and your ${plan} is now active.\n\n${details}\n\nPlease keep this email as your receipt.` };
    const send = (to, userId, { subject, body }, path, ctaLabel, template) => sendEmail({
      to, userId, subject, template,
      text: `${body}\n\n${config.frontendUrl}${path}`,
      html: renderEmail({ heading: subject, body, ctaUrl: `${config.frontendUrl}${path}`, ctaLabel }),
      idempotencyKey: `${template}-${kind}-${payment.id}-${userId}`,
    });

    const jobs = [send(member.email, member.id, memberMail, '/dashboard', 'Open your dashboard', 'payment_receipt')];
    if (alertAdmins) {
      const { rows: admins } = await query(`SELECT id, email FROM users WHERE role = 'super_admin' AND is_active`);
      const subject = kind === 'review' ? `Payment needs your review: ${plan}` : `New payment: ${plan}`;
      const intro = kind === 'review'
        ? `A payment arrived but was not approved automatically.\nReason: ${payment.review_reason}`
        : 'A member has just paid. Their membership was activated automatically.';
      const body = `${intro}\n\nMember: ${member.full_name}\nEmail: ${member.email}\n${details}`;
      for (const a of admins) jobs.push(send(a.email, a.id, { subject, body }, '/admin/payments', 'Open payments', 'payment_alert'));
    }
    await Promise.all(jobs);
  } catch (err) {
    console.error('[payments] payment emails failed', err.message);
  }
}
