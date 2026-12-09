import { query } from '../db/pool.js';

export const TIERS = ['free', 'vip', 'vvip'];
const RANK = { free: 0, vip: 1, vvip: 2 };

export const tierRank = (tier) => RANK[tier] ?? 0;
export const meetsTier = (userTier, requiredTier) => tierRank(userTier) >= tierRank(requiredTier);

/**
 * The tier a user may actually use right now. A suspended membership is treated as Free.
 * Admins are treated as VVIP so they can preview everything.
 */
export function effectiveTier(user) {
  if (!user) return 'free';
  if (user.role === 'super_admin') return 'vvip';
  if (user.membership_status !== 'active') return 'free';
  return TIERS.includes(user.tier) ? user.tier : 'free';
}

/** Map of permission_key -> boolean for one tier, read from the database. */
export async function permissionsFor(tier) {
  const { rows } = await query(
    'SELECT permission_key, allowed FROM membership_permissions WHERE tier = $1',
    [tier],
  );
  return Object.fromEntries(rows.map((r) => [r.permission_key, r.allowed]));
}

/**
 * Builds an access context for a request: the user's effective tier and permissions.
 * Every protected payload is filtered through can().
 */
export async function accessContext(user) {
  const tier = effectiveTier(user);
  const perms = await permissionsFor(tier);
  return {
    tier,
    perms,
    has: (key) => user?.role === 'super_admin' || perms[key] === true,
    // Can this user open content that requires minTier, guarded by permission key?
    can: (minTier, permKey) =>
      user?.role === 'super_admin' || (meetsTier(tier, minTier) && (!permKey || perms[permKey] === true)),
  };
}

/** Which permission key governs a session at this level. */
export const sessionPermission = (minTier) => (minTier === 'free' ? 'public_sessions' : 'premium_sessions');
