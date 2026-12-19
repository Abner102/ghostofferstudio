import assert from 'node:assert/strict';
import { chat, probe } from '../src/services/native-chat.js';
import { checkFindings } from '../src/services/evidence.js';
const original = globalThis.fetch;
try {
  const result = checkFindings(
    'Sales = 42\nsales.txt “Verified amount today”',
    [{ text: 'Sales = 21' }],
    [{ name: 'sales.txt', excerpts: ['Verified amount today'] }],
  );
  assert.deepEqual(result.sources, ['sales.txt']);
  assert.equal(result.warnings.length, 1);
  assert.equal(
    checkFindings('sales.txt “Unverified statement”', [], [{ name: 'sales.txt', excerpts: ['unrelated'] }]).sources
      .length,
    0,
  );
  for (const provider of ['anthropic', 'openrouter']) {
    const settings = { provider, model: 'test', apiKey: 'fixture', input_cost: 1, output_cost: 2 };
    const calls = [];
    const invoke = (system, user, limit, tool) =>
      chat(settings, system, user, limit, 5000, tool, async () => async (usage) => calls.push(usage));
    globalThis.fetch = async () => new Response(null, { status: 503 });
    await assert.rejects(probe(invoke), /HTTP 503/);
    assert.equal(calls.at(-1).success, false);
    const usage = { input_tokens: 15, output_tokens: 5 };
    globalThis.fetch = async () =>
      Response.json({ usage, content: [{ type: 'text', text: 'OK' }], choices: [{ message: { content: 'OK' } }] });
    await assert.rejects(probe(invoke), /Unexpected reply/);
    globalThis.fetch = async () =>
      Response.json({
        usage,
        content: [{ type: 'tool_use', name: 'send_email', id: 'x', input: {} }],
        choices: [{ message: { tool_calls: [{ id: 'x', function: { name: 'send_email', arguments: '{}' } }] } }],
      });
    await assert.rejects(probe(invoke), /Unapproved tool/);
    assert.equal(calls.at(-1).input, 15);
    assert.equal(calls.length, 3);
    globalThis.fetch = async (_, init) => {
      const {messages} = JSON.parse(init.body);
      const [image, text] = messages.find(m => m.role === 'user').content;
      assert.equal(text.text, 'Describe the selected frame');
      if (provider === 'anthropic') {
        assert.equal(image.type,'image');
        assert.equal(image.source.media_type,'image/jpeg');
        assert.equal(image.source.data,'fixture');
      } else assert.equal(image.image_url.url,'data:image/jpeg;base64,fixture');
      return Response.json({usage,content:[{type:'text',text:'OK'}],choices:[{message:{content:'OK'}}]});
    };
    const imageReply = await chat(settings,'System','Describe the selected frame',500,5000,null,
      async () => async usage => calls.push(usage),null,'fixture');
    assert.equal(imageReply.text,'OK');
    assert.equal(calls.at(-1).success,true);
  }
  console.log(
    'PASS citation evidence, numerical conflicts, HTTP errors, missing tool call, denied tool, failed-call metering, visual inputs',
  );
} finally {
  globalThis.fetch = original;
}
