import { sendEmail } from './email.js';
import { config } from '../config.js';
// Membership payments already use receipts.js after verified settlement.
export function sendRenewalReminderEmail(r) {
  const link = config.frontendUrl + '/dashboard/ai/plans';
  const text =
    'Your Ghost Offers ' +
    (r.kind === 'workspace' ? 'AI Workspace' : 'MCP') +
    ' term ends on ' +
    new Date(r.ends).toUTCString() +
    '. Review renewal options at ' +
    link;
  return sendEmail({
    userId: r.user_id,
    to: r.email,
    subject: 'Your Ghost Offers term is ending',
    text,
    html: '<p>' + text + '</p>',
    template: 'studio_renewal',
    idempotencyKey: 'renewal-' + r.id,
  });
}
