import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { ah, parse } from '../utils/http.js';
import { z } from 'zod';
import { initiateManualRenewal, getSubscriptionStatus } from '../services/subscription-renewal.js';
const router = Router();
router.use(requireAuth);
router.get(
  '/status',
  ah(async (req, res) => res.json(await getSubscriptionStatus(req.user.id))),
);
router.post(
  '/renew',
  ah(async (req, res) => res.json(await initiateManualRenewal(req.user, parse(z.string().uuid(), req.body?.id)))),
);
export default router;
