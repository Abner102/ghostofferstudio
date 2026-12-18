import { Router } from 'express';
import { randomBytes, randomInt, createHmac } from 'node:crypto';
import { config } from '../config.js';
import { z } from 'zod';
import { query, withTransaction } from '../db/pool.js';
import { audit } from '../services/audit.js';
import { ah, badRequest, parse, forbidden } from '../utils/http.js';
import { deliver } from '../services/email.js';
export const affiliates = Router(),
  manageAffiliates = Router();
const id = z.string().uuid();
const rows = async (sql, params = []) => (await query(sql, params)).rows;
const latest = 'SELECT version,body,created_at FROM affiliate_terms ORDER BY created_at DESC LIMIT 1';
const digest = (user, code) =>
  createHmac('sha256', config.jwtSecret)
    .update(user + ':affiliate:' + code)
    .digest('hex');
const accepted = `EXISTS(SELECT FROM affiliate_acceptance ac WHERE ac.affiliate_id=a.id AND ac.version=(SELECT version FROM affiliate_terms ORDER BY created_at DESC LIMIT 1))`;
export const visit = ah(async (req, res) => {
  const code = parse(z.string().regex(/^[a-f0-9]{24}$/), req.body?.code);
  const [click] = await rows(
    `INSERT INTO affiliate_referrals(affiliate_id,referral_code)
 SELECT a.id,a.referral_code FROM affiliates a JOIN users u ON u.id=a.user_id
 WHERE a.referral_code=$1 AND a.status='approved' AND a.verified_at IS NOT NULL AND u.is_active AND ${accepted} RETURNING id`,
    [code],
  );
  res.json({ id: click?.id || null });
});
for (const r of [affiliates, manageAffiliates]) {
  const admin = r === manageAffiliates;
  r.get(
    '/',
    ah(async (req, res) => {
      const args = [admin ? null : req.user.id];
      const people = await rows(
        `SELECT a.id,a.status,a.referral_code,a.verified_at,u.email,${accepted} AS accepted,
 (SELECT count(*) FROM affiliate_referrals WHERE affiliate_id=a.id) AS visits,(SELECT count(*) FROM affiliate_referrals WHERE affiliate_id=a.id AND referred_user_id IS NOT NULL) AS signups
 FROM affiliates a JOIN users u ON u.id=a.user_id WHERE ($1::uuid IS NULL OR a.user_id=$1) ORDER BY a.created_at DESC`,
        args,
      );
      const commissions = await rows(
        `SELECT u.email,c.id,c.currency,c.plan_code,c.status,c.commission_amount,c.eligible_at,c.minimum,c.withdrawal_id
 FROM affiliate_commissions c JOIN affiliates a ON a.id=c.affiliate_id JOIN users u ON u.id=a.user_id
 WHERE ($1::uuid IS NULL OR a.user_id=$1) ORDER BY c.created_at DESC`,
        args,
      );
      const withdrawals = await rows(
        `SELECT w.id,u.email,w.amount,w.currency,w.status,w.transaction_reference FROM affiliate_withdrawals w JOIN affiliates a ON a.id=w.affiliate_id JOIN users u ON u.id=a.user_id WHERE ($1::uuid IS NULL OR a.user_id=$1) ORDER BY w.created_at DESC`,
        args,
      );
      const rules = await rows(
        `SELECT p.code,p.name,coalesce(p.options->>'currency','NGN') AS currency,f.rate,f.recurring,f.minimum,f.hold_days FROM studio_plans p LEFT JOIN affiliate_rules f ON f.code=p.code WHERE kind='workspace' AND NOT archived AND ($1 OR (enabled AND f.rate>0)) ORDER BY p.price`,
        [admin],
      );
      res
        .set('Cache-Control', 'private,no-store')
        .json({ people, commissions, withdrawals, rules, terms: (await rows(latest))[0] || null });
    }),
  );
}
affiliates.post(
  '/',
  ah(async (req, res) => {
    if (req.user.role !== 'member') throw forbidden();
    const user = req.user.id;
    const d = parse(
      z.discriminatedUnion('action', [
        z.object({ action: z.literal('apply'), version: id }),
        z.object({ action: z.literal('verify'), code: z.string().regex(/^\d{8}$/) }),
        z.object({ action: z.literal('withdraw'), currency: z.string().length(3) }),
      ]),
      req.body,
    );
    if (d.action === 'apply') {
      const [terms] = await rows(latest);
      if (terms?.version !== d.version) throw badRequest('Review the latest terms.');
      const [a] = await rows(
        `INSERT INTO affiliates(user_id,referral_code) VALUES($1,$2)
 ON CONFLICT(user_id) DO UPDATE SET updated_at=now() WHERE affiliates.status IN ('pending','approved') RETURNING id,verified_at`,
        [user, randomBytes(12).toString('hex')],
      );
      if (!a) throw forbidden();
      await query('INSERT INTO affiliate_acceptance(affiliate_id,version) VALUES($1,$2) ON CONFLICT DO NOTHING', [
        a.id,
        d.version,
      ]);
      if (!a.verified_at) {
        const code = String(randomInt(10000000, 100000000));
        if (
          !(
            await query(
              `UPDATE affiliates SET verification_digest=$2,verification_attempts=0,verification_until=now()+interval '10 minutes' WHERE user_id=$1 AND (verification_until IS NULL OR verification_until<now()+interval '9 minutes')`,
              [user, digest(user, code)],
            )
          ).rowCount
        )
          throw badRequest('Wait a minute before requesting a new code.');
        const text = 'Your Ghost Offers affiliate code is ' + code + '. It expires in 10 minutes.';
        if (
          !(
            await deliver({
              to: req.user.email,
              subject: 'Verify your affiliate application',
              text,
              html: '<p>' + text + '</p>',
            })
          ).ok
        )
          throw badRequest('Verification email unavailable. Check with support.');
      }
    } else if (d.action === 'verify') {
      const [a] = await rows(
        `UPDATE affiliates SET verification_attempts=verification_attempts+1,verified_at=CASE WHEN verification_digest=$2 THEN now() END,verification_digest=CASE WHEN verification_digest<>$2 THEN verification_digest END
 WHERE user_id=$1 AND verification_until>now() AND verification_attempts<5 AND verified_at IS NULL RETURNING verified_at`,
        [user, digest(user, d.code)],
      );
      if (!a?.verified_at) throw badRequest('Invalid or expired code.');
    } else
      await withTransaction(async (c) => {
        const {
          rows: [a],
        } = await c.query(
          `SELECT id FROM affiliates a WHERE user_id=$1 AND status='approved' AND ${accepted} FOR UPDATE`,
          [user],
        );
        if (!a) throw forbidden();
        const { rows: eligible } = await c.query(
          `SELECT id,commission_amount,minimum FROM affiliate_commissions WHERE affiliate_id=$1 AND currency=$2 AND status='approved' AND withdrawal_id IS NULL AND eligible_at<=now() FOR UPDATE`,
          [a.id, d.currency],
        );
        const total = eligible.reduce((n, x) => n + Number(x.commission_amount), 0);
        if (!total || eligible.some((x) => x.minimum > total))
          throw badRequest('No eligible balance at the required minimum.');
        const {
          rows: [w],
        } = await c.query(
          'INSERT INTO affiliate_withdrawals(affiliate_id,currency,amount) VALUES($1,$2,$3) RETURNING id',
          [a.id, d.currency, total],
        );
        await c.query('UPDATE affiliate_commissions SET withdrawal_id=$1 WHERE id=ANY($2::uuid[])', [
          w.id,
          eligible.map((x) => x.id),
        ]);
      });
    await audit(req, 'affiliate.' + d.action, 'user', user);
    res.json({ ok: true });
  }),
);
manageAffiliates.post(
  '/',
  ah(async (req, res) => {
    const d = parse(
      z.discriminatedUnion('action', [
        z.object({ action: z.literal('terms'), body: z.string().trim().min(20).max(40000) }),
        z.object({
          action: z.literal('rule'),
          code: z.string(),
          rate: z.number().int().min(0).max(10000),
          hold: z.number().int().min(0).max(365),
          minimum: z.number().int().min(0).max(1000000000),
          recurring: z.boolean(),
        }),
        z.object({ action: z.literal('account'), id, status: z.enum(['approved', 'rejected', 'suspended']) }),
        z.object({ action: z.literal('commission'), id, status: z.enum(['approved', 'rejected']) }),
        z.object({
          action: z.literal('withdrawal'),
          id,
          status: z.enum(['approved', 'rejected', 'paid']),
          reference: z.string().trim().max(100).optional(),
        }),
      ]),
      req.body,
    );
    await withTransaction(async (c) => {
      let r;
      if (d.action === 'terms') r = await c.query('INSERT INTO affiliate_terms(body) VALUES($1)', [d.body]);
      if (d.action === 'rule')
        r = await c.query(
          `INSERT INTO affiliate_rules(code,rate,hold_days,minimum,recurring) SELECT code,$2,$3,$4,$5 FROM studio_plans WHERE code=$1 AND kind='workspace'
 ON CONFLICT(code) DO UPDATE SET rate=$2,hold_days=$3,minimum=$4,recurring=$5`,
          [d.code, d.rate, d.hold, d.minimum, d.recurring],
        );
      if (d.action === 'account')
        r = await c.query(
          `UPDATE affiliates a SET status=$2 WHERE id=$1 AND ($2<>'approved' OR (verified_at IS NOT NULL AND ${accepted}))`,
          [d.id, d.status],
        );
      if (d.action === 'commission')
        r = await c.query(
          "UPDATE affiliate_commissions SET status=$2,approved_by=CASE WHEN $2='approved' THEN $3::uuid END,approved_at=CASE WHEN $2='approved' THEN now() END,rejected_by=CASE WHEN $2='rejected' THEN $3::uuid END,rejected_at=CASE WHEN $2='rejected' THEN now() END WHERE id=$1 AND status='pending'",
          [d.id, d.status, req.user.id],
        );
      if (d.action === 'withdrawal') {
        if (d.status === 'paid' && !d.reference) throw badRequest('Record a completed transfer reference.');
        const {
          rows: [w],
        } = await c.query('SELECT * FROM affiliate_withdrawals WHERE id=$1 FOR UPDATE', [d.id]);
        if (!w || !['pending', 'approved'].includes(w.status) || (d.status === 'paid' && w.status !== 'approved'))
          throw badRequest('Review withdrawal status.');
        const { rows: bills } = await c.query(
          'SELECT status,commission_amount FROM affiliate_commissions WHERE withdrawal_id=$1 FOR UPDATE',
          [d.id],
        );
        if (
          d.status !== 'rejected' &&
          (bills.some((b) => b.status !== 'approved') ||
            bills.reduce((n, b) => n + Number(b.commission_amount), 0) !== Number(w.amount) ||
            !(await c.query("SELECT FROM affiliates WHERE id=$1 AND status='approved' FOR SHARE", [w.affiliate_id]))
              .rowCount)
        )
          throw badRequest('Eligibility changed. Reject this request and reconcile the balance.');
        r = await c.query(
          `UPDATE affiliate_withdrawals SET status=$2,transaction_reference=$3,processed_at=now(),completed_at=CASE WHEN $2='paid' THEN now() END WHERE id=$1`,
          [d.id, d.status, d.status === 'paid' ? d.reference : null],
        );
        if (d.status === 'rejected')
          await c.query('UPDATE affiliate_commissions SET withdrawal_id=NULL WHERE withdrawal_id=$1', [d.id]);
        if (d.status === 'paid')
          await c.query("UPDATE affiliate_commissions SET status='paid',paid_at=now() WHERE withdrawal_id=$1", [d.id]);
      }
      if (!r?.rowCount) throw badRequest('Check the record and verification status.');
    });
    await audit(req, 'affiliate.' + d.action, 'affiliate', d.id || d.code || null, { status: d.status, rate: d.rate });
    res.json({ ok: true });
  }),
);
