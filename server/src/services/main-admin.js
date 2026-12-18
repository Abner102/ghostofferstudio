import bcrypt from 'bcryptjs';
import { createHmac, randomBytes, randomInt } from 'node:crypto';
import { config } from '../config.js';
import { query, withTransaction } from '../db/pool.js';
import { audit } from './audit.js';
import { deliver } from './email.js';
import { badRequest, forbidden, HttpError, notFound, unauthorized } from '../utils/http.js';

export const groups = {
  Agents: ['agents.view', 'agents.publish', 'agents.listings', 'agents.performance'],
  Subscriptions: ['subscriptions.view', 'subscriptions.requests', 'subscriptions.analytics', 'plans.manage'],
  Customers: ['customers.view', 'customers.support', 'customers.suspend', 'customers.activity'],
  Payments: ['payments.view', 'payments.reports', 'payments.refund'],
  AI: ['ai.usage', 'ai.models', 'ai.errors', 'ai.reports'],
  Plugins: ['plugins.view', 'plugins.assist', 'plugins.manage'],
  Support: ['support.view', 'support.reply', 'support.manage'],
};
export const allowed = Object.values(groups).flat();
const digest = (s) => createHmac('sha256', config.jwtSecret).update(s).digest('hex');
const projection = 'u.id,u.email,u.full_name,u.is_active,m.status,m.permissions,m.departments,m.created_at';
export async function team() {
  return (
    await query(
      `SELECT ${projection},u.last_login_at FROM users u JOIN main_admins m ON m.user_id=u.id WHERE u.role='main_admin' ORDER BY m.created_at DESC`,
    )
  ).rows;
}
async function mail(to, subject, text, link) {
  const action = link
    ? '<p><a href="' + link.replaceAll('&', '&amp;').replaceAll('"', '&quot;') + '">Set administrator password</a></p>'
    : '';
  const r = await deliver({
    to,
    subject,
    text: link ? text + ' ' + link : text,
    html: '<p>' + text.replaceAll('&', '&amp;').replaceAll('<', '&lt;') + '</p>' + action,
  });
  if (!r.ok) throw new HttpError(503, 'Email could not be delivered. Check email settings and retry.');
}
export async function manageAdmin(req, d) {
  const token = randomBytes(32).toString('hex');
  const result = await withTransaction(async (c) => {
    let id = d.id,
      prior;
    if (d.action === 'create') {
      const { rows } = await c.query(
        `INSERT INTO users(full_name,email,whatsapp,password_hash,role,is_active,onboarding_step,email_opt_in)
        VALUES($1,$2,'',$3,'main_admin',false,'complete',false) RETURNING id`,
        [d.full_name, d.email, await bcrypt.hash(randomBytes(48).toString('hex'), 12)],
      );
      id = rows[0].id;
    } else if (d.action === 'promote') {
      const {
        rows: [member],
      } = await c.query(
        "SELECT id,email,full_name FROM users WHERE lower(email)=$1 AND role='member' AND is_active FOR UPDATE",
        [d.email],
      );
      if (!member) throw notFound('Active customer not found.');
      id = member.id;
      await c.query("UPDATE users SET role='main_admin',is_active=false,token_version=token_version+1 WHERE id=$1", [
        id,
      ]);
    } else {
      prior = (
        await c.query(
          `SELECT ${projection} FROM users u JOIN main_admins m ON m.user_id=u.id
        WHERE u.id=$1 AND u.role='main_admin' FOR UPDATE OF u,m`,
          [id],
        )
      ).rows[0];
      if (!prior) throw notFound();
    }
    if (!prior)
      await c.query("INSERT INTO main_admins(user_id,status,created_by) VALUES($1,'invited',$2)", [id, req.user.id]);
    const invite = !prior || d.action === 'reset' || (d.action === 'edit' && d.email !== prior.email);
    if (d.action === 'delete' || d.action === 'demote') {
      await c.query('DELETE FROM main_admins WHERE user_id=$1', [id]);
      await c.query(
        "UPDATE users SET role='member',is_active=$2,token_version=token_version+1 WHERE id=$1 AND role='main_admin'",
        [id, d.action === 'demote' && prior.status === 'active'],
      );
      return { id, prior, next: { role: 'member', active: d.action === 'demote' && prior.status === 'active' } };
    }
    if (!invite && d.action === 'activate' && prior.status !== 'suspended')
      throw badRequest('Send a new invitation to activate this account.');
    const status = invite
      ? 'invited'
      : { activate: 'active', suspend: prior.status === 'active' ? 'suspended' : 'revoked', revoke: 'revoked' }[
          d.action
        ] || prior.status;
    const edit = !prior || d.action === 'edit';
    await c.query(
      `UPDATE users SET is_active=$2,full_name=coalesce($3,full_name),email=coalesce($4,email),
        token_version=token_version+1,updated_at=now() WHERE id=$1`,
      [id, status === 'active', edit ? d.full_name : null, edit ? d.email : null],
    );
    await c.query(
      `UPDATE main_admins SET status=$2,permissions=coalesce($3,permissions),departments=coalesce($4,departments),
      login_hash=NULL,invitation_hash=CASE WHEN $5 THEN $6 WHEN $2='invited' THEN invitation_hash END,
      invitation_until=CASE WHEN $5 THEN now()+interval '1 hour' WHEN $2='invited' THEN invitation_until END WHERE user_id=$1`,
      [id, status, edit ? d.permissions : null, edit ? d.departments : null, invite, invite ? digest(token) : null],
    );
    const next = (
      await c.query(`SELECT ${projection} FROM users u JOIN main_admins m ON m.user_id=u.id WHERE u.id=$1`, [id])
    ).rows[0];
    return { id, prior, next, invite };
  });
  await audit(req, 'team.' + d.action, 'main_admin', result.id, {
    before: result.prior,
    after: result.next,
    session: req.sessionId,
    outcome: 'success',
  });
  if (result.invite) {
    const link = config.frontendUrl + '/admin-invitation#' + token;
    await mail(
      result.next.email,
      'Ghost Offers Studio administrator access',
      'Open this single-use link within one hour to set your administrator password.',
      link,
    );
  }
  return { id: result.id, invited: !!result.invite };
}
export async function acceptInvite(req, token, password) {
  const hash = await bcrypt.hash(password, 12);
  const id = await withTransaction(async (c) => {
    const {
      rows: [account],
    } = await c.query(
      `UPDATE main_admins SET status='active',invitation_hash=NULL,invitation_until=NULL,login_hash=NULL
      WHERE invitation_hash=$1 AND invitation_until>now() AND status='invited' RETURNING user_id`,
      [digest(token)],
    );
    if (!account) throw badRequest('Invitation invalid or expired.');
    const r = await c.query(
      "UPDATE users SET password_hash=$2,is_active=true,token_version=token_version+1 WHERE id=$1 AND role='main_admin' RETURNING id,email",
      [account.user_id, hash],
    );
    if (!r.rowCount) throw forbidden();
    req.user = r.rows[0];
    return account.user_id;
  });
  await audit(req, 'team.accepted', 'main_admin', id, { outcome: 'success' });
}
export async function secondFactor(req, account, code) {
  const hash = (value) => digest(account.id + ':' + account.token_version + ':' + value);
  req.user = account;
  if (!code) {
    const value = String(randomInt(10000000, 100000000));
    const { rowCount } = await query(
      `UPDATE main_admins SET login_hash=$2,login_until=now()+interval '5 minutes',attempts=0
      WHERE user_id=$1 AND status='active' AND (login_hash IS NULL OR login_until<now()+interval '4 minutes 30 seconds')`,
      [account.id, hash(value)],
    );
    if (rowCount)
      await mail(
        account.email,
        'Ghost Offers Studio sign-in code',
        'Your single-use sign-in code is ' + value + '. It expires in five minutes. Do not share it.',
      );
    return false;
  }
  const {
    rows: [check],
  } = await query(
    `UPDATE main_admins SET attempts=attempts+1,login_hash=CASE WHEN login_hash=$2 THEN NULL ELSE login_hash END
    WHERE user_id=$1 AND status='active' AND login_hash IS NOT NULL AND login_until>now() AND attempts<5 RETURNING login_hash IS NULL AS valid`,
    [account.id, hash(code)],
  );
  if (!check?.valid) {
    await audit(req, 'team.login', 'main_admin', account.id, { outcome: 'failure' });
    throw unauthorized('Invalid or expired sign-in code.');
  }
  await audit(req, 'team.login', 'main_admin', account.id, { outcome: 'success' });
  return true;
}
