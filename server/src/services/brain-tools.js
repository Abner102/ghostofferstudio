import { passFor, mcpAgents } from './studio-billing.js';
import { assignments, integrationState } from './agent-access.js';
import { z } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';
import { query } from '../db/pool.js';
import { badRequest, forbidden, notFound, parse } from '../utils/http.js';
import {
  activeSubscription,
  brain,
  entitlement,
  conversation,
  memory,
  queueDocument,
  searchKnowledge,
  turns,
} from './business-brain.js';
import {
  agentDetailsForMember,
  enqueueAgentExecution,
  getAgentExecution,
  cancelAgentExecution,
  customerUsage,
  configureAgentForMember,
  activateAgentForMember,
} from './agent-engine.js';
import { customerSubscriptions } from './agent-billing.js';

const read = 'agents:read',
  run = 'agents:run',
  knowledge = 'brain:read',
  write = 'brain:write';
export const scopes = [read, run, 'agents:configure', 'subscriptions:read', knowledge, write, 'plugins:read'];
const id = z.string().uuid();
const text = (n) =>
  z
    .string()
    .trim()
    .min(1)
    .max(n)
    .refine((t) => !t.includes('\0'));
const agent = { agent_id: id },
  thread = { conversation_id: id },
  key = text(100);
const page = { offset: z.number().int().min(0).max(100000).default(0) };
const task = {
  ...agent,
  task: text(12000),
  conversation_id: id.optional(),
  parameters: z.record(z.union([z.string().max(2000), z.number().finite(), z.boolean()])).optional(),
  context: text(4000).optional(),
  idempotency_key: text(128).optional(),
};
const entries = new Map();
function tool(name, description, scope, fields = {}) {
  const schema = z.object(fields).strict();
  const { $schema, ...inputSchema } = zodToJsonSchema(schema);
  const required = [].concat(scope);
  entries.set(name, {
    schema,
    required,
    definition: { name, description, inputSchema, _meta: { securitySchemes: [{ type: 'oauth2', scopes: required }] } },
  });
}
tool('authenticate_customer', 'Confirm the identity attached to this OAuth connection.', read);
tool('get_customer_profile', 'Get account information and granted permissions.', read);
tool('list_available_agents', 'List subscribed agents, 25 at a time.', read, { search: text(100).optional(), ...page });
tool('get_agent_details', 'Show the capabilities and pricing of a subscribed agent.', read, agent);
tool('get_agent_status', 'Check agent activation or an existing execution. Supply agent_id or execution_id.', read, {
  agent_id: id.optional(),
  execution_id: id.optional(),
});
tool('get_customer_subscriptions', 'Show your subscriptions.', 'subscriptions:read');
tool('configure_agent', 'Save setup answers.', 'agents:configure', { ...agent, answers: z.record(z.unknown()) });
tool('activate_agent', 'Activate after setup.', run, agent);
tool('pause_agent', 'Pause an agent.', run, agent);
tool('get_agent_usage', 'Usage and limits by agent.', read);
tool('get_agent_context', 'Get public guidance and relevant customer knowledge for a request.', [read, knowledge], {
  ...agent,
  task: text(2000),
});
tool(
  'run_agent',
  'Queue a request. Reuse the conversation_id to continue. Poll get_task_results with the returned id.',
  run,
  task,
);
tool('send_agent_message', 'Queue a new message in an existing thread.', [run, knowledge], { ...task, ...thread });
tool('create_conversation', 'Start a conversation for one agent.', [run, knowledge], { ...agent, title: text(100) });
tool('list_conversations', 'List recent conversations, 25 at a time.', knowledge, { ...agent, ...page });
tool('get_conversation_history', 'Read the latest 20 turns. Increase offset to read older turns.', knowledge, {
  ...thread,
  ...page,
});
tool('get_conversation_summary', 'Read a brief record of recent requests and replies.', knowledge, thread);
tool('get_agent_memory', 'Read saved preferences and decisions.', knowledge, { ...agent, ...page });
tool('update_agent_memory', 'Save a preference or decision.', write, { ...agent, key, value: text(2000) });
tool('delete_agent_memory', 'Delete a specific memory.', write, { ...agent, key });
tool('search_agent_memory', 'Search memory by text.', knowledge, { ...agent, query: text(200), ...page });
tool('get_task_status', 'Check the state of a queued request.', read, { task_id: id });
tool('get_task_results', 'Retrieve a completed result.', read, { task_id: id });
tool('retrieve_agent_results', 'Retrieve one result by execution ID.', read, { execution_id: id });
tool('cancel_agent_task', 'Cancel a pending task.', run, { task_id: id });
tool('list_agent_tasks', 'List recent tasks for an agent, 25 per page.', read, { ...agent, ...page });
tool(
  'upload_business_document',
  'Index a base64 encoded PDF, DOCX, XLSX, Markdown, CSV, JSON or TXT document.',
  write,
  { name: text(240), data: z.string().min(1).max(6990508) },
);
tool('list_business_documents', 'Show processing status, 25 per page.', knowledge, page);
tool('delete_business_document', 'Permanently delete one document and its search index.', write, { document_id: id });
tool('search_business_knowledge', 'Return five matching excerpts from your business documents.', knowledge, {
  query: text(300),
  ...page,
});

tool('get_subscription_status', 'Return current external service limits and usage.', 'subscriptions:read');
tool('get_agent_instructions', 'Get approved public operating guidance, never private instructions.', read, agent);
tool('get_business_context', 'Return authorized business data for this agent.', [read, knowledge], agent);
tool('list_connected_plugins', 'List assigned accounts for this agent.', 'plugins:read', agent);
tool(
  'execute_plugin_action',
  'Read data from assigned accounts in order. Use only the operations returned by list_connected_plugins.',
  [run, 'plugins:read'],
  {
    ...agent,
    steps: z
      .array(z.object({ connection_id: id, operation: text(50), input: z.string().max(250).optional() }))
      .min(1)
      .max(6),
  },
);

export const toolSet = [...entries.values()].map((t) => t.definition);
export async function logEvent(operation, outcome, identity = {}) {
  try {
    await query('INSERT INTO ai_events(user_id,connection_id,operation,outcome) VALUES($1,$2,$3,$4)', [
      identity.user_id,
      identity.id,
      operation,
      outcome,
    ]);
  } catch {
    console.error('[ghost-ai] event recording failed');
  }
}

import { switches,toolAllowed,requireOn } from './platform-features.js';
export async function runTool(name, input, userId, source = 'website', grants = scopes, connectionId = null) {
  const features=await switches();
  if(source!=='website')requireOn(features,'mcp_integration');
  if(!toolAllowed(features,name)) throw forbidden('This tool has been switched off.');
  const entry = entries.get(name);
  if (!entry) throw badRequest('Unknown tool.');
  if (!entry.required.every((s) => grants.includes(s))) throw forbidden('Reconnect to grant the required permissions.');
  if (name !== 'upload_business_document' && JSON.stringify(input).length > 110000)
    throw badRequest('Tool input too large.');
  const args = parse(entry.schema, input);
  const { agent_id: agentId, conversation_id: cid, offset, query: search } = args;
  const list = async (sql, values) => (await query(sql, values)).rows;
  const one = async (sql, values) => {
    const [item] = await list(sql, values);
    if (!item) throw notFound('Record not found.');
    return item;
  };
  const remote = source !== 'website';
  const pass = remote ? await passFor(userId, 'mcp') : null;
  if (remote && !pass) throw forbidden('MCP access has expired.');
  const allowed = remote ? await mcpAgents(userId, pass) : null;
  const permits = (id) => !remote || allowed.some((a) => a.agent_id === id);
  if (remote) {
    let target = agentId;
    if (cid)
      target = (await one('SELECT agent_id FROM ai_conversations WHERE user_id=$1 AND id=$2 AND NOT workspace_chat', [userId, cid])).agent_id;
    if (args.execution_id || args.task_id)
      target = (
        await one("SELECT agent_id FROM ai_agent_executions WHERE user_id=$1 AND id=$2 AND jsonb_typeof(request_data->'chat') IS DISTINCT FROM 'object'", [
          userId,
          args.execution_id || args.task_id,
        ])
      ).agent_id;
    if ((target && !permits(target)) || (agentId && !permits(agentId)))
      throw forbidden('Agent outside your MCP permissions.');
    if (name.includes('business_') && !allowed.some((a) => a.share_brain))
      throw forbidden('Business Brain access disabled.');
  }
  const access = agentId ? await entitlement(userId, agentId) : null;
  if (name.includes('business_') && (remote || name === 'get_business_context')) await entitlement(userId);
  if (source !== 'website' && cid && !grants.includes(knowledge)) throw forbidden('Conversation access is required.');
  switch (name) {
    case 'get_subscription_status': {
      const p = pass || (await passFor(userId, 'workspace'));
      return p
        ? {
            name: p.plan.name,
            expires: p.ends,
            requests: p.requests,
            executions: p.executions,
            request_limit: p.plan.request_limit,
            execution_limit: p.plan.execution_limit,
          }
        : { active: false };
    }
    case 'get_agent_instructions':
      return one(
        'SELECT name,description,capabilities,instructions_public,public_skills,public_workflows FROM ai_agents WHERE id=$1',
        [agentId],
      );
    case 'get_business_context': {
      const sub = await one(
        'SELECT share_brain,interview FROM ai_agent_subscriptions WHERE user_id=$1 AND agent_id=$2',
        [userId, agentId],
      );
      if (!sub.share_brain) throw forbidden('Business Brain access disabled.');
      return { profile: (await brain(userId)).profile, interview: sub.interview };
    }
    case 'list_connected_plugins':
    case 'execute_plugin_action': {
      const { pluginTool } = await import('./studio-plugins.js');
      return pluginTool(userId, agentId, args.steps, remote ? 'mcp' : 'workspace');
    }
    case 'authenticate_customer':
      return { authenticated: true, user_id: userId, integration: integrationState(await assignments(userId)) };
    case 'get_customer_profile':
      return { ...(await one('SELECT id,full_name FROM users WHERE id=$1', [userId])), permissions: grants };
    case 'list_available_agents':
      return list(
        `SELECT a.id,a.name,a.slug,a.description,a.capabilities,a.icon,a.cover_url,a.price_minor,
      a.yearly_price_minor,a.currency,a.billing_period,s.execution_status FROM ai_agents a JOIN ai_agent_subscriptions s ON a.id=s.agent_id
      WHERE s.user_id=$1 AND ($4::uuid[] IS NULL OR a.id=ANY($4)) AND ${activeSubscription} AND (a.name ILIKE $2 OR a.description ILIKE $2)
      ORDER BY a.name,a.id LIMIT 25 OFFSET $3`,
        [userId, '%' + (search || '') + '%', offset, allowed?.map((a) => a.agent_id)],
      );
    case 'get_agent_details':
      return { ...(await agentDetailsForMember(agentId, userId)), ...access };
    case 'get_customer_subscriptions':
      return (await customerSubscriptions(userId)).filter((s) => s.access_basis && permits(s.agent_id));
    case 'get_agent_usage':
      return (await customerUsage(userId)).filter((a) => permits(a.agent_id));
    case 'configure_agent':
      return configureAgentForMember({ userId, agentId, answers: args.answers });
    case 'activate_agent':
    case 'pause_agent':
      return activateAgentForMember(userId, agentId, name === 'activate_agent');
    case 'get_agent_context':
      if (
        !(
          await one('SELECT share_brain FROM ai_agent_subscriptions WHERE user_id=$1 AND agent_id=$2', [
            userId,
            agentId,
          ])
        ).share_brain
      )
        throw forbidden('Business Brain access disabled.');
      return {
        ...access,
        knowledge: await searchKnowledge(userId, args.task, 0, 2),
        preferences: await memory(userId, agentId, '', 0, 3),
        operation: 'run_agent',
      };
    case 'run_agent':
    case 'send_agent_message':
      if (JSON.stringify(args.parameters || {}).length > 8000) throw badRequest('Task parameters are too long.');
      return enqueueAgentExecution({
        userId,
        agentId,
        source,
        connectionId,
        ...args,
        useBrain: grants.includes(knowledge),
      });
    case 'create_conversation':
      return one('INSERT INTO ai_conversations(user_id,agent_id,title) VALUES($1,$2,$3) RETURNING id,agent_id,title', [
        userId,
        agentId,
        args.title,
      ]);
    case 'list_conversations':
      return list(
        'SELECT id,title,updated_at FROM ai_conversations WHERE user_id=$1 AND agent_id=$2 AND NOT workspace_chat AND archived_at IS NULL ORDER BY updated_at DESC,id LIMIT 25 OFFSET $3',
        [userId, agentId, offset],
      );
    case 'get_conversation_history':
    case 'get_conversation_summary': {
      const record = await conversation(userId, cid);
      await entitlement(userId, record.agent_id);
      return name.endsWith('summary') ? record : { conversation_id: cid, turns: await turns(userId, cid, offset) };
    }
    case 'get_agent_memory':
    case 'search_agent_memory':
      return memory(userId, agentId, search, offset);
    case 'delete_agent_memory':
      return one('DELETE FROM ai_memories WHERE user_id=$1 AND agent_id=$2 AND key=$3 RETURNING key', [
        userId,
        agentId,
        args.key,
      ]);
    case 'update_agent_memory':
      if (!(await brain(userId)).memory_enabled) throw forbidden('Memory is disabled.');
      return one(
        `INSERT INTO ai_memories(user_id,agent_id,key,value) VALUES($1,$2,$3,$4)
        ON CONFLICT(user_id,agent_id,key) DO UPDATE SET value=excluded.value,updated_at=now() RETURNING key,updated_at`,
        [userId, agentId, args.key, args.value],
      );
    case 'list_agent_tasks':
      return list(
        `SELECT id,status,conversation_id,source,error_message,created_at,finished_at FROM ai_agent_executions
      WHERE user_id=$1 AND agent_id=$2 AND (NOT $4::boolean OR jsonb_typeof(request_data->'chat') IS DISTINCT FROM 'object')
      ORDER BY created_at DESC,id LIMIT 25 OFFSET $3`,
        [userId, agentId, offset, remote],
      );
    case 'cancel_agent_task':
      return cancelAgentExecution(userId, args.task_id);
    case 'get_agent_status':
    case 'retrieve_agent_results':
    case 'get_task_status':
    case 'get_task_results': {
      if (name === 'get_agent_status' && agentId) {
        const running = await list(
          "SELECT id FROM ai_agent_executions WHERE user_id=$1 AND agent_id=$2 AND status IN ('queued','running') LIMIT 1",
          [userId, agentId],
        );
        return { ...access, busy: !!running.length };
      }
      if (!args.execution_id && !args.task_id) throw badRequest('Supply agent_id or execution_id.');
      const result = await getAgentExecution(userId, args.task_id || args.execution_id);
      if (!result) throw notFound('Task not found.');
      await entitlement(userId, result.agent_id);
      if (name === 'get_task_status')
        return { id: result.id, status: result.status, error_message: result.error_message };
      if (!grants.includes(knowledge)) {
        const [row] = await list(
          "SELECT request_data->>'useBrain' AS enabled FROM ai_agent_executions WHERE id=$1 AND user_id=$2",
          [result.id, userId],
        );
        if (row?.enabled === 'true') throw forbidden('This result requires Business Brain read access.');
      }
      if (name === 'retrieve_agent_results')
        return { id: result.id, status: result.status, result: result.result_data };
      return result;
    }
    case 'upload_business_document':
      return queueDocument(userId, args);
    case 'list_business_documents':
      return list(
        `SELECT id,name,status,octet_length(body) AS bytes,created_at,indexed_at
      FROM ai_documents WHERE user_id=$1 ORDER BY created_at DESC,id LIMIT 25 OFFSET $2`,
        [userId, offset],
      );
    case 'delete_business_document':
      return one('DELETE FROM ai_documents WHERE id=$1 AND user_id=$2 RETURNING id', [args.document_id, userId]);
    case 'search_business_knowledge':
      return searchKnowledge(userId, search, offset);
    default:
      throw badRequest('Unknown tool.');
  }
}
