import { Router } from 'express';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { config } from '../config.js';
import { query, withTransaction } from '../db/pool.js';
import { requireAuth } from '../middleware/auth.js';
import { ah, badRequest, forbidden, HttpError, notFound } from '../utils/http.js';
import { agentDetailsForMember, enqueueAgentExecution, getAgentExecution, customerUsage, configureAgentForMember, activateAgentForMember } from '../services/agent-engine.js';
import { customerSubscriptions } from '../services/agent-billing.js';

const router = Router();
const sha = (value) => crypto.createHash('sha256').update(value).digest('hex');
const base64url = (value) => Buffer.from(value).toString('base64url');
const issuer = () => config.mcp.issuerUrl.replace(/\/$/, '');
const resources = {
  openai: `${issuer()}/mcp`,
  legacyOpenai: `${issuer()}/api/mcp/openai`,
  claude: `${issuer()}/api/mcp/claude`,
};
const supportedScopes = ['agents:read', 'agents:run', 'agents:configure', 'subscriptions:read'];

function providerForResource(resource) {
  if (resource === resources.openai || resource === resources.legacyOpenai) return 'openai';
  if (resource === resources.claude) return 'claude';
  return null;
}

function metadataPathForResource(resource) {
  const path = new URL(resource).pathname.replace(/^\/+|\/+$/g, '');
  return `${issuer()}/.well-known/oauth-protected-resource/${path}`;
}

function openAiCimdUrl(clientId) {
  try {
    const url = new URL(clientId);
    return url.protocol === 'https:' && url.hostname === 'chatgpt.com' && !url.port && !url.search && !url.hash && /^\/oauth\/(?:[^/]+\/)?client\.json$/.test(url.pathname);
  } catch { return false; }
}

async function oauthClient(clientId) {
  const found = await query('SELECT client_id, client_name, redirect_uris FROM oauth_clients WHERE client_id = $1', [clientId]);
  if (found.rows.length) return found.rows[0];
  if (!openAiCimdUrl(clientId)) return null;

  // CIMD is a URL supplied by the OAuth client. Restrict fetching to ChatGPT's exact
  // HTTPS origin/path to avoid turning client discovery into an SSRF proxy.
  const response = await fetch(clientId, { redirect: 'error', signal: AbortSignal.timeout(5000), headers: { accept: 'application/json' } });
  if (!response.ok) return null;
  const document = await response.json();
  if (document.client_id !== clientId || !Array.isArray(document.redirect_uris) || !document.redirect_uris.length) return null;
  const authMethods = document.token_endpoint_auth_methods_supported || [document.token_endpoint_auth_method || 'none'];
  if (!Array.isArray(authMethods) || !authMethods.includes('none')) return null;
  const redirectUris = [...new Set(document.redirect_uris.map(validateRedirect))];
  const name = String(document.client_name || 'ChatGPT').slice(0, 160);
  await query(`INSERT INTO oauth_clients (client_id, client_name, client_uri, redirect_uris, grant_types, response_types, token_endpoint_auth_method)
    VALUES ($1,$2,$3,$4::jsonb,ARRAY['authorization_code','refresh_token'],ARRAY['code'],'none')
    ON CONFLICT (client_id) DO UPDATE SET client_name=EXCLUDED.client_name, client_uri=EXCLUDED.client_uri, redirect_uris=EXCLUDED.redirect_uris`,
  [clientId, name, document.client_uri || null, JSON.stringify(redirectUris)]);
  return { client_id: clientId, client_name: name, redirect_uris: redirectUris };
}

function isLoopback(url) { return ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname); }
function validateRedirect(value) {
  let url;
  try { url = new URL(value); } catch { throw badRequest('redirect_uri must be an absolute URL.'); }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLoopback(url))) throw badRequest('OAuth redirect URIs must use HTTPS (HTTP is allowed for localhost apps).');
  if (url.username || url.password || url.hash) throw badRequest('OAuth redirect_uri cannot include credentials or a fragment.');
  return url.toString();
}
function oauthError(res, status, error, description) { return res.status(status).json({ error, error_description: description }); }
function appendRedirect(redirectUri, params) {
  const url = new URL(redirectUri);
  for (const [key, value] of Object.entries(params)) if (value != null) url.searchParams.set(key, value);
  return url.toString();
}

router.post('/register', ah(async (req, res) => {
  const body = z.object({ client_name: z.string().trim().min(1).max(160), client_uri: z.string().url().optional(), redirect_uris: z.array(z.string().min(1)).min(1).max(10), grant_types: z.array(z.string()).optional(), response_types: z.array(z.string()).optional(), token_endpoint_auth_method: z.string().optional() }).parse(req.body);
  if (body.grant_types?.some((v) => !['authorization_code', 'refresh_token'].includes(v)) || body.response_types?.some((v) => v !== 'code') || (body.token_endpoint_auth_method && body.token_endpoint_auth_method !== 'none')) return oauthError(res, 400, 'invalid_client_metadata', 'This server supports public authorization-code clients with PKCE.');
  const redirects = [...new Set(body.redirect_uris.map(validateRedirect))];
  const clientId = `gosa_${crypto.randomBytes(24).toString('base64url')}`;
  await query(`INSERT INTO oauth_clients (client_id, client_name, client_uri, redirect_uris, grant_types, response_types, token_endpoint_auth_method) VALUES ($1,$2,$3,$4::jsonb,$5,$6,'none')`, [clientId, body.client_name, body.client_uri || null, JSON.stringify(redirects), body.grant_types || ['authorization_code', 'refresh_token'], body.response_types || ['code']]);
  res.status(201).json({ client_id: clientId, client_name: body.client_name, client_uri: body.client_uri, redirect_uris: redirects, grant_types: body.grant_types || ['authorization_code', 'refresh_token'], response_types: body.response_types || ['code'], token_endpoint_auth_method: 'none' });
}));

// The browser consent UI is hosted by Ghost Offers Studio. Client software never receives or handles passwords.
router.get('/authorize', ah(async (req, res) => {
  const clientId = String(req.query.client_id || '');
  const redirectUri = String(req.query.redirect_uri || '');
  const resource = String(req.query.resource || '');
  const challenge = String(req.query.code_challenge || '');
  const method = String(req.query.code_challenge_method || '');
  const state = String(req.query.state || '');
  let client;
  try { client = await oauthClient(clientId); } catch { return oauthError(res, 400, 'invalid_client', 'OAuth client metadata could not be loaded.'); }
  if (!client || !client.redirect_uris.includes(redirectUri)) return oauthError(res, 400, 'invalid_request', 'Unknown client or redirect URI.');
  if (!providerForResource(resource) || !/^[A-Za-z0-9_-]{43,128}$/.test(challenge) || method !== 'S256' || state.length > 500) return res.redirect(appendRedirect(redirectUri, { error: 'invalid_request', state, iss: issuer() }));
  const target = new URL(`${config.frontendUrl}/oauth/authorize`);
  for (const [key, value] of Object.entries({ client_id: clientId, client_name: client.client_name, redirect_uri: redirectUri, resource, code_challenge: challenge, code_challenge_method: method, state })) target.searchParams.set(key, value);
  res.redirect(target.toString());
}));

router.post('/authorize', requireAuth, ah(async (req, res) => {
  const body = z.object({ client_id: z.string(), redirect_uri: z.string(), resource: z.string(), code_challenge: z.string().regex(/^[A-Za-z0-9_-]{43,128}$/), code_challenge_method: z.literal('S256'), state: z.string().max(500).default(''), scopes: z.array(z.enum(supportedScopes)).optional(), approved: z.boolean() }).parse(req.body);
  const { rows } = await query('SELECT * FROM oauth_clients WHERE client_id = $1', [body.client_id]);
  if (!rows.length || !rows[0].redirect_uris.includes(body.redirect_uri) || !providerForResource(body.resource)) throw badRequest('The connection request is invalid. Please restart setup in your AI app.');
  if (!body.approved) return res.json({ redirect: appendRedirect(body.redirect_uri, { error: 'access_denied', state: body.state, iss: issuer() }) });
  const provider = providerForResource(body.resource) === 'openai' ? 'chatgpt' : 'claude';
  const scopes = [...new Set(body.scopes || supportedScopes)];
  const result = await withTransaction(async (client) => {
    const { rows: connection } = await client.query(`INSERT INTO mcp_connections (user_id, provider, oauth_client_id, scopes) VALUES ($1,$2,$3,$4) RETURNING id`, [req.user.id, provider, body.client_id, scopes]);
    const code = crypto.randomBytes(32).toString('base64url');
    await client.query(`INSERT INTO oauth_authorization_codes (code_hash, client_id, user_id, connection_id, resource, redirect_uri, scope, code_challenge, expires_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,now()+interval '5 minutes')`, [sha(code), body.client_id, req.user.id, connection[0].id, body.resource, body.redirect_uri, scopes.join(' '), body.code_challenge]);
    return code;
  });
  res.json({ redirect: appendRedirect(body.redirect_uri, { code: result, state: body.state, iss: issuer() }) });
}));

router.post('/token', ah(async (req, res) => {
  res.set('Cache-Control', 'no-store').set('Pragma', 'no-cache');
  const body = z.object({ grant_type: z.enum(['authorization_code', 'refresh_token']), code: z.string().optional(), redirect_uri: z.string().optional(), client_id: z.string(), code_verifier: z.string().optional(), refresh_token: z.string().optional(), resource: z.string().url() }).parse(req.body);
  const mint = async (userId, connectionId, clientId, resource, scope) => {
    const accessToken = jwt.sign({ sub: userId, cid: connectionId, client_id: clientId, scope }, config.mcp.tokenSecret, { algorithm: 'HS256', audience: resource, issuer: issuer(), expiresIn: config.mcp.accessTokenSeconds });
    return { access_token: accessToken, token_type: 'Bearer', expires_in: config.mcp.accessTokenSeconds, refresh_token: null, scope };
  };
  if (body.grant_type === 'authorization_code') {
    if (!body.code || !body.redirect_uri || !body.code_verifier || !/^[A-Za-z0-9._~-]{43,128}$/.test(body.code_verifier)) return oauthError(res, 400, 'invalid_grant', 'Invalid code or PKCE verifier.');
    const digest = base64url(crypto.createHash('sha256').update(body.code_verifier).digest());
    const output = await withTransaction(async (client) => {
      const { rows } = await client.query('SELECT * FROM oauth_authorization_codes WHERE code_hash = $1 FOR UPDATE', [sha(body.code)]);
      const code = rows[0];
      if (!code || code.used_at || code.expires_at <= new Date() || code.client_id !== body.client_id || code.redirect_uri !== body.redirect_uri || code.code_challenge !== digest || body.resource !== code.resource) return null;
      await client.query('UPDATE oauth_authorization_codes SET used_at = now() WHERE code_hash = $1', [sha(body.code)]);
      const refresh = crypto.randomBytes(48).toString('base64url');
      await client.query(`INSERT INTO oauth_refresh_tokens (token_hash, client_id, user_id, connection_id, resource, scope, expires_at) VALUES ($1,$2,$3,$4,$5,$6,now()+($7::int * interval '1 day'))`, [sha(refresh), code.client_id, code.user_id, code.connection_id, code.resource, code.scope, config.mcp.refreshTokenDays]);
      return { code, refresh };
    });
    if (!output) return oauthError(res, 400, 'invalid_grant', 'Authorization code is expired or invalid.');
    return res.json({ ...(await mint(output.code.user_id, output.code.connection_id, body.client_id, output.code.resource, output.code.scope)), refresh_token: output.refresh });
  }
  if (!body.refresh_token) return oauthError(res, 400, 'invalid_grant', 'Refresh token is required.');
  const output = await withTransaction(async (client) => {
    const { rows } = await client.query('SELECT * FROM oauth_refresh_tokens WHERE token_hash = $1 FOR UPDATE', [sha(body.refresh_token)]);
    const token = rows[0];
    if (!token || token.revoked_at || token.expires_at <= new Date() || token.client_id !== body.client_id || body.resource !== token.resource) return null;
    const next = crypto.randomBytes(48).toString('base64url');
    await client.query('UPDATE oauth_refresh_tokens SET revoked_at = now(), replaced_by_hash = $2 WHERE token_hash = $1', [sha(body.refresh_token), sha(next)]);
    await client.query(`INSERT INTO oauth_refresh_tokens (token_hash, client_id, user_id, connection_id, resource, scope, expires_at) VALUES ($1,$2,$3,$4,$5,$6,now()+($7::int * interval '1 day'))`, [sha(next), token.client_id, token.user_id, token.connection_id, token.resource, token.scope, config.mcp.refreshTokenDays]);
    return { token, next };
  });
  if (!output) return oauthError(res, 400, 'invalid_grant', 'Refresh token is expired, revoked, or invalid.');
  res.json({ ...(await mint(output.token.user_id, output.token.connection_id, body.client_id, output.token.resource, output.token.scope)), refresh_token: output.next });
}));

async function authenticateMcp(req, res, next) {
  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const provider = req.params.provider;
  const resource = req.mcpResource || resources[provider];
  if (!resource || !providerForResource(resource)) return res.status(404).json({ error: 'MCP provider not found.' });
  const challenge = `Bearer resource_metadata="${metadataPathForResource(resource)}", scope="${supportedScopes.join(' ')}"`;
  if (!token) { res.set('WWW-Authenticate', challenge); return res.status(401).json({ error: 'Unauthorized' }); }
  try {
    const claims = jwt.verify(token, config.mcp.tokenSecret, { algorithms: ['HS256'], issuer: issuer(), audience: resource });
    const { rows } = await query(`SELECT c.id, c.user_id, c.scopes, c.oauth_client_id FROM mcp_connections c JOIN users u ON u.id=c.user_id WHERE c.id=$1 AND c.user_id=$2 AND c.status='active' AND u.is_active`, [claims.cid, claims.sub]);
    if (!rows.length) throw new Error('revoked');
    req.mcp = { ...rows[0], resource, scope: String(claims.scope || '').split(' ') };
    await query('UPDATE mcp_connections SET last_seen_at=now() WHERE id=$1', [claims.cid]);
    next();
  } catch {
    res.set('WWW-Authenticate', `${challenge}, error="invalid_token", error_description="The access token is invalid or expired."`);
    res.status(401).json({ error: 'invalid_token' });
  }
}

const toolScopes = {
  list_available_agents: ['agents:read'], get_agent_details: ['agents:read'], get_customer_subscriptions: ['subscriptions:read'],
  configure_agent: ['agents:configure'], activate_agent: ['agents:run'], pause_agent: ['agents:run'], run_agent: ['agents:run'],
  get_agent_status: ['agents:read'], retrieve_agent_results: ['agents:read'], get_agent_usage: ['agents:read'],
};
const tool = (name, description, properties = {}, required = []) => ({ name, description, inputSchema: { type: 'object', properties, required, additionalProperties: false }, _meta: { securitySchemes: [{ type: 'oauth2', scopes: toolScopes[name] || [] }] } });
const toolSet = [
  tool('list_available_agents', 'Browse published Ghost Offers Studio agents.', { search: { type: 'string' } }),
  tool('get_agent_details', 'Get listing information for an agent.', { agent_id: { type: 'string' } }, ['agent_id']),
  tool('get_customer_subscriptions', 'List your agent subscriptions and setup status.'),
  tool('configure_agent', 'Save your setup questionnaire answers for an agent.', { agent_id: { type: 'string' }, answers: { type: 'object' } }, ['agent_id', 'answers']),
  tool('activate_agent', 'Activate an agent after setup is complete.', { agent_id: { type: 'string' } }, ['agent_id']),
  tool('pause_agent', 'Pause an active agent.', { agent_id: { type: 'string' } }, ['agent_id']),
  tool('run_agent', 'Submit a task to an active subscribed agent.', { agent_id: { type: 'string' }, task: { type: 'string' } }, ['agent_id', 'task']),
  tool('get_agent_status', 'Check an execution status and retrieve its completed result.', { execution_id: { type: 'string' } }, ['execution_id']),
  tool('retrieve_agent_results', 'Retrieve the result for one of your completed agent executions.', { execution_id: { type: 'string' } }, ['execution_id']),
  tool('get_agent_usage', 'Review agent usage and execution totals.'),
];
async function runTool(name, args, userId, provider) {
  const agentId = args.agent_id;
  switch (name) {
    case 'list_available_agents': { const { rows } = await query(`SELECT id,slug,name,description,icon,cover_url,capabilities,price_minor,yearly_price_minor,currency,billing_period FROM ai_agents WHERE status='published' AND ($1='' OR name ILIKE $2 OR description ILIKE $2) ORDER BY name LIMIT 100`, [String(args.search || ''), `%${String(args.search || '').slice(0,100)}%`]); return rows; }
    case 'get_agent_details': { const item = await agentDetailsForMember(agentId, userId); if (!item) throw notFound('Agent not found.'); return item; }
    case 'get_customer_subscriptions': return customerSubscriptions(userId);
    case 'configure_agent': return configureAgentForMember({ userId, agentId, answers: args.answers });
    case 'activate_agent': return activateAgentForMember(userId, agentId, true);
    case 'pause_agent': return activateAgentForMember(userId, agentId, false);
    case 'run_agent': return enqueueAgentExecution({ userId, agentId, source: provider === 'claude' ? 'claude' : 'chatgpt', task: args.task });
    case 'get_agent_status': { const result = await getAgentExecution(userId, args.execution_id); if (!result) throw notFound('Execution not found.'); return result; }
    case 'retrieve_agent_results': { const result = await getAgentExecution(userId, args.execution_id); if (!result) throw notFound('Execution not found.'); return { id: result.id, status: result.status, result: result.status === 'succeeded' ? result.result_data : null }; }
    case 'get_agent_usage': return customerUsage(userId);
    default: throw badRequest('Unknown tool.');
  }
}

async function handleMcp(req, res) {
  const provider = providerForResource(req.mcp.resource);
  const acceptedTypes = String(req.headers.accept || '').split(',').map((part) => part.split(';')[0].trim().toLowerCase());
  if (!acceptedTypes.includes('application/json') || !acceptedTypes.includes('text/event-stream')) return res.status(406).json({ error: 'MCP Streamable HTTP clients must accept application/json and text/event-stream.' });
  const version = req.headers['mcp-protocol-version'] || '2025-03-26';
  const { jsonrpc, id, method, params = {} } = z.object({ jsonrpc: z.literal('2.0'), id: z.union([z.string(), z.number(), z.null()]).optional(), method: z.string(), params: z.record(z.string(), z.unknown()).optional() }).parse(req.body);
  res.set('MCP-Protocol-Version', version);
  if (method === 'notifications/initialized' || method === 'notifications/cancelled') return res.status(202).end();
  let result;
  try {
    if (method === 'initialize') result = { protocolVersion: version, capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'ghost-offers-studio', version: '1.0.0' }, instructions: 'Ghost Offers Studio private AI agent marketplace. ChatGPT connections require an eligible OpenAI workspace plan; Claude remote MCP availability depends on the user’s Claude plan.' };
    else if (method === 'ping') result = {};
    else if (method === 'tools/list') result = { tools: toolSet };
    else if (method === 'tools/call') {
      const args = params.arguments || {};
      if (!toolSet.some((entry) => entry.name === params.name)) throw badRequest('Unknown MCP tool.');
      const requiredScope = ['list_available_agents', 'get_agent_details', 'get_agent_status', 'retrieve_agent_results', 'get_agent_usage'].includes(params.name) ? 'agents:read'
        : params.name === 'get_customer_subscriptions' ? 'subscriptions:read'
          : params.name === 'configure_agent' ? 'agents:configure' : 'agents:run';
      if (!req.mcp.scope.includes(requiredScope)) throw forbidden(`This connection was not granted ${requiredScope}. Reconnect it to grant access.`);
      try { result = { content: [{ type: 'text', text: JSON.stringify(await runTool(params.name, args, req.mcp.user_id, provider)) }], isError: false }; }
      catch (error) { result = { content: [{ type: 'text', text: error instanceof HttpError ? error.message : 'Agent tool failed. Please retry or contact Ghost Offers Studio support.' }], isError: true }; }
    } else return res.status(400).json({ jsonrpc: '2.0', id: id ?? null, error: { code: -32601, message: 'Method not found.' } });
  } catch (error) {
    return res.status(400).json({ jsonrpc: '2.0', id: id ?? null, error: { code: -32602, message: error.message || 'Invalid request.' } });
  }
  res.json({ jsonrpc: '2.0', id: id ?? null, result });
}

router.post('/', (req, _res, next) => { req.params.provider = 'openai'; req.mcpResource = resources.openai; next(); }, authenticateMcp, ah(handleMcp));
router.post('/:provider', (req, _res, next) => {
  req.mcpResource = req.params.provider === 'openai' ? resources.legacyOpenai : resources[req.params.provider];
  next();
}, authenticateMcp, ah(handleMcp));

router.get('/connections', requireAuth, ah(async (req, res) => {
  const { rows } = await query(`SELECT id, provider, status, created_at, last_seen_at FROM mcp_connections WHERE user_id=$1 ORDER BY created_at DESC`, [req.user.id]);
  res.json({ items: rows });
}));
router.delete('/connections/:id', requireAuth, ah(async (req, res) => {
  const { rows } = await query(`UPDATE mcp_connections SET status='revoked', revoked_at=now() WHERE id=$1 AND user_id=$2 RETURNING id`, [req.params.id, req.user.id]);
  if (!rows.length) throw notFound('Connection not found.');
  await query('UPDATE oauth_refresh_tokens SET revoked_at=now() WHERE connection_id=$1 AND revoked_at IS NULL', [req.params.id]);
  res.json({ ok: true });
}));

export default router;
