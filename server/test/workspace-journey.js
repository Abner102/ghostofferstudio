import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { runAgentWorkerTick } from '../src/services/agent-engine.js';
import { applyRetention } from '../src/services/business-brain.js';

export async function workspaceJourney({ call, query, owner, buyer, password, alice, agent_id, specialist, models, prompts }) {
  let token = buyer.token;
  const user = buyer.user.id;
  const member = (path, ...args) => call(token, '/api/member/' + path, ...args);
  const chat = (path, ...args) => member('studio/chat/' + path, ...args);
  const send = (task, data = {}, expected = 202) =>
    chat('send', { task, request_key: randomUUID(), ...data }, expected);
  const run = async job => {
    await runAgentWorkerTick();
    const thread = await chat('threads/' + job.conversation_id);
    assert.equal(thread.turns.at(-1).status, 'succeeded', JSON.stringify(thread.turns.at(-1)));
    return thread;
  };
  const job = await send('I prefer concise summaries. We sell linen.');
  const workspace = await member('studio/chat');
  assert.deepEqual(workspace.workforce.roster.map(a => a.id), [agent_id]);
  assert.doesNotMatch(JSON.stringify(workspace), /fixture-secret|qwen|openrouter|anthropic|PRIVATE|invoices|system_prompt/i);
  assert.equal(job.agent_id, agent_id);
  await run(job);
  assert.equal((await member('brain')).profile.products, 'linen');
  assert.equal((await query('SELECT model FROM ai_agent_executions WHERE id=$1 AND user_id=$2',
    [job.id, user])).rows[0].model, models.find(m => m.code === 'basic').model);

  await call(token, '/api/auth/sessions/current', undefined, 200, 'DELETE');
  await chat('threads', undefined, 401);
  ({ token } = await call('', '/api/auth/login', { email: buyer.user.email, password }));
  const conversation_id = job.conversation_id;
  const path = 'threads/' + conversation_id;
  assert.equal((await chat(path)).turns[0].reply, 'Finished');
  await call(alice.token, '/api/member/studio/chat/' + path, undefined, 404);
  await call(alice.token, '/api/member/studio/chat/send', { conversation_id, request_key: randomUUID(), task: 'Hi' }, 404);
  const other = (await query('SELECT id FROM ai_conversations WHERE user_id=$1 LIMIT 1', [alice.id])).rows[0];
  await assert.rejects(query('UPDATE ai_agent_executions SET conversation_id=$1 WHERE user_id=$2 AND id=$3',
    [other.id, user, job.id]), { code: '23503' });
  await send('Research', { agent: specialist }, 403);
  await send('Hi', { agent: randomUUID() }, 403);
  const image = { name:'private.png',mime:'image/png',data:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=' };
  await chat('media',{...image,data:Buffer.from('wrong format').toString('base64')},400);
  await chat('media',{...image,name:'../private.png'},400);
  const media = await chat('media',image,201);
  assert.equal((await chat('media/'+media.id)).body,image.data);
  await call(alice.token, '/api/member/studio/chat/media/'+media.id,undefined,404);
  await call(alice.token, '/api/member/studio/chat/media/'+media.id,undefined,404,'DELETE');
  await send('Read this image',{media:randomUUID()},403);
  const attached = await send('Discuss my photo',{media:media.id});
  assert.equal((await run(attached)).turns[0].media,media.id);
  assert.match(prompts.at(-1),/cannot see or hear/);
  await chat('media/'+media.id,undefined,200,'DELETE');
  await chat('media/'+media.id,undefined,404);
  console.log('PASS verified buyer, private Brain, model, logout, login, restored history, API and database isolation');

  const { plans } = await owner('studio');
  const plan = plans.find(p => p.code === 'pro');
  await owner('studio/plan', { ...plan, enabled: true, agents: [specialist, agent_id],
    options: { ...plan.options, intelligence: 'premium', collaborations: 1, chat_email: false,
      attachments: 0, file_limit: 0, integration_reads: false } });
  await owner('studio/payment-control', { enforcement_enabled: false, reason: 'Workspace journey test' });
  try {
    const upgraded = await member('studio/checkout', { code: 'pro' });
    assert.ok(upgraded.freeAccess);
    assert.equal((await member('studio')).assigned.label, 'Ghost Intelligence Elite');
    const handoff = await send('Market research for the next launch', { conversation_id });
    assert.equal(handoff.agent_id, specialist);
    const history = await run(handoff);
    assert.deepEqual(history.turns.map(t => t.agent_id), [agent_id, specialist]);
    assert.match(prompts.at(-1), /concise summaries/);
    assert.match(prompts.at(-1), /I prefer/);
    assert.equal((await query('SELECT model FROM ai_agent_executions WHERE user_id=$1 AND id=$2',
      [user, handoff.id])).rows[0].model, models.find(m => m.code === 'premium').model);
    await send('Read this', { documents: [randomUUID()] }, 403);
    await chat('media',image,403);
    await member('brain/tools/upload_business_document', { name: 'limit.txt', data: Buffer.from('x').toString('base64') }, 400);
    await chat('draft', { execution: handoff.id, recipient: buyer.user.email, subject: 'Title', body: 'Text' }, 403);
    await member('brain/tools/list_connected_plugins', { agent_id }, 403);
    const key = randomUUID();
    const request = () => send('Market research and sales campaign', { conversation_id, request_key: key });
    const team = await request();
    assert.equal(team.team, true);
    assert.equal((await request()).id, team.id);
    for (let i = 0; i < 3; i++) await runAgentWorkerTick();
    const report = await chat(path);
    assert.equal(report.projects[0].state, 'review');
    assert.equal(report.turns.length, 3);
    assert.equal(report.turns.at(-1).reply, 'Finished');
    assert.equal((await chat('threads?q=Market')).items.filter(t => t.id === conversation_id).length, 1);

    await member('brain', { profile: { products: 'wool' }, memory_enabled: false }, 200, 'PUT');
    await run(await send('I prefer longer replies.', { conversation_id }));
    assert.deepEqual((await member('brain')).profile, { products: 'wool' });
    await query("UPDATE studio_passes SET executions=(plan->>'execution_limit')::int WHERE id=$1 AND user_id=$2",
      [upgraded.passId, user]);
    await send('Hello', { conversation_id }, 403);
    await query("UPDATE studio_passes SET ends=now()-interval '1 second' WHERE id=$1 AND user_id=$2",
      [upgraded.passId, user]);
    await send('Hello', { conversation_id }, 403);
    await applyRetention();
    assert.equal((await chat(path)).turns.length, 4);
    await member('studio/checkout', { code: 'basic' });
    await send('Research', { agent: specialist }, 403);
    const resumed = await send('Hello', { conversation_id });
    assert.equal(resumed.agent_id, agent_id);
    assert.equal((await run(resumed)).turns.length, 5);
    assert.equal((await member('brain')).profile.products, 'wool');
    console.log('PASS cross-specialist history, automatic team, plan overrides, disabled tools, memory controls, limits and renewal');
  } finally {
    await owner('studio/payment-control', { enforcement_enabled: true, reason: 'Restore after Workspace test' });
    await owner('studio/plan', plan);
  }
}
