// A small local HTTP server standing in for the Resend API in the automated tests, so the app's real
// HTTP code (auth header, JSON body, idempotency keys, error handling) is exercised. Nothing leaves this machine.
//   sent     every accepted email: { id, from, to: [..], subject, html, text, headers, tags, attachments, key }
//   flaky    addresses that get one 500 error, then are accepted
//   state    { quota: true } -> 429 daily_quota_exceeded for every email
//            { domainStatus } -> status reported for the verified domain (default 'verified')
// Addresses starting with "bounce.perm" are refused with a permanent 422.
import http from 'node:http';
import crypto from 'node:crypto';

export function createFakeResend({ apiKey, domain }) {
  const sent = [];
  const flaky = new Set();
  const state = { quota: false, domainStatus: 'verified' };
  const byKey = new Map(); // idempotency key -> email id

  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const reply = (status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
      if (req.headers.authorization !== `Bearer ${apiKey}`) {
        return reply(401, { statusCode: 401, name: 'validation_error', message: 'API key is invalid' });
      }
      if (req.method === 'GET' && req.url === '/domains') {
        return reply(200, { data: [{ id: 'd1', name: domain, status: state.domainStatus }] });
      }
      if (req.method !== 'POST' || req.url !== '/emails') return reply(404, { name: 'not_found', message: 'Not found' });
      let body;
      try { body = JSON.parse(raw); } catch { return reply(400, { name: 'invalid_json', message: 'Bad JSON' }); }
      const key = req.headers['idempotency-key'];
      if (key && byKey.has(key)) return reply(200, { id: byKey.get(key) });
      if (state.quota) return reply(429, { name: 'daily_quota_exceeded', message: 'You have reached your daily email sending quota.' });
      const to = [].concat(body.to || []).map((x) => String(x).toLowerCase());
      if (!body.from || !to.length || !body.subject) return reply(422, { name: 'missing_required_field', message: 'Missing field' });
      if (to.length !== 1) return reply(422, { name: 'validation_error', message: 'Tests expect one recipient per email' });
      if (to[0].startsWith('bounce.perm')) return reply(422, { name: 'validation_error', message: 'Invalid `to` field. 550 mailbox unavailable' });
      if (flaky.has(to[0])) { flaky.delete(to[0]); return reply(500, { name: 'internal_server_error', message: 'Temporary problem' }); }
      const id = crypto.randomUUID();
      if (key) byKey.set(key, id);
      sent.push({ id, from: body.from, to, subject: body.subject, html: body.html || '', text: body.text || '', headers: body.headers || {}, tags: body.tags || [], attachments: body.attachments || [], key });
      return reply(200, { id });
    });
  });

  return { server, sent, flaky, state };
}

/** Signs a webhook body the way Resend (Svix) does. */
export function signWebhook(secret, body, { id = `msg_${crypto.randomUUID()}`, timestamp = Math.floor(Date.now() / 1000) } = {}) {
  const raw = typeof body === 'string' ? body : JSON.stringify(body);
  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
  const sig = crypto.createHmac('sha256', key).update(`${id}.${timestamp}.${raw}`).digest('base64');
  return { raw, headers: { 'svix-id': id, 'svix-timestamp': String(timestamp), 'svix-signature': `v1,${sig}`, 'Content-Type': 'application/json' } };
}
