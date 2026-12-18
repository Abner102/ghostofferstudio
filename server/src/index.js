import {verifyNativeSetup} from './services/ai-provider.js';
import { config } from './config.js';
import { createApp } from './app.js';
import { migrate } from './db/migrate.js';
import { pool } from './db/pool.js';
import { startScheduler, stopScheduler } from './services/scheduler.js';
import { missingEmailSettings } from './services/email.js';
import { startAgentWorker, stopAgentWorker } from './services/agent-engine.js';

/** Says at startup whether email can be sent, naming missing settings but never their values. */
function reportEmailSetup() {
  if (config.email.transport === 'json') return;
  const missing = missingEmailSettings();
  if (missing.length) {
    console.warn(`[email] Email is OFF. Missing in the environment: ${missing.join(', ')}. The site works, but no emails are sent.`);
  } else if (!/@[^\s>]+\.[^\s>]+/.test(config.email.from)) {
    console.warn('[email] EMAIL_FROM does not look like an email address, e.g. "Ghost Offers Studio <hello@yourdomain.com>".');
  } else {
    console.log(`[email] Sending through Resend as ${config.email.from}`);
  }
  if (!config.resend.webhookSecret) console.log('[email] RESEND_WEBHOOK_SECRET is not set: delivered/bounced tracking is off.');
}

/**
 * Go-live checks. Warns (never prints values) when a production setting looks wrong, so a test key
 * or a localhost URL is spotted in the Render logs before real customers pay.
 */
function reportLiveReadiness() {
  if (!config.isProduction) return;
  const warn = (m) => console.warn(`[go-live] ${m}`);
  const sk = config.paystack.secretKey;
  const pk = config.paystack.publicKey;
  if (!sk) warn('PAYSTACK_SECRET_KEY is not set: payments cannot start.');
  else if (!sk.startsWith('sk_live_')) warn('PAYSTACK_SECRET_KEY is not a live key (sk_live_...): payments run in TEST mode.');
  if (pk && sk && pk.startsWith('pk_live_') !== sk.startsWith('sk_live_')) warn('PAYSTACK_PUBLIC_KEY and PAYSTACK_SECRET_KEY are from different modes (one test, one live).');
  for (const [name, url] of [['FRONTEND_URL', config.frontendUrl], ['PUBLIC_API_URL', config.publicApiUrl]]) {
    if (!url.startsWith('https://') || /localhost|127\.0\.0\.1/.test(url)) warn(`${name} should be your public https address (currently not https or localhost).`);
  }
  if (config.corsOrigins.some((o) => /localhost/.test(o))) warn('CORS_ORIGINS/FRONTEND_URL still allows localhost.');
  if (!config.databaseSsl) warn('DATABASE_SSL is off: the database connection is not encrypted.');
  if (!config.cloudinary.cloudName || !config.cloudinary.apiKey || !config.cloudinary.apiSecret) warn('Cloudinary is not fully configured: image and video uploads will fail.');
  if (sk.startsWith('sk_live_')) console.log(`[go-live] Paystack LIVE mode. Webhook URL: ${config.publicApiUrl}/api/payments/webhook`);
}

async function main() {
  if (process.env.AUTO_MIGRATE !== 'false') await migrate();
  const app = createApp();
  const server = app.listen(config.port, () => {
    console.log(`[api] Ghost Offers Studio API listening on port ${config.port}`);
  });
  verifyNativeSetup().catch(()=>console.warn('[studio] Native tool verification failed.'));
  startScheduler();
  startAgentWorker();
  reportEmailSetup();
  reportLiveReadiness();

  const shutdown = (signal) => {
    console.log(`[api] ${signal} received, shutting down`);
    stopScheduler();
    stopAgentWorker();
    server.close(() => pool.end().finally(() => process.exit(0)));
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err) => {
  console.error('[api] failed to start', err);
  process.exit(1);
});
