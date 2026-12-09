import express, { Router } from 'express';
import { config } from '../config.js';
import { badRequest } from '../utils/http.js';
import { checkUnsubscribe, suppress } from '../services/campaigns.js';
import { ah } from '../utils/http.js';
import { cachedSitePayload } from '../services/cms.js';

const router = Router();

/** Everything the public website needs, all from the database. Contains no protected links. */
router.get('/site', ah(async (_req, res) => {
  res.set('Cache-Control', 'no-cache');
  res.json(await cachedSitePayload());
}));

// ---------------------------------------------------------------- Marketing unsubscribe
// The link in each campaign email opens the website page, which calls POST below.
// Email apps (Gmail, Yahoo) call POST directly for one-click unsubscribe (RFC 8058).
router.get('/unsubscribe', (req, res) => {
  const q = new URLSearchParams({ e: String(req.query.e || ''), t: String(req.query.t || '') });
  res.redirect(302, `${config.frontendUrl}/unsubscribe?${q}`);
});

router.post('/unsubscribe', express.urlencoded({ extended: false, limit: '2kb' }), ah(async (req, res) => {
  const email = checkUnsubscribe(req.query.e || req.body?.e, req.query.t || req.body?.t);
  if (!email) throw badRequest('This unsubscribe link is not valid. Please use the link from your most recent email.');
  await suppress(email, 'unsubscribed', 'link');
  const [name, domain] = email.split('@');
  res.json({ ok: true, email: `${name.slice(0, 2)}***@${domain}` });
}));

export default router;
