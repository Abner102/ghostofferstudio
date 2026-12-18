import {secondFactor,acceptInvite} from '../services/main-admin.js';
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { query, withTransaction } from '../db/pool.js';
import { loadUser, publicUser, requireAuth, issueSession } from '../middleware/auth.js';
import { ah, badRequest, conflict, forbidden, parse, unauthorized } from '../utils/http.js';
import { email, fullName, password, whatsapp } from '../utils/validators.js';
import { featuredProgram, isFeatureEnabled } from '../services/settings.js';
import { createNotification, notifyFromRule } from '../services/notifications.js';
import { audit } from '../services/audit.js';

const router = Router();
const DUMMY_HASH = bcrypt.hashSync('timing-equaliser', 12);

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: Number(process.env.AUTH_RATE_LIMIT || 20),
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many attempts. Please wait a few minutes and try again.' },
});

const registerSchema = z
  .object({ fullName, email, whatsapp, password, confirmPassword: z.string(), referral:z.string().uuid().optional() })
  .refine((d) => d.password === d.confirmPassword, { message: 'Passwords do not match', path: ['confirmPassword'] });

router.post('/register', authLimiter, ah(async (req, res) => {
  if (!(await isFeatureEnabled('registration'))) throw forbidden('Registration is closed at the moment.');
  const data = parse(registerSchema, req.body);
  const hash = await bcrypt.hash(data.password, 12);
  const program = await featuredProgram();

  const userId = await withTransaction(async (client) => {
    const exists = await client.query('SELECT 1 FROM users WHERE lower(email) = $1', [data.email]);
    if (exists.rowCount) throw conflict('An account with this email already exists. Please log in.');
    const { rows } = await client.query(
      `INSERT INTO users (full_name, email, whatsapp, password_hash, last_login_at)
       VALUES ($1, $2, $3, $4, now()) RETURNING id`,
      [data.fullName, data.email, data.whatsapp, hash],
    );
    await client.query(`INSERT INTO memberships (user_id, tier, source) VALUES ($1, 'free', 'registration')`, [rows[0].id]);
    if (program) {
      await client.query(
        'INSERT INTO program_enrollments (user_id, program_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
        [rows[0].id, program.id],
      );
    }
    if(data.referral)await client.query(`UPDATE affiliate_referrals r SET referred_user_id=$2,registration_timestamp=now(),status='registered'
      FROM affiliates a JOIN users u ON u.id=a.user_id
      WHERE r.id=$1 AND r.affiliate_id=a.id AND a.status='approved' AND u.is_active AND u.id<>$2 AND lower(u.email)<>lower($3)
      AND r.referred_user_id IS NULL AND r.click_timestamp>now()-interval '30 days'`,[data.referral,rows[0].id,data.email]);
    return rows[0].id;
  });

  const user = await loadUser(userId);
  req.user = user;
  await audit(req, 'user.registered', 'user', userId);
  await notifyFromRule('registration_confirmation', {}, {
    audience: 'user', targetUserId: userId, linkUrl: '/welcome', triggerKey: `registration:${userId}`, sendPush: false,
  }).catch((err) => console.error('[register] confirmation failed', err.message));
  // The welcome push goes out two minutes later, once the new member's browser has had the chance to subscribe.
  await createNotification({
    title: 'Welcome aboard!',
    body: 'Your account was created successfully. Open your dashboard to get started.',
    category: 'registration_confirmation', audience: 'user', targetUserId: userId, linkUrl: '/dashboard',
    inbox: false, sendEmail: false, sendPush: true,
    scheduledFor: new Date(Date.now() + 2 * 60_000), triggerKey: `registration-push:${userId}`,
  }).catch((err) => console.error('[register] welcome push failed', err.message));

  res.status(201).json({ token: await issueSession(user,req), user: publicUser(user) });
}));

router.post('/admin-invitation',authLimiter,ah(async(req,res)=>{
  const {token,secret}=parse(z.object({token:z.string().regex(/^[a-f0-9]{64}$/),secret:password.refine(s=>s.length>=12&&Buffer.byteLength(s)<=72,'Use at least 12 characters and at most 72 bytes.')}),req.body);
  await acceptInvite(req,token,secret);
  res.json({ok:true});
}));
const loginSchema = z.object({ email, code:z.string().regex(/^\d{8}$/).optional(), password: z.string().min(1, 'Enter your password').max(128) });

router.post('/login', authLimiter, ah(async (req, res) => {
  const data = parse(loginSchema, req.body);
  const { rows } = await query('SELECT id, password_hash, is_active,role,email,token_version FROM users WHERE lower(email) = $1', [data.email]);
  const found = rows[0];
  // Compare against a dummy hash when the user does not exist, so timing does not reveal accounts.
  const ok = await bcrypt.compare(data.password, found?.password_hash || DUMMY_HASH);
  if(found?.role==='main_admin'&&!ok){
    req.user=found;await audit(req,'team.login','main_admin',found.id,{outcome:'failure'});
  }
  if (!found || !ok) throw unauthorized('Email or password is incorrect.');
  if (!found.is_active) throw forbidden('This account has been deactivated. Please contact support.');
  if(found.role==='main_admin'&&!await secondFactor(req,found,data.code))return res.json({mfa:true});
  await query('UPDATE users SET last_login_at = now() WHERE id = $1', [found.id]);
  const user = await loadUser(found.id);
  if(!user?.is_active||user.token_version!==found.token_version||user.role!==found.role)throw unauthorized('Please sign in again.');
  req.user=user;
  await audit(req,'user.login','user',user.id);
  res.json({ token: await issueSession(user,req), user: publicUser(user) });
}));

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: publicUser(req.user) });
});

const profileSchema = z.object({
  fullName: fullName.optional(),
  whatsapp: whatsapp.optional(),
  emailOptIn: z.boolean().optional(),
});

router.patch('/profile', requireAuth, ah(async (req, res) => {
  const data = parse(profileSchema, req.body);
  await query(
    `UPDATE users SET full_name = COALESCE($2, full_name), whatsapp = COALESCE($3, whatsapp),
            email_opt_in = COALESCE($4, email_opt_in), updated_at = now() WHERE id = $1`,
    [req.user.id, data.fullName ?? null, data.whatsapp ?? null, data.emailOptIn ?? null],
  );
  const user = await loadUser(req.user.id);
  res.json({ user: publicUser(user) });
}));

const passwordSchema = z
  .object({ currentPassword: z.string().min(1).max(128), newPassword: password, confirmPassword: z.string() })
  .refine((d) => d.newPassword === d.confirmPassword, { message: 'Passwords do not match', path: ['confirmPassword'] });

router.post('/change-password', requireAuth, authLimiter, ah(async (req, res) => {
  const data = parse(passwordSchema, req.body);
  const { rows } = await query('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
  if (!(await bcrypt.compare(data.currentPassword, rows[0].password_hash))) {
    throw badRequest('Your current password is incorrect.', { currentPassword: 'Incorrect password' });
  }
  if(req.user.role==='main_admin'&&(data.newPassword.length<12||Buffer.byteLength(data.newPassword)>72))throw badRequest('Use at least 12 characters and at most 72 bytes.');
  const hash = await bcrypt.hash(data.newPassword, 12);
  // Bumping token_version signs out every other device. A new push ID stops private pushes to those devices.
  const changed=await query(
    `UPDATE users SET password_hash = $2, token_version = token_version + 1, push_external_id = gen_random_uuid(),
            updated_at = now() WHERE id = $1 AND token_version=$3 AND is_active RETURNING token_version`,
    [req.user.id, hash,req.user.token_version],
  );
  if(!changed.rowCount)throw unauthorized('Please sign in again.');
  await audit(req, 'user.password_changed', 'user', req.user.id);
  await createNotification({
    title: 'Your password was changed',
    body: 'The password of your account was just changed and your other devices were signed out. If this was not you, contact support right away.',
    category: 'security', audience: 'user', targetUserId: req.user.id, linkUrl: '/dashboard/profile',
    sendEmail: false, sendPush: true,
  }).catch((err) => console.error('[auth] password-change notice failed', err.message));
  const user = await loadUser(req.user.id);
  if(!user?.is_active||user.token_version!==changed.rows[0].token_version)throw unauthorized('Please sign in again.');
  res.json({ token: await issueSession(user,req), user: publicUser(user) });
}));

router.get('/security',requireAuth,ah(async(req,res)=>{
  const {rows:sessions}=await query(`SELECT id,device,created_at,last_seen_at,expires_at,id=$3 AS current FROM web_sessions
    WHERE user_id=$1 AND token_version=$2 AND revoked_at IS NULL AND expires_at>now() ORDER BY last_seen_at DESC`,[req.user.id,req.user.token_version,req.sessionId]);
  const {rows:history}=await query(`SELECT action,created_at FROM audit_logs WHERE actor_id=$1 AND action IN
    ('user.registered','user.login','user.password_changed','user.session_revoked','oauth.connected','oauth.revoked','brain.updated','brain.model') ORDER BY created_at DESC LIMIT 40`,[req.user.id]);
  res.set('Cache-Control','no-store').json({sessions,history});
}));
router.delete('/sessions/:id',requireAuth,ah(async(req,res)=>{
  const id=req.params.id==='current'?req.sessionId:parse(z.string().uuid(),req.params.id);
  const {rowCount}=await query('UPDATE web_sessions SET revoked_at=now() WHERE id=$1 AND user_id=$2 AND revoked_at IS NULL',[id,req.user.id]);
  if(rowCount)await audit(req,'user.session_revoked','session',id);
  res.json({ok:true});
}));
export default router;
