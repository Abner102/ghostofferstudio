// Push notification settings of the signed-in user (members and admins).
// Which device is subscribed lives in the browser and OneSignal; which categories the user wants is
// stored here and enforced by the server when it sends (services/push.js).
import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import { query } from '../db/pool.js';
import { requireAuth } from '../middleware/auth.js';
import { ah, parse } from '../utils/http.js';
import { audit } from '../services/audit.js';
import { PUSH_CATEGORIES, PUSH_CATEGORY_KEYS, syncPushTags } from '../services/push.js';

const router = Router();
router.use(requireAuth);

async function settings(userId) {
  const { rows: [u] } = await query(
    'SELECT push_external_id::text AS external_id, push_categories FROM users WHERE id = $1',
    [userId],
  );
  return {
    // Whether the server can send pushes. The browser has its own App ID setting (VITE_ONESIGNAL_APP_ID).
    serverReady: Boolean(config.onesignal.appId && config.onesignal.restApiKey),
    // Random ID used with OneSignal.login(); it is not the email or the account id, and it is only given to its owner.
    externalId: u.external_id,
    categories: u.push_categories,
    options: PUSH_CATEGORIES,
  };
}

router.get('/me', ah(async (req, res) => {
  res.json(await settings(req.user.id));
}));

const prefsSchema = z.object({
  categories: z.array(z.enum(PUSH_CATEGORY_KEYS)).max(PUSH_CATEGORY_KEYS.length),
});

router.put('/me', ah(async (req, res) => {
  const d = parse(prefsSchema, req.body);
  const categories = PUSH_CATEGORY_KEYS.filter((k) => d.categories.includes(k));
  const { rows: [u] } = await query(
    'UPDATE users SET push_categories = $2, updated_at = now() WHERE id = $1 RETURNING push_external_id::text AS xid',
    [req.user.id, categories],
  );
  await audit(req, 'push.preferences_changed', 'user', req.user.id, { categories });
  // Broadcasts to every subscriber use these tags; personal pushes are filtered on the server anyway.
  syncPushTags(u.xid, categories).catch(() => {});
  res.json(await settings(req.user.id));
}));

export default router;
