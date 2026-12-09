// Checks the Resend API key and sending domain, then sends one test email.
// "OK" only means Resend accepted it; delivery is confirmed when it arrives in the inbox.
// Usage (from the server folder):  npm run email:test -- you@example.com
import { sendTestEmail, missingEmailSettings } from '../src/services/email.js';
import { config } from '../src/config.js';
import { pool } from '../src/db/pool.js';

const to = process.argv[2];
if (!to || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) {
  console.error('Give a recipient: npm run email:test -- you@example.com');
  process.exit(1);
}
const missing = missingEmailSettings();
console.log(`Provider    : Resend (${config.resend.apiUrl})`);
console.log(`API key     : ${config.resend.apiKey ? 'set' : 'MISSING'}`);
console.log(`Sender      : ${config.email.from || 'MISSING'}`);
console.log(`Webhook     : ${config.resend.webhookSecret ? 'signing secret set' : 'RESEND_WEBHOOK_SECRET not set (delivered/bounced tracking off)'}`);
if (missing.length) {
  console.error(`\nNot configured. Add these to server/.env: ${missing.join(', ')}`);
  process.exit(1);
}
const result = await sendTestEmail(to);
console.log(`\n${result.ok ? 'OK' : 'FAILED'}: ${result.message}`);
if (result.ok) console.log('Now check the inbox (and spam folder) to confirm delivery.');
await pool.end().catch(() => {});
process.exit(result.ok ? 0 : 1);
