// Normalize provider SSE into the existing response shape. Tool arguments,
// reasoning blocks, credentials and provider metadata stay inside the worker.
export async function readStream(response, anthropic, publish) {
  const decoder = new TextDecoder();
  let buffer = '',
    text = '',
    usage = {},
    complete = false;
  const blocks = [],
    calls = [];
  async function handle(raw) {
    if (!raw || raw[0] === ':') return;
    const payload = raw
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trimStart())
      .join('\n');
    if (!payload) return;
    if (payload.trim() === '[DONE]') {
      complete = true;
      return;
    }
    const event = JSON.parse(payload);
    if (event.error || event.type === 'error') throw Error('Stream failed');
    Object.assign(usage, event.message?.usage, event.usage);
    let part = '';
    if (anthropic) {
      const index = event.index;
      if (event.type === 'message_stop') complete = true;
      if (event.type === 'content_block_start') {
        blocks[index] = { ...event.content_block };
        if (blocks[index].type === 'text') part = blocks[index].text || '';
      }
      if (event.type === 'content_block_delta') {
        const block = blocks[index],
          d = event.delta;
        if (d.type === 'text_delta') {
          part = d.text;
          block.text += part;
        } else if (d.type === 'input_json_delta') block.json = (block.json || '') + d.partial_json;
        else if (d.type === 'thinking_delta') block.thinking = (block.thinking || '') + d.thinking;
        else if (d.type === 'signature_delta') block.signature = d.signature;
      }
    } else {
      const delta = event.choices?.[0]?.delta;
      part = delta?.content || '';
      for (const call of delta?.tool_calls || []) {
        const index = call.index ?? 0;
        if (index !== 0) throw Error('Multiple tool calls denied');
        const target = (calls[index] ??= { type: 'function', function: { name: '', arguments: '' } });
        if (call.id) target.id = call.id;
        target.function.name += call.function?.name || '';
        target.function.arguments += call.function?.arguments || '';
      }
    }
    if (part) {
      text += part;
      if (text.length > 100000) throw Error('Response too long');
      await publish(text);
    }
  }
  for await (const chunk of response.body) {
    buffer += decoder.decode(chunk, { stream: true });
    if (buffer.length > 2000000) throw Error('Event too large');
    const events = buffer.split(/\r?\n\r?\n/);
    buffer = events.pop();
    for (const event of events) await handle(event);
  }
  await handle(buffer + decoder.decode());
  if (!complete) throw Error('Interrupted response');
  for (const block of blocks)
    if (block.json) {
      block.input = JSON.parse(block.json);
      delete block.json;
    }
  return anthropic
    ? { usage, content: blocks }
    : {
        usage,
        choices: [
          { message: { role: 'assistant', content: text || null, ...(calls.length ? { tool_calls: calls } : {}) } },
        ],
      };
}

export function publicText(text, model) {
  return text
    .replaceAll(model, 'Ghost Intelligence')
    .replace(
      /\b(?:qwen[\w./:-]*|deepseek[\w./:-]*|openrouter|anthropic|claude(?:[ -]sonnet)?[\w.-]*)\b/gi,
      'Ghost Intelligence',
    );
}

// Never publish an unfinished word, or a prefix that matches private instructions.
export function outputGuard(fragments) {
  const pieces = [];
  for (const fragment of fragments) {
    const normalized = String(fragment || '')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();
    for (let i = 0; i < normalized.length; i += 64) {
      const piece = normalized.slice(i, i + 96);
      if (piece.length >= 20) pieces.push(piece);
    }
  }
  return (text, partial = false) => {
    const normalized = text.toLowerCase().replace(/\s+/g, ' ');
    let trim = 0;
    for (const piece of pieces) {
      if (normalized.includes(piece)) throw Error('Private instruction overlap');
      if (partial) {
        const start = normalized.lastIndexOf(piece.slice(0, 8));
        if (start >= 0 && piece.startsWith(normalized.slice(start))) trim = Math.max(trim, normalized.length - start);
      }
    }
    if (!partial) return text;
    const words = text.match(/\s+|\S+/g) || [];
    let tail = 0;
    while (words.length && tail < Math.max(8, trim)) {
      const word = words.pop();
      tail += /^\s/.test(word) ? 1 : word.length;
    }
    return words.join('');
  };
}

export function streamJob(job, model, guard, query) {
  const controller = new AbortController();
  let last = 0,
    checking = false;
  const timer = setInterval(async () => {
    if (checking) return;
    checking = true;
    try {
      const { rowCount } = await query(
        `SELECT 1 FROM ai_agent_executions e JOIN users u ON u.id=e.user_id
      JOIN studio_passes p ON p.id=e.pass_id AND p.user_id=u.id
      JOIN ai_agent_subscriptions s ON s.id=e.subscription_id AND s.user_id=u.id
      WHERE e.id=$1 AND e.attempts=$2 AND e.status='running' AND NOT e.cancel_requested AND u.is_active
      AND p.starts<=now() AND p.ends>now() AND p.stopped_at IS NULL AND s.execution_status='active'
      AND ai_access_basis(s.id) IS NOT NULL AND (NOT $3 OR s.share_brain)`,
        [job.id, job.attempts, !!job.request_data.useBrain],
      );
      if (!rowCount) controller.abort();
    } catch {
      controller.abort();
    } finally {
      checking = false;
    }
  }, 750);
  return {
    signal: controller.signal,
    close() {
      clearInterval(timer);
    },
    async publish(text) {
      if (Date.now() - last < 160) return;
      const safe = publicText(guard(text, true), model);
      if (!safe) return;
      last = Date.now();
      const { rowCount } = await query(
        `UPDATE ai_agent_executions SET partial_reply=$3 WHERE id=$1 AND attempts=$2
       AND status='running' AND user_id=$4 AND NOT cancel_requested`,
        [job.id, job.attempts, safe, job.user_id],
      );
      if (!rowCount) controller.abort();
    },
  };
}
