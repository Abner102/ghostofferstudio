import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { query } from '../db/pool.js';
import { forbidden, unauthorized } from '../utils/http.js';

export function signToken(user) {
  return jwt.sign({ sub: user.id, v: user.token_version }, config.jwtSecret, {
    expiresIn: config.jwtExpiresIn,
  });
}

const USER_SQL = `
  SELECT u.id, u.full_name, u.email, u.whatsapp, u.role, u.onboarding_step, u.is_active,
         u.email_opt_in, u.token_version, u.created_at, u.last_login_at,
         COALESCE(m.tier, 'free') AS tier, COALESCE(m.status, 'active') AS membership_status,
         m.activated_at AS membership_activated_at, m.source AS membership_source
    FROM users u LEFT JOIN memberships m ON m.user_id = u.id
   WHERE u.id = $1`;

export async function loadUser(id) {
  const { rows } = await query(USER_SQL, [id]);
  return rows[0] || null;
}

async function resolveUser(req) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return null;
  let payload;
  try {
    payload = jwt.verify(token, config.jwtSecret);
  } catch {
    throw unauthorized('Your session has expired. Please log in again.');
  }
  const user = await loadUser(payload.sub);
  // token_version lets us revoke every token after a password change or deactivation.
  if (!user || !user.is_active || user.token_version !== payload.v) {
    throw unauthorized('Your session is no longer valid. Please log in again.');
  }
  return user;
}

export const requireAuth = (req, _res, next) => {
  resolveUser(req)
    .then((user) => {
      if (!user) throw unauthorized();
      req.user = user;
      next();
    })
    .catch(next);
};

export const optionalAuth = (req, _res, next) => {
  resolveUser(req)
    .then((user) => {
      req.user = user;
      next();
    })
    .catch(() => {
      req.user = null;
      next();
    });
};

export const requireSuperAdmin = (req, _res, next) => {
  if (req.user?.role !== 'super_admin') return next(forbidden('Super Admin access only.'));
  next();
};

export function publicUser(user) {
  return {
    id: user.id,
    fullName: user.full_name,
    email: user.email,
    whatsapp: user.whatsapp,
    role: user.role,
    onboardingStep: user.onboarding_step,
    tier: user.tier,
    membershipStatus: user.membership_status,
    membershipActivatedAt: user.membership_activated_at,
    emailOptIn: user.email_opt_in,
    createdAt: user.created_at,
  };
}
