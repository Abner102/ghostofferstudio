import { passFor, storefront, meterMcp,currentPass } from '../services/studio-billing.js';
import {assignments,integrationState} from '../services/agent-access.js';
import {audit} from '../services/audit.js';
import {isFeatureEnabled} from '../services/settings.js';
import { Router } from 'express';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { config } from '../config.js';
import { query, withTransaction } from '../db/pool.js';
import { requireAuth } from '../middleware/auth.js';
import { ah, badRequest, forbidden, HttpError, notFound } from '../utils/http.js';
import { toolSet, runTool, logEvent, scopes as supportedScopes } from '../services/brain-tools.js';

const router = Router();
const sha = (value) => crypto.createHash('sha256').update(value).digest('hex');
const base64url = (value) => Buffer.from(value).toString('base64url');
const issuer = () => config.mcp.issuerUrl.replace(/\/$/, '');
const resources = {
  openai: `${issuer()}/mcp`,
  legacyOpenai: `${issuer()}/api/mcp/openai`,
  mcp: `${issuer()}/api/mcp/client`,
  claude: `${issuer()}/api/mcp/claude`,
};
const defaultScopes = supportedScopes.slice(0,4);

function providerForResource(resource) {
  if (resource === resources.openai || resource === resources.legacyOpenai) return 'openai';
  if (resource === resources.mcp) return 'mcp';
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
  const requested=String(req.query.scope || supportedScopes.join(' ')).trim().split(/\s+/);
  if(requested.some(s=>!supportedScopes.includes(s))) return res.redirect(appendRedirect(redirectUri,{error:'invalid_scope',state}));
  const target = new URL(`${config.frontendUrl}/oauth/authorize`);
  for (const [key, value] of Object.entries({ client_id: clientId, scope:requested.join(' '), client_name: client.client_name, redirect_uri: redirectUri, resource, code_challenge: challenge, code_challenge_method: method, state })) target.searchParams.set(key, value);
  res.redirect(target.toString());
}));

router.get('/access',requireAuth,ah(async(req,res)=>{
  const {rows:[client]}=await query('SELECT client_name,redirect_uris FROM oauth_clients WHERE client_id=$1',[String(req.query.client_id||'')]);
  if(!client?.redirect_uris.includes(req.query.redirect_uri) || !providerForResource(req.query.resource))throw badRequest('Restart the connection from your AI app.');
  const agents=await assignments(req.user.id);
  const {rows:catalog}=await query(`SELECT a.id,a.name,a.price_minor,a.billing_period,a.currency,a.included_tier,a.plan_only,
    p.price_kobo AS plan_price,p.currency AS plan_currency FROM ai_agents a LEFT JOIN membership_plans p ON a.included_tier=p.tier
    WHERE a.status='published' AND a.sales_mode='individual' ORDER BY a.name`);
  const plans={vip:await isFeatureEnabled('vip_purchase'),vvip:await isFeatureEnabled('vvip_purchase')};
  res.set('Cache-Control','no-store').json({studio:await storefront(req.user.id),client_name:client.client_name,agents,integration:integrationState(agents),plans,catalog:catalog.filter(a=>!agents.some(x=>x.agent_id===a.id))});
}));

router.post('/authorize', requireAuth, ah(async (req, res) => {
  const body = z.object({ client_id: z.string(), redirect_uri: z.string(), resource: z.string(), code_challenge: z.string().regex(/^[A-Za-z0-9_-]{43,128}$/), code_challenge_method: z.literal('S256'), state: z.string().max(500).default(''), scopes: z.array(z.enum(supportedScopes)).optional(), approved: z.boolean() }).parse(req.body);
  const { rows } = await query('SELECT * FROM oauth_clients WHERE client_id = $1', [body.client_id]);
  if (body.approved && body.scopes?.length===0) throw badRequest('Select a permission.');
  if (!rows.length || !rows[0].redirect_uris.includes(body.redirect_uri) || !providerForResource(body.resource)) throw badRequest('The connection request is invalid. Please restart setup in your AI app.');
  if (!body.approved) return res.json({ redirect: appendRedirect(body.redirect_uri, { error: 'access_denied', state: body.state, iss: issuer() }) });
  const provider = providerForResource(body.resource) === 'openai' ? 'chatgpt' : providerForResource(body.resource);
  const scopes = [...new Set(body.scopes || defaultScopes)];
  if(!await passFor(req.user.id,'mcp'))throw forbidden('Activate your Ghost Offers MCP subscription before connecting.');
  const active=await assignments(req.user.id);
  const result = await withTransaction(async (client) => {
    const { rows: connection } = await client.query(`INSERT INTO mcp_connections (user_id, provider, oauth_client_id, scopes,account_version) VALUES ($1,$2,$3,$4,$5) RETURNING id`, [req.user.id, provider, body.client_id, scopes,req.user.token_version]);
    const code = crypto.randomBytes(32).toString('base64url');
    await client.query(`INSERT INTO oauth_authorization_codes (code_hash, client_id, user_id, connection_id, resource, redirect_uri, scope, code_challenge, expires_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,now()+interval '5 minutes')`, [sha(code), body.client_id, req.user.id, connection[0].id, body.resource, body.redirect_uri, scopes.join(' '), body.code_challenge]);
    return code;
  });
  await audit(req,'oauth.connected','mcp_connection',null,{provider,scopes,agent_count:active.length});
  res.json({ redirect: appendRedirect(body.redirect_uri, { code: result, state: body.state, iss: issuer() }) });
}));

router.post('/token', ah(async (req, res) => {
  res.set('Cache-Control', 'no-store').set('Pragma', 'no-cache');
  const body = z.object({ grant_type: z.enum(['authorization_code', 'refresh_token']), code: z.string().optional(), redirect_uri: z.string().optional(), client_id: z.string(), code_verifier: z.string().optional(), refresh_token: z.string().optional(), resource: z.string().url() }).parse(req.body);
  const mint = async (userId, connectionId, clientId, resource, scope) => {
    const accessToken = jwt.sign({ sub: userId, cid: connectionId, client_id: clientId, scope }, config.mcp.tokenSecret, { algorithm: 'HS256', audience: resource, issuer: issuer(), expiresIn: config.mcp.accessTokenSeconds });
    return { access_token: accessToken, token_type: 'Bearer', expires_in: config.mcp.accessTokenSeconds, refresh_token: null, scope };
  };
  const validGrant=async(client,grant)=>(await client.query(`SELECT 1 FROM mcp_connections c JOIN users u ON u.id=c.user_id
    WHERE c.id=$1 AND c.user_id=$2 AND c.oauth_client_id=$3 AND c.status='active' AND u.is_active
    AND EXISTS(SELECT 1 FROM studio_passes WHERE user_id=u.id AND (kind='mcp' OR (kind='workspace' AND plan->'options'->>'include_mcp'='true')) AND ${currentPass})
    AND (c.account_version IS NULL OR c.account_version=u.token_version) FOR SHARE OF c`,[grant.connection_id,grant.user_id,grant.client_id])).rowCount;
  if (body.grant_type === 'authorization_code') {
    if (!body.code || !body.redirect_uri || !body.code_verifier || !/^[A-Za-z0-9._~-]{43,128}$/.test(body.code_verifier)) return oauthError(res, 400, 'invalid_grant', 'Invalid code or PKCE verifier.');
    const digest = base64url(crypto.createHash('sha256').update(body.code_verifier).digest());
    const output = await withTransaction(async (client) => {
      const { rows } = await client.query('SELECT * FROM oauth_authorization_codes WHERE code_hash = $1 FOR UPDATE', [sha(body.code)]);
      const code = rows[0];
      if (!code || code.used_at || code.expires_at <= new Date() || code.client_id !== body.client_id || code.redirect_uri !== body.redirect_uri || code.code_challenge !== digest || body.resource !== code.resource || !await validGrant(client,code)) return null;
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
    if (!token || token.revoked_at || token.expires_at <= new Date() || token.client_id !== body.client_id || body.resource !== token.resource || !await validGrant(client,token)) return null;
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
  if (!token || !/^Bearer /i.test(req.headers.authorization)) { res.set('WWW-Authenticate', challenge); return res.status(401).json({ error: 'Unauthorized' }); }
  try {
    const claims = jwt.verify(token, config.mcp.tokenSecret, { algorithms: ['HS256'], issuer: issuer(), audience: resource });
    const { rows } = await query(`SELECT c.id, c.user_id, c.scopes, c.oauth_client_id FROM mcp_connections c JOIN users u ON u.id=c.user_id WHERE c.id=$1 AND c.user_id=$2 AND c.status='active' AND u.is_active AND c.oauth_client_id=$3 AND (c.account_version IS NULL OR c.account_version=u.token_version)`, [claims.cid, claims.sub,claims.client_id]);
    if (!rows.length) throw new Error('revoked');
    req.mcp = { ...rows[0], resource, scope: String(claims.scope || '').split(' ').filter(s=>rows[0].scopes.includes(s)) };
    await query('UPDATE mcp_connections SET last_seen_at=now() WHERE id=$1', [claims.cid]);
    next();
  } catch {
    await logEvent('authenticate','invalid');
    res.set('WWW-Authenticate', `${challenge}, error="invalid_token", error_description="The access token is invalid or expired."`);
    res.status(401).json({ error: 'invalid_token' });
  }
}

import { toolAllowed } from '../services/platform-features.js';
async function handleMcp(req, res) {
  const provider = providerForResource(req.mcp.resource);
  const acceptedTypes = String(req.headers.accept || '').split(',').map((part) => part.split(';')[0].trim().toLowerCase());
  if (!acceptedTypes.includes('application/json') || !acceptedTypes.includes('text/event-stream')) return res.status(406).json({ error: 'MCP Streamable HTTP clients must accept application/json and text/event-stream.' });
  const versions=['2025-11-25','2025-06-18','2025-03-26'];
  const header=req.headers['mcp-protocol-version'];
  if(header && !versions.includes(header)) return res.status(400).json({error:'Unsupported MCP version.'});
  const preferred=req.body?.params?.protocolVersion;
  const version=req.body?.method==='initialize' ? (versions.includes(preferred)?preferred:versions[0]) : header || '2025-03-26';
  const rpc = z.object({ jsonrpc: z.literal('2.0'), id: z.union([z.string(), z.number().int()]).optional(), method: z.string(), params: z.record(z.string(), z.unknown()).optional() }).safeParse(req.body);
  if (!rpc.success) return res.status(400).json({jsonrpc:'2.0',id:null,error:{code:-32600,message:'Invalid Request'}});
  const {id,method,params={}}=rpc.data;
  try { await meterMcp(req.mcp.user_id); }
  catch(err){
    if(!(err instanceof HttpError))throw err;
    await logEvent('mcp.quota',String(err.status),req.mcp);
    return res.status(err.status).json({error:err.message});
  }
  if(method!=='tools/call') await logEvent(['initialize','tools/list','ping'].includes(method)?method:'other','received',req.mcp);
  if (id===undefined) return res.status(202).end();
  res.set('MCP-Protocol-Version', version);
  if (method === 'notifications/initialized' || method === 'notifications/cancelled') return res.status(202).end();
  let result;
  try {
    if (method === 'initialize') result = { protocolVersion: version, capabilities: { tools: { listChanged: false },resources:{} }, serverInfo: { name: 'ghost-offers-studio', version: '1.0.0' }, instructions: 'Use list_available_agents, get_agent_instructions and, with permission, get_agent_context. Use your own model for reasoning and drafting. Call run_agent only for Studio workflows and poll get_task_results. Send only relevant task data.' };
    else if (method === 'ping') result = {};
    else if(method==='resources/list'||method==='resources/read'){
      const invoke=(name,args)=>runTool(name,args,req.mcp.user_id,provider==='openai'?'chatgpt':provider,req.mcp.scope,req.mcp.id);
      if(method==='resources/list'){
        const agents=await invoke('list_available_agents',{});
        result={resources:agents.map(a=>({uri:'ghost://agents/'+a.id,name:a.name,mimeType:'application/json'}))};
      }else{
        const match=/^ghost:\/\/agents\/([a-f0-9-]+)$/.exec(params.uri||'');
        if(!match)throw badRequest('Unknown agent.');
        const data=await invoke('get_agent_instructions',{agent_id:match[1]});
        result={contents:[{uri:params.uri,mimeType:'application/json',text:JSON.stringify(data)}]};
      }
    }
    else if (method === 'tools/list') result = { tools: toolSet.filter(t=>toolAllowed(req.platform,t.name)&&t._meta.securitySchemes[0].scopes.every(scope=>req.mcp.scope.includes(scope))) };
    else if (method === 'tools/call') {
      const known=toolSet.some(t=>t.name===params.name);
      const operation=known ? params.name : 'unknown';
      try {
        const output=await runTool(params.name,params.arguments ?? {},req.mcp.user_id,provider==='openai'?'chatgpt':provider,req.mcp.scope,req.mcp.id);
        result={content:[{type:'text',text:JSON.stringify(output)}],structuredContent:Array.isArray(output)?{items:output}:output,isError:false};
        await logEvent(operation,'ok',req.mcp);
      } catch(error) {
        await logEvent(operation,error instanceof HttpError ? String(error.status) : 'failed',req.mcp);
        result={content:[{type:'text',text:error instanceof HttpError ? error.message : 'Agent tool failed.'}],isError:true};
      }
    } else return res.status(400).json({ jsonrpc: '2.0', id: id ?? null, error: { code: -32601, message: 'Method not found.' } });
  } catch (error) {
    return res.status(400).json({ jsonrpc: '2.0', id: id ?? null, error: { code: -32602, message: error instanceof HttpError ? error.message : 'Invalid request.' } });
  }
  res.json({ jsonrpc: '2.0', id: id ?? null, result });
}

router.post('/', (req, _res, next) => { req.params.provider = 'openai'; req.mcpResource = resources.openai; next(); }, authenticateMcp, ah(handleMcp));
router.post('/:provider', (req, _res, next) => {
  req.mcpResource = req.params.provider === 'openai' ? resources.legacyOpenai : req.params.provider==='client' ? resources.mcp : resources[req.params.provider];
  next();
}, authenticateMcp, ah(handleMcp));

router.get('/connections', requireAuth, ah(async (req, res) => {
  const { rows } = await query(`SELECT c.id,c.provider,CASE WHEN c.account_version<>$2 THEN 'revoked' ELSE c.status END AS status,c.created_at,c.last_seen_at,c.scopes,o.client_name FROM mcp_connections c JOIN oauth_clients o ON o.client_id=c.oauth_client_id WHERE c.user_id=$1 ORDER BY c.created_at DESC`, [req.user.id,req.user.token_version]);
  res.json({ items: rows });
}));
router.delete('/connections/:id', requireAuth, ah(async (req, res) => {
  const { rows } = await query(`UPDATE mcp_connections SET status='revoked', revoked_at=now() WHERE id=$1 AND user_id=$2 RETURNING id`, [req.params.id, req.user.id]);
  if (!rows.length) throw notFound('Connection not found.');
  await query('UPDATE oauth_refresh_tokens SET revoked_at=now() WHERE connection_id=$1 AND revoked_at IS NULL', [req.params.id]);
  await audit(req,'oauth.revoked','mcp_connection',req.params.id);
  res.json({ ok: true });
}));

export default router;
