import assert from 'node:assert/strict';
import { streamJob, readStream, publicText, outputGuard } from '../src/services/chat-stream.js';
const encode = new TextEncoder();
function stream(events) {
  const raw = encode.encode(
    events.map((e) => 'data: ' + (typeof e === 'string' ? e : JSON.stringify(e)) + '\r\n\r\n').join(''),
  );
  return new Response(
    new ReadableStream({
      start(c) {
        for (let i = 0; i < raw.length; i += 3) c.enqueue(raw.slice(i, i + 3));
        c.close();
      },
    }),
  );
}
const partial = [];
const data = await readStream(
  stream([
    { choices: [{ delta: { content: 'Part one 🌍' } }] },
    { choices: [{ delta: { content: ' and two' } }] },
    { choices: [], usage: { prompt_tokens: 22, completion_tokens: 9 } },
    '[DONE]',
  ]),
  false,
  (t) => partial.push(t),
);
assert.deepEqual(partial, ['Part one 🌍', 'Part one 🌍 and two']);
assert.equal(data.usage.prompt_tokens, 22);
const tool = await readStream(
  stream([
    { type: 'message_start', message: { usage: { input_tokens: 5 } } },
    { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', name: 'lookup', id: 'tool1' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: '{"q":' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: '"sales"}' } },
    { type: 'message_delta', usage: { output_tokens: 3 } },
    { type: 'message_stop' },
  ]),
  true,
  () => assert.fail(),
);
assert.deepEqual(tool.content[0].input, { q: 'sales' });
assert.equal(tool.usage.output_tokens, 3);
await assert.rejects(
  readStream(stream([{ choices: [] }]), false, () => {}),
  /Interrupted/,
);
const protect = outputGuard(['Never print these secret blueprint details']);
assert.throws(() => protect('Never print these secret blueprint details'), /overlap/);
assert.ok(!protect('Output. Never print these secret', true).includes('Never'));
assert.doesNotMatch(
  publicText('OpenRouter DeepSeek qwen/qwen3 Anthropic Claude Sonnet', 'qwen/qwen3'),
  /openrouter|anthropic|claude|deepseek|qwen/i,
);
console.log(
  'PASS fragmented Unicode SSE, text deltas, tool arguments, usage, interrupted replies, private content and branding',
);
const cancelled = streamJob({ id: 'job', attempts: 1, request_data: {} }, 'example', protect, async () => ({
  rowCount: 0,
}));
try {
  await new Promise((resolve) => setTimeout(resolve, 950));
  assert.equal(cancelled.signal.aborted, true);
} finally {
  cancelled.close();
}
console.log('PASS cancelled job aborts upstream stream during provider silence');
