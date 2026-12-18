import assert from 'node:assert/strict';
import { jsonOutbox } from '../src/services/email.js';
import { reverseStudio, passFor, meterMcp } from '../src/services/studio-billing.js';

export async function management({ admin, call, alice, query, checkOperations }) {
  const owner = (...args) => call(admin.token, '/api/admin/team', ...args);
  const email = 'team@example.com',
    password = 'Team-test-Password123!';
  const data = {
    email,
    full_name: 'Support lead',
    departments: ['Support'],
    permissions: ['customers.view', 'support.reply'],
  };
  await call(alice.token, '/api/admin/team', data, 403);
  await owner({ ...data, action: 'create', permissions: ['owner'] }, 400);
  const { id } = await owner({ ...data, action: 'create' });
  const last = () => jsonOutbox.filter((r) => r.to.includes(email)).at(-1).text;
  const token = last().split('#').pop();
  assert.ok(!JSON.stringify(await owner()).includes(token));
  const accept = (status = 200) => call('', '/api/auth/admin-invitation', { token, secret: password }, status);
  await accept();
  await accept(400);
  const login = (code, status = 200) => call('', '/api/auth/login', { email, password, code }, status);
  assert.equal((await login()).mfa, true);
  await login('00000000', 401);
  const code = last().match(/\d{8}/)[0];
  const session = (await login(code)).token;
  await login(code, 401);
  const op = (path, ...args) => call(session, '/api/operations' + path, ...args);
  assert.deepEqual((await op('')).departments, ['Support']);
  await call(session, '/api/admin/team', { action: 'promote', email }, 403);
  await call(session, '/api/admin/ghost-ai/brain/operations', undefined, 403);
  await call(session, '/api/admin/studio', undefined, 403);
  await op('/ai.usage', undefined, 403);
  await op('/customers.suspend', { record: alice.id, value: true }, 403);
  assert.ok((await op('/customers.view')).items.every((x) => !x.password_hash && x.email !== admin.email));
  const ticket = (
    await query("INSERT INTO member_questions(user_id,question) VALUES($1,'Need help') RETURNING id", [alice.id])
  ).rows[0];
  await op('/support.reply', { record: ticket.id, value: 'We can help.' });
  assert.equal((await op('/support.reply')).items[0].answer, 'We can help.');
  if (checkOperations) await checkOperations(session);
  await owner({ id, action: 'suspend' });
  await op('', undefined, 401);
  await login(undefined, 403);
  await owner({ id, action: 'activate' });
  await op('', undefined, 401);
  await owner({ ...data, id, action: 'edit', permissions: ['customers.suspend'] });
  await login();
  const renewed = (await login(last().match(/\d{8}/)[0])).token;
  await call(renewed, '/api/operations/customers.suspend', { record: admin.id, value: true }, 404);
  const all = Object.values((await owner()).groups).flat();
  await owner({ ...data, id, action: 'edit', permissions: all });
  await login();
  const full = (await login(last().match(/\d{8}/)[0])).token;
  for (const permission of all)
    assert.ok(Array.isArray((await call(full, '/api/operations/' + permission)).items), permission);
  await call(full, '/api/admin/team', undefined, 403);
  await call(full, '/api/operations/support.view', { record: ticket.id, value: 'override' }, 403);
  await owner({ id, action: 'reset' });
  await call(full, '/api/operations', undefined, 401);
  await call(renewed, '/api/operations', undefined, 401);
  await owner({ id, action: 'revoke' });
  await owner({ id, action: 'delete' });
  const team = await owner();
  assert.equal(team.items.length, 0);
  assert.ok(team.logs.some((a) => a.action === 'ops.support.reply.change' && a.details.outcome === 'success'));
  assert.ok(team.logs.some((a) => a.details?.outcome === 'failure'));
  const member = await call(
    '',
    '/api/auth/register',
    {
      fullName: 'Temporary operator',
      email: 'temp@example.org',
      whatsapp: '+2348034567800',
      password,
      confirmPassword: password,
    },
    201,
  );
  const promoted = await owner({ ...data, action: 'promote', email: 'temp@example.org' });
  assert.equal(promoted.id, member.user.id);
  await call(member.token, '/api/auth/me', undefined, 401);
  const newInvite = jsonOutbox
    .filter((r) => r.to.includes('temp@example.org'))
    .at(-1)
    .text.split('#')
    .pop();
  await call('', '/api/auth/admin-invitation', { token: newInvite, secret: password });
  await owner({ action: 'demote', id: promoted.id });
  const customer = await call('', '/api/auth/login', { email: 'temp@example.org', password });
  assert.equal(customer.user.role, 'member');
  await call(customer.token, '/api/operations', undefined, 403);
  console.log(
    'PASS Main Admin invitation, MFA, revocation, support reply, permissions, owner isolation and audit history',
  );
}
export async function bundles({ manage, call, query, admin }) {
  const { token, user } = await call(
    '',
    '/api/auth/register',
    {
      fullName: 'Bundle Customer',
      email: 'bundle@example.org',
      whatsapp: '+2348034567890',
      password: 'Strong-Test-123',
      confirmPassword: 'Strong-Test-123',
    },
    201,
  );
  const api = (p, ...a) => call(token, '/api/member/studio' + p, ...a);
  const info = await manage();
  const agents = info.agents
    .filter((a) => a.status === 'published')
    .map((x) => x.id)
    .slice(0, 2);
  assert.equal(agents.length, 2);
  const basic = {
    ...info.plans.find((p) => p.code === 'basic'),
    code: 'flex',
    name: 'Flex',
    agents,
    agent_limit: 1,
    enabled: true,
    price: 2000,
    options: { currency: 'NGN', tax: 1000, discount: 10, annual: 20000, include_mcp: true },
  };
  await manage('/plan', basic);
  await manage('/plan', { ...basic, price: 2200 });
  assert.equal((await api('')).plans.find((p) => p.code === 'flex').total, 2178);
  await api('/checkout', { code: 'flex', selected: agents }, 400);
  const { reference } = await api('/checkout', { code: 'flex', selected: [agents[0]], period: 'annual' });
  assert.equal((await api('')).agents.length, 0);
  assert.ok((await api('/verify/' + reference)).paid);
  const after = await api('');
  assert.equal(after.agents.length, 1);
  assert.equal(after.invoices[0].amount, 19800);
  assert.equal(after.balance, basic.tokens);
  assert.equal((await query("SELECT count(*) n FROM studio_ledger WHERE entry LIKE ($1||':month:%')",[reference])).rows[0].n,11);
  await api('/select', { id: after.passes[0].id, agents: [agents[1]] }, 403);
  await call(token, '/api/member/agents/' + agents[0] + '/checkout', { period: 'monthly' }, 409);
  assert.equal((await meterMcp(user.id)).id, after.passes[0].id);
  const original = info.agents.find((a) => a.id === agents[1]);
  await manage('/agent', { ...original, sales_mode: 'addon', addon_price: 3200 });
  const addOn = (status) =>
    call(token, '/api/member/agents/' + agents[1] + '/checkout', { period: 'one_time' }, status);
  const purchase = await addOn(201);
  const payment = await call(token, '/api/payments/agent/verify/' + purchase.reference);
  assert.equal(Number(payment.billing.amount_minor), 3200);
  assert.ok(payment.paid);
  await addOn(409);
  const revenue = async () => Object.fromEntries(
    (await manage()).metrics.revenue.map((r) => [r.currency, Number(r.minor_units)]),
  );
  const before = await revenue();
  await query(
    `INSERT INTO studio_invoices(reference,user_id,plan,amount,status)
     VALUES('currency-fixture',$1,'{"options":{"currency":"USD"}}',1900,'paid')`,
    [user.id],
  );
  const afterUsd = await revenue();
  assert.equal(afterUsd.NGN, before.NGN);
  assert.equal(afterUsd.USD, (before.USD || 0) + 1900);
  await reverseStudio('currency-fixture', 'refunded');
  assert.deepEqual(await revenue(), before);
  console.log('PASS separate USD and NGN revenue totals and refund adjustment');
  await manage('/agent', original);
  await manage('/plan', { ...basic, code: 'flex-plus', agent_limit: 2, options: { currency: 'NGN' } });
  const next = await api('/checkout', { code: 'flex-plus', selected: agents });
  assert.ok((await api('/verify/' + next.reference)).paid);
  assert.equal((await query("SELECT sum(amount)::bigint AS future FROM studio_ledger WHERE user_id=$1 AND valid_from>now()",[user.id])).rows[0].future,0);
  assert.equal((await api('')).agents.length, 2);
  assert.equal(await passFor(user.id, 'mcp'), undefined);
  const down = await api('/checkout', { code: 'flex', selected: [agents[1]] });
  assert.ok((await api('/verify/' + down.reference)).paid);
  const active = (await api('')).passes;
  assert.ok(active.some((p) => p.grace_until) && active.some((p) => !p.active));
  await api('/cancel', { id: active[0].id });
  await reverseStudio(down.reference, 'refunded');
  await reverseStudio(down.reference, 'refunded');
  assert.equal((await api('')).passes.length, 1);
  assert.equal((await query('SELECT count(*) AS n FROM ai_brains WHERE user_id=$1', [user.id])).rows[0].n, 1);
  assert.ok((await manage('/analytics?code=flex&agent=' + agents[0])).items.length);
  console.log(
    'PASS dynamic plan creation, prices, taxes, annual billing, slots, add-ons, bundled MCP, upgrade, downgrade, cancellation and reversal',
  );
}
