import {passFor} from './studio-billing.js';
import { Worker } from 'node:worker_threads';
import { query, withTransaction } from '../db/pool.js';
import { badRequest, forbidden, notFound } from '../utils/http.js';
import { decode, validatePath } from './brain-archive.js';

export const activeSubscription = 'ai_access_basis(s.id) IS NOT NULL';

export async function entitlement(userId, agentId = null) {
  const { rows } = await query(
    `SELECT s.execution_status,a.name,a.description,a.capabilities,a.id FROM ai_agent_subscriptions s
    JOIN ai_agents a ON a.id=s.agent_id WHERE s.user_id=$1 AND ($2::uuid IS NULL OR a.id=$2) AND ${activeSubscription} LIMIT 1`,
    [userId, agentId],
  );
  if (!rows.length) throw forbidden('An active subscription is required.');
  return rows[0];
}

export async function brain(userId) {
  const { rows } = await query('SELECT profile,memory_enabled,allow_support FROM ai_brains WHERE user_id=$1', [userId]);
  return rows[0] || { profile: {}, memory_enabled: true, allow_support: false };
}

export async function queueDocument(userId, { name, data },transaction=withTransaction) {
  validatePath(name);
  const body = decode(data);
  if (!body.length || name.includes('/') || !/\.(txt|md|csv|json|pdf|docx|xlsx)$/i.test(name))
    throw badRequest('Choose TXT, Markdown, CSV, JSON, PDF, DOCX or XLSX.');
  return transaction(async (client) => {
    await client.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [userId]);
    const {
      rows: [stats],
    } = await client.query(
      'SELECT count(*)::int AS n,coalesce(sum(octet_length(body)),0) AS used FROM ai_documents WHERE user_id=$1',
      [userId],
    );
    const plan=await passFor(userId,'workspace',client)||await passFor(userId,'mcp',client);
    const mb=plan?.plan.options?.storage??50;
    if(stats.n>=100||stats.used+body.length>mb*1048576)throw badRequest('Business Brain storage limit reached.');
    return (
      await client.query('INSERT INTO ai_documents(user_id,name,body) VALUES($1,$2,$3) RETURNING id,name,status', [
        userId,
        name,
        body,
      ])
    ).rows[0];
  });
}

export function extract(document) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./brain-extract.js', import.meta.url), {
      workerData: document,
      env: {},
      resourceLimits: { maxOldGenerationSizeMb: 128, maxYoungGenerationSizeMb: 16 },
    });
    const timer = setTimeout(() => {
      worker.terminate();
      reject(Error('timeout'));
    }, 20000);
    worker.once('message', (text) => {
      resolve(text);
      worker.terminate();
    });
    worker.once('error', reject);
    worker.once('exit', () => {
      clearTimeout(timer);
      reject(Error('exit'));
    });
  });
}

let busy = false;
export async function indexDocument() {
  if (busy) return;
  busy = true;
  try {
    const {
      rows: [doc],
    } = await query(`UPDATE ai_documents SET status='indexing',started_at=now()
      WHERE id=(SELECT id FROM ai_documents WHERE status='queued' OR (status='indexing' AND started_at<now()-interval '2 minutes')
        ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING id,user_id,name,body`);
    if (!doc) return;
    try {
      const text = await extract(doc);
      const chunks = [];
      for (let i = 0; i < text.length; i += 1300) chunks.push(text.slice(i, i + 1500));
      await withTransaction(async (client) => {
        const { rowCount } = await client.query(
          `UPDATE ai_documents SET status='ready',indexed_at=now() WHERE id=$1 AND user_id=$2`,
          [doc.id, doc.user_id],
        );
        if (rowCount)
          await client.query(
            `INSERT INTO ai_chunks SELECT $1,$2,ord::int,content FROM unnest($3::text[]) WITH ORDINALITY AS x(content,ord)`,
            [doc.user_id, doc.id, chunks],
          );
      });
    } catch {
      await query("UPDATE ai_documents SET status='failed' WHERE id=$1 AND status='indexing'", [doc.id]);
    }
  } finally {
    busy = false;
  }
}

export async function searchKnowledge(userId, request, offset = 0, limit = 5) {
  const words = [...new Set(request.toLowerCase().match(/[\p{L}\p{N}]{2,50}/gu) || [])].slice(0, 24);
  if (!words.length) return [];
  const { rows } = await query(
    `SELECT d.id,d.name,c.position,c.content FROM ai_chunks c JOIN ai_documents d
    ON d.user_id=c.user_id AND d.id=c.document_id
    WHERE c.user_id=$1 AND to_tsvector('simple',c.content) @@ to_tsquery('simple',$2)
    ORDER BY ts_rank(to_tsvector('simple',c.content),to_tsquery('simple',$2)) DESC,d.id,c.position LIMIT $3 OFFSET $4`,
    [userId, words.join(' | '), limit, offset],
  );
  return rows;
}

export async function memory(userId, agentId, search = '', offset = 0, limit = 25) {
  if (!(await brain(userId)).memory_enabled) return [];
  return (
    await query(
      `SELECT key,value,updated_at FROM ai_memories WHERE user_id=$1 AND agent_id=$2
    AND strpos(lower(key||' '||value),lower($3))>0 ORDER BY updated_at DESC,key LIMIT $4 OFFSET $5`,
      [userId, agentId, search, limit, offset],
    )
  ).rows;
}

export async function conversation(userId, id, agentId = null) {
  const { rows } = await query(
    `SELECT id,title,agent_id,summary,updated_at FROM ai_conversations
    WHERE user_id=$1 AND id=$2 AND ($3::uuid IS NULL OR agent_id=$3)`,
    [userId, id, agentId],
  );
  if (!rows.length) throw notFound('Conversation not found.');
  return rows[0];
}

export async function turns(userId, id, offset = 0, limit = 20, exclude = null) {
  return (
    await query(
      `SELECT id,source,created_at,request_data->>'task' AS message,result_data->>'text' AS reply,status,error_message
    FROM ai_agent_executions WHERE user_id=$1 AND conversation_id=$2 AND ($5::uuid IS NULL OR id<>$5)
    ORDER BY created_at DESC,id LIMIT $3 OFFSET $4`,
      [userId, id, limit, offset, exclude],
    )
  ).rows.reverse();
}

// Retain financial/usage records. No automatic deletion of business documents.
export async function applyRetention() {
  await query("DELETE FROM studio_chat_mail WHERE status='draft' AND created_at<now()-interval '30 minutes'");
  await query("DELETE FROM ai_events WHERE created_at<now()-interval '90 days'");
  await withTransaction(async (client) => {
    const {
      rows: [policy],
    } = await client.query('SELECT days FROM ai_retention WHERE singleton');
    if (!policy?.days) return;
    const { rows } = await client.query(
      `SELECT user_id,agent_id FROM ai_agent_subscriptions
      WHERE status IN ('cancelled','expired') AND ai_access_basis(id) IS NULL AND greatest(updated_at,current_period_end,cancelled_at)<now()-$1*interval '1 day'
      FOR UPDATE SKIP LOCKED`,
      [policy.days],
    );
    for (const { user_id, agent_id } of rows) {
      const ids = [user_id, agent_id];
      await client.query(
        `DELETE FROM studio_chat_mail WHERE user_id=$1 AND execution_id IN
          (SELECT id FROM ai_agent_executions WHERE user_id=$1 AND agent_id=$2 AND status NOT IN ('running','queued'))`,ids);
      await client.query(
        `UPDATE ai_agent_executions SET conversation_id=NULL,request_data='{}',result_data=NULL,partial_reply=NULL,chat_read_result=NULL
        WHERE user_id=$1 AND agent_id=$2 AND conversation_id IS NOT NULL AND status NOT IN ('running','queued')`,
        ids,
      );
      await client.query(
        `DELETE FROM ai_conversations c WHERE user_id=$1 AND agent_id=$2
        AND NOT EXISTS(SELECT 1 FROM ai_agent_executions WHERE conversation_id=c.id)`,
        ids,
      );
      await client.query('DELETE FROM ai_memories WHERE user_id=$1 AND agent_id=$2', ids);
      await client.query(
        `DELETE FROM ai_agent_model_credentials WHERE user_id=$1 AND subscription_id IN
        (SELECT id FROM ai_agent_subscriptions WHERE user_id=$1 AND agent_id=$2)`,
        ids,
      );
    }
  });
}
