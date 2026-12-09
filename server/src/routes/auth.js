import { Router } from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { query, withTransaction } from '../db/pool.js';
import { loadUser, publicUser, requireAuth, signToken } from '../middleware/auth.js';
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
  .object({ fullName, email, whatsapp, password, confirmPassword: z.string() })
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

  res.status(201).json({ token: signToken(user), user: publicUser(user) });
}));

const loginSchema = z.object({ email, password: z.string().min(1, 'Enter your password').max(128) });

router.post('/login', authLimiter, ah(async (req, res) => {
  const data = parse(loginSchema, req.body);
  const { rows } = await query('SELECT id, password_hash, is_active FROM users WHERE lower(email) = $1', [data.email]);
  const found = rows[0];
  // Compare against a dummy hash when the user does not exist, so timing does not reveal accounts.
  const ok = await bcrypt.compare(data.password, found?.password_hash || DUMMY_HASH);
  if (!found || !ok) throw unauthorized('Email or password is incorrect.');
  if (!found.is_active) throw forbidden('This account has been deactivated. Please contact support.');
  await query('UPDATE users SET last_login_at = now() WHERE id = $1', [found.id]);
  const user = await loadUser(found.id);
  res.json({ token: signToken(user), user: publicUser(user) });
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
  const hash = await bcrypt.hash(data.newPassword, 12);
  // Bumping token_version signs out every other device. A new push ID stops private pushes to those devices.
  await query(
    `UPDATE users SET password_hash = $2, token_version = token_version + 1, push_external_id = gen_random_uuid(),
            updated_at = now() WHERE id = $1`,
    [req.user.id, hash],
  );
  await audit(req, 'user.password_changed', 'user', req.user.id);
  await createNotification({
    title: 'Your password was changed',
    body: 'The password of your account was just changed and your other devices were signed out. If this was not you, contact support right away.',
    category: 'security', audience: 'user', targetUserId: req.user.id, linkUrl: '/dashboard/profile',
    sendEmail: false, sendPush: true,
  }).catch((err) => console.error('[auth] password-change notice failed', err.message));
  const user = await loadUser(req.user.id);
  res.json({ token: signToken(user), user: publicUser(user) });
}));

export default router;
