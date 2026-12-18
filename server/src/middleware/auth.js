import {audit} from '../services/audit.js';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { query } from '../db/pool.js';
import { forbidden, unauthorized } from '../utils/http.js';

export function signToken(user,sid) {
  return jwt.sign({ sub: user.id, v: user.token_version,sid }, config.jwtSecret, {
    expiresIn: user.role==="main_admin"?"8h":config.jwtExpiresIn,
  });
}

export async function issueSession(user,req) {
  const {rows:[session]}=await query(`INSERT INTO web_sessions(user_id,token_version,device,expires_at)
    VALUES($1,$2,$3,to_timestamp($4)) RETURNING id`,[user.id,user.token_version,String(req.headers['user-agent']||'Unknown device').slice(0,240),jwt.decode(signToken(user)).exp]);
  return signToken(user,session.id);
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
  if(payload.sid){
    const {rows:[session]}=await query('SELECT last_seen_at FROM web_sessions WHERE id=$1 AND user_id=$2 AND revoked_at IS NULL AND expires_at>now()',[payload.sid,user.id]);
    if(!session)throw unauthorized('This session has been revoked.');
    if(Date.now()-session.last_seen_at.getTime()>60000)await query('UPDATE web_sessions SET last_seen_at=now() WHERE id=$1',[payload.sid]);
    req.sessionId=payload.sid;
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
  if(req.user?.role==='main_admin')void audit(req,'ops.denied','admin',null,{outcome:'failure',method:req.method,path:req.path.slice(0,180),session:req.sessionId});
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
