// Feature catalogue: every member sees what the platform offers, with each card open or locked.
// A card carries only its public text. Protected links, videos and downloads stay behind their own
// access checks; a locked card never includes the internal page link either.
import { query } from '../db/pool.js';
import { isFeatureEnabled } from './settings.js';
import { tierRank } from './access.js';

export const CARD_ICONS = ['sparkles', 'radio', 'play', 'clapperboard', 'folder', 'message', 'wrench', 'users', 'crown',
  'film', 'clipboard', 'help', 'gem', 'rocket', 'gift', 'shield', 'calendar', 'book', 'star', 'lock'];

const UPGRADE_NAME = { vip: 'VIP', vvip: 'VVIP' };

/**
 * The catalogue as one member may see it.
 * - VVIP cards are left out entirely until Super Admin activates VVIP (VVIP members still see theirs).
 * - status: 'available' (open it), 'locked' (upgrade needed), 'restricted' (level met but the
 *   permission is switched off), 'coming_soon' (card not activated yet).
 */
export async function featureCatalogue(user, ctx) {
  const isAdmin = user?.role === 'super_admin';
  const [{ rows: cards }, { rows: plans }, vipOn, vvipOn] = await Promise.all([
    query(`SELECT * FROM feature_cards WHERE is_visible ORDER BY sort_order, created_at`),
    query(`SELECT tier, name, price_kobo FROM membership_plans`),
    isFeatureEnabled('vip_purchase'),
    isFeatureEnabled('vvip_purchase'),
  ]);
  const planMap = Object.fromEntries(plans.map((p) => [p.tier, p]));
  const showVvip = vvipOn || ctx.can('vvip');
  const salesOn = { vip: vipOn, vvip: vvipOn };

  const items = cards
    .filter((c) => c.required_tier !== 'vvip' || showVvip)
    .map((c) => {
      const tierOk = isAdmin || tierRank(ctx.tier) >= tierRank(c.required_tier);
      const permOk = !c.permission_key || ctx.has(c.permission_key);
      let status;
      if (!c.is_active) status = 'coming_soon';
      else if (tierOk && permOk) status = 'available';
      else if (tierOk) status = 'restricted';
      else status = 'locked';

      let upgrade = null;
      if (status === 'locked' || (status === 'coming_soon' && !tierOk)) {
        const plan = planMap[c.required_tier];
        upgrade = {
          tier: c.required_tier,
          name: plan?.name || `${UPGRADE_NAME[c.required_tier]} Membership`,
          price_naira: plan ? Number(plan.price_kobo) / 100 : null,
          purchasable: Boolean(plan) && salesOn[c.required_tier] && !isAdmin,
          message: salesOn[c.required_tier] ? null
            : c.required_tier === 'vvip' ? 'VVIP membership is not open for payment right now.'
              : 'VIP membership is not available for purchase right now.',
        };
      }
      return {
        id: c.id,
        title: c.title,
        description: c.description,
        benefits: c.benefits || [],
        icon: c.icon,
        image_url: c.image_url,
        required_tier: c.required_tier,
        status,
        // The page link is only given when the member can actually open the feature.
        link_path: status === 'available' ? c.link_path : null,
        upgrade,
        message: status === 'restricted' ? 'This feature is switched off for your membership right now.'
          : status === 'coming_soon' ? 'Coming soon. This feature is not available yet.' : null,
      };
    });

  return {
    tier: ctx.tier,
    vvipActive: vvipOn,
    groups: ['free', 'vip', 'vvip']
      .filter((t) => t !== 'vvip' || showVvip)
      .map((t) => ({ tier: t, items: items.filter((i) => i.required_tier === t) }))
      .filter((g) => g.items.length),
  };
}
