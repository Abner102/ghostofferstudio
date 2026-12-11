import { query } from '../db/pool.js';
import { getSetting, isFeatureEnabled, programPhase } from './settings.js';
import { sessionPermission, tierRank } from './access.js';

/**
 * Every function here strips protected fields (meeting links, video and file URLs,
 * community links) unless the access context allows them. Locked items are still
 * listed as previews so members can see what an upgrade unlocks.
 */

export function sessionView(s, ctx) {
  const allowed = ctx.can(s.min_tier, sessionPermission(s.min_tier));
  return {
    id: s.id,
    program_day_id: s.program_day_id,
    title: s.title,
    description: s.description,
    session_type: s.session_type,
    start_at: s.start_at,
    end_at: s.end_at,
    min_tier: s.min_tier,
    locked: !allowed,
    has_link: Boolean(s.meeting_link),
    meeting_link: allowed ? s.meeting_link : null,
  };
}

export function mediaView(item, ctx, permKey, urlField) {
  const allowed = ctx.can(item.min_tier, permKey);
  const out = { ...item, locked: !allowed };
  if (!allowed) {
    out[urlField] = null;
    // The link and text under a video are for members who can watch it.
    if ('link_url' in out) out.link_url = null;
    if ('extra_html' in out) out.extra_html = null;
  }
  return out;
}

export async function programSchedule(programId, ctx) {
  const [{ rows: days }, { rows: sessions }, { rows: counts }] = await Promise.all([
    query('SELECT * FROM program_days WHERE program_id = $1 ORDER BY day_number', [programId]),
    query(
      `SELECT s.* FROM sessions s JOIN program_days d ON d.id = s.program_day_id
        WHERE d.program_id = $1 AND s.is_published ORDER BY s.start_at NULLS LAST, s.created_at`,
      [programId],
    ),
    query(
      `SELECT d.id,
              (SELECT count(*)::int FROM videos v WHERE v.program_day_id = d.id AND v.is_published AND v.slot IS NULL) AS videos,
              (SELECT count(*)::int FROM recordings r WHERE r.program_day_id = d.id AND r.is_published) AS recordings,
              (SELECT count(*)::int FROM resources x WHERE x.program_day_id = d.id AND x.is_published) AS resources,
              (SELECT count(*)::int FROM assignments a WHERE a.program_day_id = d.id AND a.is_published) AS assignments
         FROM program_days d WHERE d.program_id = $1`,
      [programId],
    ),
  ]);
  const countMap = Object.fromEntries(counts.map((c) => [c.id, c]));
  return days.map((d) => ({
    id: d.id,
    day_number: d.day_number,
    title: d.title,
    description: d.description,
    day_date: d.day_date,
    assignment_note: d.assignment_note,
    counts: countMap[d.id] || {},
    sessions: sessions.filter((s) => s.program_day_id === d.id).map((s) => sessionView(s, ctx)),
  }));
}

export function programView(p) {
  if (!p) return null;
  return {
    id: p.id,
    title: p.title,
    slug: p.slug,
    summary: p.summary,
    description: p.description,
    start_at: p.start_at,
    end_at: p.end_at,
    status: p.status,
    phase: programPhase(p),
    what_you_learn: p.what_you_learn,
    tools: p.tools,
    preparation: p.preparation,
  };
}

/** Plans with prices, plus whether this member can buy each one right now. */
export async function plansFor(currentTier) {
  const [{ rows }, vipOn, vvipOn] = await Promise.all([
    query('SELECT tier, name, price_kobo, currency, tagline, benefits FROM membership_plans ORDER BY price_kobo'),
    isFeatureEnabled('vip_purchase'),
    isFeatureEnabled('vvip_purchase'),
  ]);
  const plans = rows.map((p) => {
    const salesOn = p.tier === 'vvip' ? vvipOn : vipOn;
    const alreadyHas = currentTier ? tierRank(currentTier) >= tierRank(p.tier) : false;
    return {
      ...p,
      price_naira: p.price_kobo / 100,
      available: salesOn,
      purchasable: salesOn && !alreadyHas,
      owned: alreadyHas,
      unavailable_message: salesOn
        ? null
        : p.tier === 'vvip'
          ? 'VVIP membership is not open yet. It will be announced when it becomes available.'
          : 'VIP membership is not available for purchase right now.',
    };
  });
  // VVIP stays hidden everywhere until Super Admin activates it (existing VVIP members still see theirs).
  return plans.filter((p) => p.tier !== 'vvip' || vvipOn || p.owned);
}

const COMMUNITY_META = {
  public: { name: 'Public WhatsApp Channel', perm: 'community_public', minTier: 'free',
    description: 'Program announcements, reminders and updates for every member.' },
  vip: { name: 'VIP WhatsApp Channel', perm: 'community_vip', minTier: 'vip',
    description: 'Private channel for VIP members: session links, practical tips and direct guidance from the team.' },
  vvip: { name: 'VVIP WhatsApp Community', perm: 'community_vvip', minTier: 'vvip',
    description: 'An exclusive community for VVIP members with advanced sessions and priority support.' },
};

/** Community links. The URL is only included for members allowed to join. */
export async function communityFor(ctx) {
  const [settings, vvipOn] = await Promise.all([
    getSetting('community').then((s) => s || {}),
    isFeatureEnabled('vvip_purchase'),
  ]);
  return Object.entries(COMMUNITY_META)
    // Hide the VVIP community from non-VVIP members until VVIP is activated.
    .filter(([key]) => key !== 'vvip' || vvipOn || ctx.can('vvip'))
    .map(([key, meta]) => {
    const cfg = settings[key] || {};
    const allowed = ctx.has(meta.perm) && ctx.can(meta.minTier);
    const live = Boolean(cfg.active && cfg.url);
    return {
      key,
      name: meta.name,
      description: meta.description,
      min_tier: meta.minTier,
      locked: !allowed,
      available: live,
      url: allowed && live ? cfg.url : null,
    };
  });
}

export async function slotVideos(slots) {
  const { rows } = await query(
    `SELECT slot, title, description, video_url, thumbnail_url, link_url, link_label, extra_html, min_tier FROM videos
      WHERE slot = ANY($1::text[]) AND is_published`,
    [slots],
  );
  return Object.fromEntries(rows.map((v) => [v.slot, v]));
}
