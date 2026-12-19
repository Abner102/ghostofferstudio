import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { config } from '../src/config.js';
import { jsonOutbox } from '../src/services/email.js';
import { dispatchScheduledTasks } from '../src/services/automation.js';
import { enqueueAgentExecution, runAgentWorkerTick } from '../src/services/agent-engine.js';
import { reverseStudio } from '../src/services/studio-billing.js';
import { checkUpcomingRenewals, processPendingReminders } from '../src/services/renewal-scheduler.js';
export async function testPlatform({ base, query, call, admin, alice, bob, agent_id, other }) {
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
  const prompts = [];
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
    const body = JSON.parse(opts.body);
    const anthropic = host === 'api.anthropic.com';
    assert.equal(
      anthropic ? opts.headers['x-api-key'] : opts.headers.Authorization,
      anthropic ? 'fixture-secret' : 'Bearer fixture-secret',
    );
    calls.push([host, body.model]);
    prompts.push(opts.body);
    const usage = anthropic ? { input_tokens: 11, output_tokens: 5 } : { prompt_tokens: 11, completion_tokens: 5 };
    if (body.stream && opts.body.includes('Stream a test report')) {
      assert.ok(anthropic);
      const events = [
        { type: 'message_start', message: { usage: { input_tokens: 11 } } },
        { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
        {
          type: 'content_block_delta',
          index: 0,
          delta: { type: 'text_delta', text: '**Quarterly** report with a summary of results. ' },
        },
        { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Claude Sonnet.' } },
        { type: 'message_delta', usage: { output_tokens: 5 } },
        { type: 'message_stop' },
      ];
      const data = new ReadableStream({
        async start(c) {
          for (const event of events) {
            c.enqueue(new TextEncoder().encode('data: ' + JSON.stringify(event) + '\n\n'));
            if (event.type === 'content_block_delta') await new Promise((r) => setTimeout(r, 850));
          }
          c.close();
        },
      });
      return new Response(data, { headers: { 'content-type': 'text/event-stream' } });
    }
    const name = anthropic ? body.tools[0].name : body.tools[0].function.name;
    const check = name === 'verify_connection';
    if ((anthropic ? body.tool_choice?.type : body.tool_choice) !== 'none') {
      const input = check ? {} : { query: 'oranges' };
      return Response.json(
        anthropic
          ? { usage, content: [{ type: 'tool_use', name, id: 'abc', input }] }
          : {
              usage,
              choices: [
                {
                  message: {
                    role: 'assistant',
                    content: null,
                    tool_calls: [{ id: 'abc', type: 'function', function: { name, arguments: JSON.stringify(input) } }],
                  },
                },
              ],
            },
      );
    }
    const last = body.messages.at(-1);
    const result = JSON.parse(anthropic ? last.content[0].content : last.content);
    assert.equal(anthropic ? last.content[0].tool_use_id : last.tool_call_id, 'abc');
    const text = check ? result.code : 'Finished';
    return Response.json({ content: [{ type: 'text', text }], choices: [{ message: { content: text } }], usage });
  };
  try {
    const { models } = await owner('models');
    const verified = await owner('studio/models/health', {});
    assert.ok(verified.healthy);
    assert.equal(calls.length, 6);
    const { nativeAssignment } = await import('../src/services/intelligence.js');
    assert.throws(() => nativeAssignment('basic', { BASIC_MODEL_PROVIDER: 'anthropic' }));
    assert.throws(() => nativeAssignment('premium', { PREMIUM_MODEL_ID: 'claude-opus-4-6' }));
    const basic = models.find((m) => m.code === 'basic');
    await owner('models/tier-assignments/pro', { modelId: basic.id }, 400, 'PUT');
    await owner('models/tier-assignments/basic', { modelId: basic.id }, 200, 'PUT');
    const premium = models.find((m) => m.code === 'premium');
    const premiumWasEnabled = premium.enabled;
    await query('UPDATE studio_models SET enabled=false WHERE id=$1', [premium.id]);
    let fallbackAdminStudio;
    try { fallbackAdminStudio = await call(admin.token, '/api/member/studio'); }
    finally { await query('UPDATE studio_models SET enabled=$2 WHERE id=$1', [premium.id, premiumWasEnabled]); }
    assert.equal(fallbackAdminStudio.assigned.label, 'Ghost Intelligence Advanced');
    assert.equal(fallbackAdminStudio.assigned.ready, true);
    assert.deepEqual(fallbackAdminStudio.testPlans.map((p) => p.code).sort(), ['basic', 'premium', 'pro']);
    const proOffer = fallbackAdminStudio.testPlans.find((p) => p.code === 'pro');
    assert.equal(proOffer.price, 100000);
    assert.equal(proOffer.total, 100000);
    assert.equal(proOffer.options.currency, 'NGN');
    await query("INSERT INTO studio_plan_agents(code,agent_id) VALUES('pro',$1) ON CONFLICT DO NOTHING", [agent_id]);
    const proCheckout = await call(admin.token, '/api/member/studio/checkout', { code: 'pro', period: 'monthly' });
    assert.match(proCheckout.authorizationUrl, /checkout\.invalid/);
    await query('DELETE FROM studio_invoices WHERE reference=$1 AND status=\'pending\'', [proCheckout.reference]);
    await query("DELETE FROM studio_plan_agents WHERE code='pro' AND agent_id=$1", [agent_id]);
    const { rows: [previousQuestionnaire] } = await query('SELECT id,status,published_at FROM ai_agent_questionnaires WHERE agent_id=$1', [agent_id]);
    await query(`INSERT INTO ai_agent_questionnaires(agent_id,title,status,published_at)
      VALUES($1,'Published customer questionnaire','published',now())
      ON CONFLICT(agent_id) DO UPDATE SET status='published',published_at=now()`, [agent_id]);
    const adminStudio = await call(admin.token, '/api/member/studio');
    assert.equal(adminStudio.adminWorkspace, true);
    assert.ok(adminStudio.passes.some((p) => p.admin_access && p.active));
    assert.ok(adminStudio.workforce.roster.some((a) => a.id === agent_id && a.enabled));
    if (previousQuestionnaire) await query('UPDATE ai_agent_questionnaires SET status=$2,published_at=$3 WHERE id=$1', [previousQuestionnaire.id, previousQuestionnaire.status, previousQuestionnaire.published_at]);
    else await query('DELETE FROM ai_agent_questionnaires WHERE agent_id=$1', [agent_id]);
    assert.equal((await query("SELECT count(*) n FROM studio_passes WHERE user_id=$1 AND kind='workspace'", [admin.id])).rows[0].n, 0);
    const adminJob = await call(admin.token, '/api/member/studio/chat/send', {
      agent: agent_id, task: 'Write a Super Admin workspace test', request_key: randomUUID(),
    }, 202);
    await runAgentWorkerTick();
    assert.equal((await query('SELECT status FROM ai_agent_executions WHERE id=$1', [adminJob.id])).rows[0].status, 'succeeded');
    assert.equal((await query("SELECT count(*) n FROM studio_ledger WHERE user_id=$1 AND execution_id=$2 AND reason='hold'", [admin.id, adminJob.id])).rows[0].n, 0);
    const adminModelUsage = (await query('SELECT count(*) n,sum(cost) cost FROM studio_model_calls WHERE execution_id=$1 AND user_id=$2', [adminJob.id, admin.id])).rows[0];
    assert.ok(adminModelUsage.n > 0 && adminModelUsage.cost > 0);
    const previousPlanAgents = (await query("SELECT agent_id FROM studio_plan_agents WHERE code='basic'")).rows.map((r) => r.agent_id);
    await query("DELETE FROM studio_plan_agents WHERE code='basic'");
    await query("INSERT INTO studio_plan_agents(code,agent_id) VALUES('basic',$1)", [agent_id]);
    const invoicesBeforeTest = Number((await query('SELECT count(*) n FROM studio_invoices WHERE user_id=$1', [admin.id])).rows[0].n);
    const balanceBeforeTest = Number((await query('SELECT coalesce(sum(amount),0) n FROM studio_ledger WHERE user_id=$1', [admin.id])).rows[0].n);
    const simulated = await call(admin.token, '/api/admin/studio/test-subscription', { code: 'basic' });
    assert.equal(simulated.simulated, true);
    const simulatedPass = (await query('SELECT access_source,plan FROM studio_passes WHERE id=$1', [simulated.id])).rows[0];
    assert.equal(simulatedPass.access_source, 'admin_test');
    assert.equal(simulatedPass.plan.code, 'basic');
    assert.equal((await query('SELECT 1 FROM studio_selections WHERE pass_id=$1 AND agent_id=$2', [simulated.id, agent_id])).rowCount, 1);
    const paidPlanWorkspace = await call(admin.token, '/api/member/studio');
    assert.equal(paidPlanWorkspace.adminWorkspace, false);
    assert.equal(paidPlanWorkspace.passes.find((p) => p.id === simulated.id).access_source, 'admin_test');
    assert.equal((await query('SELECT count(*) n FROM studio_invoices WHERE user_id=$1', [admin.id])).rows[0].n, invoicesBeforeTest);
    await call(admin.token, '/api/admin/studio/test-subscription/stop', { id: simulated.id });
    assert.ok((await query('SELECT stopped_at FROM studio_passes WHERE id=$1', [simulated.id])).rows[0].stopped_at);
    assert.equal(Number((await query('SELECT coalesce(sum(amount),0) n FROM studio_ledger WHERE user_id=$1', [admin.id])).rows[0].n), balanceBeforeTest);
    assert.equal((await query('SELECT ai_access_basis(id) basis FROM ai_agent_subscriptions WHERE user_id=$1 AND agent_id=$2', [admin.id, agent_id])).rows[0].basis, 'grant');
    for (const oldAgent of previousPlanAgents)
      await query("INSERT INTO studio_plan_agents(code,agent_id) VALUES('basic',$1) ON CONFLICT DO NOTHING", [oldAgent]);
    if (!previousPlanAgents.includes(agent_id)) await query("DELETE FROM studio_plan_agents WHERE code='basic' AND agent_id=$1", [agent_id]);
    await query("UPDATE users SET role='member' WHERE id=$1", [admin.id]);
    assert.notEqual((await query('SELECT ai_access_basis(id) basis FROM ai_agent_subscriptions WHERE user_id=$1 AND agent_id=$2', [admin.id, agent_id])).rows[0].basis, 'grant');
    await query("UPDATE users SET role='super_admin' WHERE id=$1", [admin.id]);
    console.log('PASS Super Admin Workspace access and agent execution without a Workspace subscription or customer credits');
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
      assert.equal(
        data.assigned.label,
        'Ghost Intelligence ' + { basic: 'Standard', pro: 'Advanced', premium: 'Elite' }[code],
      );
      assert.doesNotMatch(
        JSON.stringify(data),
        /openrouter|anthropic|qwen|deepseek|sonnet|chosen_model|studio_models/i,
      );
      const beforeBalance = data.balance;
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
      assert.equal((await customer('studio')).balance, beforeBalance - 32);
      const logs = (
        await query('SELECT * FROM studio_model_calls WHERE execution_id=$1 AND user_id=$2', [job.id, bob.id])
      ).rows;
      assert.equal(logs.length, 2);
      assert.ok(logs.every((row) => row.success && row.cost > 0));
      assert.deepEqual(calls.at(-1), [code === 'premium' ? 'api.anthropic.com' : 'openrouter.ai', expected.model]);
    }
    await query("UPDATE ai_agent_subscriptions SET execution_status='paused' WHERE user_id=$1 AND agent_id<>$2", [
      bob.id,
      agent_id,
    ]);
    const setPlan = async (limit, settings = {}) =>
      query(
        `UPDATE studio_passes SET plan=plan||jsonb_build_object('agent_limit',$2::int,'options',$3::jsonb) WHERE id=$1`,
        [pass.id, limit, settings],
      );
    const specialist = (
      await query(
        `INSERT INTO ai_agents(slug,name,specialty,system_prompt,backend_agent_id,status) VALUES('research-example','Research','Market research','Check facts carefully for this customer.','studio:research-example','published') RETURNING id`,
      )
    ).rows[0].id;
    await owner('ghost-ai/brain/grant', { email: bob.email, agent_id: specialist, days: 30 });
    await setPlan(1);
    await customer('agents/' + specialist + '/activate', {}, 403);
    await setPlan(2, { categories: 'General' });
    await customer('agents/' + specialist + '/activate', {}, 403);
    await setPlan(2, { collaborations: 1, concurrent: 1 });
    await customer('agents/' + specialist + '/activate', {});
    assert.equal((await customer('studio')).workforce.available, 0);
    const brief = { objective: 'Market research for oranges', lead: agent_id };
    const chatBody = { agent: agent_id, request_key: randomUUID(), task: brief.objective, specialists: [specialist] };
    const project = await customer('studio/chat/send', chatBody, 202);
    assert.equal((await customer('studio/chat/send', chatBody, 202)).id, project.id);
    await customer('studio/project', brief, 403);
    await call(alice.token, '/api/member/studio/decision', { id: project.id, action: 'cancel' }, 404);
    for (let i = 0; i < 3; i++) await runAgentWorkerTick();
    const report = (await customer('studio')).projects[0];
    assert.equal(report.state, 'review', JSON.stringify(report));
    assert.equal(report.plan[0].agent, specialist);
    assert.equal(report.results.length, 2);
    const teamThread = await customer('studio/chat/threads/' + project.conversation_id);
    assert.equal(teamThread.turns[0].reply, 'Finished');
    assert.equal(teamThread.turns[0].message, brief.objective);
    assert.equal(teamThread.projects[0].results.length, 2);
    await customer('studio/decision', { id: report.id, action: 'email' }, 400);
    await customer('studio/decision', { id: report.id, action: 'approve' });
    await customer('studio/decision', { id: report.id, action: 'approve' }, 400);
    assert.equal(
      (
        await query('SELECT 1 FROM ai_documents WHERE user_id=$1 AND name=$2', [
          bob.id,
          'Team-report-' + project.id + '.txt',
        ])
      ).rowCount,
      1,
    );
    await setPlan(1);
    await customer('agents/' + specialist + '/run', { task: 'Market research' }, 403);
    await setPlan(10, { concurrent: 1 });
    await customer('agents/' + specialist + '/run', { task: 'Market research' }, 202);
    await customer('agents/' + agent_id + '/run', { task: 'Second concurrent task' }, 403);
    await runAgentWorkerTick();
    console.log(
      'PASS slot activation, category, downgrade, concurrency, project matching, coordination, consent, shared report and isolation',
    );
    const route = 'studio/chat/';
    const single = { agent: agent_id, task: 'Summarise my figures', request_key: randomUUID() };
    await customer(route + 'send', { ...single, documents: [randomUUID()] }, 403);
    await customer(
      route + 'send',
      { ...single, plugin: { connection_id: randomUUID(), operation: 'list_messages' } },
      403,
    );
    const queued = await customer(route + 'send', single, 202);
    const threadPath = route + 'threads/' + queued.conversation_id;
    await call(alice.token, '/api/member/' + threadPath, undefined, 404);
    await customer(threadPath, {}, 400, 'DELETE');
    await customer(route + 'stop', { id: queued.id });
    const doc = (await query("SELECT id FROM ai_documents WHERE user_id=$1 AND status='ready' LIMIT 1", [bob.id]))
      .rows[0];
    const sent = await customer(
      route + 'send',
      { ...single, documents: [doc.id], conversation_id: queued.conversation_id, request_key: randomUUID() },
      202,
    );
    await runAgentWorkerTick();
    assert.equal((await customer(threadPath)).turns.at(-1).reply, 'Finished');
    await customer(threadPath, { title: 'Quarterly analysis' }, 200, 'PATCH');
    await customer(threadPath, { archived: true }, 200, 'PATCH');
    assert.ok(
      (await customer(route + 'threads?archive=1&agent=' + agent_id + '&q=figures')).items.some(
        (t) => t.title === 'Quarterly analysis',
      ),
    );
    await customer(threadPath, { archived: false }, 200, 'PATCH');
    const draft = await customer(route + 'draft', {
      execution: sent.id,
      recipient: bob.email,
      subject: 'Results',
      body: 'Reviewed report',
    });
    await customer(route + 'approve', { draft: draft.id, approved: false }, 400);
    await call(alice.token, '/api/member/' + route + 'approve', { draft: draft.id, approved: true }, 404);
    assert.equal((await customer(route + 'approve', { draft: draft.id, approved: true })).status, 'sent');
    await customer(route + 'approve', { draft: draft.id, approved: true }, 404);
    assert.equal((await customer(threadPath)).turns.at(-1).emails[0].status, 'sent');
    await query("UPDATE email_logs SET delivery_status='delivered' WHERE user_id=$1 AND template=$2", [
      bob.id,
      'chat:' + draft.id,
    ]);
    assert.equal((await customer(threadPath)).turns.at(-1).emails[0].status, 'delivered');
    await customer(threadPath, {}, 200, 'DELETE');
    await customer(threadPath, undefined, 404);
    assert.equal(
      (await query('SELECT request_data FROM ai_agent_executions WHERE id=$1', [sent.id])).rows[0].request_data.task,
      undefined,
    );
    console.log(
      'PASS workspace document, access, team, stop, history, search, archive, draft approval, replay denial and deletion',
    );
    const streaming = await customer(
      route + 'send',
      { ...single, task: 'Stream a test report', request_key: randomUUID() },
      202,
    );
    const streamUrl = base + '/api/member/' + route + 'stream/' + streaming.id;
    const open = (token) =>
      original(streamUrl, { headers: { Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(15000) });
    assert.equal((await open(alice.token)).status, 404);
    const response = await open(bob.token);
    const frames = response.text();
    await runAgentWorkerTick();
    const events = (await frames)
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    assert.ok(
      events.some((e) => e.status === 'running' && e.text?.includes('Quarterly')),
      JSON.stringify(events),
    );
    assert.equal(events.at(-1).status, 'succeeded');
    assert.ok(!JSON.stringify(events).includes('Claude'));
    assert.match((await customer(route + 'threads/' + streaming.conversation_id)).turns[0].reply, /Ghost Intelligence/);
    console.log('PASS authenticated streaming through worker, usage and final reply');
    if (process.env.BRAIN_BROWSER === '1' || process.env.CHAT_BROWSER === '1') {
      const profile = await customer('brain');
      await customer('brain', { ...profile, memory_enabled: true }, 200, 'PUT');
      await (await import('./chat-browser.js')).checkChat(base, bob.token, agent_id);
    }
    const priorKey = config.ghostAi.providers.anthropic.apiKey;
    config.ghostAi.providers.anthropic.apiKey = '';
    const beforeFailure = calls.length;
    const noKey = await customer('agents/' + agent_id + '/run', { task: 'No legacy fallback' }, 202);
    await runAgentWorkerTick();
    assert.equal(calls.length, beforeFailure);
    assert.equal(
      (await query('SELECT status FROM ai_agent_executions WHERE id=$1', [noKey.id])).rows[0].status,
      'failed',
    );
    config.ghostAi.providers.anthropic.apiKey = priorKey;
    const before = calls.length;
    await query(
      "UPDATE studio_passes SET plan=jsonb_set(plan,'{backend_model}','true') WHERE user_id=$1 AND kind='mcp'",
      [bob.id],
    );
    const remote = await other('run_agent', { agent_id, task: 'Write another proposal' });
    await runAgentWorkerTick();
    assert.equal((await other('get_task_results', { task_id: remote.id })).status, 'failed');
    assert.equal(calls.length, before);
    console.log(
      'PASS simulated Basic, Pro and Premium tool round trips, customer credits, cost attribution and MCP isolation',
    );
    const task = await customer('platform/automation', {
      name: 'Morning summary',
      agent: agent_id,
      task: 'brief',
      repeat: 'weekly',
      email: true,
      start: new Date(Date.now() + 600000).toISOString(),
    });
    await call(alice.token, '/api/member/platform/automation/state', { id: task.id, enabled: false }, 404);
    await query("UPDATE workflows SET next_run_at=now()-interval '1 minute' WHERE id=$1", [task.id]);
    assert.equal(await dispatchScheduledTasks(), 1);
    assert.equal(await dispatchScheduledTasks(), 0);
    await runAgentWorkerTick();
    assert.equal((await customer('platform/automation')).items[0].latest, 'succeeded');
    await dispatchScheduledTasks();
    const reminder = (await customer('platform/automation')).items[0];
    assert.equal(reminder.delivery, 'sent');
    assert.ok(new Date(reminder.next_run_at) > Date.now() + 6 * 86400000);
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
    await query("INSERT INTO studio_plan_agents(code,agent_id) VALUES('basic',$1) ON CONFLICT DO NOTHING", [agent_id]);
    const { reference } = await call(buyer.token, '/api/member/studio/checkout', { code: 'basic' });
    for (let i = 0; i < 2; i++) assert.ok((await call(buyer.token, '/api/member/studio/verify/' + reference)).paid);
    const installed = await query(`SELECT p.id AS pass_id,s.agent_id,s.status,s.execution_status,s.plan_assignment,s.blueprint_version,
      x.blueprint_version AS installed_version,a.live_version,x.status AS installation_status,x.installed_at,b.user_id AS brain_user
      FROM studio_passes p JOIN studio_selections x ON x.pass_id=p.id
      JOIN ai_agent_subscriptions s ON s.user_id=p.user_id AND s.agent_id=x.agent_id
      JOIN ai_agents a ON a.id=x.agent_id
      LEFT JOIN ai_brains b ON b.user_id=p.user_id WHERE p.reference=$1`, [reference]);
    assert.equal(installed.rowCount, 1);
    assert.equal(installed.rows[0].agent_id, agent_id);
    assert.equal(installed.rows[0].status, 'active');
    assert.equal(installed.rows[0].execution_status, 'active');
    assert.equal(installed.rows[0].plan_assignment, true);
    assert.equal(installed.rows[0].blueprint_version, installed.rows[0].live_version);
    assert.equal(installed.rows[0].installed_version, installed.rows[0].live_version);
    assert.equal(installed.rows[0].installation_status, 'installed');
    assert.ok(installed.rows[0].installed_at);
    assert.equal(installed.rows[0].brain_user, buyer.user.id);
    assert.equal((await query('SELECT count(*) n FROM notifications WHERE trigger_key=$1', ['workspace-ready:' + reference])).rows[0].n, 1);
    const firstQuestion = await call(buyer.token, '/api/member/studio/chat/onboarding');
    assert.equal(firstQuestion.field, 'company');
    const nextQuestion = await call(buyer.token, '/api/member/studio/chat/onboarding', { step: 0, answer: 'We make practical products for busy families.' });
    assert.equal(nextQuestion.field, 'description');
    assert.equal((await query('SELECT profile->>\'company\' company FROM ai_brains WHERE user_id=$1', [buyer.user.id])).rows[0].company, 'We make practical products for busy families.');
    await (await import('./workspace-journey.js')).workspaceJourney({
      call, query, owner, buyer, password, alice, agent_id, specialist, models, prompts,
    });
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
