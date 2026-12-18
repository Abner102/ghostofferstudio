// Subscription Renewal Routes
// API endpoints for manual subscription renewal and status

import express from 'express';
import { authenticate } from '../middleware/auth.js';
import { initiateManualRenewal, getSubscriptionStatus } from '../services/subscription-renewal.js';
import { HttpError } from '../utils/http.js';

const router = express.Router();

/**
 * GET /api/subscription/status
 * Get current subscription status
 */
router.get('/status', authenticate('member'), async (req, res) => {
  try {
    const status = await getSubscriptionStatus(req.user.id);
    res.json(status);
  } catch (err) {
    throw new HttpError(500, err.message);
  }
});

/**
 * POST /api/subscription/renew
 * Initiate manual subscription renewal
 */
router.post('/renew', authenticate('member'), async (req, res) => {
  try {
    const result = await initiateManualRenewal(req.user.id);
    res.json(result);
  } catch (err) {
    throw new HttpError(500, err.message);
  }
});

export default router;
