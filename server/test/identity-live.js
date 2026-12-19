import { createHmac, randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { handleAgentSubscriptionWebhook } from '../src/services/agent-billing.js';
import { syncYoutube } from '../src/services/youtube-live.js';
import { config } from '../src/config.js';
import { runAgentWorkerTick } from '../src/services/agent-engine.js';

export async function identityAndLive({ base, call, connect, query, admin, alice, bob, upload, bundle }) {
  const name = 'Integration Planner';
  const {
    items: [{ agent_id: id }],
  } = await upload({
    ...bundle,
    'sales/agent.json': JSON.stringify({ name, slug: 'integration-planner', capabilities: ['Marketing'] }),
  });
  const edit = (changes) => call(admin.token, '/api/admin/ghost-ai/agents/' + id, changes, 200, 'PATCH');
  const account = { email: 'buyer@example.com', password: 'Strong-Test-123' };
  const registered = await call(
    '',
    '/api/auth/register',
    { ...account, fullName: 'Agent Buyer', whatsapp: '+2348095551234', confirmPassword: account.password },
    201,
  );
  const buyer = registered.token;
  const asBuyer = (url, ...args) => call(buyer, '/api/' + url, ...args);
  const workspaceAccount = { email: 'workspace-buyer@example.com', password: 'Strong-Test-123' };
  const workspaceBuyer = await call('', '/api/auth/register', {
    ...workspaceAccount, fullName: 'Workspace Buyer', whatsapp: '+2348095551235', confirmPassword: workspaceAccount.password,
  }, 201);
  const asWorkspaceBuyer = (url, ...args) => call(workspaceBuyer.token, '/api/' + url, ...args);
  await query("INSERT INTO memberships (user_id,tier,status,source) VALUES ($1,'vip','active','admin')", [bob.id]);
  await edit({
    status: 'published',
    included_tier: 'vip',
    price_minor: 123000,
    billing_period: 'monthly',
    public_skills: 'Public copywriting',
    public_workflows: 'Prepare a campaign',
  });
  const assigned = (await call(bob.token, '/api/member/command')).agents.find((a) => a.agent_id === id);
  assert.equal(assigned.access_basis, 'membership');
  assert.equal(assigned.execution_status, 'active');
  assert.equal(assigned.skills, 1);
  await query("UPDATE memberships SET status='suspended' WHERE user_id=$1", [bob.id]);
  await call(bob.token, '/api/member/agents/' + id + '/run', { task: 'brief' }, 403);
  await query("UPDATE memberships SET status='active' WHERE user_id=$1", [bob.id]);
  await call(bob.token, '/api/member/agents/' + id + '/checkout', { period: 'monthly' }, 409);

  const native = globalThis.fetch;
  const original = { ...config.paystack };
  const payments = new Map();
  Object.assign(config.paystack, { secretKey: 'test', baseUrl: 'https://billing.example.test' });
  globalThis.fetch = async (url, options) => {
    if (!String(url).startsWith('https://billing.example.test/')) return native(url, options);
    const path = new URL(url).pathname;
    const send = (data) => Response.json({ status: true, data });
    if (path === '/plan') return send({ plan_code: 'plan_integration' });
    if (path === '/transaction/initialize') {
      const tx = JSON.parse(options.body);
      payments.set(tx.reference, tx);
      return send({ authorization_url: 'https://billing.example.test/checkout' });
    }
    const ref = path.split('/').at(-1),
      tx = payments.get(ref);
    return send({
      reference: ref,
      id: Array.from(payments.keys()).indexOf(ref) + 88888,
      status: 'success',
      amount: tx.amount,
      currency: 'NGN',
    });
  };
  try {
    const agent_id = id;
    const { offer, exercise } = await import('./studio.js');
    const services = await offer({ admin, call, asBuyer, alice, registered, promotionalBuyer: workspaceBuyer, asPromotionalBuyer: asWorkspaceBuyer, query, agent_id });
    const setup = await call(workspaceBuyer.token, '/api/member/studio/chat/initialize', { agent: id }, 202);
    const repeatedSetup = await call(workspaceBuyer.token, '/api/member/studio/chat/initialize', { agent: id }, 200);
    assert.equal(repeatedSetup.id, setup.id, 'opening an agent twice does not duplicate onboarding');
    assert.equal(repeatedSetup.conversation_id, setup.conversation_id);
    await query("UPDATE ai_agent_executions SET status='succeeded',result_data='{}'::jsonb,finished_at=now() WHERE id=$1", [setup.id]);
    const answer = await call(workspaceBuyer.token, '/api/member/studio/chat/send', {
      agent: id, conversation_id: setup.conversation_id, request_key: randomUUID(),
      task: 'My company is North Star Bakery. We sell bread and cakes to local families.',
    }, 202);
    const { rows: [savedBrain] } = await query('SELECT profile FROM ai_brains WHERE user_id=$1', [workspaceBuyer.user.id]);
    assert.match(savedBrain.profile.agent_context['integration-planner'], /North Star Bakery/);
    await call(workspaceBuyer.token, '/api/member/brain', {
      profile: { company: 'North Star Bakery' }, memory_enabled: true, allow_support: false,
    }, 200, 'PUT');
    const { rows: [preservedBrain] } = await query('SELECT profile FROM ai_brains WHERE user_id=$1', [workspaceBuyer.user.id]);
    assert.match(preservedBrain.profile.agent_context['integration-planner'], /North Star Bakery/);
    const { rows: [savedInterview] } = await query('SELECT interview FROM ai_agent_subscriptions WHERE user_id=$1 AND agent_id=$2', [workspaceBuyer.user.id, id]);
    assert.equal(savedInterview.interview.onboarding_status, 'learning');
    await call(workspaceBuyer.token, '/api/member/studio/chat/onboarding/complete', { agent: id }, 200);
    assert.equal((await call(workspaceBuyer.token, '/api/member/studio/chat/initialize', { agent: id }, 200)).ready, true);
    const routed = await call(workspaceBuyer.token, '/api/member/studio/chat/send', {
      request_key: randomUUID(), task: 'Prepare a campaign for my bakery.',
    }, 202);
    assert.equal(routed.agent_id, id, 'an unassigned prompt routes to the entitled agent using its plan and setup');
    const general = await call(workspaceBuyer.token, '/api/member/studio/chat/send', {
      request_key: randomUUID(), task: 'Help with my business.',
    }, 202);
    assert.equal(general.agent_id, id, 'general questions reach the model without requiring a specialist choice');
    await call(workspaceBuyer.token, '/api/member/studio/chat/stop', { id: general.id }, 200);
    await call(workspaceBuyer.token, '/api/member/studio/chat/stop', { id: routed.id }, 200);
    await call(workspaceBuyer.token, '/api/member/studio/chat/stop', { id: answer.id }, 200);
    await query("UPDATE studio_passes SET stopped_at=now() WHERE user_id=$1 AND kind='workspace' AND access_source='promotional'", [workspaceBuyer.user.id]);
    const chat = await connect(registered, '/mcp');
    const claude = await connect(registered, '/api/mcp/claude');
    assert.deepEqual((await chat('list_available_agents')).items, []);
    const endpoint = 'member/agents/' + id;
    const { reference } = await asBuyer(endpoint + '/checkout', { period: 'monthly', oauth: true }, 201);
    assert.equal(new URL(payments.get(reference).callback_url).pathname, '/oauth/authorize');
    await handleAgentSubscriptionWebhook('subscription.create', {
      customer: { email: account.email },
      plan_code: 'plan_integration',
      subscription_code: 'sub_checkout',
    });
    await handleAgentSubscriptionWebhook('invoice.update', { subscription_code: 'sub_checkout', status: 'paid' });
    await asBuyer(endpoint + '/activate', {}, 403);
    await chat('run_agent', { agent_id, task: 'brief' }, true);
    await call(alice.token, '/api/payments/agent/verify/' + reference, undefined, 404);
    const verified = await asBuyer('payments/agent/verify/' + reference);
    assert.ok(verified.paid);
    assert.ok(!JSON.stringify(verified).includes('"raw"'));
    await asBuyer(endpoint + '/checkout', { period: 'monthly' }, 409);
    const reconnect = await connect(registered, '/mcp');
    const link = await connect(registered, '/api/mcp/claude');
    for (const client of [chat, claude, reconnect, link]) {
      assert.equal((await client('authenticate_customer')).user_id, registered.user.id);
      assert.equal((await client('list_available_agents')).items[0].id, id);
      const context = await client('get_agent_context', { agent_id, task: 'brief' });
      assert.doesNotMatch(JSON.stringify(context), /PRIVATE|instructions\.md|system_prompt|backend_agent_id/);
    }
    await asBuyer(endpoint + '/activate', {});
    const owner = await asBuyer('member/command');
    assert.equal(owner.agents[0].public_skills, 'Public copywriting');
    assert.equal(owner.integration, 'Paid');
    assert.doesNotMatch(JSON.stringify(owner), /PRIVATE|system_prompt|workflows\/|instructions\.md|backend_agent_id/);
    await asBuyer('admin/ghost-ai/brain/agents/' + id, undefined, 403);
    await asBuyer('member/brain', { profile: { company: 'Independent' }, memory_enabled: true }, 200, 'PUT');
    const run = await chat('run_agent', { agent_id, task: 'brief' });
    await runAgentWorkerTick();
    assert.match((await claude('get_task_results', { task_id: run.id })).result_data.text, /Independent/);
    assert.equal((await asBuyer('member/command/history?view=activity&search=brief')).items.length, 1);
    assert.equal(
      (await asBuyer('member/command/history?view=conversations')).items[0].conversation_id,
      run.conversation_id,
    );
    assert.equal((await asBuyer('member/command/billing')).payments.length, 1);
    const login = await call('', '/api/auth/login', account);
    assert.equal(login.user.id, registered.user.id);
    const { sessions } = await asBuyer('auth/security');
    assert.equal(sessions.length, 2);
    await asBuyer('auth/sessions/' + sessions.find((s) => !s.current).id, undefined, 200, 'DELETE');
    await call(login.token, '/api/auth/me', undefined, 401);
    await exercise({ ...services, agent_id, call, registered, alice, chat, query });
    await (await import('./management.js')).bundles({ manage: services.manage, call, query, admin });
    // This agent remains entitled through the plan until the Workspace term stops,
    // even if its separate individual purchase is later refunded.
    await query("UPDATE studio_passes SET stopped_at=now() WHERE user_id=$1 AND kind='workspace' AND stopped_at IS NULL", [registered.user.id]);
    const pending = await claude('run_agent', { agent_id, task: 'brief' });
    const body = JSON.stringify({
      event: 'refund.processed',
      data: { transaction: Array.from(payments.keys()).indexOf(reference) + 88888 },
    });
    const webhook = (signature) =>
      native(base + '/api/payments/webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-paystack-signature': signature },
        body,
      });
    assert.equal((await webhook('invalid')).status, 401);
    assert.equal((await asBuyer('payments/agent/verify/' + reference)).paid, true);
    const digest = createHmac('sha512', config.paystack.secretKey).update(body).digest('hex');
    assert.equal((await webhook(digest)).status, 200);
    assert.equal((await webhook(digest)).status, 200);
    assert.equal((await asBuyer('payments/agent/verify/' + reference)).billing.status, 'refunded');
    await runAgentWorkerTick();
    assert.equal(
      (await query('SELECT status FROM ai_agent_executions WHERE id=$1', [pending.id])).rows[0].status,
      'cancelled',
    );
    await chat('run_agent', { agent_id, task: 'brief' }, true);
    await query("UPDATE agent_billing_records SET status='paid' WHERE reference=$1", [reference]);
    await query("UPDATE ai_agent_subscriptions SET current_period_end=now()-interval '1 second' WHERE user_id=$1", [
      registered.user.id,
    ]);
    await claude('run_agent', { agent_id, task: 'brief' }, true);
    assert.deepEqual((await chat('list_available_agents')).items, []);
    console.log(
      'PASS registration, verified payment, plan publication, shared identity, session revocation, refund and expiry',
    );
  } finally {
    globalThis.fetch = native;
    Object.assign(config.paystack, original);
  }

  const scheduler = (suffix = '', ...args) => call(admin.token, '/api/admin/youtube-live' + suffix, ...args);
  const videos = async (u) => (await call(u.token, '/api/member/youtube-live')).items;
  const wall = (seconds) => new Date(Date.now() + seconds * 1000).toISOString().slice(0, 19);
  const session = {
    title: 'Private workshop',
    description: 'Welcome',
    start: wall(600),
    end: wall(1200),
    time_zone: 'UTC',
    audience: 'selected',
    emails: [alice.email],
    youtube_url: 'https://youtu.be/dQw4w9WgXcQ',
  };
  await call(bob.token, '/api/admin/youtube-live', session, 403);
  await scheduler('', { ...session, youtube_url: 'https://example.org/x' }, 400);
  await scheduler('', { ...session, end: wall(-60) }, 400);
  await scheduler('', { ...session, time_zone: 'Invalid/Moon' }, 400);
  await scheduler(
    '',
    { ...session, time_zone: 'America/New_York', start: '2099-03-08T02:30', end: '2099-03-08T04:00' },
    400,
  );
  await scheduler('', { ...session, emails: [] }, 400);
  await scheduler('', { ...session, emails: ['not-registered@example.com'] }, 400);
  const { id: video } = await scheduler('', session, 201);
  await scheduler('', session, 409);
  const scheduled = (await videos(alice))[0];
  assert.equal(scheduled.state, 'scheduled');
  assert.doesNotMatch(JSON.stringify(scheduled), /youtu\.be|dQw4w9WgXcQ|user_ids/);
  assert.equal((await videos(bob)).length, 0);
  await call(bob.token, '/api/member/youtube-live/' + video + '/thumbnail', undefined, 404);
  await scheduler(
    '/' + video,
    { ...session, time_zone: 'Africa/Lagos', start: wall(7200), end: wall(9000) },
    200,
    'PUT',
  );
  assert.ok(Math.abs(Date.parse((await videos(alice))[0].start_at) - Date.now() - 3600000) < 60000);
  await scheduler('/' + video, { ...session, start: wall(-120), end: wall(3600) }, 200, 'PUT');
  assert.equal((await videos(alice))[0].state, 'available');
  assert.equal((await videos(alice))[0].youtube_id, 'dQw4w9WgXcQ');
  // Force stale stored state to simulate scheduler recovery after downtime.
  await query("UPDATE youtube_live_sessions SET status='scheduled' WHERE id=$1", [video]);
  await Promise.all([syncYoutube(), syncYoutube()]);
  assert.equal(
    (await query('SELECT status FROM youtube_live_sessions WHERE id=$1', [video])).rows[0].status,
    'available',
  );
  assert.equal((await videos(alice))[0].state, 'available');
  assert.ok(!('live_until' in (await videos(alice))[0]));
  const originalFetch = globalThis.fetch;
  let lookup;
  try {
    globalThis.fetch = async (url, ...args) => {
      if (new URL(url).hostname !== 'www.youtube.com') return originalFetch(url, ...args);
      lookup = new URL(url);
      return new Response(null, { status: 404 });
    };
    await scheduler(
      '/' + video,
      { ...session, start: wall(-120), end: wall(3600), title: '', youtube_url: session.youtube_url + '?si=unneeded' },
      200,
      'PUT',
    );
    assert.equal(lookup.pathname, '/oembed');
    assert.equal(lookup.searchParams.get('url'), 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    assert.equal((await videos(alice))[0].title, 'YouTube live session');
  } finally {
    globalThis.fetch = originalFetch;
  }
  const before = Date.parse((await videos(alice))[0].end_at);
  await scheduler('/' + video + '/extend', { minutes: 10 });
  assert.equal(Date.parse((await videos(alice))[0].end_at) - before, 600000);
  await scheduler('/' + video + '/end', {});
  assert.equal((await videos(alice)).length, 0);
  await scheduler('/' + video + '/extend', { minutes: 5 }, 400);
  await scheduler('/' + video, session, 404, 'PUT');
  const second = await scheduler('', { ...session, audience: 'vip' }, 201);
  assert.equal((await videos(alice)).length, 0);
  assert.equal((await videos(bob)).length, 1);
  await scheduler('/' + second.id + '/cancel', {});
  await query("UPDATE youtube_live_sessions SET status='available',end_at=now()-interval '1 second' WHERE id=$1", [
    video,
  ]);
  await syncYoutube();
  assert.deepEqual((await scheduler()).items.map((i) => i.status).sort(), ['cancelled', 'completed']);
  console.log(
    'PASS YouTube scheduling, timezone, access, hidden IDs, duplicate prevention, availability, title fallback, extension, closure and history',
  );
}
