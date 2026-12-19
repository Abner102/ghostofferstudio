import { randomUUID } from 'node:crypto';
import { query, withTransaction } from '../db/pool.js';
import { config } from '../config.js';
import { initializeTransaction, verifyTransaction, requestRefund } from './paystack.js';
import { createNotification } from './notifications.js';
import { badRequest, conflict, forbidden, notFound, HttpError } from '../utils/http.js';

const db = { query };
export const currentPass = 'starts<=now() AND ends>now() AND stopped_at IS NULL';
export async function paymentEnforcement(client = db, lock = false) {
  const { rows: [setting] } = await client.query(
    `SELECT enforcement_enabled FROM studio_payment_control WHERE singleton=true${lock ? ' FOR UPDATE' : ''}`,
  );
  return setting?.enforcement_enabled !== false;
}
export const adminWorkspacePlan = Object.freeze({
  code: 'premium', kind: 'workspace', name: 'Super Admin Workspace', price: 0,
  tokens: 0, enabled: true, agent_limit: 1000, plugin_limit: 1000,
  request_limit: 1000000000, execution_limit: 1000000000, rpm: 1000000,
  premium: true, options: { intelligence: 'premium', concurrent: 3, collaborations: 1000000000,
    team_size: 10, storage: 1000000, support: 'Admin', features: 'Administrative Workspace access' },
});
export async function provisionSuperAdminAgents(user, client = db) {
  const { rowCount } = await client.query("SELECT 1 FROM users WHERE id=$1 AND role='super_admin' AND is_active", [user]);
  if (!rowCount) return false;
  await client.query(`INSERT INTO ai_agent_subscriptions
    (user_id,agent_id,status,execution_status,billing_period,provider,price_minor,currency,plan_assignment,workspace_admin_access,current_period_start)
    SELECT $1,a.id,'active','active','one_time','admin',0,a.currency,false,true,now()
    FROM ai_agents a WHERE a.status='published'
    ON CONFLICT(user_id,agent_id) DO UPDATE SET status='active',execution_status='active',workspace_admin_access=true
      WHERE ai_agent_subscriptions.workspace_admin_access`, [user]);
  return true;
}
export async function passFor(user, kind, client = db, lock = false) {
  const { rows } = await client.query(
    `SELECT * FROM studio_passes WHERE user_id=$1 AND (kind=$2 OR ($2='mcp' AND kind='workspace' AND plan->'options'->>'include_mcp'='true')) AND ${currentPass}
    ORDER BY (kind=$2) DESC,starts DESC LIMIT 1 ${lock ? 'FOR UPDATE' : ''}`,
    [user, kind],
  );
  if (rows[0]) return rows[0];
  if (kind !== 'workspace' || !(await provisionSuperAdminAgents(user, client))) return undefined;
  return { id: null, user_id: user, kind: 'workspace', starts: new Date(), ends: new Date('9999-12-31T23:59:59.999Z'),
    requests: 0, executions: 0, collaborations: 0, is_admin_access: true, plan: adminWorkspacePlan };
}
export async function balance(user, client = db) {
  return (
    await client.query(
      `SELECT coalesce(sum(amount),0)::bigint AS n FROM studio_ledger l WHERE user_id=$1 AND valid_from<=now()`,
      [user],
    )
  ).rows[0].n;
}

export function quote(plan, period = 'monthly') {
  const o = plan.options || {};
  const price = period === 'annual' ? o.annual : plan.price;
  if (!price || (period === 'annual' && plan.kind === 'topup'))
    throw badRequest('This billing interval is unavailable.');
  const discount = !o.until || new Date(o.until) > new Date() ? o.discount || 0 : 0;
  const net = price - Math.floor((price * discount) / 100);
  return net + Math.round((net * (o.tax || 0)) / 10000);
}
const catalogSql = `SELECT p.*,ARRAY(SELECT a.id FROM studio_plan_agents x JOIN ai_agents a ON a.id=x.agent_id
 WHERE x.code=p.code AND a.status='published' AND a.sales_mode<>'hidden'
 ORDER BY CASE WHEN a.name ILIKE '%personal assistant%' THEN 0 ELSE 1 END,a.name) AS agents
 FROM studio_plans p WHERE enabled AND NOT archived`;
export async function storefront(user) {
  const { rows: plans } = await query(catalogSql + ' ORDER BY kind,price');
  const { rows: passes } = await query(
    `SELECT *,(${currentPass}) AS active,ARRAY(SELECT agent_id FROM studio_selections WHERE pass_id=p.id) AS selected
    FROM studio_passes p WHERE user_id=$1 AND (ends>now() OR grace_until>now()) AND stopped_at IS NULL ORDER BY starts`,
    [user],
  );
  const { rows: listings } = await query(
    "SELECT id,name,description,capabilities,integrations FROM ai_agents WHERE status='published' AND sales_mode<>'hidden' ORDER BY name",
  );
  return {
    plans: plans.map((p) => ({
      ...p,
      total: quote(p),
      annual_total: p.options?.annual && p.kind !== 'topup' ? quote(p, 'annual') : null,
    })),
    passes,
    listings,
    balance: await balance(user),
  };
}
export async function provision(client, user, pass, selection) {
  const plan = pass.plan;
  if (plan.kind !== 'workspace') return;
  if (!selection.length) throw conflict('This Workspace plan has no AI employees assigned yet. Please contact support.');
  const assigned = Array.isArray(plan.agents) ? plan.agents : [];
  if (selection.length > plan.agent_limit || !selection.every((id) => assigned.includes(id)))
    throw forbidden('Selection outside plan.');
  const available = await client.query(
    "SELECT id FROM ai_agents WHERE id=ANY($1::uuid[]) AND status='published' AND sales_mode<>'hidden' FOR SHARE",
    [selection],
  );
  if (available.rowCount !== selection.length) throw conflict('An assigned AI employee is temporarily unavailable. Retry provisioning later.');
  // Registration normally creates the Brain. Keep provisioning safe for imported
  // accounts and older records as well, even if every agent insert is a retry.
  await client.query('INSERT INTO ai_brains(user_id) VALUES($1) ON CONFLICT(user_id) DO NOTHING', [user]);
  await client.query(
    `INSERT INTO studio_selections(pass_id,agent_id,blueprint_version,status,installed_at)
    SELECT $1,a.id,a.live_version,'installed',now() FROM ai_agents a WHERE a.id=ANY($2::uuid[])
    ON CONFLICT(pass_id,agent_id) DO NOTHING`,
    [pass.id, selection],
  );
  await client.query(
    `INSERT INTO ai_agent_subscriptions(user_id,agent_id,status,execution_status,billing_period,provider,price_minor,currency,plan_assignment,current_period_start,blueprint_version)
    SELECT $1,a.id,'active','active','one_time','admin',0,a.currency,true,now(),a.live_version
    FROM ai_agents a WHERE a.id=ANY($2::uuid[]) ON CONFLICT(user_id,agent_id) DO UPDATE SET
      execution_status=CASE WHEN ai_agent_subscriptions.execution_status IN ('needs_setup','configured')
        THEN 'active' ELSE ai_agent_subscriptions.execution_status END,
      blueprint_version=coalesce(ai_agent_subscriptions.blueprint_version,excluded.blueprint_version)`,
    [user, selection],
  );
}
export async function addSelection(user, id, chosen) {
  await withTransaction(async (c) => {
    const pass = await passFor(user, 'workspace', c, true);
    if (!pass || pass.id !== id) throw forbidden();
    const old = (await c.query('SELECT agent_id FROM studio_selections WHERE pass_id=$1', [id])).rows.map(
      (a) => a.agent_id,
    );
    const valid = await c.query(
      "SELECT id FROM ai_agents WHERE id=ANY($1::uuid[]) AND status='published' AND sales_mode<>'hidden'",
      [chosen],
    );
    if (valid.rowCount !== chosen.length) throw forbidden();
    await provision(c, user, pass, [...new Set([...old, ...chosen])]);
  });
}
export async function checkout(user, code, oauth, { period = 'monthly', selected = [], trial = false } = {}) {
  const adminWorkspaceTest = user.role === 'super_admin' && ['basic', 'pro', 'premium'].includes(code);
  const offersSql = adminWorkspaceTest
    ? catalogSql.replace('WHERE enabled AND NOT archived', "WHERE kind='workspace' AND code IN ('basic','pro','premium') AND NOT archived")
    : catalogSql;
  const {
    rows: [plan],
  } = await query(offersSql + ' AND p.code=$1', [code]);
  if (!plan) throw notFound('Package unavailable.');
  const assignedAgents = Array.isArray(plan.agents) ? plan.agents : [];
  // Workspace entitlements belong to the plan. Customers do not have to select,
  // install, or activate the specialists included in it.
  const provisionedSelection = plan.kind === 'workspace'
    ? assignedAgents.slice(0, plan.agent_limit)
    : [];
  if (selected.length && (
    selected.length > plan.agent_limit || new Set(selected).size !== selected.length ||
    !selected.every((id) => assignedAgents.includes(id))
  )) throw badRequest('Choose eligible agents within the plan limit.');
  if (plan.kind === 'workspace' && !provisionedSelection.length)
    throw conflict('This Workspace plan is still being prepared. Please try again later.');
  const opt = plan.options || {};
  const current = await passFor(user.id, plan.kind);
  if (plan.kind === 'mcp' && current?.kind === 'workspace') throw conflict('Your Workspace plan already includes MCP.');
  if (plan.kind === 'topup' && !(await passFor(user.id, 'workspace')))
    throw forbidden('Activate a Workspace plan before topping up.');
  if (
    provisionedSelection.length > plan.agent_limit ||
    new Set(provisionedSelection).size !== provisionedSelection.length ||
    !provisionedSelection.every((id) => assignedAgents.includes(id))
  )
    throw badRequest('Choose eligible agents within the plan limit.');
  if (current && current.plan.code !== code) {
    const down = current.plan.agent_limit > plan.agent_limit;
    if (current.plan.options?.[down ? 'downgrade' : 'upgrade'] === false)
      throw forbidden('Changing this plan is disabled.');
  }
  if (
    current &&
    (
      await query('SELECT 1 FROM studio_passes WHERE user_id=$1 AND kind=$2 AND starts>now() AND stopped_at IS NULL', [
        user.id,
        plan.kind,
      ])
    ).rowCount
  ) {
    throw conflict('A paid term is already scheduled. Contact support to change it.');
  }
  if (trial) {
    if (plan.kind !== 'workspace' || !opt.trial) throw forbidden('No trial available.');
    return withTransaction(async (c) => {
      await c.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [user.id]);
      const { rows:[offer] } = await c.query('SELECT trial_tasks,trial_days FROM studio_member_offer WHERE singleton');
      if (!offer.trial_days || user.role !== 'member') throw forbidden('Trials are unavailable.');
      if ((await c.query("SELECT 1 FROM studio_passes WHERE user_id=$1 AND kind='workspace'", [user.id])).rowCount)
        throw conflict('Trials are for first-time customers.');
      const {
        rows: [pass],
      } = await c.query(
        `INSERT INTO studio_passes(user_id,kind,plan,ends,access_source) VALUES($1,'workspace',$2,now()+interval '1 day'*$3::int,'trial') RETURNING *`,
        [user.id, { ...plan, trial: true, tokens: 0, price: 0, execution_limit:Math.min(plan.execution_limit,offer.trial_tasks),
          options:{...opt,include_mcp:false} }, Math.min(opt.trial,offer.trial_days)],
      );
      await provision(c, user.id, pass, provisionedSelection);
      return { trial: true };
    });
  }
  if (plan.kind === 'workspace' && !adminWorkspaceTest && !(await paymentEnforcement())) {
    const activation = await withTransaction(async (c) => {
      await c.query('SELECT id FROM users WHERE id=$1 AND is_active FOR UPDATE', [user.id]);
      const enabled = await paymentEnforcement(c, true);
      if (enabled) throw conflict('Payment requirements changed. Please try checkout again.');
      const { rows: [existing] } = await c.query(
        `SELECT * FROM studio_passes WHERE user_id=$1 AND kind='workspace' AND ${currentPass}
         ORDER BY starts DESC LIMIT 1 FOR UPDATE`, [user.id]);
      if (existing?.plan?.code === code && existing.access_source === 'promotional')
        return { freeAccess: true, active: true, passId: existing.id };
      const promo = existing?.access_source === 'promotional' ? existing : null;
      // Credits carry over. Grant only the increase over the highest allocation
      // already issued this free term, without debiting paid top-ups on downgrade.
      const granted = promo?.plan.promo_granted ?? promo?.plan.tokens ?? 0;
      if (existing) await c.query('UPDATE studio_passes SET stopped_at=now() WHERE id=$1', [existing.id]);
      const freePlan = { ...plan, period, selected: provisionedSelection, days: period === 'annual' ? 365 : plan.days,
        price: 0, promotional: true, promo_granted: Math.max(granted, plan.tokens), original_price: amountForPlan(plan, period) };
      const { rows: [pass] } = await c.query(
        `INSERT INTO studio_passes(user_id,kind,plan,ends,access_source,
           requests,executions,collaborations,remote_executions,recent,window_start)
         VALUES($1,'workspace',$2,coalesce($4::timestamptz,now()+interval '1 day'*$3::int),'promotional',
           $5,$6,$7,$8,$9,coalesce($10::timestamptz,now())) RETURNING *`,
        [user.id, freePlan, freePlan.days, promo?.ends, promo?.requests || 0, promo?.executions || 0,
          promo?.collaborations || 0, promo?.remote_executions || 0, promo?.recent || 0, promo?.window_start]);
      await provision(c, user.id, pass, provisionedSelection);
      await c.query(`INSERT INTO studio_ledger(entry,user_id,amount,reason) VALUES($1,$2,$3,'promotional workspace allowance') ON CONFLICT DO NOTHING`,
        ['promo:' + pass.id, user.id, freePlan.promo_granted - granted]);
      return { freeAccess: true, active: true, passId: pass.id };
    });
    if (activation.passId && activation.freeAccess) {
      await createNotification({ title: 'Your AI Workspace is ready',
        body: `Your ${plan.name} Workspace is active with ${provisionedSelection.length} AI employee${provisionedSelection.length === 1 ? '' : 's'} installed.`,
        category: 'workspace', audience: 'user', targetUserId: user.id, linkUrl: '/dashboard/ai/workspace',
        sendEmail: false, sendPush: true, triggerKey: `workspace-ready:${activation.passId}`,
      }).catch((err) => console.error('[studio] promotional Workspace notification failed', err.message));
    }
    return activation;
  }
  const reference = 'GOSP-' + randomUUID();
  const amount = quote(plan, period);
  const snapshot = {
    ...plan,
    period,
    selected: provisionedSelection,
    days: period === 'annual' ? 365 : plan.days,
    price: amount,
    previous: current?.id || null,
  };
  await query('INSERT INTO studio_invoices(reference,user_id,plan,amount) VALUES($1,$2,$3,$4)', [
    reference,
    user.id,
    snapshot,
    amount,
  ]);
  const result = await initializeTransaction({
    email: user.email,
    currency: opt.currency || 'NGN',
    amountKobo: amount,
    reference,
    callbackUrl: config.frontendUrl + (oauth ? '/oauth/authorize' : '/dashboard/ai/plans') + '?reference=' + reference,
    metadata: { purpose: 'studio', plan: code, user_id: user.id },
  });
  return { reference, authorizationUrl: result.authorization_url };
}
function amountForPlan(plan, period) {
  return quote(plan, period);
}
export async function refundStudio(reference) {
  const { rowCount, rows } = await query(
    "UPDATE studio_invoices SET refund_status='requested' WHERE reference=$1 AND status='paid' AND refund_status IS NULL AND transaction_id IS NOT NULL RETURNING transaction_id",
    [reference],
  );
  if (!rowCount) throw conflict('Refund unavailable or already requested.');
  try {
    const result = await requestRefund(rows[0].transaction_id);
    if (result.status === 'processed') await reverseStudio(reference, 'refunded');
  } catch (err) {
    await query("UPDATE studio_invoices SET refund_status='review' WHERE reference=$1 AND refund_status='requested'", [
      reference,
    ]);
    throw err;
  }
}
export async function reverseStudio(reference, status) {
  await withTransaction(async (c) => {
    const {
      rows: [bill],
    } = await c.query(
      "UPDATE studio_invoices SET refund_status=$2,status=$2 WHERE reference=$1 AND status IN ('paid','pending','failed') RETURNING user_id",
      [reference, status],
    );
    if (!bill) return;
    await c.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [bill.user_id]);
    await c.query('UPDATE studio_passes SET stopped_at=now() WHERE reference=$1', [reference]);
    await c.query(
      `UPDATE affiliate_commissions SET status=CASE WHEN paid_at IS NULL THEN 'reversed' ELSE 'recovery_required' END WHERE reference=$1`,
      [reference],
    );
    await c.query(
      `INSERT INTO studio_ledger(entry,user_id,amount,valid_from,reason)
      SELECT 'reverse:'||entry,user_id,-amount,valid_from,$2 FROM studio_ledger WHERE entry=$1 OR (valid_from<=now() AND entry LIKE ($1||':month:%')) ON CONFLICT DO NOTHING`,
      [reference, status],
    );
  });
}
export async function verifyStudio(reference, user) {
  const {
    rows: [row],
  } = await query('SELECT status FROM studio_invoices WHERE reference=$1 AND ($2::uuid IS NULL OR user_id=$2)', [
    reference,
    user,
  ]);
  if (!row) throw notFound();
  const notifyReady = async () => {
    const { rows: [invoice] } = await query(
      `SELECT i.user_id,i.plan->>'name' AS plan,
        (SELECT count(*)::int FROM studio_selections s WHERE s.pass_id=p.id AND s.status='installed') AS agents
       FROM studio_invoices i LEFT JOIN studio_passes p ON p.reference=i.reference
       WHERE i.reference=$1 AND i.status='paid' AND i.plan->>'kind'='workspace'`, [reference]);
    if (!invoice) return;
    await createNotification({
      title: 'Your AI Workspace is ready',
      body: `Your ${invoice.plan || 'AI Workspace'} is active with ${invoice.agents} AI employee${invoice.agents === 1 ? '' : 's'} installed. Open AI Workspace to start chatting.`,
      category: 'workspace', audience: 'user', targetUserId: invoice.user_id,
      linkUrl: '/dashboard/ai/workspace', sendEmail: false, sendPush: true,
      triggerKey: `workspace-ready:${reference}`,
    }).catch((err) => console.error('[studio] workspace notification failed', err.message));
  };
  if (row.status === 'failed' && user == null)
    await query("UPDATE studio_invoices SET status='pending' WHERE reference=$1 AND status='failed'", [reference]);
  else if (row.status !== 'pending') {
    const result = { paid: row.status === 'paid', status: row.status };
    if (result.paid) await notifyReady();
    return result;
  }
  const tx = await verifyTransaction(reference);
  if (tx.status !== 'success') {
    const status = ['failed', 'abandoned'].includes(tx.status) ? 'failed' : 'pending';
    if (status === 'failed')
      await query("UPDATE studio_invoices SET status='failed' WHERE reference=$1 AND status='pending'", [reference]);
    return { paid: false, status };
  }
  const result = await withTransaction(async (client) => {
    const {
      rows: [bill],
    } = await client.query('SELECT * FROM studio_invoices WHERE reference=$1 FOR UPDATE', [reference]);
    if (bill.status !== 'pending') return { paid: bill.status === 'paid', status: bill.status };
    if (
      tx.reference !== reference ||
      !tx.id ||
      Number(tx.amount) !== bill.amount ||
      tx.currency !== (bill.plan.options?.currency || 'NGN')
    ) {
      await client.query("UPDATE studio_invoices SET status='review' WHERE reference=$1", [reference]);
      return { paid: false, status: 'review' };
    }
    const { user_id: owner, plan } = bill;
    await client.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [owner]);
    let starts = null;
    if (plan.kind !== 'topup') {
      const {
        rows: [last],
      } = await client.query(
        `SELECT id,plan,ends FROM studio_passes WHERE user_id=$1 AND kind=$2 AND ends>now()
        AND stopped_at IS NULL ORDER BY ends DESC LIMIT 1 FOR UPDATE`,
        [owner, plan.kind],
      );
      if (last && last.id !== plan.previous) {
        await client.query("UPDATE studio_invoices SET status='review' WHERE reference=$1", [reference]);
        return { paid: false, status: 'review' };
      }
      if (last?.plan.code === plan.code && !last.plan.trial) starts = last.ends;
      else if (last && !last.plan.trial && last.plan.agent_limit > plan.agent_limit) {
        starts = last.ends;
        await client.query("UPDATE studio_passes SET grace_until=ends+$2::int*interval '1 day' WHERE id=$1", [
          last.id,
          last.plan.options?.grace ?? 7,
        ]);
      } else if (last) await client.query('UPDATE studio_passes SET stopped_at=now() WHERE id=$1', [last.id]);
      const {
        rows: [pass],
      } = await client.query(
        `INSERT INTO studio_passes(user_id,kind,plan,starts,ends,reference)
        SELECT $1,$2,$3,at_time,at_time+($4::int*interval '1 day'),$5 FROM (SELECT coalesce($6::timestamptz,now()) AS at_time) t RETURNING *`,
        [owner, plan.kind, plan, plan.days, reference, starts],
      );
      await provision(client, owner, pass, plan.selected || []);
    }
    if (plan.kind !== 'mcp')
      await client.query(
        `INSERT INTO studio_ledger(entry,user_id,amount,reason,valid_from)
      VALUES($1,$2,$3,$4,coalesce($5::timestamptz,now()))`,
        [reference, owner, plan.tokens, plan.kind, starts],
      );
    if (plan.kind === 'workspace' && plan.period === 'annual') {
      await client.query(
        `INSERT INTO studio_ledger(entry,user_id,amount,reason,valid_from)
       SELECT $1||':month:'||n,user_id,$2,'monthly allowance',starts+n*interval '1 month'
       FROM studio_passes CROSS JOIN generate_series(1,11) n WHERE reference=$1
       ON CONFLICT DO NOTHING`,
        [reference, plan.tokens],
      );
    }
    await client.query("UPDATE studio_invoices SET status='paid',paid_at=now(),transaction_id=$2 WHERE reference=$1", [
      reference,
      String(tx.id),
    ]);
    if (plan.kind === 'workspace') {
      await client.query(
        `INSERT INTO affiliate_commissions(affiliate_id,referral_id,user_id,eligible_product_type,plan_code,reference,purchase_amount,commission_rate,commission_amount,currency,eligible_at,minimum)
      SELECT a.id,r.id,$1,'workspace',$2,$3,$4::bigint,f.rate/100.0,floor($4::bigint::numeric*f.rate/10000),$5,now()+f.hold_days*interval '1 day',f.minimum
      FROM affiliate_referrals r JOIN affiliates a ON a.id=r.affiliate_id JOIN users u ON u.id=a.user_id
      JOIN affiliate_rules f ON f.code=$2 JOIN affiliate_acceptance ac ON ac.affiliate_id=a.id AND ac.version=(SELECT version FROM affiliate_terms ORDER BY created_at DESC LIMIT 1)
      WHERE r.referred_user_id=$1 AND a.user_id<>$1 AND u.is_active AND a.status='approved' AND a.verified_at IS NOT NULL
      AND f.rate>0 AND floor($4::bigint::numeric*f.rate/10000)>0
      AND (f.recurring OR NOT EXISTS(SELECT FROM studio_invoices i WHERE i.user_id=$1 AND i.status='paid' AND i.reference<>$3 AND i.plan->>'code'=$2))
      ON CONFLICT(reference) DO NOTHING`,
        [owner, plan.code, reference, bill.amount, tx.currency],
      );
    }
    return { paid: true, status: 'paid' };
  });
  if (result.paid) await notifyReady();
  return result;
}

// Lock the current period to serialize counters and limits across all MCP sessions.
export async function meterMcp(user) {
  return withTransaction(async (client) => {
    const pass = await passFor(user, 'mcp', client, true);
    if (!pass) throw forbidden('An active Ghost Offers MCP subscription is required.');
    const { rowCount } = await client.query(
      `UPDATE studio_passes SET requests=requests+1,
      recent=CASE WHEN window_start<=now()-interval '1 minute' THEN 1 ELSE recent+1 END,
      window_start=CASE WHEN window_start<=now()-interval '1 minute' THEN now() ELSE window_start END
      WHERE id=$1 AND requests<$2 AND (recent<$3 OR window_start<=now()-interval '1 minute')`,
      [pass.id, pass.plan.request_limit, pass.plan.rpm],
    );
    if (!rowCount) throw new HttpError(429, 'MCP request limit reached. Check your current plan and minute limit.');
    return pass;
  });
}
export async function mcpAgents(user, pass, client = db) {
  const { rows } = await client.query(
    `SELECT agent_id,share_brain FROM ai_agent_subscriptions WHERE user_id=$1
    AND mcp_enabled AND ai_access_basis(id) IS NOT NULL ORDER BY created_at,id LIMIT $2`,
    [user, pass.plan.agent_limit],
  );
  return rows;
}
export async function countExecution(client, user, agent, kind) {
  const pass = await passFor(user, kind, client, true);
  if (!pass) throw forbidden('An active ' + kind + ' subscription is required.');
  if (pass.is_admin_access) return pass;
  if (kind === 'mcp' && !(await mcpAgents(user, pass, client)).some((a) => a.agent_id === agent))
    throw forbidden('Agent unavailable on this MCP plan.');
  if (kind === 'workspace') {
    const { rowCount } = await client.query(
      `UPDATE studio_passes SET requests=requests+1,
      recent=CASE WHEN window_start<=now()-interval '1 minute' THEN 1 ELSE recent+1 END,
      window_start=CASE WHEN window_start<=now()-interval '1 minute' THEN now() ELSE window_start END
      WHERE id=$1 AND requests<$2 AND (window_start<=now()-interval '1 minute' OR recent<$3)`,
      [pass.id, pass.plan.request_limit, pass.plan.rpm],
    );
    if (!rowCount) throw forbidden('Workspace request limit reached.');
  }
  const column = kind === 'mcp' && pass.kind === 'workspace' ? 'remote_executions' : 'executions';
  const { rowCount } = await client.query(
    `UPDATE studio_passes SET ${column}=${column}+1 WHERE id=$1 AND ${column}<$2`,
    [pass.id, pass.plan.execution_limit],
  );
  if (!rowCount) throw forbidden('Execution allowance exhausted for this term.');
  return pass;
}
export async function reserve(job, amount, turn = 0) {
  return withTransaction(async (client) => {
    await client.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [job.user_id]);
    const {
      rows: [task],
    } = await client.query(
      `SELECT e.pass_id,u.role FROM ai_agent_executions e JOIN ai_agent_subscriptions s ON s.id=e.subscription_id
       JOIN users u ON u.id=e.user_id WHERE e.id=$1 AND e.status='running' AND e.attempts=$2 AND e.user_id=$3 AND e.pass_id IS NOT DISTINCT FROM $4
       AND e.source='website' AND u.is_active AND ai_access_basis(s.id) IS NOT NULL AND s.execution_status='active'
       AND (NOT $5 OR s.share_brain) FOR UPDATE OF e`,
      [job.id, job.attempts, job.user_id, job.pass_id, !!job.request_data.useBrain],
    );
    if (!task) throw conflict('Job no longer running.');
    if (task.pass_id == null && task.role === 'super_admin') return;
    if (task.pass_id) {
      const { rows:[term] } = await client.query(
        `SELECT access_source FROM studio_passes WHERE user_id=$1 AND id=$2 AND kind='workspace' AND ${currentPass}`,
        [job.user_id,task.pass_id]);
      if (!term) throw forbidden('Workspace term ended.');
      // Trial tasks were counted atomically on enqueue. Never consume paid credits.
      if (term.access_source === 'trial') return;
    }
    if ((await balance(job.user_id, client)) < amount)
      throw Object.assign(forbidden(), {
        publicMessage: 'Insufficient Workspace tokens. Top up or shorten this request.',
      });
    await client.query(
      "INSERT INTO studio_ledger(entry,user_id,amount,execution_id,reason) VALUES($1,$2,$3,$4,'hold')",
      ['hold:' + job.id + (turn ? ':tool' : ''), job.user_id, -amount, job.id],
    );
  });
}
export async function settle(job, used, turn = 0) {
  // Each hold has exactly one matching adjustment, even after a retry or cancellation.
  await query(
    `INSERT INTO studio_ledger(entry,user_id,amount,execution_id,reason)
    SELECT $1,user_id, -amount-least(-amount,$2::bigint),execution_id,'settlement' FROM studio_ledger WHERE entry=$3
    ON CONFLICT DO NOTHING`,
    ['settle:' + job.id + (turn ? ':tool' : ''), used, 'hold:' + job.id + (turn ? ':tool' : '')],
  );
}
export async function recoverHolds() {
  await query(`INSERT INTO studio_ledger(entry,user_id,amount,execution_id,reason)
    SELECT 'settle:'||substring(l.entry from 6),l.user_id,-l.amount,l.execution_id,'released' FROM studio_ledger l
    JOIN ai_agent_executions e ON e.id=l.execution_id WHERE l.reason='hold' AND e.status IN ('cancelled','failed','queued')
    AND l.created_at<now()-interval '4 minutes' AND NOT EXISTS (SELECT FROM studio_ledger x WHERE x.entry='settle:'||substring(l.entry from 6))
    ON CONFLICT DO NOTHING`);
}
