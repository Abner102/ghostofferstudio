import { readStream } from './chat-stream.js';
import { randomBytes } from 'node:crypto';

export const AI_PROVIDERS = Object.freeze({
  anthropic: { label: 'Anthropic', url: 'https://api.anthropic.com/v1/messages' },
  openrouter: { label: 'OpenRouter', url: 'https://openrouter.ai/api/v1/chat/completions' },
});

// Two bounded turns. The only callable function is bound to the execution by the server.
export async function chat(
  { model, provider, apiKey, input_cost, output_cost },
  system,
  user,
  limit,
  timeoutMs,
  tool,
  meter,
  stream = null,
  frame = null,
) {
  const anthropic = provider === 'anthropic';
  const headers = {
    'Content-Type': 'application/json',
    ...(anthropic ? { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' } : { Authorization: 'Bearer ' + apiKey }),
  };
  const messages = [{ role: 'user', content: user }];
  const body = { model, max_tokens: limit, messages };
  if (anthropic) body.system = system;
  else {
    messages.unshift({ role: 'system', content: system });
    body.provider = { require_parameters: true };
  }
  if (tool) {
    const { name, description, parameters } = tool;
    body.tools = anthropic
      ? [{ name, description, input_schema: parameters }]
      : [{ type: 'function', function: { name, description, parameters } }];
    if (tool.required) body.tool_choice = anthropic ? { type: 'tool', name } : { type: 'function', function: { name } };
  }
  const timeout = AbortSignal.timeout(Math.min(180000, timeoutMs));
  const signal = stream ? AbortSignal.any([timeout, stream.signal]) : timeout;
  if (stream) body.stream = true;
  const result = { model, provider, inputTokens: 0, outputTokens: 0, costMicrousd: 0 };
  for (let turn = 0; turn < 2; turn++) {
    // Meter a bounded image allowance instead of the base64 transport bytes.
    const budget = Buffer.byteLength(JSON.stringify(body)) + 1024 + (frame ? 2048 : 0);
    const payload = frame ? JSON.stringify({ ...body, messages: messages.map((m, index) =>
      index === (anthropic ? 0 : 1) ? { role:'user', content:[
        anthropic ? {type:'image',source:{type:'base64',media_type:'image/jpeg',data:frame}}
          : {type:'image_url',image_url:{url:'data:image/jpeg;base64,' + frame}},
        {type:'text',text:user},
      ] } : m) }) : JSON.stringify(body);
    const estimate = (input, output) => Math.ceil((input * Number(input_cost) + output * Number(output_cost)) / 1e6);
    const finish = await meter(turn, budget + limit, estimate(budget, limit));
    const usage = { input: 0, output: 0, cost: 0, success: false };
    let request;
    try {
      const response = await fetch(AI_PROVIDERS[provider].url, {
        method: 'POST',
        headers,
        body: payload,
        redirect: 'error',
        signal,
      });
      if (!response.ok) throw Error('HTTP ' + response.status);
      const data =
        stream && response.headers.get('content-type')?.includes('text/event-stream')
          ? await readStream(response, anthropic, stream.publish)
          : await response.json();
      const u = data.usage;
      const input = u?.input_tokens ?? u?.prompt_tokens,
        output = u?.output_tokens ?? u?.completion_tokens;
      if (![input, output].every((n) => Number.isSafeInteger(n) && n >= 0)) throw Error('Missing usage');
      usage.input = input;
      usage.output = output;
      usage.cost =
        !anthropic && Number.isFinite(u.cost) && u.cost >= 0 ? Math.round(u.cost * 1e6) : estimate(input, output);
      result.inputTokens += input;
      result.outputTokens += output;
      result.costMicrousd += usage.cost;
      const message = anthropic ? { role: 'assistant', content: data.content } : data.choices?.[0]?.message;
      const calls = anthropic ? message.content.filter((p) => p.type === 'tool_use') : message?.tool_calls || [];
      if (!calls.length) {
        const text = anthropic
          ? message.content
              .filter((p) => p.type === 'text')
              .map((p) => p.text)
              .join('\n')
          : message?.content;
        if (typeof text !== 'string' || !text.trim() || (tool?.required && !turn)) throw Error('Unexpected reply');
        usage.success = true;
        return { ...result, text };
      }
      const call = calls[0];
      if (
        turn ||
        !tool ||
        calls.length !== 1 ||
        typeof call.id !== 'string' ||
        !call.id ||
        (anthropic ? call.name : call.function.name) !== tool.name
      )
        throw Error('Unapproved tool');
      request = { message, id: call.id, args: anthropic ? call.input : JSON.parse(call.function.arguments) };
      usage.success = true;
    } finally {
      await finish(usage);
    }
    const content = JSON.stringify(await tool.run(request.args)).slice(0, 8000);
    messages.push(
      request.message,
      anthropic
        ? { role: 'user', content: [{ type: 'tool_result', tool_use_id: request.id, content }] }
        : { role: 'tool', tool_call_id: request.id, content },
    );
    // Forbid recursion. Keep tool definitions so the prior turn can be validated.
    body.tool_choice = anthropic ? { type: 'none' } : 'none';
  }
}

export async function probe(invoke) {
  const nonce = randomBytes(8).toString('hex');
  let called = false;
  const result = await invoke(
    'Use the tool exactly once, then return only its code.',
    'Read the verification code.',
    512,
    {
      name: 'verify_connection',
      required: true,
      description: 'Return a one-time verification code.',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      run(args) {
        if (!args || Array.isArray(args) || Object.keys(args).length) throw Error('Invalid arguments');
        called = true;
        return { code: nonce };
      },
    },
  );
  if (!called || result.text.trim() !== nonce) throw Error('Tool verification failed');
}
