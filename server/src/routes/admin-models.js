import { Router } from 'express';
import { requireAuth, requireSuperAdmin } from '../middleware/auth.js';
import { query } from '../db/pool.js';
import { z } from 'zod';
import { ah, parse, badRequest } from '../utils/http.js';
import { audit } from '../services/audit.js';
import { enabledProviders, modelCredentials } from '../services/ai-provider.js';

const router = Router();
router.use(requireAuth, requireSuperAdmin);
router.get(
  ['/', '/tier-assignments'],
  ah(async (req, res) => {
    res.set('Cache-Control', 'private,no-store');
    const enabled = await enabledProviders();
    const { rows } =
      await query(`SELECT m.*,t.code,count(c.id) AS calls,count(c.id) FILTER (WHERE c.success) AS successes,round(avg(c.latency_ms)) AS latency,
 coalesce(sum(c.input_tokens+c.output_tokens),0) AS tokens,coalesce(sum(c.cost),0) AS cost
 FROM studio_models m JOIN studio_tier_models t ON t.model_id=m.id
 LEFT JOIN studio_model_calls c ON c.model_id=m.id AND c.created_at>now()-interval '30 days'
 WHERE tier_model_valid(t.code,m.provider,m.model) GROUP BY m.id,t.code ORDER BY m.priority,m.label`);
    res.json({
      models: rows.map((m) => ({ ...m, configured: !!modelCredentials(m), permitted: enabled.includes(m.provider) })),
    });
  }),
);
router.put(
  '/tier-assignments/:tier',
  ah(async (req, res) => {
    const code = parse(z.enum(['basic', 'pro', 'premium']), req.params.tier);
    const id = parse(z.string().uuid(), req.body?.modelId);
    const { rowCount } = await query(
      `UPDATE studio_tier_models SET model_id=m.id,updated_at=now() FROM studio_models m
 WHERE code=$1 AND m.id=$2 AND m.id=studio_tier_models.model_id AND tier_model_valid(code,m.provider,m.model)`,
      [code, id],
    );
    if (!rowCount) throw badRequest('Choose a model from the correct family and provider.');
    await audit(req, 'studio.assign_model', 'studio_models', id, { code });
    res.json({ ok: true });
  }),
);
export default router;
