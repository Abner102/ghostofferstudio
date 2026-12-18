import assert from 'node:assert/strict';
import { runAgentWorkerTick } from '../src/services/agent-engine.js';
import { meterMcp } from '../src/services/studio-billing.js';

export async function offer({ admin, call, asBuyer, alice, registered, query }) {
  const manage = (name = '', ...args) => call(admin.token, '/api/admin/studio' + name, ...args);
  const shop = (name = '', ...args) => asBuyer('member/studio' + name, ...args);
  await asBuyer('admin/studio', undefined, 403);
  const info = await manage();
  assert.equal(info.policy.byok, false);
  assert.ok(['basic', 'pro', 'premium'].every((code) => info.plans.some((p) => p.code === code)));
  assert.equal((await shop()).plans.length, 0);
  await assert.rejects(() => meterMcp(registered.user.id), /subscription/);
  for (const code of ['remote', 'starter', 'refill']) {
    const plan = info.plans.find((p) => p.code === code);
    await manage('/plan', { ...plan, enabled: true, price: 5000, rpm: 100 });
  }
  const pay = async (code) => {
    const { reference } = await shop('/checkout', { code, price: 1 });
    await call(alice.token, '/api/member/studio/verify/' + reference, undefined, 404);
    const results = await Promise.all([shop('/verify/' + reference), shop('/verify/' + reference)]);
    assert.ok(results.every((x) => x.paid));
    const invoice = (await shop()).invoices.find((i) => i.reference === reference);
    assert.equal(invoice.amount, 5000);
  };
  await shop('/checkout', { code: 'refill' }, 403);
  await pay('remote');
  assert.equal((await shop()).balance, 0);
  assert.equal((await shop()).passes.length, 1);
  return { shop, manage, pay };
}

export async function exercise({ shop, manage, pay, agent_id, call, registered, alice, chat, query }) {
  const user = registered.user.id;
  const baseFetch = globalThis.fetch;
  Object.assign(process.env, {
    STUDIO_OLLAMA_URL: 'https://model.example.test/v1',
    STUDIO_GOOGLE_CLIENT_ID: 'test',
    STUDIO_GOOGLE_CLIENT_SECRET: 'fake',
  });
  let calls = 0;
  globalThis.fetch = async (url, opts) => {
    const path = new URL(url);
    if (path.hostname === 'model.example.test') {
      const { model } = JSON.parse(opts.body);
      if (model === 'down') return new Response(null, { status: 503 });
      if (model === 'analyst')
        return Response.json({
          choices: [
            {
              message: {
                content: JSON.stringify([
                  {
                    problem: 'Queue health',
                    evidence: 'Recorded task',
                    solution: 'Review',
                    priority: 'low',
                    difficulty: 'low',
                    benefit: 'Reliability',
                    cost: '1 hour',
                  },
                ]),
              },
            },
          ],
        });
      calls++;
      return Response.json({
        choices: [{ message: { content: 'Hosted response' } }],
        usage: { prompt_tokens: 37, completion_tokens: 11 },
      });
    }
    if (path.hostname === 'oauth2.googleapis.com')
      return Response.json({
        access_token: 'secret-' + opts.body.get('code'),
        refresh_token: 'secret-refresh',
        expires_in: 3600,
      });
    if (path.hostname === 'openidconnect.googleapis.com') {
      const sub = opts.headers.Authorization.split('-').at(-1);
      return Response.json({ sub, email: sub + '@example.org' });
    }
    if (path.hostname === 'gmail.googleapis.com') return Response.json({ messages: [{ id: 'one' }] });
    if (path.hostname === 'www.googleapis.com') return Response.json({ files: [{ name: 'Notes' }] });
    return baseFetch(url, opts);
  };
  try {
    const model = (name, priority) =>
      manage('/model', {
        label: name,
        model: name,
        provider: 'ollama',
        enabled: true,
        premium: false,
        priority,
        rpm: 20,
        input_cost: 1000000,
        output_cost: 1000000,
      });
    const first = await model('down', 1),
      second = await model('qwen', 2),
      analyst = await model('analyst', 10);
    await manage('/agent', {
      id: agent_id,
      studio_models: [first.id, second.id],
      integrations: ['gmail', 'drive'],
      use_cases: 'Briefs',
      instructions_public: 'Ask for the audience.',
    });
    const settings = {
      agent_id,
      chosen_model: null,
      mcp_enabled: true,
      share_brain: true,
      interview: { company: 'Buyer' },
    };
    await shop('/settings', settings);
    assert.equal((await chat('get_business_context', { agent_id })).interview.company, 'Buyer');
    await shop('/settings', { ...settings, mcp_enabled: false });
    await chat('get_agent_instructions', { agent_id }, true);
    await shop('/settings', settings);
    const task = (key) =>
      call(
        registered.token,
        '/api/member/agents/' + agent_id + '/run',
        { task: 'write a pitch', idempotency_key: key },
        202,
      );
    await task('no-access');
    await runAgentWorkerTick();
    assert.equal(calls, 0);
    await pay('starter');
    await pay('refill');
    assert.equal((await shop()).balance, 600000);
    await task('hosted');
    await task('hosted');
    await runAgentWorkerTick();
    assert.equal(calls, 1);
    assert.equal((await shop()).balance, 600000 - 48);
    const remote = await chat('run_agent', { agent_id, task: 'brief' });
    await runAgentWorkerTick();
    assert.equal((await chat('get_task_results', { task_id: remote.id })).status, 'succeeded');
    assert.equal((await shop()).balance, 600000 - 48);
    await query("INSERT INTO studio_ledger(entry,user_id,amount,reason) VALUES('test-exhaust',$1,-599952,'test')", [
      user,
    ]);
    await task('exhausted');
    await runAgentWorkerTick();
    assert.equal(calls, 1);
    assert.equal((await shop()).balance, 0);
    console.log(
      'PASS independent paid MCP and Workspace, concurrent verification, top-ups, model fallback, ledger and exhaustion',
    );
    for (const provider of ['gmail', 'drive']) await manage('/plugin', { provider, enabled: true, cost: 3 });
    const connect = async (provider, code) => {
      const { url } = await shop('/connect', { provider });
      const state = new URL(url).searchParams.get('state');
      await call(alice.token, '/api/member/studio/callback', { state, code }, 400);
      const r = await shop('/callback', { state, code });
      await shop('/callback', { state, code }, 400);
      return r.id;
    };
    const a = await connect('gmail', 'personal'),
      b = await connect('gmail', 'business'),
      c = await connect('drive', 'files');
    assert.notEqual(a, b);
    assert.doesNotMatch(JSON.stringify(await shop()), /secret-|ciphertext/);
    assert.ok(
      !(await query('SELECT ciphertext FROM studio_connections WHERE id=$1', [a])).rows[0].ciphertext.includes(
        'personal',
      ),
    );
    for (const id of [b, c]) await shop('/permissions', { id, agents: [agent_id] });
    await call(alice.token, '/api/member/studio/permissions', { id: a, agents: [agent_id] }, 404);
    assert.equal((await chat('list_connected_plugins', { agent_id })).items.length, 2);
    const steps = [
      { connection_id: b, operation: 'list_messages' },
      { connection_id: c, operation: 'list_files' },
    ];
    await chat(
      'execute_plugin_action',
      { agent_id, steps: [...steps, { connection_id: a, operation: 'list_messages' }] },
      true,
    );
    const result = await chat('execute_plugin_action', { agent_id, steps });
    assert.equal(result.items.length, 2);
    await shop('/disconnect', { id: b });
    await chat('execute_plugin_action', { agent_id, steps }, true);
    await shop('/feedback', { topic: 'feature', detail: 'Planner' });
    await manage('/policy', { advisor: analyst.id, byok: false });
    assert.equal((await manage('/analyze', {})).status, 'model');
    const idea = (await manage()).ideas.find((i) => i.proposal.problem === 'Queue health');
    await manage('/review', { id: idea.id, status: 'approved' });
    assert.equal((await manage()).ideas.find((i) => i.id === idea.id).status, 'approved');
    await query("UPDATE studio_passes SET recent=100,window_start=now() WHERE user_id=$1 AND kind='mcp'", [user]);
    await assert.rejects(
      () => meterMcp(user),
      (e) => e.status === 429,
    );
    await query("UPDATE studio_passes SET recent=0 WHERE user_id=$1 AND kind='mcp'", [user]);
    console.log(
      'PASS OAuth ownership, multiple Gmail accounts, consent, plugin workflow and admin recommendation review',
    );
  } finally {
    globalThis.fetch = baseFetch;
  }
}
