import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { config } from '../src/config.js';
import { jsonOutbox } from '../src/services/email.js';
import { dispatchScheduledTasks } from '../src/services/automation.js';
import { enqueueAgentExecution, runAgentWorkerTick } from '../src/services/agent-engine.js';
import { reverseStudio } from '../src/services/studio-billing.js';
import { checkUpcomingRenewals, processPendingReminders } from '../src/services/renewal-scheduler.js';
export async function testPlatform({ query, call, admin, alice, bob, agent_id, other }) {
  // The prior queue tests intentionally exercised the two-run quota on this fixture.
  await query('UPDATE ai_agents SET usage_limit=20 WHERE id=$1', [agent_id]);
  const owner = (p, ...a) => call(admin.token, '/api/admin/' + p, ...a);
  const customer = (p, ...a) => call(bob.token, '/api/member/' + p, ...a);
  for (const p of [
    'platform/brains',
    'platform/credits',
    'platform/mcp',
    'platform/finance',
    'platform/summary',
    'platform/plugins',
    'platform/automation',
    'models',
    'affiliates',
  ]) {
    await owner(p);
    await customer('../admin/' + p, undefined, 403);
  }
  const credit = { id: bob.id, amount: 1000000, request: randomUUID(), reason: 'Test balance' };
  await owner('platform/credits', credit);
  await owner('platform/credits', credit);
  assert.equal(
    (await query('SELECT count(*) n FROM studio_ledger WHERE entry=$1', ['grant:' + credit.request])).rows[0].n,
    1,
  );
  const t = await customer('api-tokens', { token_name: 'test', permissions: ['read:agents'] }, 201);
  assert.ok(t.token);
  assert.ok(!JSON.stringify(await customer('api-tokens')).includes(t.token));
  await customer('api-tokens/' + t.id + '/revoke', {});
  console.log('PASS dashboard data, customer denials, credit replay and token lifecycle');
  const original = globalThis.fetch;
  const saved = { ...config.paystack };
  const calls = [];
  Object.assign(config.paystack, { secretKey: 'fixture', baseUrl: 'https://payment.invalid' });
  config.scheduler.enabled = true;
  config.ghostAi.providers.openrouter.apiKey = 'fixture-secret';
  config.ghostAi.providers.anthropic.apiKey = 'fixture-secret';
  const payments = new Map();
  globalThis.fetch = async (url, opts) => {
    const host = new URL(url).hostname;
    if (host === '127.0.0.1') return original(url, opts);
    if (host === 'payment.invalid') {
      if (opts.body) {
        const tx = JSON.parse(opts.body);
        payments.set(tx.reference, tx);
        return Response.json({ status: true, data: { authorization_url: 'https://checkout.invalid' } });
      }
      const ref = String(url).split('/').pop();
      return Response.json({ status: true, data: { ...payments.get(ref), status: 'success', id: 9876543 } });
    }
    if (!['openrouter.ai', 'api.anthropic.com'].includes(host)) throw Error('Unexpected provider');
    calls.push([host, JSON.parse(opts.body).model]);
    return Response.json({
      content: [{ type: 'text', text: 'Sonnet reply' }],
      choices: [{ message: { content: 'OpenRouter reply' } }],
      usage: { input_tokens: 11, output_tokens: 5 },
    });
  };
  try {
    const { models } = await owner('models');
    const basic = models.find((m) => m.code === 'basic');
    await owner('models/tier-assignments/pro', { modelId: basic.id }, 400, 'PUT');
    await owner('models/tier-assignments/basic', { modelId: basic.id }, 200, 'PUT');
    const {
      rows: [pass],
    } = await query(
      "INSERT INTO studio_passes(user_id,kind,plan,ends) SELECT $1,'workspace',to_jsonb(p),now()+interval '3 days' FROM studio_plans p WHERE code='basic' RETURNING id",
      [bob.id],
    );
    for (const code of ['basic', 'pro', 'premium']) {
      await query('UPDATE studio_passes SET plan=(SELECT to_jsonb(p) FROM studio_plans p WHERE code=$1) WHERE id=$2', [
        code,
        pass.id,
      ]);
      const data = await customer('studio');
      const expected = models.find((m) => m.code === code);
      assert.equal(data.assigned.model, expected.model);
      assert.ok(data.assigned.ready);
      assert.ok(!JSON.stringify(data).includes('fixture-secret'));
      const job = await enqueueAgentExecution({
        userId: bob.id,
        agentId: agent_id,
        task: 'Write a proposal',
        source: 'website',
      });
      await runAgentWorkerTick();
      const {
        rows: [result],
      } = await query('SELECT status,model FROM ai_agent_executions WHERE id=$1', [job.id]);
      assert.equal(result.status, 'succeeded');
      assert.equal(result.model, expected.model);
      assert.deepEqual(calls.at(-1), [code === 'premium' ? 'api.anthropic.com' : 'openrouter.ai', expected.model]);
    }
    const before = calls.length;
    await query(
      "UPDATE studio_passes SET plan=jsonb_set(plan,'{backend_model}','true') WHERE user_id=$1 AND kind='mcp'",
      [bob.id],
    );
    const remote = await other('run_agent', { agent_id, task: 'Write another proposal' });
    await runAgentWorkerTick();
    assert.equal((await other('get_task_results', { task_id: remote.id })).status, 'failed');
    assert.equal(calls.length, before);
    console.log('PASS paid Basic, Pro and Premium inference and MCP isolation');
    const task = await customer('platform/automation', {
      name: 'Morning summary',
      agent: agent_id,
      task: 'brief',
      repeat: 'once',
      start: new Date(Date.now() + 600000).toISOString(),
    });
    await call(alice.token, '/api/member/platform/automation/state', { id: task.id, enabled: false }, 404);
    await query("UPDATE workflows SET next_run_at=now()-interval '1 minute' WHERE id=$1", [task.id]);
    assert.equal(await dispatchScheduledTasks(), 1);
    assert.equal(await dispatchScheduledTasks(), 0);
    await runAgentWorkerTick();
    assert.equal((await customer('platform/automation')).items[0].latest, 'succeeded');
    await checkUpcomingRenewals();
    await checkUpcomingRenewals();
    await processPendingReminders();
    assert.equal(
      (await query("SELECT count(*) n FROM renewal_reminders WHERE subscription_id=$1 AND status='sent'", [pass.id]))
        .rows[0].n,
      1,
    );
    console.log('PASS scheduled task, ownership, duplicate prevention and emailed renewal reminder');
    const affiliate = (...args) => customer('affiliates', ...args);
    await owner('affiliates', { action: 'terms', body: 'Test agreement for this isolated fixture.' });
    const { terms } = await affiliate();
    await affiliate({ action: 'apply', version: terms.version });
    const app = (await affiliate()).people[0];
    const approve = { action: 'account', id: app.id, status: 'approved' };
    await owner('affiliates', approve, 400);
    const code = jsonOutbox
      .filter((r) => r.to.includes(bob.email))
      .at(-1)
      .text.match(/\d{8}/)[0];
    await affiliate({ action: 'verify', code });
    await owner('affiliates', approve);
    const click = await call('', '/api/referrals', { code: app.referral_code });
    const password = 'Example-Password123';
    const buyer = await call(
      '',
      '/api/auth/register',
      {
        referral: click.id,
        fullName: 'Referral Customer',
        whatsapp: '+2348088887777',
        email: 'affiliate-test@example.org',
        password,
        confirmPassword: password,
      },
      201,
    );
    await owner('affiliates', { action: 'rule', code: 'basic', rate: 2000, minimum: 0, hold: 0, recurring: true });
    await query("UPDATE studio_plans SET enabled=true WHERE code='basic'");
    const { reference } = await call(buyer.token, '/api/member/studio/checkout', { code: 'basic' });
    for (let i = 0; i < 2; i++) assert.ok((await call(buyer.token, '/api/member/studio/verify/' + reference)).paid);
    const { commissions } = await affiliate();
    assert.equal(commissions.length, 1);
    assert.equal(Number(commissions[0].commission_amount), 380);
    await owner('affiliates', { action: 'commission', id: commissions[0].id, status: 'approved' });
    await affiliate({ action: 'withdraw', currency: 'USD' });
    await affiliate({ action: 'withdraw', currency: 'USD' }, 400);
    const w = (await affiliate()).withdrawals[0];
    await owner('affiliates', { action: 'withdrawal', id: w.id, status: 'approved' });
    await reverseStudio(reference, 'refunded');
    await owner('affiliates', { action: 'withdrawal', id: w.id, status: 'paid', reference: 'fixture' }, 400);
    assert.equal((await affiliate()).commissions[0].status, 'reversed');
    console.log('PASS affiliate approval, verification, attribution, commission, withdrawal and refund reconciliation');
  } finally {
    globalThis.fetch = original;
    Object.assign(config.paystack, saved);
    config.scheduler.enabled = false;
  }
}
