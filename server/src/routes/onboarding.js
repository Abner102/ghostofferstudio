import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db/pool.js';
import { loadUser, publicUser, requireAuth } from '../middleware/auth.js';
import { ah, forbidden, parse } from '../utils/http.js';
import { accessContext, meetsTier } from '../services/access.js';
import { featuredProgram, getSettings } from '../services/settings.js';
import { plansFor, programSchedule, programView, slotVideos } from '../services/content.js';

const router = Router();
router.use(requireAuth);

const ORDER = ['intro', 'membership', 'program_intro', 'vip_welcome', 'complete'];
const isBefore = (a, b) => ORDER.indexOf(a) < ORDER.indexOf(b);

const eligibleForVipWelcome = (ctx) => meetsTier(ctx.tier, 'vip') && ctx.has('vip_welcome_experience');

router.get('/', ah(async (req, res) => {
  const ctx = await accessContext(req.user);
  const [settings, videos, program, plans] = await Promise.all([
    getSettings(['highfield', 'onboarding']),
    slotVideos(['intro_1', 'intro_2', 'program_intro']),
    featuredProgram(),
    plansFor(ctx.tier),
  ]);
  const { rows: days } = program
    ? await query('SELECT day_number, title, description, day_date FROM program_days WHERE program_id = $1 ORDER BY day_number', [program.id])
    : { rows: [] };

  res.json({
    user: publicUser(req.user),
    step: req.user.onboarding_step,
    tier: ctx.tier,
    highfield: settings.highfield || {},
    onboarding: settings.onboarding || {},
    videos,
    program: program ? { ...programView(program), days } : null,
    plans,
    vipWelcomeEligible: eligibleForVipWelcome(ctx),
  });
}));

const advanceSchema = z.object({
  action: z.enum(['intro_done', 'skip_membership', 'program_intro_done', 'vip_welcome_done', 'skip_optional']),
});

router.post('/advance', ah(async (req, res) => {
  const { action } = parse(advanceSchema, req.body);
  const ctx = await accessContext(req.user);
  const step = req.user.onboarding_step;
  let next = step;

  if (action === 'intro_done' && step === 'intro') next = 'membership';
  if (action === 'skip_membership' && isBefore(step, 'program_intro')) {
    next = 'program_intro';
    // Skipping keeps (or creates) a Free membership. A paid membership is never removed here.
    await query(
      `INSERT INTO memberships (user_id, tier, source) VALUES ($1, 'free', 'skip')
       ON CONFLICT (user_id) DO UPDATE SET source = CASE WHEN memberships.tier = 'free' THEN 'skip' ELSE memberships.source END, updated_at = now()`,
      [req.user.id],
    );
  }
  if (action === 'program_intro_done' && step === 'program_intro') {
    next = eligibleForVipWelcome(ctx) ? 'vip_welcome' : 'complete';
  }
  if (action === 'vip_welcome_done' && step === 'vip_welcome') next = 'complete';
  if (action === 'skip_optional' && step !== 'complete') {
    next = 'complete';
    await query(
      `INSERT INTO memberships (user_id, tier, source) VALUES ($1, 'free', 'skip') ON CONFLICT (user_id) DO NOTHING`,
      [req.user.id],
    );
  }

  if (next !== step) {
    await query('UPDATE users SET onboarding_step = $2, updated_at = now() WHERE id = $1', [req.user.id, next]);
  }
  const user = await loadUser(req.user.id);
  res.json({ user: publicUser(user), step: user.onboarding_step });
}));

/** The exclusive welcome experience. Free members are refused by the server, not just hidden. */
router.get('/vip-welcome', ah(async (req, res) => {
  const ctx = await accessContext(req.user);
  if (!eligibleForVipWelcome(ctx)) throw forbidden('The VIP welcome experience is for VIP and VVIP members.');

  const slots = ctx.tier === 'vvip' ? ['vip_welcome', 'vvip_welcome'] : ['vip_welcome'];
  const [settings, videos, program, plans] = await Promise.all([
    getSettings(['onboarding']),
    slotVideos(slots),
    featuredProgram(),
    plansFor(ctx.tier),
  ]);
  const schedule = program ? await programSchedule(program.id, ctx) : [];
  const plan = plans.find((p) => p.tier === ctx.tier) || plans.find((p) => p.tier === 'vip');

  res.json({
    user: publicUser(req.user),
    tier: ctx.tier,
    videos,
    onboarding: settings.onboarding || {},
    benefits: plan?.benefits || [],
    program: programView(program),
    schedule,
  });
}));

export default router;
