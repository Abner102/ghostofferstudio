import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { zipSync, strToU8 } from 'fflate';

const port = process.env.NAV_TEST === '1' ? 54332 : 54333;
Object.assign(process.env, {
  NODE_ENV: 'test',
  API_RATE_LIMIT: '5000',
  AUTH_RATE_LIMIT: '80',
  DATABASE_URL: 'postgres://postgres:postgres@127.0.0.1:' + port + '/postgres',
  DATABASE_POOL_MAX: '1',
  DATABASE_SSL: 'false',
  JWT_SECRET: randomBytes(48).toString('hex'),
  MCP_TOKEN_SECRET: randomBytes(48).toString('hex'),
  MCP_ISSUER_URL: 'http://localhost:4000',
  FRONTEND_URL: 'http://localhost:5173',
  STUDIO_OPENROUTER_KEY:'fixture-secret', STUDIO_ANTHROPIC_KEY:'fixture-secret',
  AI_PROVIDER_API_KEY: 'obsolete',
  AI_CREDENTIAL_ENCRYPTION_KEY: randomBytes(32).toString('hex'),
  AI_PROVIDER_MODEL: 'wrong-model',
  EMAIL_TRANSPORT: 'json',
  SCHEDULER_ENABLED: 'false',
});
const { pool, query } = await import('../src/db/pool.js');
const { migrate, retryableMigrationError } = await import('../src/db/migrate.js');
const { selectUsableNativeModel } = await import('../src/services/ai-provider.js');
assert.equal(retryableMigrationError({ code: '40P01' }), true, 'deadlocks retry after rollback');
assert.equal(retryableMigrationError({ code: '55P03' }), true, 'lock timeouts retry after rollback');
assert.equal(retryableMigrationError({ code: '23505' }), false, 'other database errors are not retried');
assert.equal(selectUsableNativeModel([
  { code: 'premium', provider: 'anthropic', enabled: false },
  { code: 'pro', provider: 'openrouter', enabled: true },
], ['openrouter'])?.code, 'pro', 'setup analysis falls back to an enabled configured native tier');
const { createApp } = await import('../src/app.js');
const { signToken } = await import('../src/middleware/auth.js');
const { indexDocument } = await import('../src/services/business-brain.js');
const { runAgentWorkerTick } = await import('../src/services/agent-engine.js');
const { scopes } = await import('../src/services/brain-tools.js');
const db = await PGlite.create();
const socket = new PGLiteSocketServer({ db, port, host: '127.0.0.1' });
await socket.start();
let server, base;
async function start() {
  server = createApp().listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  base = 'http://127.0.0.1:' + server.address().port;
}
const b64 = (data) => Buffer.from(data).toString('base64');
const zip = (files) => b64(zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)]))));
async function user(name, role = 'member') {
  const email = name + '@example.com';
  const {
    rows: [u],
  } = await query(
    `INSERT INTO users(email,full_name,role,password_hash,whatsapp,onboarding_step)
    VALUES($1,$2,$3,'unused','000','complete') RETURNING *`,
    [email, name, role],
  );
  return { ...u, token: signToken(u) };
}
async function call(token, path, body, status = 200, method = body ? 'POST' : 'GET') {
  const res = await fetch(base + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + token,
      Accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify(body),
  });
  const result = await res.json();
  assert.equal(res.status, status, path + ' ' + JSON.stringify(result).slice(0, 500));
  return result;
}
async function connect(u, path, permissions = scopes) {
  const redirect_uri = 'http://localhost:5678/callback';
  const { client_id } = await call(
    '',
    '/api/oauth/register',
    { client_name: 'Test client ' + path, redirect_uris: [redirect_uri] },
    201,
  );
  const code_verifier = randomBytes(32).toString('base64url');
  const resource = 'http://localhost:4000' + path;
  const { redirect } = await call(u.token, '/api/oauth/authorize', {
    client_id,
    redirect_uri,
    resource,
    approved: true,
    scopes: permissions,
    code_challenge_method: 'S256',
    code_challenge: createHash('sha256').update(code_verifier).digest('base64url'),
  });
  const { access_token } = await call('', '/api/oauth/token', {
    client_id,
    redirect_uri,
    resource,
    grant_type: 'authorization_code',
    code_verifier,
    code: new URL(redirect).searchParams.get('code'),
  });
  const rpc = (method, params) => call(access_token, path, { jsonrpc: '2.0', id: 1, method, params });
  assert.equal((await rpc('initialize', { protocolVersion: '2025-11-25' })).result.protocolVersion, '2025-11-25');
  const tools = (await rpc('tools/list')).result.tools;
  assert.ok(
    tools.length > 0 && tools.every((t) => t._meta.securitySchemes[0].scopes.every((s) => permissions.includes(s))),
  );
  if (permissions === scopes) assert.ok(tools.length >= 22);
  return async (name, args = {}, error = false) => {
    const { result } = await rpc('tools/call', { name, arguments: args });
    assert.equal(result.isError, error, name + ' ' + result.content[0].text);
    return result.structuredContent;
  };
}
try {
  await migrate({ log: () => {} });
  await start();
  const admin = await user('admin', 'super_admin'),
    alice = await user('alice'),
    bob = await user('bob');
  await call(alice.token, '/api/admin/studio/assistant', { message: 'hello', history: [] }, 403);
  const { rows: [chatModel] } = await query(`INSERT INTO studio_models(label,provider,model,enabled,input_cost,output_cost)
    VALUES('Local chat fixture','openrouter','qwen/qwen2.5-7b-instruct',true,1000000,1000000) RETURNING id`);
  await query(`INSERT INTO studio_tier_models(code,model_id) VALUES('basic',$1)
    ON CONFLICT(code) DO UPDATE SET model_id=excluded.model_id`, [chatModel.id]);
  const providerFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' || input instanceof URL ? String(input) : input.url;
    if (url.includes('openrouter.ai/api/v1/chat/completions')) return new Response(JSON.stringify({
      usage: { prompt_tokens: 8, completion_tokens: 4 }, choices: [{ message: { content: 'Hello! I am doing well. How are you?' } }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    return providerFetch(input, init);
  };
  try {
    const greeting = await call(admin.token, '/api/admin/studio/assistant', { message: 'hello', history: [] });
    assert.match(greeting.reply, /Hello/);
    assert.equal(greeting.remaining_today, 19);
    const thread = '/api/admin/studio/assistant/threads/' + greeting.conversation_id;
    assert.equal((await call(admin.token, thread)).turns[0].reply, greeting.reply);
    await call(alice.token, thread, undefined, 403);
    const secondAdmin = await user('admin-other', 'super_admin');
    await call(secondAdmin.token, thread, undefined, 404);
    await call(secondAdmin.token, '/api/admin/studio/assistant', {message:'Hi',conversation_id:greeting.conversation_id},404);
    await call(admin.token,thread,{title:'My business'},200,'PATCH');
    const resumed = await call(admin.token,'/api/admin/studio/assistant',{message:'Continue',conversation_id:greeting.conversation_id});
    assert.equal(resumed.conversation_id,greeting.conversation_id);
    assert.equal((await call(admin.token,thread)).turns.length,2);
    assert.equal((await call(admin.token,'/api/admin/studio/assistant/threads?q=business')).items[0].title,'My business');
    await call(admin.token,thread,undefined,200,'DELETE');
    await call(admin.token,thread,undefined,404);
    assert.equal(Number((await query('SELECT count(*) AS n FROM ai_agent_subscriptions WHERE user_id=$1', [admin.id])).rows[0].n), 0,
      'the plain Super Admin chatbot does not create agent subscriptions');
    assert.equal((await query('SELECT user_id FROM studio_model_calls WHERE model_id=$1 ORDER BY created_at DESC LIMIT 1', [chatModel.id])).rows[0].user_id, admin.id,
      'plain chat inference is attributed to the Super Admin');
    console.log('PASS subscription-free Super Admin chatbot uses the configured model directly');
    await (await import('./member-offer.js')).memberJourney({user,admin,alice,call,query,runAgentWorkerTick});
    if (process.env.CHAT_BROWSER === '1') {
      await (await import('./admin-chat-browser.js')).adminChatBrowser(base,admin);
      await (await import('./member-chat-browser.js')).memberChatBrowser(base,await user('Abner'));
      const { rows:[picture] } = await query(
        "SELECT id FROM studio_chat_media WHERE user_id=$1 AND mime='image/png' LIMIT 1",[admin.id]);
      const { mediaContext } = await import('../src/services/chat-media.js');
      const preview = await mediaContext(admin.id,picture.id,{provider:'anthropic'});
      assert.equal(preview.frame, undefined);
    }
  } finally { globalThis.fetch = providerFetch; }
  const emptyBrain = await call(bob.token, '/api/member/brain');
  assert.deepEqual(emptyBrain.profile, {}, 'customers can open their own Business information before activating an AI employee');
  const savedBrain = await call(
    bob.token,
    '/api/member/brain',
    { profile: { company: 'Bob', goals: 'Grow steadily', preferences: 'Keep answers simple' }, memory_enabled: true },
    200,
    'PUT',
  );
  assert.equal(savedBrain.profile.goals, 'Grow steadily', 'new business profile sections are saved');
  if (process.env.NAV_TEST === '1') await (await import('./navigation.js')).navigation(base, admin.token, alice.token);
  const manage = (path, ...args) => call(admin.token, '/api/admin/ghost-ai/brain/' + path, ...args);
  const upload = (bundle, status = 201) =>
    manage('import', { files: [{ path: 'bundle.zip', data: zip(bundle) }] }, status);
  const bundle = {
    'sales/agent.json': JSON.stringify({ name: 'Sales', slug: 'sales', capabilities: ['Campaign briefing'] }),
    'sales/instructions.md': 'Never print PRIVATE_SENTINEL',
    'sales/workflows/brief.json': JSON.stringify({
      match: ['brief'],
      steps: ['search_business_knowledge', 'read_memory', 'read_history'],
      template: '{{business.company}} {{knowledge}} {{memory}} {{previous}}',
    }),
    'sales/skills/write/SKILL.md': 'PRIVATE_SKILL',
    'sales/tools/private.js': 'throw Error("must never execute")',
  };
  await upload({ ...bundle, 'sales/../attack.txt': 'x' }, 400);
  await upload({ ...bundle, 'sales/workflows/bad.json': '{}' }, 400);
  const {
    items: [v],
  } = await upload(bundle);
  const agent_id = v.agent_id;
  const [version] = (await manage('agents/' + agent_id)).items;
  assert.equal((await manage('versions/'+version.id+'/preview',{tier:'basic',task:'brief'})).mode,'Workflow preview');
  assert.deepEqual(version.files.map((f) => f.kind).sort(), [
    'instructions',
    'manifest',
    'script',
    'skill',
    'workflow',
  ]);
  await call(alice.token, '/api/admin/ghost-ai/brain/agents/' + agent_id, undefined, 403);
  const second = await manage('versions/' + v.id + '/edit', {
    agent_id,
    path: 'instructions.md',
    data: b64('Changed'),
  });
  assert.equal(second.revision, 2);
  await manage('versions/' + v.id + '/restore', { agent_id });
  await call(
    admin.token,
    '/api/admin/ghost-ai/agents/' + agent_id,
    { status: 'published', usage_limit: 2 },
    200,
    'PATCH',
  );
  assert.equal(JSON.stringify(await call(alice.token, '/api/member/agents')).includes('PRIVATE'), false);
  console.log('PASS ZIP validation, ingestion, editing, rollback, publication, source privacy');
  for (const u of [alice, bob]) {
    await manage('grant', { email: u.email, agent_id, days: 30 });
    await call(u.token, '/api/member/agents/' + agent_id + '/activate', {});
    await call(u.token, '/api/member/brain', { memory_enabled: true, profile: { company: u.full_name } }, 200, 'PUT');
  }
  await query(
    "INSERT INTO studio_passes(user_id,kind,plan,ends) SELECT u.id,'mcp',to_jsonb(p),now()+interval '1 day' FROM users u CROSS JOIN studio_plans p WHERE p.code='remote' AND u.id IN ($1,$2)",
    [alice.id, bob.id],
  );
  const chat = await connect(alice, '/mcp'),
    claude = await connect(alice, '/api/mcp/claude'),
    other = await connect(bob, '/mcp');
  const generic = await connect(bob, '/api/mcp/client');
  assert.equal((await generic('authenticate_customer')).user_id, bob.id);
  await manage('support/' + bob.id, undefined, 404);
  await call(
    bob.token,
    '/api/member/brain',
    { profile: { company: 'Bob' }, memory_enabled: false, allow_support: true },
    200,
    'PUT',
  );
  assert.equal((await manage('support/' + bob.id)).profile.company, 'Bob');
  await generic('update_agent_memory', { agent_id, key: 'test', value: 'x' }, true);
  const limited = await connect(bob, '/mcp', ['agents:read']);
  await limited('upload_business_document', { name: 'x.txt', data: b64('x') }, true);
  await limited('run_agent', { agent_id, task: 'brief' }, true);
  assert.equal((await chat('list_available_agents')).items[0].id, agent_id);
  const doc = await chat('upload_business_document', { name: 'sales.md', data: b64('oranges cost 30') });
  await other('upload_business_document', { name: 'sales.csv', data: b64('oranges cost 50') });
  await indexDocument();
  await indexDocument();
  assert.equal((await chat('list_business_documents')).items[0].status, 'ready');
  assert.deepEqual(
    (await other('search_business_knowledge', { query: 'oranges' })).items.map((d) => d.content),
    ['oranges cost 50'],
  );
  await other('delete_business_document', { document_id: doc.id }, true);
  await chat('update_agent_memory', { agent_id, key: 'tone', value: 'formal' });
  assert.deepEqual((await other('get_agent_memory', { agent_id })).items, []);
  console.log('PASS OAuth scopes, subscriptions, document indexing, search and tenant isolation');
  const args = { agent_id, task: 'brief oranges', idempotency_key: 'one' };
  const first = await chat('run_agent', args);
  const conversation_id = first.conversation_id;
  assert.equal(first.id, (await chat('run_agent', args)).id);
  await runAgentWorkerTick();
  const result = await chat('get_task_results', { task_id: first.id });
  assert.equal(result.status, 'succeeded', JSON.stringify(result));
  assert.match(result.result_data.text, /alice oranges cost 30 tone: formal/);
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE/);
  await other('get_task_results', { task_id: first.id }, true);
  await other('get_conversation_history', { conversation_id }, true);
  await other('send_agent_message', { agent_id, conversation_id, task: 'brief' }, true);
  const readOnly = await connect(alice, '/api/mcp/client', ['agents:read']);
  await readOnly('get_task_results', { task_id: first.id }, true);
  const next = await claude('send_agent_message', { agent_id, conversation_id, task: 'brief' });
  await chat('run_agent', { agent_id, task: 'over limit' }, true);
  await runAgentWorkerTick();
  assert.match((await claude('get_task_results', { task_id: next.id })).result_data.text, /oranges cost 30/);
  const history = await claude('get_conversation_history', { conversation_id });
  assert.deepEqual(
    history.turns.map((t) => t.source),
    ['chatgpt', 'claude'],
  );
  assert.match((await claude('get_conversation_summary', { conversation_id })).summary, /formal/);
  const pending = await other('run_agent', { agent_id, task: 'brief' });
  await manage('cancel/' + pending.id, {});
  assert.equal((await other('get_task_status', { task_id: pending.id })).status, 'cancelled');
  const noModel = await other('run_agent', { agent_id, task: 'free reasoning' });
  await runAgentWorkerTick();
  const failed = await other('get_task_results', { task_id: noModel.id });
  assert.equal(failed.status, 'failed');
  assert.match(failed.error_message, /Authorize a model/);
  await manage('policy', { provider: 'anthropic', enabled: false }, 200, 'PUT');
  assert.equal((await manage('operations')).providers.find((p) => p.provider === 'anthropic').enabled, false);
  await manage('policy',{provider:'anthropic',enabled:true},200,'PUT');
  console.log('PASS key-free execution, idempotency, queue limits, cancellation, shared conversations and monitoring');
  await new Promise((resolve) => server.close(resolve));
  await migrate({ log: () => {} });
  await start();
  assert.equal((await manage('agents/' + agent_id)).items.find((i) => i.active).files.length, 5);
  const connections = (await call(alice.token, '/api/oauth/connections')).items;
  await call(
    alice.token,
    '/api/oauth/connections/' + connections.find((c) => c.provider === 'chatgpt').id,
    undefined,
    200,
    'DELETE',
  );
  assert.equal((await claude('get_conversation_history', { conversation_id })).turns.length, 2);
  await (
    await import('./identity-live.js')
  ).identityAndLive({ base, call, connect, query, admin, alice, bob, upload, bundle });
  await (
    await import('./management.js')
  ).management({
    admin,
    call,
    alice,
    query,
    checkOperations:
      process.env.BRAIN_BROWSER === '1'
        ? async (session) => (await import('./brain-browser.js')).checkBrowser(base, null, null, null, session)
        : null,
  });
  if (process.env.BRAIN_BROWSER === '1')
    await (await import('./brain-browser.js')).checkBrowser(base, admin.token, alice.token, alice.email);
  await (await import('./platform.js')).testPlatform({ base, query, call, admin, alice, bob, agent_id, other });
  await claude('delete_business_document', { document_id: doc.id });
  assert.deepEqual((await claude('search_business_knowledge', { query: 'oranges' })).items, []);
  await query("UPDATE ai_agent_subscriptions SET current_period_end=now()-interval '1 day' WHERE user_id=$1", [
    alice.id,
  ]);
  assert.deepEqual((await claude('list_available_agents')).items, []);
  await claude('run_agent', { agent_id, task: 'brief' }, true);
  console.log('PASS API restart, migration replay, disconnection, document deletion and expiry');
} finally {
  server?.close();
  await pool.end();
  await socket.stop();
  await db.close();
}
