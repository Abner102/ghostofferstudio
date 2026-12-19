/**
 * End-to-end API test against a real PostgreSQL engine (PGlite, Postgres 17 in WebAssembly),
 * with local stand-ins for the Paystack and Cloudinary APIs. Run: npm test
 *
 * Nothing here touches your real database, Paystack or Cloudinary accounts.
 */
import http from 'node:http';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

const PG_PORT = 54329;
const PAYSTACK_SECRET = 'sk_test_integration_secret_key_000000';

// ------------------------------------------------------------ Paystack stand-in
const initialized = new Map(); // reference -> amount
const verifyOverrides = new Map(); // reference -> partial data
let nextPlanNumber = 1;
const paystack = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const send = (obj, code = 200) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
    if (req.headers.authorization !== `Bearer ${PAYSTACK_SECRET}`) return send({ status: false, message: 'Invalid key' }, 401);
    if (req.method === 'POST' && req.url === '/transaction/initialize') {
      const b = JSON.parse(body);
      initialized.set(b.reference, b.amount);
      return send({ status: true, data: { authorization_url: `https://checkout.paystack.test/${b.reference}`, access_code: 'ac_1', reference: b.reference } });
    }
    if (req.method === 'POST' && req.url === '/plan') return send({ status: true, data: { plan_code: `PLN_test_${nextPlanNumber++}` } });
    if (req.method === 'POST' && req.url === '/subscription/disable') return send({ status: true, data: { status: 'cancelled' } });
    const m = req.url.match(/^\/transaction\/verify\/(.+)$/);
    if (m) {
      const reference = decodeURIComponent(m[1]);
      if (!initialized.has(reference)) return send({ status: false, message: 'Transaction reference not found' }, 400);
      const data = {
        id: Math.floor(Math.random() * 1e9), status: 'success', reference, amount: initialized.get(reference),
        currency: 'NGN', channel: 'card', gateway_response: 'Successful', paid_at: new Date().toISOString(),
        ...verifyOverrides.get(reference),
      };
      return send({ status: true, data });
    }
    send({ status: false, message: 'not found' }, 404);
  });
});

// ------------------------------------------------------------ Cloudinary stand-in (destroy calls)
const destroyed = [];
const cloudStub = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    destroyed.push(req.url);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ result: 'ok' }));
  });
});

// ------------------------------------------------------------ OneSignal stand-in (push notifications)
// Records every request. A user "has a device" when their external ID is in subscribedIds.
const ONESIGNAL_APP = '00000000-0000-4000-8000-0000000000aa';
const ONESIGNAL_KEY = 'os_v2_app_integration_rest_key_000000';
const pushes = []; // POST /notifications bodies that were accepted
const pushAttempts = []; // every POST /notifications body, accepted or not
const tagUpdates = []; // { xid, tags }
const subscribedIds = new Set();
const sentByKey = new Map(); // idempotency_key -> notification id
let oneSignalDown = false;
const oneSignal = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const send = (obj, code = 200) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
    if (req.headers.authorization !== `Key ${ONESIGNAL_KEY}`) return send({ errors: ['Access denied'] }, 403);
    if (req.method === 'POST' && req.url === '/notifications?c=push') {
      const b = JSON.parse(body);
      pushAttempts.push(b);
      if (oneSignalDown) return send({ errors: ['Internal error'] }, 500);
      if (b.app_id !== ONESIGNAL_APP) return send({ errors: ['app_id not found'] }, 400);
      if (sentByKey.has(b.idempotency_key)) return send({ id: sentByKey.get(b.idempotency_key) }); // same push, not sent again
      const reaches = b.filters ? true : (b.include_aliases?.external_id || []).some((x) => subscribedIds.has(x));
      if (!reaches) return send({ id: '', errors: { invalid_aliases: { external_id: b.include_aliases?.external_id } } });
      const id = crypto.randomUUID();
      sentByKey.set(b.idempotency_key, id);
      pushes.push({ ...b, id });
      return send({ id });
    }
    const stat = req.url.match(/^\/notifications\/([^?]+)\?app_id=(.+)$/);
    if (req.method === 'GET' && stat) return send({ id: stat[1], successful: 2, failed: 0, errored: 0, converted: 1, remaining: 0 });
    const user = req.url.match(/^\/apps\/([^/]+)\/users\/by\/external_id\/(.+)$/);
    if (req.method === 'PATCH' && user) {
      if (!subscribedIds.has(decodeURIComponent(user[2]))) return send({ errors: ['User not found'] }, 404);
      tagUpdates.push({ xid: decodeURIComponent(user[2]), tags: JSON.parse(body).properties.tags });
      return send({ properties: {} });
    }
    send({ errors: ['not found'] }, 404);
  });
});

const listen = (server) => new Promise((r) => server.listen(0, '127.0.0.1', () => r(server.address().port)));

// ------------------------------------------------------------ Boot
const db = await PGlite.create();
const pgServer = new PGLiteSocketServer({ db, port: PG_PORT, host: '127.0.0.1', maxConnections: 4 });
await pgServer.start();
const paystackPort = await listen(paystack);
const cloudPort = await listen(cloudStub);
const oneSignalPort = await listen(oneSignal);

Object.assign(process.env, {
  NODE_ENV: 'test',
  DATABASE_URL: `postgres://postgres:postgres@127.0.0.1:${PG_PORT}/postgres`,
  DATABASE_SSL: 'false',
  DATABASE_POOL_MAX: '1',
  JWT_SECRET: 'integration-test-secret-that-is-long-enough-123',
  MCP_TOKEN_SECRET: 'integration-mcp-token-secret-that-is-long-enough-123',
  MCP_ISSUER_URL: 'http://localhost:4000',
  MCP_ACCESS_TOKEN_SECONDS: '900',
  MCP_REFRESH_TOKEN_DAYS: '30',
  FRONTEND_URL: 'http://localhost:5173',
  PAYSTACK_SECRET_KEY: PAYSTACK_SECRET,
  PAYSTACK_PUBLIC_KEY: 'pk_test_integration',
  PAYSTACK_BASE_URL: `http://127.0.0.1:${paystackPort}`,
  CLOUDINARY_CLOUD_NAME: 'demo-cloud',
  CLOUDINARY_API_KEY: '1234567890',
  CLOUDINARY_API_SECRET: 'cloud-secret-for-tests',
  CLOUDINARY_UPLOAD_PREFIX: `http://127.0.0.1:${cloudPort}`,
  EMAIL_TRANSPORT: 'json',
  SITE_CACHE_SECONDS: '0',
  ONESIGNAL_APP_ID: ONESIGNAL_APP,
  ONESIGNAL_REST_API_KEY: ONESIGNAL_KEY,
  ONESIGNAL_API_URL: `http://127.0.0.1:${oneSignalPort}`,
  // Limits are switched on only by the tests that check them.
  CAMPAIGN_DAILY_LIMIT: '0',
  CAMPAIGN_MONTHLY_LIMIT: '0',
  RESEND_REQUESTS_PER_SECOND: '1000',
  SCHEDULER_ENABLED: 'false',
  AUTH_RATE_LIMIT: '1000',
  API_RATE_LIMIT: '10000',
  AI_CREDENTIAL_ENCRYPTION_KEY: 'integration-ai-credential-encryption-key-123',
});

const { migrate } = await import('../src/db/migrate.js');
const { pool } = await import('../src/db/pool.js');
const { createApp } = await import('../src/app.js');
const { runSchedulerTick } = await import('../src/services/scheduler.js');
const bcrypt = (await import('bcryptjs')).default;
const { v2: cloudinary } = await import('cloudinary');

await migrate({ log: () => {} });
await migrate({ log: () => {} }); // must be safe to run twice

const apiServer = createApp().listen(0);
await new Promise((r) => apiServer.once('listening', r));
const BASE = `http://127.0.0.1:${apiServer.address().port}`;

// ------------------------------------------------------------ Helpers
async function api(method, path, { token, body, headers = {}, raw, redirect } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    ...(redirect ? { redirect } : {}),
    headers: {
      ...(body !== undefined && !raw ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, body: json, headers: res.headers };
}

let passed = 0;
const failures = [];
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failures.push(name);
    console.log(`  ✗ ${name}\n      ${err.message.split('\n').join('\n      ')}`);
  }
}
const expectStatus = (r, code) => assert.equal(r.status, code, `expected HTTP ${code}, got ${r.status}: ${JSON.stringify(r.body)}`);

async function register(name, email) {
  const r = await api('POST', '/api/auth/register', {
    body: { fullName: name, email, whatsapp: '+2348012345678', password: 'Password123', confirmPassword: 'Password123' },
  });
  expectStatus(r, 201);
  return r.body.token;
}

async function pay(token, tier, override) {
  const init = await api('POST', '/api/payments/initialize', { token, body: { tier } });
  expectStatus(init, 201);
  if (override) verifyOverrides.set(init.body.reference, override);
  const verify = await api('GET', `/api/payments/verify/${init.body.reference}`, { token });
  return { init, verify };
}

const tierOf = async (token) => (await api('GET', '/api/auth/me', { token })).body.user.tier;
const hours = (h) => new Date(Date.now() + h * 3600_000).toISOString();

// Super Admin, created the same way as `npm run create-admin`.
const adminHash = await bcrypt.hash('AdminPassword123', 12);
const { rows: adminRows } = await pool.query(
  `INSERT INTO users (full_name, email, whatsapp, password_hash, role, onboarding_step)
   VALUES ('Super Admin', 'admin@example.com', '-', $1, 'super_admin', 'complete') RETURNING id`,
  [adminHash],
);
await pool.query(`INSERT INTO memberships (user_id, tier, source) VALUES ($1, 'free', 'admin')`, [adminRows[0].id]);
const admin = (await api('POST', '/api/auth/login', { body: { email: 'admin@example.com', password: 'AdminPassword123' } })).body.token;

let vipUser; let freeUser; let reviewUser; let vvipLate;
let programId; let freeSession; let vipSession; let vvipSession;

console.log('\nGhost Offers Studio: integration tests\n');

// ============================================================ Registration and login
console.log('Registration and login');
await test('public site payload loads from the database', async () => {
  const r = await api('GET', '/api/public/site');
  expectStatus(r, 200);
  assert.equal(r.body.branding.siteName, 'Ghost Offers Studio');
  assert.equal(r.body.branding.poweredBy, 'Powered by EasySalesExport');
  assert.equal(r.body.features.vvip_purchase, false, 'VVIP must be inactive by default');
  assert.equal(r.body.plans.find((p) => p.tier === 'vvip'), undefined, 'VVIP is hidden until activated');
  assert.equal(r.body.plans.find((p) => p.tier === 'vip').price_naira, 10000);
});
await test('registration validates fields', async () => {
  const r = await api('POST', '/api/auth/register', {
    body: { fullName: 'A', email: 'bad', whatsapp: 'x', password: 'short', confirmPassword: 'other' },
  });
  expectStatus(r, 400);
});
await test('registration rejects mismatched passwords', async () => {
  const r = await api('POST', '/api/auth/register', {
    body: { fullName: 'Ada Obi', email: 'ada@example.com', whatsapp: '+2348011111111', password: 'Password123', confirmPassword: 'Password124' },
  });
  expectStatus(r, 400);
  assert.match(r.body.error, /match/i);
});
await test('registration stores user with Free membership and onboarding step intro', async () => {
  vipUser = await register('Ada Obi', 'ada@example.com');
  const me = await api('GET', '/api/auth/me', { token: vipUser });
  assert.equal(me.body.user.tier, 'free');
  assert.equal(me.body.user.onboardingStep, 'intro');
  const { rows } = await pool.query(`SELECT password_hash FROM users WHERE email = 'ada@example.com'`);
  assert.ok(rows[0].password_hash.startsWith('$2'), 'password must be hashed');
});
await test('duplicate email is refused (case-insensitive)', async () => {
  const r = await api('POST', '/api/auth/register', {
    body: { fullName: 'Ada Again', email: 'ADA@example.com', whatsapp: '+2348011111111', password: 'Password123', confirmPassword: 'Password123' },
  });
  expectStatus(r, 409);
});
await test('login rejects a wrong password and accepts the right one', async () => {
  expectStatus(await api('POST', '/api/auth/login', { body: { email: 'ada@example.com', password: 'Wrong123' } }), 401);
  const ok = await api('POST', '/api/auth/login', { body: { email: 'ada@example.com', password: 'Password123' } });
  expectStatus(ok, 200);
  assert.ok(ok.body.token);
});
await test('registration confirmation notification and email are recorded', async () => {
  const n = await api('GET', '/api/member/notifications', { token: vipUser });
  assert.ok(n.body.notifications.some((x) => x.title.includes('Welcome to Ghost Offers Studio, Ada')));
  const { rows } = await pool.query(`SELECT status FROM email_logs WHERE to_email = 'ada@example.com'`);
  assert.ok(rows.some((r) => r.status === 'sent'));
});
freeUser = await register('Bola Free', 'bola@example.com');
reviewUser = await register('Chidi Review', 'chidi@example.com');
vvipLate = await register('Dayo Late', 'dayo@example.com');

// ============================================================ Onboarding and Highfield
console.log('Onboarding, videos and Highfield link');
await test('admin configures intro videos and the Highfield link; member sees them', async () => {
  const slots = await api('GET', '/api/admin/videos/slots', { token: admin });
  expectStatus(slots, 200);
  assert.equal(slots.body.items.length, 5);
  const intro1 = slots.body.items.find((v) => v.slot === 'intro_1');
  expectStatus(await api('PATCH', `/api/admin/videos/${intro1.id}`, {
    token: admin, body: { title: 'Meet the team', video_url: 'https://www.youtube.com/watch?v=abc123', thumbnail_url: 'https://img.example.com/t.jpg' },
  }), 200);
  expectStatus(await api('PUT', '/api/admin/cms/sections/highfield/draft', {
    token: admin, body: { value: { url: 'https://highfield.example.com/register', label: 'Register on Highfield', description: 'Do this first.' } },
  }), 200);
  const ob = await api('GET', '/api/onboarding', { token: vipUser });
  expectStatus(ob, 200);
  assert.equal(ob.body.step, 'intro');
  assert.equal(ob.body.highfield.url, 'https://highfield.example.com/register');
  assert.equal(ob.body.videos.intro_1.title, 'Meet the team');
  assert.equal(ob.body.videos.intro_1.video_url, 'https://www.youtube.com/watch?v=abc123');
});
await test('slot videos cannot be deleted', async () => {
  const slots = await api('GET', '/api/admin/videos/slots', { token: admin });
  expectStatus(await api('DELETE', `/api/admin/videos/${slots.body.items[0].id}`, { token: admin }), 400);
});
await test('optional link under a video; a video file picked as thumbnail becomes a still image', async () => {
  const slots = await api('GET', '/api/admin/videos/slots', { token: admin });
  const intro1 = slots.body.items.find((v) => v.slot === 'intro_1');
  const base = { title: 'Meet the team', video_url: 'https://www.youtube.com/watch?v=abc123' };
  expectStatus(await api('PATCH', `/api/admin/videos/${intro1.id}`, { token: admin, body: { ...base, link_url: 'javascript:alert(1)' } }), 400);
  expectStatus(await api('PATCH', `/api/admin/videos/${intro1.id}`, {
    token: admin,
    body: { ...base, link_url: 'https://example.com/join', link_label: 'Join the group', thumbnail_url: 'https://res.cloudinary.com/demo-cloud/video/upload/v1/intro.mp4' },
  }), 200);
  const after = (await api('GET', '/api/admin/videos/slots', { token: admin })).body.items.find((v) => v.slot === 'intro_1');
  assert.equal(after.thumbnail_url, 'https://res.cloudinary.com/demo-cloud/video/upload/v1/intro.jpg');
  const ob = await api('GET', '/api/onboarding', { token: vipUser });
  assert.equal(ob.body.videos.intro_1.link_url, 'https://example.com/join');
  assert.equal(ob.body.videos.intro_1.link_label, 'Join the group');
  // The link is optional: clearing it works.
  expectStatus(await api('PATCH', `/api/admin/videos/${intro1.id}`, { token: admin, body: { ...base, link_url: '', thumbnail_url: 'https://img.example.com/t.jpg' } }), 200);
  const ob2 = await api('GET', '/api/onboarding', { token: vipUser });
  assert.equal(ob2.body.videos.intro_1.link_url, null);
});
await test('extra text under a video: several links, unsafe code removed, hidden from members who cannot watch', async () => {
  const slots = await api('GET', '/api/admin/videos/slots', { token: admin });
  const intro1 = slots.body.items.find((v) => v.slot === 'intro_1');
  const base = { title: 'Meet the team', video_url: 'https://www.youtube.com/watch?v=abc123' };
  const save = async (extra_html) => {
    expectStatus(await api('PATCH', `/api/admin/videos/${intro1.id}`, { token: admin, body: { ...base, extra_html } }), 200);
    return (await api('GET', '/api/onboarding', { token: vipUser })).body.videos.intro_1.extra_html;
  };
  const html = await save('<p>Join <a href="https://example.com/a">here</a> or https://example.com/b?x=1&amp;y=2.</p><script>alert(1)</script><a href="javascript:alert(1)">bad</a>');
  assert.match(html, /<a href="https:\/\/example\.com\/a"[^>]*>here<\/a>/);
  assert.match(html, /<a href="https:\/\/example\.com\/b\?x=1&amp;y=2"[^>]*>[^<]+<\/a>\./);
  assert.doesNotMatch(html, /script|alert/);
  assert.equal(await save(html), html, 'saving again changes nothing');
  assert.equal(await save('<p><br></p>'), null, 'an empty box shows nothing');
  const made = await api('POST', '/api/admin/videos', { token: admin, body: { ...base, title: 'VIP extra', min_tier: 'vip', extra_html: '<p>Secret link</p>' } });
  expectStatus(made, 201);
  const seen = async (token) => (await api('GET', '/api/member/library', { token })).body.videos.find((v) => v.title === 'VIP extra');
  assert.equal((await seen(freeUser)).extra_html, null);
  expectStatus(await api('DELETE', `/api/admin/videos/${made.body.item.id}`, { token: admin }), 200);
});
await test('onboarding advances intro -> membership', async () => {
  const r = await api('POST', '/api/onboarding/advance', { token: vipUser, body: { action: 'intro_done' } });
  assert.equal(r.body.step, 'membership');
});
await test('free member skip -> program_intro -> complete; VIP welcome refused', async () => {
  await api('POST', '/api/onboarding/advance', { token: freeUser, body: { action: 'intro_done' } });
  const s = await api('POST', '/api/onboarding/advance', { token: freeUser, body: { action: 'skip_membership' } });
  assert.equal(s.body.step, 'program_intro');
  const c = await api('POST', '/api/onboarding/advance', { token: freeUser, body: { action: 'program_intro_done' } });
  assert.equal(c.body.step, 'complete');
  expectStatus(await api('GET', '/api/onboarding/vip-welcome', { token: freeUser }), 403);
  const { rows } = await pool.query(`SELECT m.source, m.tier FROM memberships m JOIN users u ON u.id = m.user_id WHERE u.email = 'bola@example.com'`);
  assert.deepEqual(rows[0], { source: 'skip', tier: 'free' });
});
await test('new member can skip optional onboarding and enter the app', async () => {
  const token = await register('Onboarding Skip', 'onboarding-skip@example.com');
  const result = await api('POST', '/api/onboarding/advance', { token, body: { action: 'skip_optional' } });
  assert.equal(result.body.step, 'complete');
  const { rows } = await pool.query(
    `SELECT m.source,m.tier FROM memberships m JOIN users u ON u.id=m.user_id WHERE u.email='onboarding-skip@example.com'`,
  );
  assert.deepEqual(rows[0], { source: 'registration', tier: 'free' }, 'skipping onboarding preserves the membership created at registration');
});

// ============================================================ Payments
console.log('Paystack payments');
let vipReference;
await test('VVIP purchase is refused while VVIP is inactive', async () => {
  const r = await api('POST', '/api/payments/initialize', { token: vipUser, body: { tier: 'vvip' } });
  expectStatus(r, 403);
  assert.match(r.body.error, /not available/i);
});
await test('VIP payment: initialize, verify on the server, upgrade membership', async () => {
  const { init, verify } = await pay(vipUser, 'vip');
  vipReference = init.body.reference;
  assert.match(vipReference, /^GOP-VIP-/);
  assert.equal(initialized.get(vipReference), 1_000_000, 'amount must come from the database (₦10,000 = 1,000,000 kobo)');
  expectStatus(verify, 200);
  assert.equal(verify.body.status, 'success');
  assert.equal(await tierOf(vipUser), 'vip');
  const me = await api('GET', '/api/auth/me', { token: vipUser });
  assert.equal(me.body.user.onboardingStep, 'program_intro');
});
await test('verifying the same reference twice does not process it twice', async () => {
  const again = await api('GET', `/api/payments/verify/${vipReference}`, { token: vipUser });
  expectStatus(again, 200);
  const { rows } = await pool.query(`SELECT count(*)::int AS n FROM audit_logs WHERE action = 'membership.upgraded_by_payment'`);
  assert.equal(rows[0].n, 1);
});
await test('another member cannot read someone else\'s payment', async () => {
  expectStatus(await api('GET', `/api/payments/verify/${vipReference}`, { token: freeUser }), 404);
});
await test('webhook rejects a bad signature', async () => {
  const raw = JSON.stringify({ event: 'charge.success', data: { reference: vipReference } });
  const r = await api('POST', '/api/payments/webhook', { raw, headers: { 'x-paystack-signature': 'deadbeef', 'Content-Type': 'application/json' } });
  expectStatus(r, 401);
});
await test('webhook with a valid signature is accepted and stays idempotent', async () => {
  const raw = JSON.stringify({ event: 'charge.success', data: { reference: vipReference } });
  const sig = crypto.createHmac('sha512', PAYSTACK_SECRET).update(raw).digest('hex');
  const r = await api('POST', '/api/payments/webhook', { raw, headers: { 'x-paystack-signature': sig, 'Content-Type': 'application/json' } });
  expectStatus(r, 200);
  const { rows } = await pool.query(`SELECT count(*)::int AS n FROM audit_logs WHERE action = 'membership.upgraded_by_payment'`);
  assert.equal(rows[0].n, 1);
});
await test('webhook alone (member never returned) upgrades the membership', async () => {
  const token = await register('Efe Webhook', 'efe@example.com');
  const init = await api('POST', '/api/payments/initialize', { token, body: { tier: 'vip' } });
  const raw = JSON.stringify({ event: 'charge.success', data: { reference: init.body.reference, amount: 1 } });
  const sig = crypto.createHmac('sha512', PAYSTACK_SECRET).update(raw).digest('hex');
  expectStatus(await api('POST', '/api/payments/webhook', { raw, headers: { 'x-paystack-signature': sig, 'Content-Type': 'application/json' } }), 200);
  assert.equal(await tierOf(token), 'vip');
});
await test('amount mismatch is held for review and does not upgrade', async () => {
  const { verify } = await pay(reviewUser, 'vip', { amount: 100 });
  assert.equal(verify.body.status, 'review');
  assert.equal(await tierOf(reviewUser), 'free');
});
await test('failed payment does not upgrade', async () => {
  const token = await register('Funmi Failed', 'funmi@example.com');
  const { verify } = await pay(token, 'vip', { status: 'failed' });
  assert.equal(verify.body.status, 'failed');
  assert.equal(await tierOf(token), 'free');
});
await test('member sees own payment history', async () => {
  const r = await api('GET', '/api/payments/history', { token: vipUser });
  assert.equal(r.body.payments.length, 1);
  assert.equal(r.body.payments[0].status, 'success');
});

// ============================================================ VIP welcome
console.log('VIP welcome experience');
await test('paid member goes program_intro -> vip_welcome and can open it', async () => {
  const r = await api('POST', '/api/onboarding/advance', { token: vipUser, body: { action: 'program_intro_done' } });
  assert.equal(r.body.step, 'vip_welcome');
  const w = await api('GET', '/api/onboarding/vip-welcome', { token: vipUser });
  expectStatus(w, 200);
  assert.ok(w.body.videos.vip_welcome);
  assert.ok(!w.body.videos.vvip_welcome, 'VIP must not receive the VVIP welcome video');
  assert.ok(w.body.onboarding.vipWelcomeHtml);
  const done = await api('POST', '/api/onboarding/advance', { token: vipUser, body: { action: 'vip_welcome_done' } });
  assert.equal(done.body.step, 'complete');
});

// ============================================================ Program, sessions and access
console.log('Four-day program, sessions and access control');
await test('admin creates and features a four-day program', async () => {
  const p = await api('POST', '/api/admin/programs', {
    token: admin,
    body: { title: 'AI Business Bootcamp', status: 'published', start_at: hours(48), end_at: hours(48 + 96), what_you_learn: ['Automation'], days: 4 },
  });
  expectStatus(p, 201);
  programId = p.body.item.id;
  expectStatus(await api('POST', `/api/admin/programs/${programId}/feature`, { token: admin }), 200);
  const full = await api('GET', `/api/admin/programs/${programId}`, { token: admin });
  assert.equal(full.body.days.length, 4);
  const [d1, d2] = full.body.days;
  expectStatus(await api('PATCH', `/api/admin/days/${d1.id}`, { token: admin, body: { title: 'Day 1: Foundations', day_date: '2027-01-10' } }), 200);
  const mk = async (body) => (await api('POST', '/api/admin/sessions', { token: admin, body })).body.item.id;
  freeSession = await mk({ program_day_id: d1.id, title: 'Public kickoff', start_at: hours(48), end_at: hours(50), meeting_link: 'https://meet.example.com/public', min_tier: 'free' });
  vipSession = await mk({ program_day_id: d1.id, title: 'VIP clinic', start_at: hours(51), end_at: hours(52), meeting_link: 'https://meet.example.com/vip-secret', min_tier: 'vip' });
  vvipSession = await mk({ program_day_id: d2.id, title: 'VVIP mastermind', start_at: hours(72), end_at: hours(73), meeting_link: 'https://meet.example.com/vvip-secret', min_tier: 'vvip' });
});
await test('program description rich text is sanitized', async () => {
  await api('PATCH', `/api/admin/programs/${programId}`, { token: admin, body: { description: '<p>Learn <em>AI</em></p><script>alert(1)</script><img src=x onerror=alert(1)>' } });
  const site = await api('GET', '/api/public/site');
  assert.equal(site.body.program.description, '<p>Learn <em>AI</em></p>');
});
await test('session end before start is rejected', async () => {
  const full = await api('GET', `/api/admin/programs/${programId}`, { token: admin });
  const r = await api('POST', '/api/admin/sessions', { token: admin, body: { program_day_id: full.body.days[0].id, title: 'Bad times', start_at: hours(5), end_at: hours(4) } });
  expectStatus(r, 400);
});
await test('javascript: links are rejected', async () => {
  const r = await api('PATCH', `/api/admin/sessions/${freeSession}`, { token: admin, body: { meeting_link: 'javascript:alert(1)' } });
  expectStatus(r, 400);
});
await test('Free dashboard: countdown, public link visible, VIP and VVIP links withheld', async () => {
  const d = await api('GET', '/api/member/dashboard', { token: freeUser });
  expectStatus(d, 200);
  assert.equal(d.body.tier, 'free');
  assert.equal(d.body.program.phase, 'upcoming');
  const sessions = d.body.schedule.flatMap((x) => x.sessions);
  assert.equal(sessions.find((s) => s.id === freeSession).meeting_link, 'https://meet.example.com/public');
  const vip = sessions.find((s) => s.id === vipSession);
  assert.equal(vip.locked, true);
  assert.equal(vip.meeting_link, null);
  assert.ok(!JSON.stringify(d.body).includes('vip-secret'), 'VIP link must not appear anywhere in the Free payload');
  assert.ok(!JSON.stringify(d.body).includes('vvip-secret'));
  assert.ok(d.body.plans.find((p) => p.tier === 'vip').purchasable);
});
await test('Free member asking for a VIP session directly gets 403', async () => {
  expectStatus(await api('GET', `/api/member/sessions/${vipSession}`, { token: freeUser }), 403);
  expectStatus(await api('GET', `/api/member/sessions/${freeSession}`, { token: freeUser }), 200);
});
await test('VIP dashboard: VIP link visible, VVIP link withheld', async () => {
  const d = await api('GET', '/api/member/dashboard', { token: vipUser });
  const sessions = d.body.schedule.flatMap((x) => x.sessions);
  assert.equal(sessions.find((s) => s.id === vipSession).meeting_link, 'https://meet.example.com/vip-secret');
  assert.equal(sessions.find((s) => s.id === vvipSession).meeting_link, null);
  assert.ok(d.body.welcomeVideos.vip_welcome, 'VIP dashboard includes the VIP welcome video');
  expectStatus(await api('GET', `/api/member/sessions/${vvipSession}`, { token: vipUser }), 403);
});
await test('unauthenticated requests are refused', async () => {
  expectStatus(await api('GET', '/api/member/dashboard'), 401);
  expectStatus(await api('GET', '/api/member/dashboard', { token: 'not-a-token' }), 401);
});

// ============================================================ Community links
console.log('WhatsApp community links');
await test('admin saves the three community links', async () => {
  const r = await api('PUT', '/api/admin/cms/sections/community/draft', {
    token: admin,
    body: { value: {
      public: { url: 'https://whatsapp.com/channel/public-link', active: true },
      vip: { url: 'https://chat.whatsapp.com/vip-community-link', active: true },
      vvip: { url: 'https://chat.whatsapp.com/vvip-community-link', active: true },
    } },
  });
  expectStatus(r, 200);
});
await test('community link must use https and cannot be active without a URL', async () => {
  expectStatus(await api('PUT', '/api/admin/cms/sections/community/draft', {
    token: admin, body: { value: { public: { url: '', active: true }, vip: {}, vvip: {} } },
  }), 400);
});
await test('Free member gets only the public link; VIP is a locked preview', async () => {
  const r = await api('GET', '/api/member/community', { token: freeUser });
  const c = Object.fromEntries(r.body.community.map((x) => [x.key, x]));
  assert.equal(c.public.url, 'https://whatsapp.com/channel/public-link');
  assert.equal(c.vip.url, null);
  assert.equal(c.vip.locked, true);
  assert.ok(c.vip.description.length > 10, 'locked preview explains VIP benefits');
  assert.equal(c.vvip, undefined, 'VVIP community is hidden until activated');
  assert.ok(!JSON.stringify(r.body).includes('vip-community-link'));
});
await test('VIP member gets public and VIP links, not VVIP', async () => {
  const r = await api('GET', '/api/member/community', { token: vipUser });
  const c = Object.fromEntries(r.body.community.map((x) => [x.key, x]));
  assert.ok(c.public.url && c.vip.url);
  assert.ok(!c.vvip || c.vvip.url === null);
  assert.ok(!JSON.stringify(r.body).includes('vvip-community-link'));
});
await test('deactivating a link hides it from members immediately', async () => {
  await api('PUT', '/api/admin/cms/sections/community/draft', {
    token: admin,
    body: { value: {
      public: { url: 'https://whatsapp.com/channel/public-link', active: false },
      vip: { url: 'https://chat.whatsapp.com/vip-community-link', active: true },
      vvip: { url: 'https://chat.whatsapp.com/vvip-community-link', active: true },
    } },
  });
  const r = await api('GET', '/api/member/community', { token: freeUser });
  assert.equal(r.body.community.find((x) => x.key === 'public').url, null);
  await api('PUT', '/api/admin/cms/sections/community/draft', {
    token: admin,
    body: { value: {
      public: { url: 'https://whatsapp.com/channel/public-link', active: true },
      vip: { url: 'https://chat.whatsapp.com/vip-community-link', active: true },
      vvip: { url: 'https://chat.whatsapp.com/vvip-community-link', active: true },
    } },
  });
});

// ============================================================ VVIP activation
console.log('VVIP activation');
await test('only Super Admin can activate VVIP', async () => {
  expectStatus(await api('POST', '/api/admin/vvip/activate', { token: vipUser }), 403);
});
let pendingVvipRef;
await test('activating VVIP shows it as an upgrade and allows purchase at ₦325,000', async () => {
  expectStatus(await api('POST', '/api/admin/vvip/activate', { token: admin }), 200);
  const site = await api('GET', '/api/public/site');
  assert.equal(site.body.features.vvip_purchase, true);
  const dash = await api('GET', '/api/member/dashboard', { token: vipUser });
  const vvip = dash.body.plans.find((p) => p.tier === 'vvip');
  assert.equal(vvip.purchasable, true);
  assert.equal(vvip.price_naira, 325000);
  const { init, verify } = await pay(vipUser, 'vvip');
  assert.equal(initialized.get(init.body.reference), 32_500_000);
  assert.equal(verify.body.status, 'success');
  assert.equal(await tierOf(vipUser), 'vvip');
});
await test('VVIP member sees the VVIP community link and VVIP session link', async () => {
  const r = await api('GET', '/api/member/community', { token: vipUser });
  assert.equal(r.body.community.find((x) => x.key === 'vvip').url, 'https://chat.whatsapp.com/vvip-community-link');
  const d = await api('GET', '/api/member/dashboard', { token: vipUser });
  assert.equal(d.body.schedule.flatMap((x) => x.sessions).find((s) => s.id === vvipSession).meeting_link, 'https://meet.example.com/vvip-secret');
  assert.ok(d.body.welcomeVideos.vvip_welcome);
});
await test('a VVIP checkout started before deactivation is held for review, not granted', async () => {
  const init = await api('POST', '/api/payments/initialize', { token: vvipLate, body: { tier: 'vvip' } });
  expectStatus(init, 201);
  pendingVvipRef = init.body.reference;
  expectStatus(await api('POST', '/api/admin/vvip/deactivate', { token: admin }), 200);
  const v = await api('GET', `/api/payments/verify/${pendingVvipRef}`, { token: vvipLate });
  assert.equal(v.body.status, 'review');
  assert.equal(await tierOf(vvipLate), 'free');
});
await test('after deactivation: no new VVIP purchases, existing VVIP access intact', async () => {
  expectStatus(await api('POST', '/api/payments/initialize', { token: freeUser, body: { tier: 'vvip' } }), 403);
  assert.equal(await tierOf(vipUser), 'vvip');
  const r = await api('GET', '/api/member/community', { token: vipUser });
  assert.ok(r.body.community.find((x) => x.key === 'vvip').url);
  const dash = await api('GET', '/api/member/dashboard', { token: freeUser });
  assert.equal(dash.body.plans.find((p) => p.tier === 'vvip'), undefined, 'VVIP hidden again after deactivation');
  const vvipDash = await api('GET', '/api/member/dashboard', { token: vipUser });
  assert.ok(vvipDash.body.plans.find((p) => p.tier === 'vvip')?.owned, 'existing VVIP member still sees their plan');
  const adminPlans = await api('GET', '/api/admin/plans', { token: admin });
  assert.equal(Number(adminPlans.body.items.find((p) => p.tier === 'vvip').price_kobo), 325000 * 100);
});
await test('admin can approve a payment held for review', async () => {
  const list = await api('GET', '/api/admin/payments?status=review', { token: admin });
  const p = list.body.items.find((x) => x.reference === pendingVvipRef);
  expectStatus(await api('POST', `/api/admin/payments/${p.id}/approve`, { token: admin }), 200);
  assert.equal(await tierOf(vvipLate), 'vvip');
});
await test('on Render a missing or localhost site address becomes the live domain; a real address is kept', async () => {
  const { execFileSync } = await import('node:child_process');
  const read = (env) => JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e',
    "const { config: c } = await import('./src/config.js'); process.stdout.write('@@' + JSON.stringify([c.frontendUrl, c.publicApiUrl, c.corsOrigins]))"],
  { cwd: new URL('..', import.meta.url), env: { ...process.env, CORS_ORIGINS: '', ...env } }).toString().split('@@')[1]);
  const live = 'https://ghostofferstudio.com';
  assert.deepEqual(read({ RENDER: 'true', FRONTEND_URL: 'http://localhost:5173', PUBLIC_API_URL: '' }), [live, live, [live]]);
  assert.equal(read({ RENDER: 'true', FRONTEND_URL: 'https://other.example.com/' })[0], 'https://other.example.com');
  assert.equal(read({ RENDER: '', FRONTEND_URL: 'http://localhost:5173' })[0], 'http://localhost:5173');
});
await test('payment emails: one receipt per payment with amount and reference, and an alert to the admin', async () => {
  const { rows } = await pool.query(
    `SELECT p.id, p.reference, u.email, u.id AS user_id FROM payments p JOIN users u ON u.id = p.user_id WHERE p.status = 'success' AND p.verified_via <> 'admin'`,
  );
  assert.ok(rows.length > 0);
  const { rows: logs } = await pool.query(`SELECT to_email, subject, template FROM email_logs WHERE template IN ('payment', 'payment_receipt', 'payment_alert')`);
  assert.equal(logs.filter((l) => l.template === 'payment').length, 0, 'no second, older-style payment email');
  const p = rows[0];
  assert.equal(logs.filter((l) => l.template === 'payment_receipt' && l.to_email === p.email && /^Payment receipt/.test(l.subject)).length,
    rows.filter((r) => r.user_id === p.user_id).length);
  assert.equal(logs.filter((l) => l.template === 'payment_alert' && l.to_email === 'admin@example.com' && /^New payment/.test(l.subject)).length, rows.length);
  assert.ok(logs.some((l) => l.template === 'payment_alert' && /needs your review/.test(l.subject)));
  const { jsonOutbox } = await import('../src/services/email.js');
  const mail = jsonOutbox.find((m) => /^Payment receipt/.test(m.subject) && m.text.includes(rows.find((r) => r.email === m.to[0])?.reference));
  assert.match(mail.text, /₦(10,000|325,000)/);
});
await test('live rooms: each group gets only its own links, only while the room is open', async () => {
  const put = (key, body) => api('PUT', `/api/admin/live-rooms/${key}`, { token: admin, body: { title: `${key} room`, ...body } });
  const rooms = async (token) => Object.fromEntries((await api('GET', '/api/member/live', { token })).body.rooms.map((r) => [r.key, r]));
  expectStatus(await api('GET', '/api/admin/live-rooms', { token: freeUser }), 403);
  expectStatus(await put('vip', { youtube_url: 'https://www.youtube.com/@mychannel/live' }), 400);
  expectStatus(await put('vip', { room_url: 'javascript:alert(1)' }), 400);
  expectStatus(await api('POST', '/api/admin/live-rooms/everyone/open', { token: admin, body: {} }), 400);
  const ids = { everyone: 'everyone_01', free: 'free_room_1', vip: 'vip_room_01', vvip: 'vvip_room_1' };
  const urls = { everyone: 'https://youtu.be/everyone_01?si=x', free: 'https://www.youtube.com/live/free_room_1?feature=share', vip: 'https://m.youtube.com/watch?v=vip_room_01', vvip: 'https://studio.youtube.com/video/vvip_room_1/livestreaming' };
  for (const k of Object.keys(ids)) expectStatus(await put(k, { youtube_url: urls[k], room_url: `https://meet.example.com/${k}-room`, start_at: hours(2) }), 200);
  const before = await rooms(vipUser); // scheduled, not open yet
  assert.equal(before.everyone.is_live, false);
  assert.equal(before.everyone.youtube_id, null);
  assert.equal(before.everyone.room_url, null);
  for (const k of Object.keys(ids)) expectStatus(await api('POST', `/api/admin/live-rooms/${k}/open`, { token: admin, body: { notify: k === 'vip' } }), 200);
  expectStatus(await api('POST', '/api/admin/live-rooms/vip/open', { token: admin, body: { notify: true } }), 200);
  const free = await rooms(freeUser);
  assert.equal(free.everyone.youtube_id, ids.everyone);
  assert.equal(free.free.youtube_id, ids.free);
  assert.equal(free.vip.locked, true);
  assert.equal(free.vvip, undefined, 'VVIP is hidden while it is not on sale');
  assert.ok(!JSON.stringify(free).includes('vip-room') && !JSON.stringify(free).includes(ids.vip));
  const vvip = await rooms(vipUser); // this member was upgraded to VVIP above
  assert.equal(vvip.vip.youtube_id, ids.vip);
  assert.equal(vvip.vvip.room_url, 'https://meet.example.com/vvip-room');
  assert.equal(vvip.free, undefined);
  await pool.query(`UPDATE memberships SET tier = 'vip' WHERE user_id = (SELECT id FROM users WHERE email = (SELECT email FROM users WHERE id = (SELECT user_id FROM memberships WHERE tier = 'vvip' AND source = 'payment' LIMIT 1)))`);
  assert.equal((await rooms(vipUser)).vvip, undefined);
  assert.equal((await rooms(vipUser)).vip.youtube_id, ids.vip);
  await pool.query(`UPDATE memberships SET tier = 'vvip' WHERE tier = 'vip' AND user_id = (SELECT user_id FROM payments WHERE tier = 'vvip' AND status = 'success' AND verified_via <> 'admin' LIMIT 1)`);
  assert.equal(await tierOf(vipUser), 'vvip');
  await new Promise((r) => setTimeout(r, 500));
  const { rows: sent } = await pool.query(`SELECT audience FROM notifications WHERE title = 'We are live: vip room'`);
  assert.deepEqual(sent, [{ audience: 'vip_and_above' }], 'told once, VIP and VVIP only');
  for (const k of Object.keys(ids)) expectStatus(await api('POST', `/api/admin/live-rooms/${k}/close`, { token: admin }), 200);
  assert.deepEqual(await rooms(vipUser), {});
});
await test('admin VVIP page lists VVIP members', async () => {
  const r = await api('GET', '/api/admin/vvip', { token: admin });
  assert.equal(r.body.active, false);
  assert.equal(r.body.priceNaira, 325000);
  assert.ok(r.body.members.length >= 2);
});
await test('VVIP price cannot be changed; VIP price can', async () => {
  expectStatus(await api('PATCH', '/api/admin/plans/vvip', { token: admin, body: { price_naira: 250000 } }), 400);
  expectStatus(await api('PATCH', '/api/admin/plans/vip', { token: admin, body: { price_naira: 12000, benefits: ['Private sessions', 'Recordings'] } }), 200);
  const site = await api('GET', '/api/public/site');
  assert.equal(site.body.plans.find((p) => p.tier === 'vip').price_naira, 12000);
  await api('PATCH', '/api/admin/plans/vip', { token: admin, body: { price_naira: 10000 } });
});

// ============================================================ Recordings, videos, resources
console.log('Recordings, library and resources');
let vipRecording;
await test('publishing a VIP recording notifies VIP+ members only', async () => {
  const r = await api('POST', '/api/admin/recordings', {
    token: admin,
    body: { title: 'Day 1 VIP clinic recording', video_url: 'https://res.cloudinary.com/demo/video/upload/rec1.mp4', min_tier: 'vip', is_published: true, program_id: programId },
  });
  expectStatus(r, 201);
  vipRecording = r.body.item.id;
  const vipN = await api('GET', '/api/member/notifications', { token: vipUser });
  assert.ok(vipN.body.notifications.some((n) => n.title.includes('Day 1 VIP clinic recording')));
  const freeN = await api('GET', '/api/member/notifications', { token: freeUser });
  assert.ok(!freeN.body.notifications.some((n) => n.title.includes('Day 1 VIP clinic recording')));
});
await test('library: Free sees the recording locked without URL; VIP gets the URL', async () => {
  await api('POST', '/api/admin/videos', { token: admin, body: { title: 'Public intro to AI', video_url: 'https://youtu.be/xyz', min_tier: 'free', category: 'training' } });
  const free = await api('GET', '/api/member/library', { token: freeUser });
  const rec = free.body.recordings.find((r) => r.id === vipRecording);
  assert.equal(rec.locked, true);
  assert.equal(rec.video_url, null);
  assert.equal(free.body.videos.find((v) => v.title === 'Public intro to AI').video_url, 'https://youtu.be/xyz');
  assert.ok(!JSON.stringify(free.body).includes('rec1.mp4'));
  const vip = await api('GET', '/api/member/library', { token: vipUser });
  assert.ok(vip.body.recordings.find((r) => r.id === vipRecording).video_url.endsWith('rec1.mp4'));
});
await test('learning progress is tracked, and refused for locked content', async () => {
  expectStatus(await api('POST', '/api/member/progress', { token: freeUser, body: { contentType: 'recording', contentId: vipRecording, progressPct: 50 } }), 403);
  const r = await api('POST', '/api/member/progress', { token: vipUser, body: { contentType: 'recording', contentId: vipRecording, progressPct: 95 } });
  expectStatus(r, 200);
  assert.ok(r.body.progress.completed_at);
});
await test('resources: file URL only for eligible members', async () => {
  await api('POST', '/api/admin/resources', { token: admin, body: { title: 'VIP workbook', file_url: 'https://res.cloudinary.com/demo/raw/upload/workbook.pdf', file_type: 'pdf', min_tier: 'vip' } });
  const free = await api('GET', '/api/member/resources', { token: freeUser });
  assert.equal(free.body.resources[0].file_url, null);
  const vip = await api('GET', '/api/member/resources', { token: vipUser });
  assert.ok(vip.body.resources[0].file_url);
});

// ============================================================ Assignments and questions
console.log('Assignments and questions');
await test('assignments: VIP submits, Free is refused, admin reviews with feedback', async () => {
  const a = await api('POST', '/api/admin/assignments', { token: admin, body: { title: 'Build an AI caption workflow', instructions: 'Create 5 captions.', min_tier: 'vip' } });
  const id = a.body.item.id;
  expectStatus(await api('POST', `/api/member/assignments/${id}/submit`, { token: freeUser, body: { content: 'My answer' } }), 403);
  const freeList = await api('GET', '/api/member/assignments', { token: freeUser });
  assert.equal(freeList.body.assignments[0].instructions, undefined, 'locked assignment hides instructions');
  expectStatus(await api('POST', `/api/member/assignments/${id}/submit`, { token: vipUser, body: { content: 'Here are my captions' } }), 201);
  const subs = await api('GET', '/api/admin/submissions', { token: admin });
  expectStatus(await api('PATCH', `/api/admin/submissions/${subs.body.items[0].id}`, { token: admin, body: { feedback: 'Great work' } }), 200);
  const mine = await api('GET', '/api/member/assignments', { token: vipUser });
  assert.equal(mine.body.assignments[0].feedback, 'Great work');
});
await test('questions: VIP can ask and get an answer; Free cannot ask', async () => {
  expectStatus(await api('POST', '/api/member/questions', { token: freeUser, body: { question: 'How do I start?' } }), 403);
  expectStatus(await api('POST', '/api/member/questions', { token: vipUser, body: { question: 'Which AI tool is best for captions?' } }), 201);
  const q = await api('GET', '/api/admin/questions', { token: admin });
  expectStatus(await api('PATCH', `/api/admin/questions/${q.body.items[0].id}`, { token: admin, body: { answer: 'Start with ChatGPT.' } }), 200);
  const mine = await api('GET', '/api/member/questions', { token: vipUser });
  assert.equal(mine.body.questions[0].answer, 'Start with ChatGPT.');
});

// ============================================================ Notifications, scheduler and email
console.log('Countdown, notifications and email');
await test('scheduler sends the 3-day program reminder once', async () => {
  const first = await runSchedulerTick();
  assert.ok(first.reminders >= 1);
  const second = await runSchedulerTick();
  assert.equal(second.reminders, 0, 'reminders must not repeat');
  const n = await api('GET', '/api/member/notifications', { token: freeUser });
  assert.ok(n.body.notifications.some((x) => x.title === 'AI Business Bootcamp starts in 3 days'));
});
await test('scheduler sends the 1-hour session reminder, to the right tier', async () => {
  const full = await api('GET', `/api/admin/programs/${programId}`, { token: admin });
  await api('POST', '/api/admin/sessions', { token: admin, body: { program_day_id: full.body.days[2].id, title: 'VIP warm-up', start_at: hours(0.5), meeting_link: 'https://meet.example.com/w', min_tier: 'vip' } });
  await runSchedulerTick();
  const vip = await api('GET', '/api/member/notifications', { token: vipUser });
  assert.ok(vip.body.notifications.some((x) => x.title === 'VIP warm-up starts in 1 hour'));
  const free = await api('GET', '/api/member/notifications', { token: freeUser });
  assert.ok(!free.body.notifications.some((x) => x.title === 'VIP warm-up starts in 1 hour'));
});
await test('admin schedules, sends and cancels announcements', async () => {
  const now = await api('POST', '/api/admin/notifications', { token: admin, body: { title: 'Welcome everyone', body: 'Hi {{name}}, see you soon.', audience: 'all' } });
  expectStatus(now, 201);
  assert.equal(now.body.item.status, 'sent');
  const later = await api('POST', '/api/admin/notifications', { token: admin, body: { title: 'Later news', body: 'Coming soon', scheduled_for: hours(10) } });
  assert.equal(later.body.item.status, 'scheduled');
  expectStatus(await api('POST', `/api/admin/notifications/${later.body.item.id}/cancel`, { token: admin }), 200);
  const n = await api('GET', '/api/member/notifications', { token: freeUser });
  const w = n.body.notifications.find((x) => x.title === 'Welcome everyone');
  assert.equal(w.body, 'Hi Bola, see you soon.', 'names are personalised');
  expectStatus(await api('POST', `/api/member/notifications/${w.id}/read`, { token: freeUser }), 200);
});
await test('email delivery log records every email', async () => {
  const r = await api('GET', '/api/admin/email-logs', { token: admin });
  assert.ok(r.body.total > 10);
  assert.ok(r.body.items.every((e) => ['sent', 'failed', 'skipped'].includes(e.status)));
  const t = await api('POST', '/api/admin/email/test', { token: admin });
  assert.equal(t.body.status, 'sent');
});
await test('members who turn off email updates get website notifications only', async () => {
  await api('PATCH', '/api/auth/profile', { token: freeUser, body: { emailOptIn: false } });
  const before = (await pool.query(`SELECT count(*)::int AS n FROM email_logs WHERE to_email = 'bola@example.com'`)).rows[0].n;
  await api('POST', '/api/admin/notifications', { token: admin, body: { title: 'Quiet update', body: 'Website only for Bola' } });
  const after = (await pool.query(`SELECT count(*)::int AS n FROM email_logs WHERE to_email = 'bola@example.com'`)).rows[0].n;
  assert.equal(after, before);
  const n = await api('GET', '/api/member/notifications', { token: freeUser });
  assert.ok(n.body.notifications.some((x) => x.title === 'Quiet update'));
});
await test('countdown flips to live when the program starts', async () => {
  await api('PATCH', `/api/admin/programs/${programId}`, { token: admin, body: { start_at: hours(-1), end_at: hours(24) } });
  assert.equal((await api('GET', '/api/member/countdown', { token: freeUser })).body.program.phase, 'live');
  await api('PATCH', `/api/admin/programs/${programId}`, { token: admin, body: { start_at: hours(-50), end_at: hours(-2) } });
  assert.equal((await api('GET', '/api/member/countdown', { token: freeUser })).body.program.phase, 'completed');
  await api('PATCH', `/api/admin/programs/${programId}`, { token: admin, body: { start_at: hours(48), end_at: hours(144) } });
});

// ============================================================ CMS
console.log('Content management system');
let landingDraft;
await test('saving a draft does not change the public website', async () => {
  const sections = await api('GET', '/api/admin/cms/sections', { token: admin });
  landingDraft = { ...sections.body.items.find((s) => s.key === 'landing').published };
  landingDraft.heroTitle = 'Draft headline for preview';
  landingDraft.missionHtml = '<p>Safe <strong>bold</strong></p><script>alert(1)</script><a href="javascript:alert(1)">x</a><img src=x onerror=alert(1)>';
  expectStatus(await api('PUT', '/api/admin/cms/sections/landing/draft', { token: admin, body: { value: landingDraft } }), 200);
  const site = await api('GET', '/api/public/site');
  assert.notEqual(site.body.landing.heroTitle, 'Draft headline for preview');
});
await test('preview shows the draft, and rich text is sanitized', async () => {
  const p = await api('GET', '/api/admin/cms/preview', { token: admin });
  assert.equal(p.body.landing.heroTitle, 'Draft headline for preview');
  assert.equal(p.body.preview, true);
  const html = p.body.landing.missionHtml;
  assert.ok(html.includes('<strong>bold</strong>'));
  assert.ok(!/script|javascript:|onerror|<img/i.test(html), `unsafe HTML survived: ${html}`);
  expectStatus(await api('GET', '/api/admin/cms/preview', { token: freeUser }), 403);
});
await test('publish makes the draft live and records a version', async () => {
  expectStatus(await api('POST', '/api/admin/cms/sections/landing/publish', { token: admin, body: {} }), 200);
  const site = await api('GET', '/api/public/site');
  assert.equal(site.body.landing.heroTitle, 'Draft headline for preview');
  const v = await api('GET', '/api/admin/cms/sections/landing/versions', { token: admin });
  assert.ok(v.body.items.length >= 1);
});
await test('restore loads an earlier version into the draft', async () => {
  landingDraft.heroTitle = 'Second headline';
  await api('POST', '/api/admin/cms/sections/landing/publish', { token: admin, body: { value: landingDraft } });
  const v = await api('GET', '/api/admin/cms/sections/landing/versions', { token: admin });
  const older = v.body.items[1];
  const r = await api('POST', `/api/admin/cms/sections/landing/restore/${older.id}`, { token: admin });
  expectStatus(r, 200);
  assert.equal(r.body.value.heroTitle, 'Draft headline for preview');
  await api('POST', '/api/admin/cms/sections/landing/publish', { token: admin, body: {} });
  assert.equal((await api('GET', '/api/public/site')).body.landing.heroTitle, 'Draft headline for preview');
});
await test('optional sections can be unpublished and republished; required ones cannot', async () => {
  expectStatus(await api('POST', '/api/admin/cms/sections/faq/unpublish', { token: admin }), 200);
  assert.equal((await api('GET', '/api/public/site')).body.faq, null);
  expectStatus(await api('POST', '/api/admin/cms/sections/faq/publish', { token: admin, body: {} }), 200);
  assert.ok((await api('GET', '/api/public/site')).body.faq.items.length > 0);
  expectStatus(await api('POST', '/api/admin/cms/sections/landing/unpublish', { token: admin }), 400);
});
await test('unsafe links in CMS content are rejected', async () => {
  const r = await api('PUT', '/api/admin/cms/sections/banners/draft', {
    token: admin, body: { value: { items: [{ imageUrl: 'javascript:alert(1)', title: 'x' }] } },
  });
  expectStatus(r, 400);
});
await test('members cannot use CMS endpoints', async () => {
  expectStatus(await api('PUT', '/api/admin/cms/sections/landing/draft', { token: vipUser, body: { value: {} } }), 403);
  expectStatus(await api('GET', '/api/admin/stats', { token: vipUser }), 403);
  expectStatus(await api('GET', '/api/admin/stats'), 401);
});

// ============================================================ Media library
console.log('Media library');
await test('verified Cloudinary upload is recorded with a generated thumbnail', async () => {
  const sig = await api('POST', '/api/admin/media/signature', { token: admin, body: { kind: 'video' } });
  expectStatus(sig, 200);
  assert.equal(sig.body.folder, 'ghost-offers-partner/videos');
  const publicId = 'ghost-offers-partner/videos/day1-training';
  const version = 1712345678;
  cloudinary.config({ api_secret: 'cloud-secret-for-tests' });
  const signature = cloudinary.utils.api_sign_request({ public_id: publicId, version }, 'cloud-secret-for-tests', null, 1);
  const r = await api('POST', '/api/admin/media', {
    token: admin,
    body: { public_id: publicId, version, signature, resource_type: 'video', format: 'mp4', bytes: 50 * 1024 * 1024,
      secure_url: `https://res.cloudinary.com/demo-cloud/video/upload/v${version}/${publicId}.mp4`, duration: 120.5, original_filename: 'day1' },
  });
  expectStatus(r, 201);
  assert.equal(r.body.item.kind, 'video');
  assert.match(r.body.item.thumbnail_url, /so_auto.*\.jpg/);
});
await test('forged upload records are rejected', async () => {
  const r = await api('POST', '/api/admin/media', {
    token: admin,
    body: { public_id: 'ghost-offers-partner/videos/fake', version: 1, signature: 'a'.repeat(40), resource_type: 'video', format: 'mp4', bytes: 10,
      secure_url: 'https://res.cloudinary.com/demo-cloud/video/upload/v1/fake.mp4' },
  });
  expectStatus(r, 400);
});
await test('disallowed file types are rejected and removed from storage', async () => {
  const publicId = 'ghost-offers-partner/documents/tool';
  const signature = cloudinary.utils.api_sign_request({ public_id: publicId, version: 5 }, 'cloud-secret-for-tests', null, 1);
  const r = await api('POST', '/api/admin/media', {
    token: admin,
    body: { public_id: publicId, version: 5, signature, resource_type: 'raw', format: 'exe', bytes: 10,
      secure_url: 'https://res.cloudinary.com/demo-cloud/raw/upload/v5/tool.exe' },
  });
  expectStatus(r, 400);
});
await test('media can be listed and deleted', async () => {
  const list = await api('GET', '/api/admin/media?kind=video', { token: admin });
  assert.equal(list.body.items.length, 1);
  expectStatus(await api('DELETE', `/api/admin/media/${list.body.items[0].id}`, { token: admin }), 200);
  assert.equal((await api('GET', '/api/admin/media', { token: admin })).body.items.length, 0);
});

// ============================================================ Admin management
console.log('Super Admin management');
await test('dashboard analytics reflect real data', async () => {
  const s = await api('GET', '/api/admin/stats', { token: admin });
  expectStatus(s, 200);
  assert.ok(s.body.members.total >= 6);
  assert.ok(s.body.tiers.vvip >= 2);
  assert.ok(s.body.revenue.total >= 310000);
});
await test('admin suspends a membership; the member falls back to Free access', async () => {
  const users = await api('GET', '/api/admin/users?search=bola', { token: admin });
  const id = users.body.items[0].id;
  expectStatus(await api('PATCH', `/api/admin/users/${id}/membership`, { token: admin, body: { tier: 'vip', status: 'suspended' } }), 200);
  const d = await api('GET', '/api/member/dashboard', { token: freeUser });
  assert.equal(d.body.tier, 'free');
  expectStatus(await api('PATCH', `/api/admin/users/${id}/membership`, { token: admin, body: { tier: 'free', status: 'active', notify: false } }), 200);
});
await test('permission matrix changes take effect immediately', async () => {
  expectStatus(await api('PUT', '/api/admin/permissions', { token: admin, body: { tier: 'free', permission_key: 'ask_questions', allowed: true } }), 200);
  expectStatus(await api('POST', '/api/member/questions', { token: freeUser, body: { question: 'Now can I ask a question?' } }), 201);
  await api('PUT', '/api/admin/permissions', { token: admin, body: { tier: 'free', permission_key: 'ask_questions', allowed: false } });
});
await test('closing registration blocks new sign-ups', async () => {
  await api('PATCH', '/api/admin/features/registration', { token: admin, body: { enabled: false } });
  const r = await api('POST', '/api/auth/register', { body: { fullName: 'Late Comer', email: 'late@example.com', whatsapp: '+2348000000000', password: 'Password123', confirmPassword: 'Password123' } });
  expectStatus(r, 403);
  await api('PATCH', '/api/admin/features/registration', { token: admin, body: { enabled: true } });
});
await test('password change signs out old sessions', async () => {
  const old = freeUser;
  const r = await api('POST', '/api/auth/change-password', { token: old, body: { currentPassword: 'Password123', newPassword: 'NewPassword456', confirmPassword: 'NewPassword456' } });
  expectStatus(r, 200);
  expectStatus(await api('GET', '/api/auth/me', { token: old }), 401);
  expectStatus(await api('GET', '/api/auth/me', { token: r.body.token }), 200);
});
await test('audit log records admin actions', async () => {
  const r = await api('GET', '/api/admin/audit-logs?search=vvip', { token: admin });
  const actions = r.body.items.map((i) => i.action);
  assert.ok(actions.includes('vvip.activated') && actions.includes('vvip.deactivated'));
});
await test('members CSV export protects against spreadsheet formulas', async () => {
  await pool.query(`UPDATE users SET full_name = '=HYPERLINK("x")' WHERE email = 'efe@example.com'`);
  const res = await fetch(`${BASE}/api/admin/users/export.csv`, { headers: { Authorization: `Bearer ${admin}` } });
  const csv = await res.text();
  assert.ok(csv.includes(`"'=HYPERLINK(""x"")"`));
});
await test('integrations status never exposes secret keys', async () => {
  const r = await api('GET', '/api/admin/integrations', { token: admin });
  assert.equal(r.body.paystack.configured, true);
  assert.ok(!JSON.stringify(r.body).includes(PAYSTACK_SECRET));
  assert.ok(!JSON.stringify(r.body).includes('cloud-secret-for-tests'));
});

// ============================================================ Email campaigns
console.log('Email campaigns (Resend)');
{
  // Resend stand-in: a local HTTP server that records every email it accepts (see fake-resend.js).
  const { createFakeResend, signWebhook } = await import('./fake-resend.js');
  const RESEND_KEY = 're_test_key_123456';
  const HOOK_SECRET = `whsec_${Buffer.from('resend-webhook-secret-for-tests').toString('base64')}`;
  const resend = createFakeResend({ apiKey: RESEND_KEY, domain: 'ghostoffers.test' });
  const resendPort = await listen(resend.server);
  const sentMail = resend.sent;
  resend.flaky.add('flaky@example.org');
  const campaignMails = (id) => sentMail.filter((m) => m.tags.some((t) => t.name === 'campaign' && t.value === id));

  const { config: appConfig } = await import('../src/config.js');
  const { buildAudience, processCampaigns, waitForQueue, resetProviderPause, quotaStatus } = await import('../src/services/campaigns.js');
  const { processAnnouncements } = await import('../src/services/announcements.js');
  const tick = async () => { await waitForQueue(); return processCampaigns(); };
  const idOf = async (email) => (await pool.query('SELECT id FROM users WHERE email = $1', [email])).rows[0].id;
  const setTier = (id, t, status = 'active') => api('PATCH', `/api/admin/users/${id}/membership`, { token: admin, body: { tier: t, status, notify: false } });
  const emailsOf = (r) => r.recipients.map((x) => x.email);
  const eligibleSql = async (t) => (await pool.query(
    `SELECT count(*)::int AS n FROM users u LEFT JOIN memberships m ON m.user_id = u.id
       LEFT JOIN email_suppressions s ON s.email = lower(u.email)
      WHERE u.is_active AND u.email_opt_in AND s.email IS NULL
        AND ($1::text = 'everyone' OR (u.role = 'member' AND (CASE WHEN m.status = 'suspended' THEN 'free' ELSE COALESCE(m.tier, 'free') END) = $1))`,
    [t],
  )).rows[0].n;
  const content = (extra = {}) => ({ name: 'Campaign', subject: 'Hello {{name}}', heading: 'News for {{name}}', bodyHtml: '<p>Hi {{name}}, welcome.</p><script>alert(1)</script>', ...extra });
  const create = async (extra) => {
    const r = await api('POST', '/api/admin/campaigns', { token: admin, body: content(extra) });
    expectStatus(r, 201);
    return r.body.campaign.id;
  };
  const detail = async (id) => (await api('GET', `/api/admin/campaigns/${id}`, { token: admin })).body.campaign;
  const estimate = async (body) => (await api('POST', '/api/admin/campaigns/estimate', { token: admin, body })).body;
  const sendNow = (id, expectedRecipients) => api('POST', `/api/admin/campaigns/${id}/send`, { token: admin, body: { confirm: true, expectedRecipients } });
  const hook = (evt, { secret = HOOK_SECRET, id, timestamp } = {}) => {
    const s = signWebhook(secret, evt, { id, timestamp });
    return api('POST', '/api/webhooks/resend', { raw: s.raw, headers: s.headers });
  };
  const evt = (type, mail, data = {}) => ({ type, created_at: new Date().toISOString(), data: { email_id: mail.id, to: mail.to, ...data } });

  // People for the targeting tests.
  const camFree = await register('Cam Free', 'cam.free@example.com');
  await register('Cam Optout', 'cam.optout@example.com');
  const camVip = await register('Cam Vip', 'cam.vip@example.com');
  const camSusp = await register('Cam Suspended', 'cam.susp@example.com');
  const camVvip = await register('Cam Vvip', 'cam.vvip@example.com');
  await register('Cam Inactive', 'cam.inactive@example.com');
  const ids = {};
  for (const k of ['free', 'optout', 'vip', 'susp', 'vvip', 'inactive']) ids[k] = await idOf(`cam.${k}@example.com`);
  await pool.query('UPDATE users SET email_opt_in = false WHERE id = $1', [ids.optout]);
  await pool.query('UPDATE users SET is_active = false WHERE id = $1', [ids.inactive]);
  expectStatus(await setTier(ids.vip, 'vip'), 200);
  expectStatus(await setTier(ids.susp, 'vip', 'suspended'), 200);
  expectStatus(await setTier(ids.vvip, 'vvip'), 200);

  await test('only Super Admin can use the campaign manager', async () => {
    expectStatus(await api('GET', '/api/admin/campaigns/overview', { token: camFree }), 403);
    expectStatus(await api('POST', '/api/admin/campaigns', { token: camFree, body: content() }), 403);
    expectStatus(await api('GET', '/api/admin/campaigns/members', { token: camVip }), 403);
    expectStatus(await api('POST', '/api/admin/campaigns/parse-list', { token: camVip, body: { text: 'a@b.co' } }), 403);
    expectStatus(await api('GET', '/api/admin/email-logs', { token: camVvip }), 403);
    expectStatus(await api('GET', '/api/admin/campaigns/overview'), 401);
  });

  await test('Free audience: active Free members only, opted-out and deactivated left out', async () => {
    const r = await buildAudience({ audiences: ['free'] });
    const e = emailsOf(r);
    assert.ok(e.includes('cam.free@example.com'));
    assert.ok(e.includes('cam.susp@example.com'), 'a suspended VIP counts as Free, like access control');
    assert.ok(!e.includes('cam.optout@example.com') && !e.includes('cam.inactive@example.com'));
    assert.ok(!e.includes('cam.vip@example.com') && !e.includes('admin@example.com'));
    assert.ok(r.stats.excluded.opted_out >= 1 && r.stats.excluded.inactive >= 1);
    assert.equal(r.stats.selected, await eligibleSql('free'));
  });

  await test('VIP audience: active VIP only, suspended VIP excluded', async () => {
    const r = await buildAudience({ audiences: ['vip'] });
    const e = emailsOf(r);
    assert.ok(e.includes('cam.vip@example.com'));
    assert.ok(!e.includes('cam.susp@example.com') && !e.includes('cam.vvip@example.com') && !e.includes('cam.free@example.com'));
    assert.equal(r.stats.selected, await eligibleSql('vip'));
  });

  await test('VVIP audience: activated VVIP memberships only', async () => {
    const r = await buildAudience({ audiences: ['vvip'] });
    const e = emailsOf(r);
    assert.ok(e.includes('cam.vvip@example.com'));
    assert.ok(!e.includes('cam.vip@example.com'));
    const { rows } = await pool.query(
      `SELECT lower(u.email) AS email FROM users u JOIN memberships m ON m.user_id = u.id
        WHERE m.tier = 'vvip' AND m.status = 'active' AND u.role = 'member'`,
    );
    for (const x of e) assert.ok(rows.some((row) => row.email === x), `${x} is not an active VVIP`);
    assert.equal(r.stats.selected, await eligibleSql('vvip'));
  });

  await test('Everyone: all eligible registered users, admins included', async () => {
    const r = await buildAudience({ audiences: ['everyone'] });
    assert.ok(emailsOf(r).includes('admin@example.com'));
    assert.equal(r.stats.selected, await eligibleSql('everyone'));
    assert.equal(new Set(emailsOf(r)).size, r.recipients.length);
  });

  await test('Active members and members who have not completed registration', async () => {
    const active = emailsOf(await buildAudience({ audiences: ['active'] }));
    assert.ok(active.includes('cam.vip@example.com') && active.includes('cam.free@example.com'));
    assert.ok(!active.includes('cam.susp@example.com'), 'a suspended membership is not active');
    assert.ok(!active.includes('admin@example.com'));
    await pool.query(`UPDATE users SET onboarding_step = 'complete' WHERE email = 'cam.vvip@example.com'`);
    const incomplete = emailsOf(await buildAudience({ audiences: ['incomplete'] }));
    assert.ok(incomplete.includes('cam.free@example.com'), 'a new registration has not finished onboarding');
    assert.ok(!incomplete.includes('cam.vvip@example.com') && !incomplete.includes('admin@example.com'));
    const ov = await api('GET', '/api/admin/campaigns/audience', { token: admin });
    assert.ok(ov.body.active >= 2 && ov.body.incomplete >= 1, JSON.stringify(ov.body));
  });

  await test('multiple audiences are combined and duplicates removed', async () => {
    const all3 = await estimate({ audiences: ['free', 'vip', 'vvip'] });
    assert.equal(all3.selected, (await eligibleSql('free')) + (await eligibleSql('vip')) + (await eligibleSql('vvip')));
    assert.equal(all3.duplicatesRemoved, 0);
    const pairs = await estimate({ audiences: ['vip', 'vvip'] });
    assert.equal(pairs.selected, (await eligibleSql('vip')) + (await eligibleSql('vvip')));
    const overlap = await estimate({ audiences: ['everyone', 'free'] });
    assert.equal(overlap.selected, await eligibleSql('everyone'));
    assert.equal(overlap.duplicatesRemoved, overlap.perAudience.free, 'every Free member was already in Everyone');
    assert.ok(overlap.overview.totalRegistered >= overlap.selected);
    assert.ok(overlap.excludedTotal >= 2);
  });

  await test('individual targeting: by user, external with consent only, duplicates removed', async () => {
    const r = await buildAudience({
      audiences: ['vip'],
      individuals: [
        { userId: ids.vip, email: 'cam.vip@example.com' },
        { email: 'CAM.VIP@example.com' },
        { email: 'outside@example.org', consent: false },
        { email: 'friend@example.org', consent: true, name: 'Friend Person' },
        { email: 'not-an-email' },
      ],
    });
    const e = emailsOf(r);
    assert.equal(e.filter((x) => x === 'cam.vip@example.com').length, 1);
    assert.ok(e.includes('friend@example.org') && !e.includes('outside@example.org'));
    assert.equal(r.stats.duplicatesRemoved, 2);
    assert.equal(r.stats.excluded.no_consent, 1);
    assert.equal(r.stats.excluded.invalid, 1);
  });

  await test('selected members: paginated, searchable, filtered by group, select all', async () => {
    let r = await api('GET', '/api/admin/campaigns/members?search=cam.&limit=2&page=1', { token: admin });
    expectStatus(r, 200);
    assert.equal(r.body.items.length, 2);
    assert.equal(r.body.total, 6);
    const page2 = await api('GET', '/api/admin/campaigns/members?search=cam.&limit=2&page=2', { token: admin });
    assert.ok(!page2.body.items.some((x) => r.body.items.some((y) => y.id === x.id)), 'pages do not overlap');
    r = await api('GET', '/api/admin/campaigns/members?group=vip&search=cam', { token: admin });
    assert.deepEqual(r.body.items.map((x) => x.email), ['cam.vip@example.com'], 'a suspended VIP is not in the VIP group');
    r = await api('GET', '/api/admin/campaigns/members?search=optout', { token: admin });
    assert.ok(r.body.items[0].blocked, 'opted-out members are shown as blocked');
    r = await api('GET', '/api/admin/campaigns/members/all?group=vvip', { token: admin });
    expectStatus(r, 200);
    assert.ok(r.body.items.some((x) => x.email === 'cam.vvip@example.com' && x.userId === ids.vvip));
    assert.ok(!r.body.items.some((x) => x.email === 'cam.vip@example.com'));
    // The selection becomes individual recipients of a campaign, each still checked for eligibility.
    const e = await estimate({ individuals: r.body.items });
    assert.equal(e.selected, r.body.items.length);
  });

  await test('pasted list: split, validated, duplicates removed, invalid entries listed', async () => {
    const r = await api('POST', '/api/admin/campaigns/parse-list', {
      token: admin,
      body: { text: 'new.person@example.org, NEW.person@example.org;\ncam.vip@example.com  not-an-email\n<angle@example.org>\nbroken@' },
    });
    expectStatus(r, 200);
    assert.deepEqual(r.body.items.map((x) => x.email), ['new.person@example.org', 'cam.vip@example.com', 'angle@example.org']);
    assert.equal(r.body.duplicates, 1);
    assert.deepEqual(r.body.invalid, ['not-an-email', 'broken@']);
    const vip = r.body.items.find((x) => x.email === 'cam.vip@example.com');
    assert.equal(vip.member, true);
    assert.equal(vip.userId, ids.vip);
    assert.equal(r.body.items[0].member, false);
  });

  await test('suppression list blocks an address and can be lifted', async () => {
    expectStatus(await api('POST', '/api/admin/campaigns/suppressions', { token: admin, body: { email: 'Blocked@Example.org', note: 'asked by phone' } }), 201);
    let e = await estimate({ individuals: [{ email: 'blocked@example.org', consent: true }] });
    assert.equal(e.selected, 0);
    assert.equal(e.excluded.manual, 1);
    expectStatus(await api('POST', '/api/admin/campaigns/suppressions/remove', { token: admin, body: { email: 'blocked@example.org' } }), 200);
    e = await estimate({ individuals: [{ email: 'blocked@example.org', consent: true }] });
    assert.equal(e.selected, 1);
  });

  await test('bulk sending is off by default; a one-person campaign sends', async () => {
    const bulk = await create({ audiences: ['free'] });
    let r = await sendNow(bulk);
    expectStatus(r, 400);
    assert.match(r.body.error, /Bulk email campaigns are turned off/);
    const one = await create({ individuals: [{ userId: ids.free, email: 'cam.free@example.com' }] });
    expectStatus(await api('POST', `/api/admin/campaigns/${one}/send`, { token: admin, body: {} }), 400);
    r = await sendNow(one, 1);
    expectStatus(r, 200);
    await tick();
    const c = await detail(one);
    assert.equal(c.status, 'completed');
    assert.equal(c.sent, 1);
    const rec = (await api('GET', `/api/admin/campaigns/${one}/recipients`, { token: admin })).body.items[0];
    assert.equal(rec.provider, 'resend');
    assert.equal(rec.status, 'sent');
  });

  // From here on, every email goes over HTTP to the Resend stand-in.
  Object.assign(appConfig.email, { transport: 'resend', from: '"Ghost Offers Studio" <hello@ghostoffers.test>' });
  Object.assign(appConfig.resend, { apiKey: RESEND_KEY, apiUrl: `http://127.0.0.1:${resendPort}`, webhookSecret: '' });
  appConfig.campaigns.dailyLimit = 0;
  appConfig.campaigns.monthlyLimit = 0;
  appConfig.campaigns.batchSize = 500;
  resetProviderPause();

  await test('Resend check: API key and verified domain; a wrong key is reported without leaking it', async () => {
    let r = await api('POST', '/api/admin/email/verify', { token: admin });
    expectStatus(r, 200);
    assert.equal(r.body.ok, true, r.body.message);
    assert.match(r.body.message, /ghostoffers\.test is verified/);
    resend.state.domainStatus = 'pending';
    r = await api('POST', '/api/admin/email/verify', { token: admin });
    assert.equal(r.body.ok, false);
    assert.match(r.body.message, /not verified/);
    resend.state.domainStatus = 'verified';
    appConfig.resend.apiKey = 're_wrong_key_999';
    r = await api('POST', '/api/admin/email/verify', { token: admin });
    assert.equal(r.body.ok, false);
    assert.match(r.body.message, /401/);
    assert.ok(!r.body.message.includes('re_wrong_key_999'));
    appConfig.resend.apiKey = RESEND_KEY;
    const st = await api('GET', '/api/admin/email/status', { token: admin });
    expectStatus(st, 200);
    assert.equal(st.body.provider, 'resend');
    assert.equal(st.body.apiKeySet, true);
    assert.ok(!JSON.stringify(st.body).includes(RESEND_KEY), 'the API key never reaches the browser');
  });
  expectStatus(await api('PATCH', '/api/admin/features/bulk_email_campaigns', { token: admin, body: { enabled: true } }), 200);

  let bulkId; let expected;
  await test('Free + VIP + VVIP campaign through Resend: everyone once, privately, personal unsubscribe link', async () => {
    bulkId = await create({
      name: 'Launch', audiences: ['free', 'vip', 'vvip'],
      individuals: [
        { email: 'friend@example.org', consent: true, name: 'Friend Person' },
        { email: 'flaky@example.org', consent: true },
        { email: 'bounce.perm@example.org', consent: true },
        { userId: ids.vip, email: 'cam.vip@example.com' },
      ],
    });
    const est = await estimate({ audiences: ['free', 'vip', 'vvip'], individuals: (await detail(bulkId)).individuals });
    expected = est.selected;
    assert.equal(est.duplicatesRemoved, 1);
    expectStatus(await sendNow(bulkId, expected + 1), 409);
    expectStatus(await sendNow(bulkId, expected), 200);
    expectStatus(await sendNow(bulkId, expected), 409); // a second click does nothing
    await tick();
    await pool.query(`UPDATE email_campaign_recipients SET next_attempt_at = now() WHERE campaign_id = $1 AND status = 'pending'`, [bulkId]);
    await tick();
    const mine = campaignMails(bulkId);
    const to = mine.map((m) => m.to[0]);
    assert.ok(mine.every((m) => m.to.length === 1), 'each email goes to one person only');
    assert.equal(new Set(to).size, to.length, 'nobody received the campaign twice');
    assert.equal(to.length, expected - 1, 'all but the permanently invalid address were accepted');
    assert.ok(to.includes('flaky@example.org'), 'a temporary Resend error (500) was retried');
    const m = mine.find((x) => x.to[0] === 'cam.free@example.com');
    assert.equal(m.from, '"Ghost Offers Studio" <hello@ghostoffers.test>');
    assert.equal(m.subject, 'Hello Cam');
    assert.ok(m.html.includes('News for Cam') && m.html.includes('Hi Cam, welcome.'));
    assert.ok(!m.html.includes('<script'));
    assert.ok(m.text.length > 0, 'a plain-text version is included');
    assert.match(m.headers['List-Unsubscribe'], /\/api\/public\/unsubscribe\?e=.+&t=.+/);
    assert.equal(m.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
    assert.ok(m.tags.some((t) => t.name === 'category' && t.value === 'marketing'));
    assert.match(m.text, /Unsubscribe from marketing emails: http/);
    assert.ok(m.key && m.key.startsWith('campaign-recipient-'), 'every email has an idempotency key');
    const c = await detail(bulkId);
    assert.equal(c.status, 'completed');
    assert.equal(c.sent, expected - 1);
    assert.equal(c.failed, 1);
    assert.equal(c.pending, 0);
    const { rows } = await pool.query(`SELECT provider_message_id FROM email_campaign_recipients WHERE campaign_id = $1 AND status = 'sent'`, [bulkId]);
    assert.ok(rows.every((r) => sentMail.some((x) => x.id === r.provider_message_id)), 'the Resend email id is stored');
    const before = sentMail.length;
    await tick();
    assert.equal(sentMail.length, before, 'running the queue again sends nothing');
  });

  await test('a rejected email is never counted as sent', async () => {
    const { rows: [row] } = await pool.query(
      `SELECT status, provider_message_id, error FROM email_campaign_recipients WHERE campaign_id = $1 AND email = 'bounce.perm@example.org'`, [bulkId],
    );
    assert.equal(row.status, 'failed');
    assert.equal(row.provider_message_id, null);
    assert.match(row.error, /Resend 422/);
  });

  await test('retry sends only emails Resend never accepted', async () => {
    const before = sentMail.length;
    const r = await api('POST', `/api/admin/campaigns/${bulkId}/retry-failed`, { token: admin });
    expectStatus(r, 200);
    assert.equal(r.body.retried, 1);
    await tick();
    assert.equal(sentMail.length, before);
    const failed = (await api('GET', `/api/admin/campaigns/${bulkId}/recipients?status=failed`, { token: admin })).body.items;
    assert.equal(failed.length, 1);
    assert.equal(failed[0].email, 'bounce.perm@example.org');
    assert.match(failed[0].error_detail, /550/);
    assert.match(failed[0].error, /not valid/, 'shown in plain words');
  });

  await test('Resend webhook: signature required, replays and duplicates ignored, delivery tracked, bounces suppressed', async () => {
    const msg = campaignMails(bulkId).find((m) => m.to[0] === 'cam.vvip@example.com');
    expectStatus(await hook(evt('email.delivered', msg)), 503); // no secret configured yet
    appConfig.resend.webhookSecret = HOOK_SECRET;
    expectStatus(await hook(evt('email.delivered', msg), { secret: `whsec_${Buffer.from('some-other-secret').toString('base64')}` }), 401);
    expectStatus(await hook(evt('email.delivered', msg), { timestamp: Math.floor(Date.now() / 1000) - 3600 }), 401);
    const unsigned = await api('POST', '/api/webhooks/resend', { body: evt('email.delivered', msg) });
    expectStatus(unsigned, 401);
    // Before any event, "sent" only means Resend accepted it.
    let { rows: [row] } = await pool.query(`SELECT delivery_status FROM email_campaign_recipients WHERE campaign_id = $1 AND email = 'cam.vvip@example.com'`, [bulkId]);
    assert.equal(row.delivery_status, 'accepted');
    let r = await hook(evt('email.delivered', msg), { id: 'msg_delivered_1' });
    expectStatus(r, 200);
    assert.equal(r.body.matched, true);
    r = await hook(evt('email.delivered', msg), { id: 'msg_delivered_1' });
    assert.equal(r.body.duplicate, true, 'the same event is processed once');
    await hook(evt('email.opened', msg));
    await hook(evt('email.delivered', msg));
    ({ rows: [row] } = await pool.query(`SELECT delivery_status FROM email_campaign_recipients WHERE campaign_id = $1 AND email = 'cam.vvip@example.com'`, [bulkId]));
    assert.equal(row.delivery_status, 'opened', 'a late "delivered" does not undo "opened"');
    const friend = campaignMails(bulkId).find((m) => m.to[0] === 'friend@example.org');
    r = await hook(evt('email.bounced', friend, { bounce: { type: 'Permanent', message: '550 mailbox does not exist' } }));
    assert.equal(r.body.matched, true);
    // A temporary bounce is recorded but does not block the address.
    const vipMsg = campaignMails(bulkId).find((m) => m.to[0] === 'cam.vip@example.com');
    await hook(evt('email.bounced', vipMsg, { bounce: { type: 'Transient', message: 'mailbox full' } }));
    const { rows: soft } = await pool.query(`SELECT 1 FROM email_suppressions WHERE email = 'cam.vip@example.com'`);
    assert.equal(soft.length, 0);
    // Account emails are tracked too: accepted first, delivered only when Resend says so.
    const t = await api('POST', '/api/admin/email/test', { token: admin });
    expectStatus(t, 200);
    assert.equal(t.body.status, 'sent');
    const acct = sentMail.at(-1);
    assert.equal(acct.to[0], 'admin@example.com');
    assert.ok(!acct.tags.some((x) => x.value === 'marketing'), 'account emails are not marked as marketing');
    assert.equal(t.body.log.provider_message_id, acct.id);
    r = await hook(evt('email.delivered', acct));
    assert.equal(r.body.matched, true);
    const { rows: [log] } = await pool.query('SELECT delivery_status FROM email_logs WHERE id = $1', [t.body.log.id]);
    assert.equal(log.delivery_status, 'delivered');
    const { rows: sup } = await pool.query(`SELECT reason, source FROM email_suppressions WHERE email = 'friend@example.org'`);
    assert.equal(sup[0].reason, 'hard_bounce');
    const e = await estimate({ individuals: [{ email: 'friend@example.org', consent: true }] });
    assert.equal(e.excluded.hard_bounce, 1);
    // A spam complaint also keeps the address out of future marketing.
    const vvip = campaignMails(bulkId).find((m) => m.to[0] === 'cam.vvip@example.com');
    await hook(evt('email.complained', vvip));
    const { rows: spam } = await pool.query(`SELECT reason FROM email_suppressions WHERE email = 'cam.vvip@example.com'`);
    assert.equal(spam[0].reason, 'spam');
    expectStatus(await api('POST', '/api/admin/campaigns/suppressions/remove', { token: admin, body: { email: 'cam.vvip@example.com' } }), 200);
  });

  await test('unsubscribe link removes the person from future campaigns', async () => {
    const msg = sentMail.find((m) => m.to[0] === 'cam.free@example.com' && m.headers['List-Unsubscribe']);
    const link = new URL(msg.headers['List-Unsubscribe'].replace(/\s/g, '').slice(1, -1));
    const e = link.searchParams.get('e');
    const t = link.searchParams.get('t');
    const redirect = await fetch(`${BASE}/api/public/unsubscribe?e=${e}&t=${t}`, { redirect: 'manual' });
    assert.equal(redirect.status, 302);
    assert.match(redirect.headers.get('location'), /^http:\/\/localhost:5173\/unsubscribe\?e=/);
    expectStatus(await api('POST', `/api/public/unsubscribe?e=${e}&t=${t.slice(0, -2)}xx`), 400);
    const before = await estimate({ audiences: ['free'] });
    const r = await api('POST', `/api/public/unsubscribe?e=${e}&t=${t}`, { raw: 'List-Unsubscribe=One-Click', headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
    expectStatus(r, 200);
    assert.equal(r.body.email, 'ca***@example.com');
    const after = await estimate({ audiences: ['free'] });
    assert.equal(after.selected, before.selected - 1);
    assert.equal(after.excluded.unsubscribed, 1);
    const { rows } = await pool.query(`SELECT email_opt_in FROM users WHERE email = 'cam.free@example.com'`);
    assert.equal(rows[0].email_opt_in, true);
  });

  await test('personalization: {{name}}, {{email}}, {{membership}}, {{registration_date}}', async () => {
    const id = await create({
      subject: '{{name}}, your {{membership}} news',
      bodyHtml: '<p>Email: {{email}}. Member since {{registration_date}}. Plan: {{ membership }}.</p>',
      individuals: [{ userId: ids.vip, email: 'cam.vip@example.com' }],
    });
    expectStatus(await sendNow(id, 1), 200);
    await tick();
    const m = campaignMails(id)[0];
    assert.match(m.subject, /^Cam, your VIP/);
    assert.ok(m.html.includes('Email: cam.vip@example.com.'));
    const year = String(new Date().getFullYear());
    assert.ok(m.html.includes(`Member since`) && m.html.includes(year));
    assert.ok(!/\{\{/.test(m.html + m.subject + m.text), 'no placeholder is left unfilled');
  });

  await test('attachments come only from the media library and are sent to Resend', async () => {
    const bad = await api('POST', '/api/admin/campaigns', { token: admin, body: content({ attachments: [{ filename: 'x.pdf', url: 'https://evil.example.com/x.pdf' }] }) });
    expectStatus(bad, 400);
    assert.match(bad.body.error, /media library/);
    const url = 'https://res.cloudinary.com/demo-cloud/raw/upload/v1/guide.pdf';
    await pool.query(
      `INSERT INTO media_assets (public_id, resource_type, kind, format, url, original_filename) VALUES ('guide', 'raw', 'document', 'pdf', $1, 'guide.pdf')`, [url],
    );
    const many = Array.from({ length: 6 }, (_, i) => ({ filename: `f${i}.pdf`, url }));
    expectStatus(await api('POST', '/api/admin/campaigns', { token: admin, body: content({ attachments: many }) }), 400);
    const id = await create({ attachments: [{ filename: 'guide.pdf', url }], individuals: [{ userId: ids.vip, email: 'cam.vip@example.com' }] });
    const dup = await api('POST', `/api/admin/campaigns/${id}/duplicate`, { token: admin });
    assert.equal(dup.body.campaign.attachments.length, 1, 'a duplicated campaign keeps its attachments');
    expectStatus(await sendNow(id, 1), 200);
    await tick();
    assert.deepEqual(campaignMails(id)[0].attachments, [{ filename: 'guide.pdf', path: url }]);
  });

  await test('daily limit pauses the queue and it resumes when there is room', async () => {
    const id = await create({ individuals: [{ userId: ids.vip, email: 'cam.vip@example.com' }, { userId: ids.vvip, email: 'cam.vvip@example.com' }] });
    const q = await quotaStatus();
    appConfig.campaigns.dailyLimit = q.usedToday + appConfig.campaigns.transactionalReserve + 1;
    expectStatus(await sendNow(id, 2), 200);
    await tick();
    await tick();
    let c = await detail(id);
    assert.equal(c.sent, 1);
    assert.equal(c.status, 'quota_wait');
    assert.match(c.pause_reason, /Daily sending limit/);
    appConfig.campaigns.dailyLimit = 0;
    await tick();
    c = await detail(id);
    assert.equal(c.sent, 2);
    assert.equal(c.status, 'completed');
  });

  await test('monthly limit (Resend plan) also holds the queue', async () => {
    const id = await create({ individuals: [{ userId: ids.vip, email: 'cam.vip@example.com' }] });
    const q = await quotaStatus();
    appConfig.campaigns.monthlyLimit = q.usedThisMonth + appConfig.campaigns.transactionalReserve;
    expectStatus(await sendNow(id, 1), 200);
    await tick();
    let c = await detail(id);
    assert.equal(c.status, 'quota_wait');
    assert.match(c.pause_reason, /Monthly sending limit/);
    assert.equal(c.sent, 0);
    appConfig.campaigns.monthlyLimit = 0;
    await tick();
    c = await detail(id);
    assert.equal(c.status, 'completed');
  });

  await test('Resend quota reached: campaign waits instead of failing', async () => {
    resend.state.quota = true;
    const id = await create({ individuals: [{ userId: ids.vip, email: 'cam.vip@example.com' }] });
    expectStatus(await sendNow(id, 1), 200);
    await tick();
    let c = await detail(id);
    assert.equal(c.status, 'quota_wait');
    assert.match(c.pause_reason, /sending limit is reached/);
    assert.equal(c.failed, 0);
    assert.equal(c.pending, 1);
    resend.state.quota = false;
    await tick();
    assert.equal((await detail(id)).status, 'quota_wait', 'waits before trying again instead of hammering Resend');
    resetProviderPause();
    await tick();
    c = await detail(id);
    assert.equal(c.status, 'completed');
    assert.equal(c.sent, 1);
  });

  await test('a rejected API key pauses the campaign with a clear reason, never "sent"', async () => {
    appConfig.resend.apiKey = 're_wrong_key_999';
    const id = await create({ individuals: [{ userId: ids.vvip, email: 'cam.vvip@example.com' }] });
    expectStatus(await sendNow(id, 1), 200);
    await tick();
    let c = await detail(id);
    assert.equal(c.status, 'paused');
    assert.match(c.pause_reason, /Resend refused the API key/);
    assert.ok(!c.pause_reason.includes('re_wrong_key_999'));
    assert.equal(c.sent, 0);
    assert.equal(c.pending, 1);
    appConfig.resend.apiKey = RESEND_KEY;
    expectStatus(await api('POST', `/api/admin/campaigns/${id}/resume`, { token: admin }), 200);
    await tick();
    c = await detail(id);
    assert.equal(c.status, 'completed');
    assert.equal(c.sent, 1);
  });

  let scheduledLater;
  await test('scheduled campaign starts on time and cannot be edited after it starts', async () => {
    const id = await create({ individuals: [{ userId: ids.vip, email: 'cam.vip@example.com' }] });
    expectStatus(await api('POST', `/api/admin/campaigns/${id}/schedule`, { token: admin, body: { confirm: true, scheduledFor: hours(-1) } }), 400);
    expectStatus(await api('POST', `/api/admin/campaigns/${id}/schedule`, { token: admin, body: { confirm: true, scheduledFor: hours(2) } }), 200);
    await tick();
    assert.equal((await detail(id)).status, 'scheduled');
    await pool.query(`UPDATE email_campaigns SET scheduled_for = now() - interval '1 minute' WHERE id = $1`, [id]);
    await tick();
    await tick();
    const c = await detail(id);
    assert.equal(c.status, 'completed');
    assert.equal(c.sent, 1);
    expectStatus(await api('PUT', `/api/admin/campaigns/${id}`, { token: admin, body: content() }), 409);
    scheduledLater = await create({ name: 'Next week news', individuals: [{ userId: ids.vip, email: 'cam.vip@example.com' }] });
    expectStatus(await api('POST', `/api/admin/campaigns/${scheduledLater}/schedule`, { token: admin, body: { confirm: true, scheduledFor: hours(100) } }), 200);
  });

  await test('cancelling stops the emails that have not gone out yet', async () => {
    appConfig.campaigns.batchSize = 1;
    const id = await create({ audiences: ['everyone'] });
    const est = await estimate({ audiences: ['everyone'] });
    expectStatus(await sendNow(id, est.selected), 200);
    await tick();
    expectStatus(await api('POST', `/api/admin/campaigns/${id}/cancel`, { token: admin }), 200);
    const before = sentMail.length;
    await tick();
    assert.equal(sentMail.length, before);
    const c = await detail(id);
    assert.equal(c.status, 'cancelled');
    assert.ok(c.sent >= 1 && c.sent < est.selected);
    assert.equal(c.skipped, est.selected - c.sent);
    assert.equal(c.pending, 0);
    appConfig.campaigns.batchSize = 500;
  });

  await test('preview and test email', async () => {
    const p = await api('POST', '/api/admin/campaigns/preview', { token: admin, body: content({ ctaLabel: 'Open', ctaUrl: 'https://example.com/x' }) });
    expectStatus(p, 200);
    assert.ok(p.body.html.includes('News for Super') && !p.body.html.includes('<script') && p.body.html.includes('https://example.com/x'));
    expectStatus(await api('POST', '/api/admin/campaigns/preview', { token: admin, body: content({ ctaUrl: 'javascript:alert(1)' }) }), 400);
    const r = await api('POST', '/api/admin/campaigns/test', { token: admin, body: content() });
    expectStatus(r, 200);
    const last = sentMail.at(-1);
    assert.equal(last.to[0], 'admin@example.com');
    assert.equal(last.subject, '[TEST] Hello Super');
    assert.equal(r.body.messageId, last.id);
    const other = await api('POST', '/api/admin/campaigns/test', { token: admin, body: content({ to: 'reviewer@example.org' }) });
    expectStatus(other, 200);
    assert.equal(sentMail.at(-1).to[0], 'reviewer@example.org');
    expectStatus(await api('POST', '/api/admin/campaigns/test', { token: admin, body: content({ to: 'nope' }) }), 400);
  });

  await test('history, recipient results, reports and overview', async () => {
    const list = await api('GET', '/api/admin/campaigns', { token: admin });
    expectStatus(list, 200);
    const launch = list.body.items.find((x) => x.id === bulkId);
    assert.equal(launch.sent, expected - 1);
    assert.equal(launch.failed, 1);
    const rep = await api('GET', '/api/admin/campaigns/reports', { token: admin });
    expectStatus(rep, 200);
    assert.ok(rep.body.byDelivery.spam >= 1 && rep.body.byDelivery.hard_bounce >= 1, JSON.stringify(rep.body.byDelivery));
    assert.ok(rep.body.problems.some((p) => p.email === 'bounce.perm@example.org'));
    assert.equal(rep.body.webhookConfigured, true);
    const ov = await api('GET', '/api/admin/campaigns/overview', { token: admin });
    expectStatus(ov, 200);
    assert.equal(ov.body.provider, 'resend');
    assert.match(ov.body.webhook.url, /\/api\/webhooks\/resend$/);
    assert.ok(!JSON.stringify(ov.body).includes(RESEND_KEY) && !JSON.stringify(ov.body).includes(HOOK_SECRET));
    const integ = await api('GET', '/api/admin/integrations', { token: admin });
    assert.ok(!JSON.stringify(integ.body).includes(RESEND_KEY) && !JSON.stringify(integ.body).includes(HOOK_SECRET));
    const aud = await api('GET', '/api/admin/campaigns/audience', { token: admin });
    assert.ok(aud.body.suppressions.unsubscribed >= 1);
  });

  // ============================================================ Email delivery log
  await test('delivery log: one list for account, campaign and scheduled emails, with filters and search', async () => {
    const get = async (q) => { const r = await api('GET', `/api/admin/email-logs?${q}`, { token: admin }); expectStatus(r, 200); return r.body; };
    const all = await get('limit=200');
    assert.ok(all.total >= sentMail.length - 5);
    const row = all.items.find((x) => x.email === 'cam.vip@example.com' && x.campaign === 'Launch');
    assert.equal(row.source, 'campaign');
    assert.equal(row.name, 'Cam Vip');
    assert.equal(row.membership, 'vip');
    assert.equal(row.sent_by, 'Super Admin');
    const failed = await get('status=failed&search=bounce.perm');
    assert.ok(failed.items.length >= 1 && failed.items.every((x) => x.status === 'failed'));
    assert.match(failed.items[0].error_detail, /422/);
    assert.doesNotMatch(failed.items[0].error, /validation_error/, 'shown in plain words');
    const bounced = await get('status=bounced');
    assert.ok(bounced.items.some((x) => x.email === 'friend@example.org'));
    const delivered = await get('status=delivered');
    assert.ok(delivered.items.some((x) => x.email === 'admin@example.com' && x.source === 'log'));
    const scheduled = await get('status=scheduled');
    assert.ok(scheduled.items.some((x) => x.campaign_id === scheduledLater && x.campaign === 'Next week news'));
    const bySubject = await get('search=ghost%20offers%20studio%20test%20email');
    assert.ok(bySubject.items.length >= 1);
    const byName = await get('search=friend%20person');
    assert.ok(byName.items.every((x) => /friend/i.test(`${x.name} ${x.email}`)));
    const paged = await get('limit=2&page=2');
    assert.equal(paged.items.length, 2);
    assert.ok(all.counts.sent >= 1 && all.counts.failed >= 1);
  });

  await test('delivery log retry: failed emails only, never a second copy of an accepted one', async () => {
    // An account email that Resend refused (wrong key) is stored with its content so it can be retried.
    appConfig.resend.apiKey = 're_wrong_key_999';
    const t = await api('POST', '/api/admin/email/test', { token: admin, body: { to: 'retry.me@example.org' } });
    expectStatus(t, 200);
    assert.equal(t.body.status, 'failed');
    assert.ok(!JSON.stringify(t.body).includes('re_wrong_key_999'));
    appConfig.resend.apiKey = RESEND_KEY;
    const logId = t.body.log.id;
    const before = sentMail.length;
    let r = await api('POST', `/api/admin/email-logs/log/${logId}/retry`, { token: admin });
    expectStatus(r, 200);
    assert.equal(sentMail.length, before + 1);
    assert.equal(sentMail.at(-1).to[0], 'retry.me@example.org');
    r = await api('POST', `/api/admin/email-logs/log/${logId}/retry`, { token: admin });
    expectStatus(r, 400);
    assert.equal(sentMail.length, before + 1, 'an accepted email is not sent again');
    // A campaign email that was accepted cannot be retried either.
    const { rows: [ok] } = await pool.query(`SELECT id FROM email_campaign_recipients WHERE status = 'sent' LIMIT 1`);
    expectStatus(await api('POST', `/api/admin/email-logs/campaign/${ok.id}/retry`, { token: admin }), 400);
    const { rows: [bad] } = await pool.query(`SELECT id FROM email_campaign_recipients WHERE status = 'failed' AND email = 'bounce.perm@example.org' LIMIT 1`);
    expectStatus(await api('POST', `/api/admin/email-logs/campaign/${bad.id}/retry`, { token: admin }), 200);
    await tick();
    const { rows: [again] } = await pool.query('SELECT status, attempts FROM email_campaign_recipients WHERE id = $1', [bad.id]);
    assert.equal(again.status, 'failed', 'still refused by Resend, still failed');
    const all = await api('POST', '/api/admin/email-logs/retry-failed', { token: admin });
    expectStatus(all, 200);
    assert.ok(all.body.campaignQueued >= 1);
    await tick();
  });

  await test('delivery log delete and clear: removes chosen rows, keeps emails still sending', async () => {
    const t = await api('POST', '/api/admin/email/test', { token: admin, body: { to: 'delete.me@example.org' } });
    expectStatus(t, 200);
    const logId = t.body.log.id;
    const { rows: [pending] } = await pool.query(
      `UPDATE email_campaign_recipients SET status = 'pending' WHERE id = (SELECT id FROM email_campaign_recipients WHERE status = 'sent' LIMIT 1) RETURNING id`,
    );
    const member = (await api('POST', '/api/auth/login', { body: { email: 'ada@example.com', password: 'Password123' } })).body.token;
    assert.ok(member);
    expectStatus(await api('POST', '/api/admin/email-logs/delete', { token: member, body: { items: [{ source: 'log', id: logId }] } }), 403);
    const r = await api('POST', '/api/admin/email-logs/delete', {
      token: admin, body: { items: [{ source: 'log', id: logId }, { source: 'campaign', id: pending.id }] },
    });
    expectStatus(r, 200);
    assert.equal(r.body.deleted, 1);
    assert.equal(r.body.skipped, 1, 'an email still sending is kept');
    assert.equal((await pool.query('SELECT 1 FROM email_logs WHERE id = $1', [logId])).rowCount, 0);
    assert.equal((await pool.query('SELECT 1 FROM email_campaign_recipients WHERE id = $1', [pending.id])).rowCount, 1);
    await pool.query(`UPDATE email_campaign_recipients SET status = 'sent' WHERE id = $1`, [pending.id]);
    const failedBefore = (await api('GET', '/api/admin/email-logs?status=failed', { token: admin })).body.counts.failed || 0;
    assert.ok(failedBefore > 0);
    const c = await api('POST', '/api/admin/email-logs/clear', { token: admin, body: { status: 'failed' } });
    expectStatus(c, 200);
    const after = (await api('GET', '/api/admin/email-logs', { token: admin })).body;
    assert.equal(after.counts.failed || 0, 0);
    assert.ok((after.counts.sent || 0) + (after.counts.delivered || 0) > 0, 'only failed rows were cleared');
  });

  // ============================================================ Announcements
  console.log('Announcements');
  const annUser = await register('Ann Member', 'ann.member@example.com');
  const annUserId = await idOf('ann.member@example.com');
  const announce = async (body) => {
    const r = await api('POST', '/api/admin/announcements', { token: admin, body: { bodyHtml: '<p>Hello</p>', action: 'now', ...body } });
    expectStatus(r, 201);
    return r.body.announcement;
  };
  const visible = async (token) => {
    const r = await api('GET', '/api/member/announcements?limit=50', { token });
    expectStatus(r, 200);
    return r.body.items.map((x) => x.title);
  };
  let annVip; let annVvip; let annFree; let annAll; let annPicked;

  await test('only Super Admin can manage announcements; no public endpoint exposes them', async () => {
    expectStatus(await api('GET', '/api/admin/announcements', { token: camVip }), 403);
    expectStatus(await api('POST', '/api/admin/announcements', { token: camVvip, body: { title: 'Hack', audiences: ['everyone'] } }), 403);
    expectStatus(await api('GET', '/api/member/announcements'), 401);
    const pub = await api('GET', '/api/public/announcements');
    assert.ok(pub.status === 404, `public announcements must not exist, got ${pub.status}`);
  });

  await test('announcement validation names the field', async () => {
    let r = await api('POST', '/api/admin/announcements', { token: admin, body: { title: 'No audience', action: 'now' } });
    expectStatus(r, 400);
    assert.match(r.body.error, /Audience/);
    r = await api('POST', '/api/admin/announcements', { token: admin, body: { title: 'Bad time', audiences: ['everyone'], action: 'schedule', publishAt: hours(-1) } });
    expectStatus(r, 400);
    assert.match(r.body.error, /Publish at/);
    r = await api('POST', '/api/admin/announcements', { token: admin, body: { title: 'Bad prio', audiences: ['everyone'], priority: 'mega' } });
    expectStatus(r, 400);
  });

  await test('audience security: Free never sees VIP/VVIP; VIP never sees VVIP', async () => {
    annVip = await announce({ title: 'VIP only news', audiences: ['vip'], priority: 'important', bodyHtml: '<p>Secret</p><script>x()</script>' });
    annVvip = await announce({ title: 'VVIP only news', audiences: ['vvip'], priority: 'urgent' });
    annFree = await announce({ title: 'Free only news', audiences: ['free'] });
    annAll = await announce({ title: 'For everyone', audiences: ['everyone'], isPinned: true });
    annPicked = await announce({ title: 'Just for Ann', audiences: [], memberIds: [annUserId] });
    assert.ok(!annVip.body_html.includes('<script'));
    const free = await visible(camFree);
    assert.ok(free.includes('For everyone') && free.includes('Free only news'));
    assert.ok(!free.includes('VIP only news') && !free.includes('VVIP only news') && !free.includes('Just for Ann'));
    const vip = await visible(camVip);
    assert.ok(vip.includes('VIP only news') && vip.includes('For everyone'));
    assert.ok(!vip.includes('VVIP only news') && !vip.includes('Free only news'));
    const vvip = await visible(camVvip);
    assert.ok(vvip.includes('VVIP only news') && !vvip.includes('VIP only news'));
    const susp = await visible(camSusp);
    assert.ok(!susp.includes('VIP only news'), 'a suspended VIP is treated as Free');
    assert.ok(susp.includes('Free only news'));
    assert.equal((await visible(camVip))[0], 'For everyone', 'pinned announcements come first');
    // Direct access by id is refused the same way (404, not revealing it exists).
    expectStatus(await api('GET', `/api/member/announcements/${annVvip.id}`, { token: camVip }), 404);
    expectStatus(await api('GET', `/api/member/announcements/${annVip.id}`, { token: camFree }), 404);
    expectStatus(await api('POST', `/api/member/announcements/${annVvip.id}/read`, { token: camFree }), 404);
    const ok = await api('GET', `/api/member/announcements/${annVip.id}`, { token: camVip });
    expectStatus(ok, 200);
    assert.equal(ok.body.announcement.priority, 'important');
  });

  await test('selected members and membership changes are followed immediately', async () => {
    assert.ok((await visible(annUser)).includes('Just for Ann'));
    assert.ok(!(await visible(annUser)).includes('VIP only news'));
    expectStatus(await setTier(annUserId, 'vip'), 200);
    let seen = await visible(annUser);
    assert.ok(seen.includes('VIP only news') && !seen.includes('Free only news'), 'upgrade shows VIP announcements');
    expectStatus(await setTier(annUserId, 'free'), 200);
    seen = await visible(annUser);
    assert.ok(!seen.includes('VIP only news') && seen.includes('Free only news'), 'downgrade hides them again');
  });

  await test('read and unread: badge count, mark one, mark all', async () => {
    let c = await api('GET', '/api/member/announcements/unread-count', { token: camVip });
    expectStatus(c, 200);
    const start = c.body.unread;
    assert.ok(start >= 2);
    const r = await api('POST', `/api/member/announcements/${annVip.id}/read`, { token: camVip });
    expectStatus(r, 200);
    assert.equal(r.body.unread, start - 1);
    const list = await api('GET', '/api/member/announcements', { token: camVip });
    assert.equal(list.body.items.find((x) => x.id === annVip.id).is_read, true);
    assert.equal(list.body.items.find((x) => x.id === annAll.id).is_read, false);
    const unreadOnly = await api('GET', '/api/member/announcements?unread=true', { token: camVip });
    assert.ok(!unreadOnly.body.items.some((x) => x.id === annVip.id));
    expectStatus(await api('POST', '/api/member/announcements/read-all', { token: camVip }), 200);
    c = await api('GET', '/api/member/announcements/unread-count', { token: camVip });
    assert.equal(c.body.unread, 0);
    // Marking all as read never creates reads for announcements the member cannot see.
    const { rows } = await pool.query('SELECT 1 FROM announcement_reads WHERE announcement_id = $1 AND user_id = $2', [annVvip.id, ids.vip]);
    assert.equal(rows.length, 0);
    const admin1 = (await api('GET', `/api/admin/announcements/${annVip.id}`, { token: admin })).body.announcement;
    assert.ok(admin1.targeted >= 1 && admin1.read_count >= 1);
    assert.equal(admin1.unread_count, admin1.targeted - admin1.read_count);
  });

  await test('scheduled announcement appears at its time; expiry, disable and unpublish hide it', async () => {
    const r = await api('POST', '/api/admin/announcements', { token: admin, body: { title: 'Coming soon', audiences: ['everyone'], action: 'schedule', publishAt: hours(3) } });
    expectStatus(r, 201);
    const a = r.body.announcement;
    assert.equal(a.state, 'scheduled');
    assert.ok(!(await visible(camFree)).includes('Coming soon'));
    await pool.query(`UPDATE announcements SET publish_at = now() - interval '1 second' WHERE id = $1`, [a.id]);
    assert.ok((await visible(camFree)).includes('Coming soon'), 'visible at the scheduled time even before the scheduler runs');
    const res = await processAnnouncements();
    assert.ok(res.published >= 1);
    assert.equal((await api('GET', `/api/admin/announcements/${a.id}`, { token: admin })).body.announcement.status, 'published');
    expectStatus(await api('POST', `/api/admin/announcements/${a.id}/disable`, { token: admin }), 200);
    assert.ok(!(await visible(camFree)).includes('Coming soon'));
    expectStatus(await api('POST', `/api/admin/announcements/${a.id}/enable`, { token: admin }), 200);
    assert.ok((await visible(camFree)).includes('Coming soon'));
    await pool.query(`UPDATE announcements SET expires_at = now() - interval '1 second' WHERE id = $1`, [a.id]);
    assert.ok(!(await visible(camFree)).includes('Coming soon'), 'expired announcements disappear');
    await pool.query(`UPDATE announcements SET expires_at = NULL WHERE id = $1`, [a.id]);
    expectStatus(await api('POST', `/api/admin/announcements/${a.id}/unpublish`, { token: admin }), 200);
    assert.ok(!(await visible(camFree)).includes('Coming soon'));
    // Schedule again, then cancel the schedule.
    expectStatus(await api('POST', `/api/admin/announcements/${a.id}/schedule`, { token: admin, body: { publishAt: hours(5) } }), 200);
    expectStatus(await api('POST', `/api/admin/announcements/${a.id}/cancel-schedule`, { token: admin }), 200);
    expectStatus(await api('POST', `/api/admin/announcements/${a.id}/cancel-schedule`, { token: admin }), 409);
    expectStatus(await api('POST', `/api/admin/announcements/${a.id}/pin`, { token: admin }), 200);
    expectStatus(await api('DELETE', `/api/admin/announcements/${a.id}`, { token: admin }), 200);
    expectStatus(await api('GET', `/api/admin/announcements/${a.id}`, { token: admin }), 404);
  });

  await test('admin list: search, filter and counts', async () => {
    let r = await api('GET', '/api/admin/announcements?search=vvip', { token: admin });
    expectStatus(r, 200);
    assert.deepEqual(r.body.items.map((x) => x.title), ['VVIP only news']);
    r = await api('GET', '/api/admin/announcements?priority=urgent', { token: admin });
    assert.ok(r.body.items.every((x) => x.priority === 'urgent'));
    r = await api('GET', '/api/admin/announcements?audience=selected', { token: admin });
    assert.deepEqual(r.body.items.map((x) => x.title), ['Just for Ann']);
    r = await api('GET', '/api/admin/announcements?pinned=true', { token: admin });
    assert.ok(r.body.items.some((x) => x.title === 'For everyone'));
    r = await api('GET', '/api/admin/announcements?status=published&limit=2', { token: admin });
    assert.equal(r.body.items.length, 2);
    assert.ok(r.body.total >= 5 && r.body.counts.published >= 5);
    const picked = (await api('GET', `/api/admin/announcements/${annPicked.id}`, { token: admin })).body.announcement;
    assert.equal(picked.members.length, 1);
    assert.equal(picked.targeted, 1);
  });

  await test('"Also send by email": right audience only, queued once, never duplicated on retries', async () => {
    const before = sentMail.length;
    const a = await announce({ title: 'VVIP launch call', audiences: ['vvip'], sendEmail: true, priority: 'urgent', linkUrl: 'https://example.com/call', linkLabel: 'Join the call' });
    assert.ok(a.email_campaign_id, 'an email campaign was created');
    // Publishing again, saving again and the scheduler must not create a second email.
    expectStatus(await api('POST', `/api/admin/announcements/${a.id}/publish`, { token: admin }), 200);
    const put = await api('PUT', `/api/admin/announcements/${a.id}`, {
      token: admin, body: { title: 'VVIP launch call', bodyHtml: '<p>Hello</p>', audiences: ['vvip'], sendEmail: true, action: 'now' },
    });
    expectStatus(put, 200);
    assert.equal(put.body.announcement.email_campaign_id, a.email_campaign_id);
    await processAnnouncements();
    await tick();
    await tick();
    const { rows: camps } = await pool.query(`SELECT id FROM email_campaigns WHERE kind = 'announcement' AND name LIKE '%VVIP launch call%'`);
    assert.equal(camps.length, 1);
    const mails = sentMail.slice(before).filter((m) => m.tags.some((t) => t.value === a.email_campaign_id));
    const to = mails.map((m) => m.to[0]);
    assert.ok(to.includes('cam.vvip@example.com'));
    assert.ok(!to.includes('cam.vip@example.com') && !to.includes('cam.free@example.com') && !to.includes('ann.member@example.com'));
    assert.equal(new Set(to).size, to.length);
    assert.equal(mails[0].subject, '[Urgent] VVIP launch call');
    assert.ok(mails[0].tags.some((t) => t.name === 'category' && t.value === 'announcement'));
    assert.ok(mails[0].html.includes('https://example.com/call'));
    // Separate delivery records, visible in the delivery log as announcement emails.
    const log = await api('GET', '/api/admin/email-logs?source=announcement', { token: admin });
    assert.ok(log.body.items.some((x) => x.email === 'cam.vvip@example.com'));
    expectStatus(await api('PUT', `/api/admin/announcements/${a.id}`, {
      token: admin, body: { title: 'VVIP launch call', audiences: ['vvip'], sendEmail: false, action: 'now' },
    }), 409);
  });

  await test('announcement email respects preferences and re-checks the audience when sending', async () => {
    await pool.query('UPDATE users SET email_opt_in = false WHERE id = $1', [ids.vvip]);
    const a = await announce({ title: 'Opt-out check', audiences: ['vvip'], sendEmail: true });
    await tick();
    const { rows } = await pool.query(`SELECT email, status FROM email_campaign_recipients WHERE campaign_id = $1`, [a.email_campaign_id]);
    assert.ok(!rows.some((x) => x.email === 'cam.vvip@example.com' && x.status === 'sent'), 'an opted-out member is not emailed');
    await pool.query('UPDATE users SET email_opt_in = true WHERE id = $1', [ids.vvip]);
    // Someone queued who is not (or no longer) in the audience when the email is sent: skipped, not emailed.
    const b = await announce({ title: 'Downgrade check', audiences: ['vvip'], sendEmail: true });
    await tick();
    await pool.query(
      `INSERT INTO email_campaign_recipients (campaign_id, user_id, email, full_name, source) VALUES ($1, $2, 'ann.member@example.com', 'Ann Member', 'audience')`,
      [b.email_campaign_id, annUserId],
    );
    await pool.query(`UPDATE email_campaigns SET status = 'sending', completed_at = NULL WHERE id = $1`, [b.email_campaign_id]);
    const before = sentMail.length;
    await tick();
    const { rows: r2 } = await pool.query(`SELECT status, error FROM email_campaign_recipients WHERE campaign_id = $1 AND email = 'ann.member@example.com'`, [b.email_campaign_id]);
    assert.equal(r2[0].status, 'skipped');
    assert.match(r2[0].error, /audience/);
    assert.equal(sentMail.length, before);
  });

  // Back to the JSON transport for the remaining tests.
  Object.assign(appConfig.email, { transport: 'json', from: '' });
  Object.assign(appConfig.resend, { apiKey: '', webhookSecret: '' });
  resend.server.close();
}

// ============================================================ Scheduled content and video lessons
console.log('Scheduled content and video lessons');
{
  const { processContentJobs, waitForContentJobs, zonedTimeToUtc } = await import('../src/services/content-videos.js');
  const runJobs = async () => { await waitForContentJobs(); return processContentJobs(); };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const idOf = async (email) => (await pool.query('SELECT id FROM users WHERE email = $1', [email])).rows[0].id;
  const setTier = (id, t, status = 'active') => api('PATCH', `/api/admin/users/${id}/membership`, { token: admin, body: { tier: t, status, notify: false } });
  const lagos = (ms) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
    return { date: `${p.year}-${p.month}-${p.day}`, hour: +p.hour, minute: +p.minute, timezone: 'Africa/Lagos' };
  };
  const inDays = (d) => lagos(Date.now() + d * 86_400_000);
  const YT = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
  const base = (extra = {}) => ({
    title: 'Business Growth Lesson', description: 'How to grow.', sourceType: 'external', externalUrl: YT,
    audiences: ['vip', 'vvip'], release: { mode: 'schedule', ...inDays(3) }, action: 'publish', ...extra,
  });
  const create = async (extra) => {
    const r = await api('POST', '/api/admin/content-videos', { token: admin, body: base(extra) });
    expectStatus(r, 201);
    return r.body.video;
  };
  const list = async (token) => (await api('GET', '/api/member/content', { token })).body;
  const itemFor = async (token, id) => (await list(token)).items.find((x) => x.id === id);
  const play = (token, id) => api('GET', `/api/member/content/${id}/play`, { token });
  const releaseIn = (id, ms) => pool.query(`UPDATE content_videos SET release_at = now() + make_interval(secs => $2) WHERE id = $1`, [id, ms / 1000]);
  const inboxCount = async (userId, title) => (await pool.query(
    `SELECT count(*)::int AS n FROM user_notifications un JOIN notifications n ON n.id = un.notification_id WHERE un.user_id = $1 AND n.title = $2`,
    [userId, title],
  )).rows[0].n;
  const emailCount = async (userId, subject) => (await pool.query(
    'SELECT count(*)::int AS n FROM email_logs WHERE user_id = $1 AND subject = $2', [userId, subject],
  )).rows[0].n;

  const tFree = await register('Vid Free', 'vid.free@example.com');
  const tVip = await register('Vid Vip', 'vid.vip@example.com');
  const tVvip = await register('Vid Vvip', 'vid.vvip@example.com');
  const tSusp = await register('Vid Pending', 'vid.pending@example.com');
  const tQuiet = await register('Vid Quiet', 'vid.quiet@example.com');
  const u = {};
  for (const k of ['free', 'vip', 'vvip', 'pending', 'quiet']) u[k] = await idOf(`vid.${k}@example.com`);
  expectStatus(await setTier(u.vip, 'vip'), 200);
  expectStatus(await setTier(u.vvip, 'vvip'), 200);
  expectStatus(await setTier(u.pending, 'vvip', 'suspended'), 200); // VVIP not active
  expectStatus(await setTier(u.quiet, 'vip'), 200);
  await pool.query('UPDATE users SET email_opt_in = false WHERE id = $1', [u.quiet]);

  // A private (authenticated) Cloudinary video, registered the way the upload flow registers it.
  const { rows: [asset] } = await pool.query(
    `INSERT INTO media_assets (public_id, resource_type, kind, format, url, bytes, delivery_type, duration_seconds)
     VALUES ('ghost-offers-partner/private-videos/lesson-file', 'video', 'video', 'mp4',
             'https://res.cloudinary.com/demo-cloud/video/authenticated/s--abc--/v1/ghost-offers-partner/private-videos/lesson-file.mp4', 1000, 'authenticated', 600)
     RETURNING id`,
  );

  await test('time zone conversion is exact, including daylight saving', async () => {
    const iso = (w) => zonedTimeToUtc(w).toISOString();
    assert.equal(iso({ date: '2027-12-15', hour: 20, minute: 0, timezone: 'Africa/Lagos' }), '2027-12-15T19:00:00.000Z');
    assert.equal(iso({ date: '2027-12-15', hour: 20, minute: 0, timezone: 'America/New_York' }), '2027-12-16T01:00:00.000Z');
    assert.equal(iso({ date: '2027-07-01', hour: 20, minute: 0, timezone: 'America/New_York' }), '2027-07-02T00:00:00.000Z');
    assert.equal(iso({ date: '2027-03-28', hour: 12, minute: 30, timezone: 'Europe/London' }), '2027-03-28T11:30:00.000Z');
    assert.equal(iso({ date: '2027-01-10', hour: 9, minute: 15, timezone: 'Asia/Kolkata' }), '2027-01-10T03:45:00.000Z');
    const v = await create({ title: 'Business Growth Lesson 1', release: { mode: 'schedule', date: '2027-12-15', hour: 20, minute: 0, timezone: 'Africa/Lagos' } });
    assert.equal(new Date(v.release_at).toISOString(), '2027-12-15T19:00:00.000Z');
    assert.match(v.release_label, /15 December 2027/);
    assert.match(v.release_label, /8:00\s?pm/i);
    expectStatus(await api('POST', '/api/admin/content-videos', { token: admin, body: base({ release: { mode: 'schedule', ...inDays(1), timezone: 'Mars/Base' } }) }), 400);
  });

  await test('only Super Admin manages content; members must be logged in', async () => {
    expectStatus(await api('GET', '/api/admin/content-videos', { token: tVip }), 403);
    expectStatus(await api('POST', '/api/admin/content-videos', { token: tVip, body: base() }), 403);
    expectStatus(await api('GET', '/api/admin/content-analytics', { token: tFree }), 403);
    expectStatus(await api('GET', '/api/member/content'), 401);
  });

  await test('publishing is validated: audience, link, release time', async () => {
    let r = await api('POST', '/api/admin/content-videos', { token: admin, body: base({ audiences: [] }) });
    expectStatus(r, 400);
    assert.match(r.body.error, /audience/);
    expectStatus(await api('POST', '/api/admin/content-videos', { token: admin, body: base({ externalUrl: 'https://example.com/page' }) }), 400);
    expectStatus(await api('POST', '/api/admin/content-videos', { token: admin, body: base({ externalUrl: 'javascript:alert(1)' }) }), 400);
    r = await api('POST', '/api/admin/content-videos', { token: admin, body: base({ release: { mode: 'schedule', ...inDays(-1) } }) });
    expectStatus(r, 400);
    assert.match(r.body.error, /in the past/);
    r = await api('POST', '/api/admin/content-videos', { token: admin, body: base({ sourceType: 'upload', externalUrl: null }) });
    expectStatus(r, 400);
    // A draft may be incomplete.
    r = await api('POST', '/api/admin/content-videos', { token: admin, body: base({ audiences: [], action: 'draft' }) });
    expectStatus(r, 201);
    assert.equal(r.body.video.phase, 'draft');
    assert.ok(!(await list(tVvip)).items.some((x) => x.id === r.body.video.id), 'drafts are never shown to members');
  });

  let vipVideo;
  await test('Free, VIP and VVIP see only what is targeted to them', async () => {
    vipVideo = await create({ title: 'VIP and VVIP lesson' });
    const freeOnly = await create({ title: 'Free lesson', audiences: ['free'] });
    const everyone = await create({ title: 'Public lesson', audiences: ['everyone'] });
    const vvipOnly = await create({ title: 'VVIP lesson', audiences: ['vvip'] });
    const has = async (t, id) => Boolean(await itemFor(t, id));
    assert.equal(await has(tFree, vipVideo.id), false);
    assert.equal(await has(tVip, vipVideo.id), true);
    assert.equal(await has(tVvip, vipVideo.id), true);
    assert.equal(await has(tFree, freeOnly.id), true);
    assert.equal(await has(tVip, freeOnly.id), false, 'groups are explicit: a Free-only lesson is not shown to VIP');
    for (const t of [tFree, tVip, tVvip, tSusp]) assert.equal(await has(t, everyone.id), true);
    assert.equal(await has(tVvip, vvipOnly.id), true);
    assert.equal(await has(tVip, vvipOnly.id), false);
    expectStatus(await play(tFree, vipVideo.id), 404);
  });

  await test('VVIP content needs an activated VVIP membership', async () => {
    const vvipOnly = await create({ title: 'VVIP masterclass', audiences: ['vvip'] });
    await pool.query(`UPDATE content_videos SET release_at = now() - interval '1 minute' WHERE id = $1`, [vvipOnly.id]);
    assert.equal(await itemFor(tSusp, vvipOnly.id), undefined, 'a suspended (not active) VVIP membership gets nothing');
    expectStatus(await play(tSusp, vvipOnly.id), 404);
    expectStatus(await setTier(u.pending, 'vvip', 'active'), 200);
    expectStatus(await play(tSusp, vvipOnly.id), 200);
    expectStatus(await setTier(u.pending, 'vvip', 'suspended'), 200);
    expectStatus(await play(tSusp, vvipOnly.id), 404);
  });

  await test('individual targeting reaches only the chosen member', async () => {
    const personal = await create({ title: 'Personal coaching video', audiences: [], userIds: [u.free] });
    assert.ok(await itemFor(tFree, personal.id));
    assert.equal((await itemFor(tFree, personal.id)).personal, true);
    assert.equal(await itemFor(tVip, personal.id), undefined);
  });

  await test('countdown data: exact release instant and server time, no video URL before release', async () => {
    const before = Date.now();
    const data = await list(tVip);
    const it = data.items.find((x) => x.id === vipVideo.id);
    assert.ok(Math.abs(new Date(data.serverTime).getTime() - before) < 5000);
    assert.equal(it.phase, 'scheduled');
    assert.equal(new Date(it.release_at).getTime(), new Date(vipVideo.release_at).getTime());
    assert.ok(it.release_label);
    assert.ok(!JSON.stringify(data).includes('youtube.com'), 'lists never contain playable URLs');
    const r = await play(tVip, vipVideo.id);
    expectStatus(r, 403);
    assert.match(r.body.error, /not been released/);
    assert.ok(!JSON.stringify(r.body).includes('youtube.com'));
  });

  let released;
  await test('the video unlocks by itself at the release second, then notifies once', async () => {
    released = await create({ title: 'Auto unlock lesson' });
    await releaseIn(released.id, 1500);
    expectStatus(await play(tVip, released.id), 403);
    await sleep(1800);
    // No admin action and no job run: the database clock decides.
    const r = await play(tVip, released.id);
    expectStatus(r, 200);
    assert.equal(r.body.playback.url, YT);
    assert.equal(r.body.playback.protected, false);
    assert.equal((await itemFor(tVvip, released.id)).phase, 'available');

    await pool.query(`UPDATE content_jobs SET run_at = (SELECT release_at FROM content_videos WHERE id = $1), for_release_at = (SELECT release_at FROM content_videos WHERE id = $1) WHERE video_id = $1 AND kind = 'release'`, [released.id]);
    await pool.query(`UPDATE content_jobs SET dedupe_key = 'release:' || video_id || ':' || (extract(epoch from for_release_at) * 1000)::bigint WHERE video_id = $1 AND kind = 'release'`, [released.id]);
    await runJobs();
    const title = 'Now available: Auto unlock lesson';
    assert.equal(await inboxCount(u.vip, title), 1);
    assert.equal(await inboxCount(u.vvip, title), 1);
    assert.equal(await inboxCount(u.free, title), 0, 'Free members are not told about VIP content');
    assert.equal(await inboxCount(u.pending, title), 0);
    assert.equal(await emailCount(u.vip, title), 1);
    assert.equal(await emailCount(u.quiet, title), 0, 'members who turned off email updates get no email');
    assert.equal(await inboxCount(u.quiet, title), 1, 'but still see it on the dashboard');
    const { rows: [job] } = await pool.query(`SELECT status, recipients FROM content_jobs WHERE video_id = $1 AND kind = 'release'`, [released.id]);
    assert.equal(job.status, 'done');
    // Running again, or forcing the job to run again, sends nothing new.
    await runJobs();
    await pool.query(`UPDATE content_jobs SET status = 'pending', run_at = now() WHERE video_id = $1 AND kind = 'release'`, [released.id]);
    await runJobs();
    assert.equal(await emailCount(u.vip, title), 1);
    assert.equal(await inboxCount(u.vip, title), 1);
  });

  await test('release email: title, description, release time, dashboard link, membership message, unsubscribe', async () => {
    const { jsonOutbox } = await import('../src/services/email.js');
    const mail = jsonOutbox.find((m) => m.subject === 'Now available: Auto unlock lesson' && m.to[0] === 'vid.vip@example.com');
    assert.ok(mail, 'the email was produced');
    assert.match(mail.html, /Auto unlock lesson/);
    assert.ok(mail.html.includes('How to grow.'));
    assert.match(mail.html, /Released: .*20\d\d/);
    assert.match(mail.html, /As a VIP member, you have full access/);
    assert.ok(mail.html.includes('href="http://localhost:5173/dashboard/videos"'));
    assert.ok(mail.html.includes('/unsubscribe?e='));
    assert.ok(String(mail.headers['list-unsubscribe'] || mail.headers['List-Unsubscribe']).includes('/api/public/unsubscribe?e='));
    const vvipMail = jsonOutbox.find((m) => m.subject === 'Now available: Auto unlock lesson' && m.to[0] === 'vid.vvip@example.com');
    assert.match(vvipMail.html, /As a VVIP member/);
    const { rows: [log] } = await pool.query(`SELECT status, notification_id FROM email_logs WHERE user_id = $1 AND subject = 'Now available: Auto unlock lesson'`, [u.vip]);
    assert.equal(log.status, 'sent');
    assert.ok(log.notification_id);
  });

  await test('reminders run before release; changing the time replaces them without duplicates', async () => {
    const v = await create({ title: 'Reminder lesson', notifications: { reminders: [1440, 60] } });
    let { rows: jobs } = await pool.query(`SELECT kind, offset_minutes, status FROM content_jobs WHERE video_id = $1 ORDER BY run_at`, [v.id]);
    assert.deepEqual(jobs.map((j) => `${j.kind}:${j.offset_minutes}:${j.status}`), ['reminder:1440:pending', 'reminder:60:pending', 'release:0:pending']);
    await pool.query(`UPDATE content_jobs SET run_at = now() - interval '1 second' WHERE video_id = $1 AND offset_minutes = 1440`, [v.id]);
    await runJobs();
    const title = 'Coming in 1 day: Reminder lesson';
    assert.equal(await inboxCount(u.vip, title), 1);
    assert.equal(await emailCount(u.vvip, title), 1);
    assert.equal(await inboxCount(u.free, title), 0);
    // Move the release 5 hours later: pending jobs are rebuilt, the sent reminder is not repeated.
    const later = lagos(new Date(v.release_at).getTime() + 5 * 3_600_000);
    expectStatus(await api('POST', `/api/admin/content-videos/${v.id}/schedule`, { token: admin, body: { release: later } }), 200);
    ({ rows: jobs } = await pool.query(`SELECT kind, offset_minutes, status FROM content_jobs WHERE video_id = $1 ORDER BY created_at, run_at`, [v.id]));
    assert.equal(jobs.filter((j) => j.status === 'pending').length, 3, 'new 24h, 1h and release jobs for the new time');
    assert.equal(jobs.filter((j) => j.status === 'done').length, 1);
    await runJobs();
    assert.equal(await inboxCount(u.vip, title), 1);
  });

  await test('notifications can be dashboard only, email only, or turned off per video', async () => {
    const mk = async (title, notifications) => {
      const v = await create({ title, notifications });
      await pool.query(`UPDATE content_jobs SET run_at = now() - interval '1 second' WHERE video_id = $1 AND kind = 'reminder' AND offset_minutes = 1440`, [v.id]);
      return v;
    };
    await mk('Dashboard only lesson', { email: false, reminders: [1440] });
    await mk('Email only lesson', { dashboard: false, reminders: [1440] });
    const off = await mk('Silent lesson', { enabled: false, reminders: [1440] });
    await runJobs();
    assert.equal(await inboxCount(u.vip, 'Coming in 1 day: Dashboard only lesson'), 1);
    assert.equal(await emailCount(u.vip, 'Coming in 1 day: Dashboard only lesson'), 0);
    assert.equal(await inboxCount(u.vip, 'Coming in 1 day: Email only lesson'), 0);
    assert.equal(await emailCount(u.vip, 'Coming in 1 day: Email only lesson'), 1);
    const { rows } = await pool.query(`SELECT kind FROM content_jobs WHERE video_id = $1`, [off.id]);
    assert.deepEqual(rows.map((r) => r.kind), ['release'], 'no reminders when notifications are off');
  });

  await test('unsubscribed members get no release emails; dashboard notice still arrives', async () => {
    await pool.query(`INSERT INTO email_suppressions (email, reason) VALUES ('vid.vvip@example.com', 'unsubscribed')`);
    const v = await create({ title: 'After unsubscribe lesson', notifications: { reminders: [1440] } });
    await pool.query(`UPDATE content_jobs SET run_at = now() - interval '1 second' WHERE video_id = $1 AND kind = 'reminder'`, [v.id]);
    await runJobs();
    assert.equal(await emailCount(u.vvip, 'Coming in 1 day: After unsubscribe lesson'), 0);
    assert.equal(await inboxCount(u.vvip, 'Coming in 1 day: After unsubscribe lesson'), 1);
    assert.equal(await emailCount(u.vip, 'Coming in 1 day: After unsubscribe lesson'), 1);
    await pool.query(`DELETE FROM email_suppressions WHERE email = 'vid.vvip@example.com'`);
  });

  await test('expiry locks the video again at the exact time, and can be extended or disabled', async () => {
    const v = await create({ title: 'Expiring lesson', release: { mode: 'now' } });
    expectStatus(await play(tVip, v.id), 200);
    await pool.query(`UPDATE content_videos SET expiry_mode = 'at', expires_at = now() + interval '1.5 seconds' WHERE id = $1`, [v.id]);
    expectStatus(await play(tVip, v.id), 200);
    await sleep(1800);
    const r = await play(tVip, v.id);
    expectStatus(r, 410);
    assert.equal(r.body.error, 'THIS CONTENT IS NO LONGER AVAILABLE.');
    assert.ok(!JSON.stringify(r.body).includes('youtube.com'));
    assert.equal((await itemFor(tVip, v.id)).phase, 'expired');
    expectStatus(await api('POST', `/api/admin/content-videos/${v.id}/expiry`, { token: admin, body: { mode: 'days', days: 30 } }), 200);
    expectStatus(await play(tVip, v.id), 200);
    const { rows: [row] } = await pool.query('SELECT release_at, expires_at FROM content_videos WHERE id = $1', [v.id]);
    assert.equal(new Date(row.expires_at) - new Date(row.release_at), 30 * 86_400_000);
    expectStatus(await api('POST', `/api/admin/content-videos/${v.id}/expiry`, { token: admin, body: { mode: 'none' } }), 200);
    assert.equal((await itemFor(tVip, v.id)).expires_at, null);
  });

  await test('limited access after first opening ends for that member only', async () => {
    const v = await create({ title: 'Window lesson', release: { mode: 'now' }, accessWindowHours: 1 });
    expectStatus(await play(tVip, v.id), 200);
    expectStatus(await play(tVvip, v.id), 200);
    await pool.query(`UPDATE content_video_views SET first_opened_at = now() - interval '2 hours' WHERE video_id = $1 AND user_id = $2`, [v.id, u.vip]);
    expectStatus(await play(tVip, v.id), 410);
    expectStatus(await play(tVvip, v.id), 200);
  });

  await test('pause, resume, lock and unlock', async () => {
    const v = await create({ title: 'Pausable lesson' });
    expectStatus(await api('POST', `/api/admin/content-videos/${v.id}/pause`, { token: admin }), 200);
    await pool.query(`UPDATE content_videos SET release_at = now() - interval '1 minute' WHERE id = $1`, [v.id]);
    assert.equal((await itemFor(tVip, v.id)).phase, 'paused');
    expectStatus(await play(tVip, v.id), 403);
    expectStatus(await api('POST', `/api/admin/content-videos/${v.id}/resume`, { token: admin }), 200);
    expectStatus(await play(tVip, v.id), 200);
    expectStatus(await api('POST', `/api/admin/content-videos/${v.id}/pause`, { token: admin }), 409);
    expectStatus(await api('POST', `/api/admin/content-videos/${v.id}/lock`, { token: admin }), 200);
    const r = await play(tVip, v.id);
    expectStatus(r, 403);
    assert.match(r.body.error, /locked/);
    expectStatus(await api('POST', `/api/admin/content-videos/${v.id}/unlock`, { token: admin }), 200);
    expectStatus(await play(tVip, v.id), 200);
    expectStatus(await api('POST', `/api/admin/content-videos/${v.id}/audience`, { token: admin, body: { audiences: ['free'] } }), 200);
    expectStatus(await play(tVip, v.id), 404);
    expectStatus(await play(tFree, v.id), 200);
  });

  await test('private Cloudinary video plays only through a signed URL, after the access check', async () => {
    const v = await create({ title: 'Private upload lesson', sourceType: 'upload', mediaAssetId: asset.id, externalUrl: null, release: { mode: 'now' } });
    assert.equal(v.protected, true);
    const data = await list(tVip);
    assert.ok(!JSON.stringify(data).includes('private-videos'), 'the file path never appears in lists');
    expectStatus(await play(tFree, v.id), 404);
    const r = await play(tVip, v.id);
    expectStatus(r, 200);
    assert.match(r.body.playback.url, /^https:\/\/res\.cloudinary\.com\/demo-cloud\/video\/authenticated\/s--[\w-]+--\/.*private-videos\/lesson-file\.mp4(\?.*)?$/);
    assert.equal(r.body.playback.protected, true);
    const p = await api('POST', `/api/member/content/${v.id}/progress`, { token: tVip, body: { progressPct: 95 } });
    expectStatus(p, 200);
    assert.ok(p.body.progress.completed_at);
    expectStatus(await api('POST', `/api/member/content/${v.id}/progress`, { token: tFree, body: { progressPct: 50 } }), 404);
    // External videos record an open, but no watch progress (YouTube does not report it to us).
    const ext = await api('POST', `/api/member/content/${released.id}/progress`, { token: tVip, body: { progressPct: 80 } });
    expectStatus(ext, 200);
    assert.equal(ext.body.progress, null);
  });

  await test('series: reorder, drip schedule, pause and resume the whole series', async () => {
    const s = await api('POST', '/api/admin/content-series', { token: admin, body: { title: 'Business Growth Course' } });
    expectStatus(s, 201);
    const sid = s.body.series.id;
    const ids = [];
    for (const n of [1, 2, 3]) ids.push((await create({ title: `Course lesson ${n}`, seriesId: sid, audiences: ['everyone'], action: 'draft' })).id);
    expectStatus(await api('POST', `/api/admin/content-series/${sid}/order`, { token: admin, body: { videoIds: [ids[2], ids[0], ids[1]] } }), 200);
    expectStatus(await api('POST', `/api/admin/content-series/${sid}/order`, { token: admin, body: { videoIds: [ids[0]] } }), 400);
    const start = inDays(2);
    const d = await api('POST', `/api/admin/content-series/${sid}/drip`, { token: admin, body: { start, interval: 'daily' } });
    expectStatus(d, 200);
    assert.deepEqual(d.body.schedule.map((x) => x.id), [ids[2], ids[0], ids[1]]);
    const times = d.body.schedule.map((x) => new Date(x.release_at).getTime());
    assert.equal(times[1] - times[0], 86_400_000);
    assert.equal(times[2] - times[1], 86_400_000);
    assert.equal(times[0], zonedTimeToUtc(start).getTime());
    const detail = await api('GET', `/api/admin/content-series/${sid}`, { token: admin });
    assert.deepEqual(detail.body.lessons.map((l) => l.lesson_number), [1, 2, 3]);
    const member = await list(tFree);
    assert.equal(member.series.find((x) => x.id === sid).lessons, 3);
    assert.ok(member.items.filter((x) => x.series_id === sid).every((x) => x.phase === 'scheduled' && x.release_at));
    // Pause the series; a release time that passes during the pause does not unlock.
    expectStatus(await api('POST', `/api/admin/content-series/${sid}/pause`, { token: admin }), 200);
    await pool.query(`UPDATE content_videos SET release_at = now() - interval '1 minute' WHERE id = $1`, [ids[2]]);
    expectStatus(await play(tFree, ids[2]), 403);
    expectStatus(await api('POST', `/api/admin/content-series/${sid}/resume`, { token: admin }), 200);
    expectStatus(await play(tFree, ids[2]), 200);
    expectStatus(await play(tFree, ids[0]), 403);
  });

  await test('restart recovery: jobs live in the database and resume without double-sending', async () => {
    const v = await create({ title: 'Restart lesson' });
    // A due release job, and a "crash" in the middle of sending: notification half delivered, job stuck running.
    await pool.query(`UPDATE content_videos SET release_at = now() - interval '5 minutes' WHERE id = $1`, [v.id]);
    const key = `release:${v.id}:restart-test`;
    await pool.query(
      `UPDATE content_jobs SET status = 'running', started_at = now() - interval '20 minutes', dedupe_key = $2,
              for_release_at = (SELECT release_at FROM content_videos WHERE id = $1), run_at = now() - interval '5 minutes'
        WHERE video_id = $1 AND kind = 'release'`,
      [v.id, key],
    );
    const { rows: [n] } = await pool.query(
      `INSERT INTO notifications (title, body, category, audience, status, trigger_key, send_email)
       VALUES ('Now available: Restart lesson', 'x', 'content_release', 'custom', 'sending', $1, true) RETURNING id`,
      [key],
    );
    await pool.query(`INSERT INTO user_notifications (notification_id, user_id) VALUES ($1, $2)`, [n.id, u.vip]);
    await pool.query(`INSERT INTO email_logs (user_id, notification_id, to_email, subject, status) VALUES ($1, $2, 'vid.vip@example.com', 'Now available: Restart lesson', 'sent')`, [u.vip, n.id]);
    const r = await runJobs();
    assert.ok(r.recovered >= 1);
    const { rows: [job] } = await pool.query(`SELECT status FROM content_jobs WHERE dedupe_key = $1`, [key]);
    assert.equal(job.status, 'done');
    assert.equal(await emailCount(u.vip, 'Now available: Restart lesson'), 1, 'the member emailed before the crash is not emailed again');
    assert.equal(await emailCount(u.vvip, 'Now available: Restart lesson'), 1, 'the rest are emailed once');
    assert.equal(await inboxCount(u.vvip, 'Now available: Restart lesson'), 1);
  });

  await test('analytics are real: opens, player progress and external clicks are counted separately', async () => {
    const r = await api('GET', '/api/admin/content-analytics', { token: admin });
    expectStatus(r, 200);
    const { rows: [t] } = await pool.query(`SELECT count(*)::int AS n FROM content_videos`);
    assert.equal(r.body.totals.total, t.n);
    const priv = r.body.videos.find((x) => x.title === 'Private upload lesson');
    assert.equal(priv.opened, 1);
    assert.equal(priv.player_viewers, 1);
    assert.equal(priv.completed, 1);
    assert.equal(priv.opened_vip, 1);
    const ext = r.body.videos.find((x) => x.title === 'Auto unlock lesson');
    assert.equal(ext.external_clicks, 1);
    assert.equal(ext.avg_progress, null, 'no made-up progress for external videos');
    const { rows: [views] } = await pool.query(`SELECT count(*)::int AS n FROM content_video_views`);
    assert.equal(r.body.videos.reduce((a, v) => a + v.opened, 0), views.n);
    const vip = await api('GET', '/api/admin/content-analytics?audience=vvip', { token: admin });
    assert.ok(vip.body.videos.every((v) => v.audiences.includes('vvip')));
    const future = await api('GET', '/api/admin/content-analytics?from=2099-01-01', { token: admin });
    assert.equal(future.body.videos.reduce((a, v) => a + v.opened, 0), 0);
  });

  await test('duplicate and delete (delete needs confirmation) are audit logged', async () => {
    const v = await create({ title: 'Lesson to copy' });
    const dup = await api('POST', `/api/admin/content-videos/${v.id}/duplicate`, { token: admin });
    expectStatus(dup, 201);
    assert.equal(dup.body.video.status, 'draft');
    assert.equal(dup.body.video.title, 'Lesson to copy (copy)');
    expectStatus(await api('DELETE', `/api/admin/content-videos/${v.id}`, { token: admin, body: {} }), 400);
    expectStatus(await api('DELETE', `/api/admin/content-videos/${v.id}`, { token: admin, body: { confirm: true } }), 200);
    expectStatus(await play(tVip, v.id), 404);
    const logs = await api('GET', '/api/admin/audit-logs?search=content&limit=200', { token: admin });
    const actions = logs.body.items.map((i) => i.action);
    for (const a of ['content.published', 'content.deleted', 'content.duplicated', 'content.locked', 'content.release_paused', 'content_series.drip_scheduled']) {
      assert.ok(actions.includes(a), `missing audit entry ${a}`);
    }
    assert.ok(logs.body.items.every((i) => i.actor_email === 'admin@example.com'));
  });
}

// ============================================================ Feature catalogue (open and locked cards)
console.log('Feature catalogue');
{
  await test('Ghost AI management: Super Admin can organize folders and manage draft agent listings', async () => {
    const marketplaceMember = await register('Marketplace Member', 'marketplace.member@example.com');
    expectStatus(await api('GET', '/api/admin/ghost-ai/agents', { token: marketplaceMember }), 403);
    const root = await api('POST', '/api/admin/ghost-ai/folders', { token: admin, body: { name: 'Business', slug: 'business' } });
    expectStatus(root, 201);
    const child = await api('POST', '/api/admin/ghost-ai/folders', { token: admin, body: { name: 'Research', slug: 'business-research', parent_folder_id: root.body.item.id } });
    expectStatus(child, 201);
    expectStatus(await api('PATCH', `/api/admin/ghost-ai/folders/${root.body.item.id}`, { token: admin, body: { parent_folder_id: child.body.item.id } }), 400);

    const draft = await api('POST', '/api/admin/ghost-ai/agents', { token: admin, body: {
      folder_id: child.body.item.id, slug: 'market-research-test', name: 'Market Research Test', description: 'Draft listing',
      capabilities: ['Summarize sources'], execution_config: { mode: 'private' }, price_minor: 1500000, currency: 'NGN', billing_period: 'monthly',
    } });
    expectStatus(draft, 201);
    assert.equal(draft.body.item.status, 'draft');
    assert.equal(draft.body.item.backend_agent_id, null);
    expectStatus(await api('PATCH', `/api/admin/ghost-ai/agents/${draft.body.item.id}`, { token: admin, body: { status: 'published' } }), 400);
    const completedDraft = await api('PATCH', `/api/admin/ghost-ai/agents/${draft.body.item.id}`, { token: admin, body: { status: 'draft', backend_agent_id: 'engine:market-research', system_prompt: 'Use trusted sources to conduct careful research.' } });
    expectStatus(completedDraft, 200);
    const published = await api('POST', '/api/admin/ghost-ai/brain/setup/publish', { token: admin, body: { agent_id: draft.body.item.id, plans: ['basic', 'pro', 'premium'] } });
    expectStatus(published, 200);
    assert.deepEqual(published.body.plans, ['basic', 'pro', 'premium']);
    assert.equal(published.body.item.status, 'published');
    const planAssignments = await pool.query('SELECT code FROM studio_plan_agents WHERE agent_id=$1 ORDER BY code', [draft.body.item.id]);
    assert.deepEqual(planAssignments.rows.map((row) => row.code), ['basic', 'premium', 'pro']);
    const publishedAgents = (await api('GET', '/api/admin/ghost-ai/agents?status=published', { token: admin })).body.items;
    assert.deepEqual(publishedAgents.map(a=>a.name).sort(), ['Business planner','Market Research Test','Writing assistant']);
    const catalog = await api('GET', '/api/member/agents', { token: marketplaceMember });
    expectStatus(catalog, 200);
    assert.deepEqual(catalog.body.items.map(a=>a.name).sort(), ['Business planner','Market Research Test','Writing assistant']);
    assert.ok(catalog.body.items.every(a=>!('backend_agent_id' in a) && !('execution_config' in a)));
    expectStatus(await api('PUT', `/api/admin/ghost-ai/agents/${draft.body.item.id}/questionnaire`, { token: admin, body: { title: 'Setup', status: 'published', questions: [] } }), 400);
    const questionnaire = await api('PUT', `/api/admin/ghost-ai/agents/${draft.body.item.id}/questionnaire`, { token: admin, body: {
      title: 'Research setup', description: 'Tell the agent what to investigate.', status: 'published', questions: [
        { field_type: 'short_text', title: 'Industry', is_required: true, sort_order: 0 },
        { field_type: 'multiple_choice', title: 'Sources', answer_options: ['News', 'Reports'], conditional_visibility: { dependsOn: 'industry' }, sort_order: 10 },
      ],
    } });
    expectStatus(questionnaire, 200);
    assert.equal(questionnaire.body.questionnaire.status, 'published');
    assert.equal(questionnaire.body.questions.length, 2);
    assert.equal((await api('GET', `/api/admin/ghost-ai/agents/${draft.body.item.id}/questionnaire`, { token: admin })).body.questions[1].field_type, 'multiple_choice');

    expectStatus(await api('DELETE', `/api/admin/ghost-ai/agents/${draft.body.item.id}`, { token: admin }), 200);
    expectStatus(await api('DELETE', `/api/admin/ghost-ai/folders/${child.body.item.id}`, { token: admin }), 200);
    expectStatus(await api('DELETE', `/api/admin/ghost-ai/folders/${root.body.item.id}`, { token: admin }), 200);
  });

  await test('ChatGPT OAuth discovery, CIMD, PKCE, refresh rotation, Streamable HTTP and revocation', async () => {
    const member = await register('MCP User', 'mcp.user@example.com');
    await pool.query("INSERT INTO studio_passes(user_id,kind,plan,ends) SELECT u.id,'mcp',to_jsonb(p),now()+interval '1 day' FROM users u CROSS JOIN studio_plans p WHERE p.code='remote' AND u.email='mcp.user@example.com'");
    const authMetadata = await api('GET', '/.well-known/oauth-authorization-server');
    expectStatus(authMetadata, 200);
    assert.equal(authMetadata.body.issuer, 'http://localhost:4000');
    assert.equal(authMetadata.body.authorization_endpoint, 'http://localhost:4000/api/oauth/authorize');
    assert.equal(authMetadata.body.token_endpoint, 'http://localhost:4000/api/oauth/token');
    assert.equal(authMetadata.body.authorization_response_iss_parameter_supported, true);
    assert.equal(authMetadata.body.client_id_metadata_document_supported, true);
    assert.ok(authMetadata.body.code_challenge_methods_supported.includes('S256'));
    assert.deepEqual(authMetadata.body.token_endpoint_auth_methods_supported, ['none']);

    const resource = 'http://localhost:4000/mcp';
    const protectedMetadata = await api('GET', '/.well-known/oauth-protected-resource/mcp');
    expectStatus(protectedMetadata, 200);
    assert.equal(protectedMetadata.body.resource, resource);
    assert.deepEqual(protectedMetadata.body.authorization_servers, [authMetadata.body.issuer]);
    const unauthenticated = await api('POST', '/mcp', { body: { jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: '2025-03-26' } } });
    expectStatus(unauthenticated, 401);
    assert.match(unauthenticated.headers.get('www-authenticate'), /resource_metadata="http:\/\/localhost:4000\/\.well-known\/oauth-protected-resource\/mcp"/);
    expectStatus(await api('GET', '/mcp'), 405);

    const registered = await api('POST', '/api/oauth/register', { body: {
      client_name: 'MCP Integration Test', redirect_uris: ['http://localhost:4321/callback'],
    } });
    expectStatus(registered, 201);
    const verifier = crypto.randomBytes(32).toString('base64url');
    const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
    const authorizationRedirect = await api('GET', `/api/oauth/authorize?${new URLSearchParams({
      client_id: registered.body.client_id, redirect_uri: 'http://localhost:4321/callback', response_type: 'code', resource,
      code_challenge: challenge, code_challenge_method: 'S256', state: 'chatgpt-state', scope: 'agents:read agents:run',
    })}`, { redirect: 'manual' });
    expectStatus(authorizationRedirect, 302);
    const consentUrl = new URL(authorizationRedirect.headers.get('location'));
    assert.equal(consentUrl.pathname, '/oauth/authorize');
    assert.equal(consentUrl.searchParams.get('resource'), resource);
    assert.equal(consentUrl.searchParams.get('state'), 'chatgpt-state');
    const consent = await api('POST', '/api/oauth/authorize', { token: member, body: {
      client_id: registered.body.client_id, redirect_uri: 'http://localhost:4321/callback', resource,
      code_challenge: challenge, code_challenge_method: 'S256', state: 'chatgpt-state', approved: true,
    } });
    expectStatus(consent, 200);
    const callback = new URL(consent.body.redirect);
    assert.equal(callback.searchParams.get('state'), 'chatgpt-state');
    assert.equal(callback.searchParams.get('iss'), authMetadata.body.issuer);
    const wrongResource = await api('POST', '/api/oauth/token', { body: {
      grant_type: 'authorization_code', client_id: registered.body.client_id,
      redirect_uri: 'http://localhost:4321/callback', code: callback.searchParams.get('code'), code_verifier: verifier,
      resource: 'http://localhost:4000/not-mcp',
    } });
    expectStatus(wrongResource, 400);
    const token = await api('POST', '/api/oauth/token', { body: {
      grant_type: 'authorization_code', client_id: registered.body.client_id,
      redirect_uri: 'http://localhost:4321/callback', code: callback.searchParams.get('code'), code_verifier: verifier, resource,
    } });
    expectStatus(token, 200);
    assert.ok(token.body.refresh_token);
    expectStatus(await api('POST', '/api/oauth/token', { body: {
      grant_type: 'authorization_code', client_id: registered.body.client_id,
      redirect_uri: 'http://localhost:4321/callback', code: callback.searchParams.get('code'), code_verifier: verifier, resource,
    } }), 400);
    const streamHeaders = { Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': '2025-03-26' };
    const initialized = await api('POST', '/mcp', { token: token.body.access_token, headers: streamHeaders, body: { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } } });
    expectStatus(initialized, 200);
    assert.match(initialized.headers.get('content-type'), /application\/json/);
    const tools = await api('POST', '/mcp', { token: token.body.access_token, headers: streamHeaders, body: { jsonrpc: '2.0', id: 2, method: 'tools/list' } });
    expectStatus(tools, 200);
    assert.ok(tools.body.result.tools.some((tool) => tool.name === 'run_agent'));
    assert.ok(tools.body.result.tools.every((tool) => tool._meta.securitySchemes.some((scheme) => scheme.type === 'oauth2')));
    expectStatus(await api('POST', '/mcp', { token: token.body.access_token, headers: { Accept: 'application/json' }, body: { jsonrpc: '2.0', id: 2.5, method: 'tools/list' } }), 406);
    const refreshed = await api('POST', '/api/oauth/token', {
      raw: new URLSearchParams({ grant_type: 'refresh_token', client_id: registered.body.client_id, refresh_token: token.body.refresh_token, resource }).toString(),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    });
    expectStatus(refreshed, 200);
    assert.notEqual(refreshed.body.refresh_token, token.body.refresh_token);
    expectStatus(await api('POST', '/api/oauth/token', { body: { grant_type: 'refresh_token', client_id: registered.body.client_id, refresh_token: token.body.refresh_token, resource } }), 400);
    expectStatus(await api('POST', '/mcp', { token: refreshed.body.access_token, headers: streamHeaders, body: { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'list_available_agents', arguments: {} } } }), 200);

    // ChatGPT's current CIMD path skips /register. Stub only the public ChatGPT document
    // fetch, then exercise authorization, consent and code exchange through the real routes.
    const cimdUrl = 'https://chatgpt.com/oauth/client.json';
    const actualFetch = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const url = typeof input === 'string' || input instanceof URL ? String(input) : input.url;
      if (url === cimdUrl) return new Response(JSON.stringify({
        client_id: cimdUrl, client_name: 'ChatGPT', client_uri: 'https://chatgpt.com',
        redirect_uris: ['https://chatgpt.com/connector_platform_oauth_redirect'],
        token_endpoint_auth_methods_supported: ['none', 'private_key_jwt'], token_endpoint_auth_method: 'private_key_jwt',
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      return actualFetch(input, init);
    };
    try {
      const cimdVerifier = crypto.randomBytes(32).toString('base64url');
      const cimdChallenge = crypto.createHash('sha256').update(cimdVerifier).digest('base64url');
      const cimdAuthorization = await api('GET', `/api/oauth/authorize?${new URLSearchParams({
        client_id: cimdUrl, redirect_uri: 'https://chatgpt.com/connector_platform_oauth_redirect', response_type: 'code', resource,
        code_challenge: cimdChallenge, code_challenge_method: 'S256', state: 'cimd-state',
      })}`, { redirect: 'manual' });
      expectStatus(cimdAuthorization, 302);
      const cimdConsent = new URL(cimdAuthorization.headers.get('location'));
      const consentResult = await api('POST', '/api/oauth/authorize', { token: member, body: {
        client_id: cimdUrl, redirect_uri: 'https://chatgpt.com/connector_platform_oauth_redirect', resource,
        code_challenge: cimdChallenge, code_challenge_method: 'S256', state: cimdConsent.searchParams.get('state'), approved: true,
      } });
      expectStatus(consentResult, 200);
      const cimdCallback = new URL(consentResult.body.redirect);
      assert.equal(cimdCallback.searchParams.get('iss'), authMetadata.body.issuer);
      const cimdToken = await api('POST', '/api/oauth/token', {
        raw: new URLSearchParams({
          grant_type: 'authorization_code', client_id: cimdUrl, redirect_uri: 'https://chatgpt.com/connector_platform_oauth_redirect',
          code: cimdCallback.searchParams.get('code'), code_verifier: cimdVerifier, resource,
        }).toString(),
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      });
      expectStatus(cimdToken, 200);
      assert.equal(cimdToken.headers.get('cache-control'), 'no-store');
      assert.equal(cimdToken.headers.get('pragma'), 'no-cache');
      expectStatus(await api('POST', '/mcp', { token: cimdToken.body.access_token, headers: streamHeaders, body: { jsonrpc: '2.0', id: 4, method: 'tools/list' } }), 200);
    } finally { globalThis.fetch = actualFetch; }

    expectStatus(await api('POST', '/api/mcp/claude', { token: token.body.access_token, body: { jsonrpc: '2.0', id: 5, method: 'tools/list' } }), 401);
    const claudeVerifier = crypto.randomBytes(32).toString('base64url');
    const claudeChallenge = crypto.createHash('sha256').update(claudeVerifier).digest('base64url');
    const claudeResource = 'http://localhost:4000/api/mcp/claude';
    const claudeConsent = await api('POST', '/api/oauth/authorize', { token: member, body: {
      client_id: registered.body.client_id, redirect_uri: 'http://localhost:4321/callback', resource: claudeResource,
      code_challenge: claudeChallenge, code_challenge_method: 'S256', state: 'claude-state', approved: true,
    } });
    expectStatus(claudeConsent, 200);
    const claudeCode = new URL(claudeConsent.body.redirect).searchParams.get('code');
    const claudeToken = await api('POST', '/api/oauth/token', { body: {
      grant_type: 'authorization_code', client_id: registered.body.client_id,
      redirect_uri: 'http://localhost:4321/callback', code: claudeCode, code_verifier: claudeVerifier, resource: claudeResource,
    } });
    expectStatus(claudeToken, 200);
    const claudeTools = await api('POST', '/api/mcp/claude', { token: claudeToken.body.access_token, headers: streamHeaders, body: { jsonrpc: '2.0', id: 5, method: 'tools/list' } });
    expectStatus(claudeTools, 200);
    assert.ok(claudeTools.body.result.tools.some((tool) => tool.name === 'retrieve_agent_results'));
    const claudeList = await api('POST', '/api/mcp/claude', { token: claudeToken.body.access_token, headers: streamHeaders, body: { jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'list_available_agents', arguments: {} } } });
    expectStatus(claudeList, 200);
    assert.equal(claudeList.body.result.isError, false);
    const claudeMetadata = await api('GET', '/.well-known/oauth-protected-resource/api/mcp/claude');
    expectStatus(claudeMetadata, 200);
    assert.equal(claudeMetadata.body.resource, claudeResource);
    const conns = await api('GET', '/api/oauth/connections', { token: member });
    expectStatus(conns, 200);
    const connections = conns.body.items.filter((c) => c.provider === 'chatgpt');
    assert.ok(connections.length >= 2);
    for (const connection of connections) expectStatus(await api('DELETE', `/api/oauth/connections/${connection.id}`, { token: member }), 200);
    expectStatus(await api('POST', '/mcp', { token: token.body.access_token, headers: streamHeaders, body: { jsonrpc: '2.0', id: 6, method: 'tools/list' } }), 401);
  });

  await test('Paid agent subscription uses server pricing, verified payment, activation and cancellation', async () => {
    const customer = await register('Agent Subscriber', 'agent.subscriber@example.com');
    const created = await api('POST', '/api/admin/ghost-ai/agents', { token: admin, body: {
      slug: 'paid-agent-test', name: 'Paid Agent Test', description: 'Paid test agent', backend_agent_id: 'test-engine:paid',
      system_prompt: 'Help with the test task.', price_minor: 2500, currency: 'NGN', billing_period: 'monthly', status: 'published',
    } });
    expectStatus(created, 201);
    const checkout = await api('POST', `/api/member/agents/${created.body.item.id}/checkout`, { token: customer, body: { period: 'monthly' } });
    expectStatus(checkout, 201);
    assert.ok(checkout.body.authorizationUrl.includes(checkout.body.reference));
    verifyOverrides.set(checkout.body.reference, { subscription_code: 'SUB_test_1', email_token: 'cancel-secret', customer: { customer_code: 'CUS_test_1' } });
    const verified = await api('GET', `/api/payments/agent/verify/${checkout.body.reference}`, { token: customer });
    expectStatus(verified, 200);
    assert.equal(verified.body.paid, true);
    const subscriptions = await api('GET', '/api/member/agent-subscriptions', { token: customer });
    expectStatus(subscriptions, 200);
    const subscription = subscriptions.body.items.find((s) => s.agent_id === created.body.item.id);
    assert.equal(subscription.status, 'active');
    assert.equal(Number(subscription.price_minor), 2500);
    await pool.query('UPDATE studio_policy SET byok=true');
    const providerSaved = await api('PUT', `/api/member/agent-subscriptions/${subscription.id}/model-provider`, { token: customer, body: { provider: 'anthropic', model: 'claude-test-model', api_key: 'anthropic-test-key-12345' } });
    expectStatus(providerSaved, 403);
    assert.equal((await pool.query('SELECT 1 FROM ai_agent_model_credentials WHERE subscription_id=$1', [subscription.id])).rowCount,0);
    const providerSetting = await api('GET', `/api/member/agent-subscriptions/${subscription.id}/model-provider`, { token: customer });
    expectStatus(providerSetting, 200);
    assert.deepEqual(providerSetting.body,{configured:false,byok:false});
    await api('POST', `/api/member/agents/${created.body.item.id}/activate`, { token: customer, body: {} });
    const run = await api('POST', `/api/member/agents/${created.body.item.id}/run`, { token: customer, body: { task: 'Make a short plan.' } });
    expectStatus(run, 202);
    const cancel = await api('POST', `/api/member/agent-subscriptions/${subscription.id}/cancel`, { token: customer, body: {} });
    expectStatus(cancel, 200);
    assert.equal(cancel.body.item.cancel_at_period_end, true);
  });

  const idOf = async (email) => (await pool.query('SELECT id FROM users WHERE email = $1', [email])).rows[0].id;
  const setTier = (id, t, status = 'active') => api('PATCH', `/api/admin/users/${id}/membership`, { token: admin, body: { tier: t, status, notify: false } });
  const setVvip = (enabled) => api('PATCH', '/api/admin/features/vvip_purchase', { token: admin, body: { enabled } });
  const catalogue = async (token) => { const r = await api('GET', '/api/member/features', { token }); expectStatus(r, 200); return r.body; };
  const card = (cat, title) => cat.groups.flatMap((g) => g.items).find((i) => i.title === title);
  const tiersShown = (cat) => cat.groups.map((g) => g.tier);
  const wasVvipOn = (await pool.query(`SELECT enabled FROM feature_settings WHERE feature_key = 'vvip_purchase'`)).rows[0].enabled;

  const fFree = await register('Cat Free', 'cat.free@example.com');
  const fVip = await register('Cat Vip', 'cat.vip@example.com');
  const fVvip = await register('Cat Vvip', 'cat.vvip@example.com');
  const fSusp = await register('Cat Suspended', 'cat.susp@example.com');
  expectStatus(await setTier(await idOf('cat.vip@example.com'), 'vip'), 200);
  expectStatus(await setTier(await idOf('cat.vvip@example.com'), 'vvip'), 200);
  expectStatus(await setTier(await idOf('cat.susp@example.com'), 'vip', 'suspended'), 200);

  await test('Free member sees Free cards open and VIP cards locked with the ₦10,000 upgrade', async () => {
    expectStatus(await setVvip(false), 200);
    const cat = await catalogue(fFree);
    assert.deepEqual(tiersShown(cat), ['free', 'vip']);
    const open = card(cat, 'Training videos');
    assert.equal(open.status, 'available');
    assert.equal(open.link_path, '/dashboard/library');
    for (const t of ['VIP practical training', 'VIP private coaching sessions', 'VIP welcome video', 'VIP training recordings', 'VIP WhatsApp community']) {
      const c = card(cat, t);
      assert.ok(c, `missing card ${t}`);
      assert.equal(c.status, 'locked');
      assert.equal(c.link_path, null, 'a locked card must not carry a link');
      assert.equal(c.upgrade.tier, 'vip');
      assert.equal(c.upgrade.price_naira, 10000);
      assert.equal(c.upgrade.purchasable, true);
      assert.ok(c.description && c.benefits.length);
    }
  });

  await test('VVIP cards stay hidden from everyone until VVIP is activated', async () => {
    for (const t of [fFree, fVip, fSusp]) {
      const cat = await catalogue(t);
      assert.ok(!tiersShown(cat).includes('vvip'));
      assert.equal(card(cat, 'VVIP exclusive training'), undefined);
      assert.equal(JSON.stringify(cat).includes('VVIP community'), false);
    }
    // A member who already has VVIP still sees their own features.
    const own = await catalogue(fVvip);
    assert.equal(card(own, 'VVIP exclusive training').status, 'available');
    // And payment is refused while VVIP is inactive.
    expectStatus(await api('POST', '/api/payments/initialize', { token: fFree, body: { tier: 'vvip' } }), 403);
  });

  await test('after activation Free and VIP members see VVIP cards locked at ₦325,000', async () => {
    expectStatus(await setVvip(true), 200);
    const free = await catalogue(fFree);
    assert.deepEqual(tiersShown(free), ['free', 'vip', 'vvip']);
    for (const t of ['VVIP exclusive training', 'VVIP practical sessions', 'VVIP premium resources', 'VVIP community']) {
      const c = card(free, t);
      assert.equal(c.status, 'locked');
      assert.equal(c.link_path, null);
      assert.equal(c.upgrade.tier, 'vvip');
      assert.equal(c.upgrade.price_naira, 325000);
      assert.equal(c.upgrade.purchasable, true);
    }
    const vip = await catalogue(fVip);
    assert.equal(card(vip, 'VIP practical training').status, 'available');
    assert.equal(card(vip, 'VIP practical training').upgrade, null);
    assert.equal(card(vip, 'VVIP community').status, 'locked');
    assert.equal(card(vip, 'VVIP community').upgrade.price_naira, 325000);
    const vvip = await catalogue(fVvip);
    assert.ok(vvip.groups.flatMap((g) => g.items).every((i) => i.status === 'available'));
  });

  await test('a suspended membership is treated as Free', async () => {
    const cat = await catalogue(fSusp);
    assert.equal(cat.tier, 'free');
    assert.equal(card(cat, 'VIP practical training').status, 'locked');
  });

  await test('the catalogue never contains protected links', async () => {
    await pool.query(`UPDATE website_settings SET value = jsonb_set(value, '{vip}', '{"active": true, "url": "https://chat.whatsapp.com/SECRETVIP"}') WHERE setting_key = 'community'`);
    const text = JSON.stringify(await catalogue(fFree));
    assert.equal(text.includes('SECRETVIP'), false);
    assert.equal(/meeting_link|https:\/\/chat\.whatsapp|video_url|file_url/.test(text), false);
    expectStatus(await api('GET', '/api/member/features'), 401);
  });

  await test('Super Admin controls cards: edit, hide, coming soon, add, reorder, delete', async () => {
    expectStatus(await api('GET', '/api/admin/feature-cards', { token: fVip }), 403);
    const all = (await api('GET', '/api/admin/feature-cards', { token: admin })).body.items;
    const coaching = all.find((i) => i.card_key === 'vip_coaching');
    const body = (c, patch) => ({ title: c.title, description: c.description, benefits: c.benefits, icon: c.icon, image_url: c.image_url,
      required_tier: c.required_tier, permission_key: c.permission_key, link_path: c.link_path, is_visible: c.is_visible, is_active: c.is_active, ...patch });

    expectStatus(await api('PUT', `/api/admin/feature-cards/${coaching.id}`, { token: admin, body: body(coaching, { title: 'One-to-one coaching', description: 'Edited.' }) }), 200);
    assert.equal(card(await catalogue(fFree), 'One-to-one coaching').description, 'Edited.');

    expectStatus(await api('PUT', `/api/admin/feature-cards/${coaching.id}`, { token: admin, body: body(coaching, { is_visible: false }) }), 200);
    assert.equal(card(await catalogue(fFree), 'VIP private coaching sessions'), undefined);
    assert.equal(card(await catalogue(fFree), 'One-to-one coaching'), undefined);

    expectStatus(await api('PUT', `/api/admin/feature-cards/${coaching.id}`, { token: admin, body: body(coaching, { is_active: false }) }), 200);
    const soon = card(await catalogue(fVip), coaching.title);
    assert.equal(soon.status, 'coming_soon');
    assert.equal(soon.link_path, null);

    // Outside links and unknown permissions are refused.
    expectStatus(await api('PUT', `/api/admin/feature-cards/${coaching.id}`, { token: admin, body: body(coaching, { link_path: 'https://zoom.us/j/123' }) }), 400);
    expectStatus(await api('POST', '/api/admin/feature-cards', { token: admin, body: { title: 'Bad', required_tier: 'vip', permission_key: 'nope' } }), 400);

    const created = await api('POST', '/api/admin/feature-cards', { token: admin, body: { title: 'VIP masterclass', description: 'Monthly masterclass.', benefits: ['Live Q&A'], icon: 'star', required_tier: 'vip', link_path: '/dashboard/program' } });
    expectStatus(created, 201);
    const mc = card(await catalogue(fFree), 'VIP masterclass');
    assert.equal(mc.status, 'locked');
    assert.equal(mc.upgrade.price_naira, 10000);

    const vipIds = (await api('GET', '/api/admin/feature-cards', { token: admin })).body.items.map((i) => i.id);
    const reordered = [created.body.item.id, ...vipIds.filter((x) => x !== created.body.item.id)];
    expectStatus(await api('POST', '/api/admin/feature-cards/order', { token: admin, body: { ids: reordered } }), 200);
    const vipGroup = (await catalogue(fFree)).groups.find((g) => g.tier === 'vip');
    assert.equal(vipGroup.items[0].title, 'VIP masterclass');

    expectStatus(await api('DELETE', `/api/admin/feature-cards/${coaching.id}`, { token: admin, body: { confirm: true } }), 400); // built-in: hide instead
    expectStatus(await api('DELETE', `/api/admin/feature-cards/${created.body.item.id}`, { token: admin, body: {} }), 400); // needs confirmation
    expectStatus(await api('DELETE', `/api/admin/feature-cards/${created.body.item.id}`, { token: admin, body: { confirm: true } }), 200);
    assert.equal(card(await catalogue(fFree), 'VIP masterclass'), undefined);

    const logs = await api('GET', '/api/admin/audit-logs?search=feature_card&limit=50', { token: admin });
    const actions = logs.body.items.map((i) => i.action);
    for (const a of ['feature_card.updated', 'feature_card.created', 'feature_card.reordered', 'feature_card.deleted']) assert.ok(actions.includes(a), `missing ${a}`);
  });

  expectStatus(await setVvip(wasVvipOn), 200);
}

// ============================================================ Web push (OneSignal)
console.log('Web push notifications (OneSignal)');
{
  const xidOf = async (email) => (await pool.query('SELECT push_external_id::text AS x FROM users WHERE email = $1', [email])).rows[0].x;
  const idOf = async (email) => (await pool.query('SELECT id FROM users WHERE email = $1', [email])).rows[0].id;
  const pushesTo = (xid) => pushes.filter((p) => p.include_aliases?.external_id?.includes(xid));
  const pFree = await register('Pia Free', 'pia.push@example.com');
  const pVip = await register('Val Vip', 'val.push@example.com');
  const pReview = await register('Rex Review', 'rex.push@example.com');
  for (const e of ['pia.push@example.com', 'val.push@example.com', 'rex.push@example.com']) subscribedIds.add(await xidOf(e));

  await test('push settings need sign-in and give a random push ID, not the email or account id', async () => {
    expectStatus(await api('GET', '/api/push/me'), 401);
    const r = await api('GET', '/api/push/me', { token: pFree });
    expectStatus(r, 200);
    assert.match(r.body.externalId, /^[0-9a-f-]{36}$/);
    assert.notEqual(r.body.externalId, await idOf('pia.push@example.com'));
    assert.ok(!r.body.externalId.includes('@'));
    assert.deepEqual(r.body.categories, ['offers', 'payments', 'account', 'rewards', 'announcements'], 'promotional is opt-in');
    assert.deepEqual(r.body.options.map((o) => o.key), ['offers', 'payments', 'account', 'rewards', 'announcements', 'promotional']);
    assert.equal(r.body.serverReady, true);
  });

  await test('no endpoint leaks the OneSignal REST API key', async () => {
    for (const [path, token] of [['/api/public/site'], ['/api/push/me', pFree], ['/api/admin/push/status', admin], ['/api/auth/me', pFree]]) {
      const r = await api('GET', path, { token });
      assert.ok(!JSON.stringify(r.body).includes(ONESIGNAL_KEY), `key found in ${path}`);
    }
  });

  await test('members choose categories; unknown categories are rejected; choices reach OneSignal as tags', async () => {
    expectStatus(await api('PUT', '/api/push/me', { token: pFree, body: { categories: ['offers', 'hacking'] } }), 400);
    const r = await api('PUT', '/api/push/me', { token: pFree, body: { categories: ['offers', 'announcements', 'promotional'] } });
    expectStatus(r, 200);
    assert.deepEqual(r.body.categories, ['offers', 'announcements', 'promotional']);
    await new Promise((res) => setTimeout(res, 100));
    const t = tagUpdates.filter((u) => u.xid === r.body.externalId).at(-1);
    assert.ok(t, 'tags synced');
    assert.equal(t.tags.off_payments, '1');
    assert.equal(t.tags.off_offers, '');
    expectStatus(await api('PUT', '/api/push/me', { token: pFree, body: { categories: ['offers', 'payments', 'account', 'rewards', 'announcements'] } }), 200);
  });

  await test('a verified payment sends one "membership active" push to that member only; verifying again sends nothing', async () => {
    const xid = await xidOf('val.push@example.com');
    const before = pushes.length;
    const { init, verify } = await pay(pVip, 'vip');
    assert.equal(verify.body.status, 'success');
    const mine = pushesTo(xid);
    assert.equal(mine.length, 1);
    assert.equal(mine[0].headings.en, 'Your VIP membership is active');
    assert.match(mine[0].contents.en, /^Thank you, Val\./);
    assert.equal(mine[0].web_url, 'http://localhost:5173/dashboard');
    assert.deepEqual(mine[0].include_aliases.external_id, [xid], 'a personal push goes to nobody else');
    assert.equal(mine[0].target_channel, 'push');
    expectStatus(await api('GET', `/api/payments/verify/${init.body.reference}`, { token: pVip }), 200);
    assert.equal(pushesTo(xid).length, 1, 'no duplicate on re-verify');
    assert.equal(pushes.length - before, 1);
  });

  await test('a payment held for review sends "needs a quick check", never a confirmation', async () => {
    const xid = await xidOf('rex.push@example.com');
    const { verify } = await pay(pReview, 'vip', { amount: 100 });
    assert.equal(verify.body.status, 'review');
    const mine = pushesTo(xid);
    assert.equal(mine.length, 1);
    assert.equal(mine[0].headings.en, 'Your payment needs a quick check');
    assert.ok(!mine.some((p) => /active/.test(p.headings.en)));
  });

  await test('a member who turned off "Payment updates" gets no payment push (and the row says why)', async () => {
    const xid = await xidOf('rex.push@example.com');
    expectStatus(await api('PUT', '/api/push/me', { token: pReview, body: { categories: ['offers'] } }), 200);
    const { rows: [p] } = await pool.query(`SELECT id FROM payments WHERE user_id = $1 AND status = 'review'`, [await idOf('rex.push@example.com')]);
    expectStatus(await api('POST', `/api/admin/payments/${p.id}/approve`, { token: admin }), 200);
    assert.equal(pushesTo(xid).length, 1, 'still only the review push');
    const { rows: [n] } = await pool.query(`SELECT push_status, push_error FROM notifications WHERE trigger_key = $1`, [`payment-success:${p.id}`]);
    assert.equal(n.push_status, 'skipped');
    assert.match(n.push_error, /turned off/);
    assert.equal(await tierOf(pReview), 'vip', 'the membership itself is unaffected');
  });

  await test('admin push to "VIP members only" reaches VIP members and never Free members', async () => {
    const free = await xidOf('pia.push@example.com');
    const vip = await xidOf('val.push@example.com');
    const r = await api('POST', '/api/admin/notifications', { token: admin, body: {
      title: 'VIP masterclass tonight', body: 'Hello {{name}}, join us at 7pm.', audience: 'vip', category: 'announcement',
      send_email: false, send_push: true, push_category: 'offers', link_url: '/dashboard/program',
      image_url: 'https://res.cloudinary.com/demo/image/upload/v1/banner.jpg', push_include_visitors: true,
    } });
    expectStatus(r, 201);
    assert.equal(r.body.item.push_status, 'sent');
    assert.equal(r.body.item.push_include_visitors, false, 'visitors only with "All members"');
    const p = pushes.at(-1);
    assert.ok(p.include_aliases.external_id.includes(vip));
    assert.ok(!p.include_aliases.external_id.includes(free));
    assert.equal(p.contents.en, 'Hello there, join us at 7pm.', 'a group push does not use one member\'s name');
    assert.equal(p.web_url, 'http://localhost:5173/dashboard/program');
    assert.equal(p.chrome_web_image, 'https://res.cloudinary.com/demo/image/upload/v1/banner.jpg');
  });

  await test('"everyone, including visitors" goes to all subscribers except those who turned the category off', async () => {
    const r = await api('POST', '/api/admin/notifications', { token: admin, body: {
      title: 'New feature', body: 'Something new is live.', audience: 'all', send_email: false, send_push: true,
      push_category: 'announcements', push_include_visitors: true,
    } });
    expectStatus(r, 201);
    const p = pushes.at(-1);
    assert.equal(p.include_aliases, undefined);
    assert.deepEqual(p.filters, [{ field: 'tag', key: 'off_announcements', relation: 'not_exists' }]);
  });

  await test('push admin routes are for the Super Admin only', async () => {
    expectStatus(await api('GET', '/api/admin/push/status', { token: pVip }), 403);
    expectStatus(await api('POST', '/api/admin/push/test', { token: pVip }), 403);
    expectStatus(await api('POST', '/api/admin/notifications', { token: pVip, body: { title: 'x', body: 'y', send_push: true } }), 403);
    const s = await api('GET', '/api/admin/push/status', { token: admin });
    expectStatus(s, 200);
    assert.equal(s.body.configured, true);
    assert.equal(s.body.categories.length, 6);
  });

  await test('when OneSignal fails, the website notification still arrives; a retry sends the push once', async () => {
    oneSignalDown = true;
    const r = await api('POST', '/api/admin/notifications', { token: admin, body: {
      title: 'Maintenance on Sunday', body: 'The site will be offline for 10 minutes.', audience: 'all', send_email: false, send_push: true,
    } });
    oneSignalDown = false;
    expectStatus(r, 201);
    assert.equal(r.body.item.status, 'sent', 'inbox delivery is not blocked by push');
    assert.equal(r.body.item.push_status, 'failed');
    const failedKey = pushAttempts.at(-1).idempotency_key;
    const retry = await api('POST', `/api/admin/notifications/${r.body.item.id}/retry-push`, { token: admin });
    expectStatus(retry, 200);
    assert.equal(retry.body.item.push_status, 'sent');
    assert.equal(pushes.at(-1).idempotency_key, failedKey, 'the retry uses the same idempotency key');
    expectStatus(await api('POST', `/api/admin/notifications/${r.body.item.id}/retry-push`, { token: admin }), 400);
    const stats = await api('GET', `/api/admin/notifications/${r.body.item.id}/push-stats`, { token: admin });
    expectStatus(stats, 200);
    assert.equal(stats.body.stats.converted, 1);
  });

  await test('announcement push respects tiers and is sent only once', async () => {
    const free = await xidOf('pia.push@example.com');
    const vip = await xidOf('val.push@example.com');
    const r = await api('POST', '/api/admin/announcements', { token: admin, body: {
      title: 'VIP-only update', bodyHtml: '<p>For <b>VIP</b> members.</p>', audiences: ['vip'], action: 'now', sendPush: true,
    } });
    expectStatus(r, 201);
    const p = pushes.filter((x) => x.headings.en === 'VIP-only update');
    assert.equal(p.length, 1);
    assert.ok(p[0].include_aliases.external_id.includes(vip));
    assert.ok(!p[0].include_aliases.external_id.includes(free), 'Free members never get a VIP announcement');
    assert.equal(p[0].contents.en, 'For VIP members.');
    const a = r.body.announcement;
    expectStatus(await api('PUT', `/api/admin/announcements/${a.id}`, { token: admin, body: {
      title: 'VIP-only update', bodyHtml: '<p>Edited.</p>', audiences: ['vip'], action: 'now', sendPush: true,
    } }), 200);
    await runSchedulerTick();
    assert.equal(pushes.filter((x) => x.headings.en === 'VIP-only update').length, 1, 'editing does not push again');
  });

  await test('a scheduled announcement pushes when its time comes, not before', async () => {
    const r = await api('POST', '/api/admin/announcements', { token: admin, body: {
      title: 'Scheduled news', bodyHtml: '<p>Later.</p>', audiences: ['everyone'], action: 'schedule', publishAt: hours(1), sendPush: true,
    } });
    expectStatus(r, 201);
    await runSchedulerTick();
    assert.equal(pushes.filter((x) => x.headings.en === 'Scheduled news').length, 0);
    await pool.query(`UPDATE announcements SET publish_at = now() - interval '1 minute' WHERE id = $1`, [r.body.announcement.id]);
    await runSchedulerTick();
    await runSchedulerTick();
    assert.equal(pushes.filter((x) => x.headings.en === 'Scheduled news').length, 1);
  });

  await test('the welcome push goes out once, a little after sign-up, without a second inbox message', async () => {
    const t = await register('Wes Welcome', 'wes.push@example.com');
    const xid = await xidOf('wes.push@example.com');
    subscribedIds.add(xid); // the browser subscribes right after registering
    assert.equal(pushesTo(xid).length, 0, 'not sent before the browser could subscribe');
    const { rows: [n] } = await pool.query(`SELECT id, inbox FROM notifications WHERE trigger_key = $1`, [`registration-push:${await idOf('wes.push@example.com')}`]);
    assert.equal(n.inbox, false);
    await pool.query(`UPDATE notifications SET scheduled_for = now() WHERE id = $1`, [n.id]);
    await runSchedulerTick();
    await runSchedulerTick();
    assert.equal(pushesTo(xid).length, 1);
    assert.equal(pushesTo(xid)[0].headings.en, 'Welcome aboard!');
    const inbox = await api('GET', '/api/member/notifications', { token: t });
    assert.ok(!JSON.stringify(inbox.body).includes(n.id), 'push-only notification is not in the inbox');
  });

  await test('changing the password gives a new push ID and sends a security alert', async () => {
    const t = await register('Sam Secure', 'sam.push@example.com');
    const oldXid = await xidOf('sam.push@example.com');
    const r = await api('POST', '/api/auth/change-password', { token: t, body: { currentPassword: 'Password123', newPassword: 'Password456', confirmPassword: 'Password456' } });
    expectStatus(r, 200);
    const newXid = await xidOf('sam.push@example.com');
    assert.notEqual(newXid, oldXid, 'old devices stop receiving private pushes');
    const { rows: [n] } = await pool.query(`SELECT n.title, n.send_push FROM notifications n WHERE n.target_user_id = $1 AND n.category = 'security'`, [await idOf('sam.push@example.com')]);
    assert.equal(n.title, 'Your password was changed');
    assert.equal(n.send_push, true);
  });

  await test('a video release pushed once, to eligible members only, even when the job ran again', async () => {
    const tries = pushAttempts.filter((p) => p.headings.en === 'Now available: Auto unlock lesson');
    assert.equal(tries.length, 1, 'one push request for the release');
    const ids = tries[0].include_aliases.external_id;
    assert.ok(ids.includes(await xidOf('vid.vip@example.com')));
    assert.ok(ids.includes(await xidOf('vid.vvip@example.com')));
    assert.ok(ids.includes(await xidOf('vid.quiet@example.com')), 'email opt-out does not turn off push');
    assert.ok(!ids.includes(await xidOf('vid.free@example.com')), 'Free members are not told about VIP content');
    assert.equal(tries[0].web_url, 'http://localhost:5173/dashboard/videos');
  });

  await test('without OneSignal settings nothing is sent and the reason is recorded', async () => {
    const { config } = await import('../src/config.js');
    const saved = config.onesignal.restApiKey;
    config.onesignal.restApiKey = '';
    try {
      const before = pushAttempts.length;
      const r = await api('POST', '/api/admin/notifications', { token: admin, body: { title: 'No key', body: 'x y', audience: 'all', send_email: false, send_push: true } });
      expectStatus(r, 201);
      assert.equal(r.body.item.push_status, 'skipped');
      assert.match(r.body.item.push_error, /ONESIGNAL_REST_API_KEY/);
      assert.equal(pushAttempts.length, before);
      const t = await api('POST', '/api/admin/push/test', { token: admin });
      expectStatus(t, 400);
    } finally {
      config.onesignal.restApiKey = saved;
    }
  });
}

// ------------------------------------------------------------ Done
console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) console.log(`Failed:\n - ${failures.join('\n - ')}`);

apiServer.close();
paystack.close();
cloudStub.close();
oneSignal.close();
await pool.end();
await pgServer.stop();
await db.close();
process.exit(failures.length ? 1 : 0);
