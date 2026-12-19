import {requireSlot} from './workforce.js';
import crypto from 'node:crypto';
import { config } from '../config.js';
import { query, withTransaction } from '../db/pool.js';
import { encrypt, decrypt } from './ai-provider.js';
import { passFor, mcpAgents } from './studio-billing.js';
import { badRequest, forbidden, notFound, conflict, HttpError } from '../utils/http.js';
const google = {
  app: 'GOOGLE',
  auth: 'https://accounts.google.com/o/oauth2/v2/auth',
  token: 'https://oauth2.googleapis.com/token',
  pkce: true,
};
const googleScope = 'openid email https://www.googleapis.com/auth/';
export const plugins = {
  gmail: {
    ...google,
    scope: googleScope + 'gmail.readonly',
    name: 'Gmail',
    operation: 'list_messages',
    hint: 'Recent inbox message IDs and thread IDs',
  },
  drive: {
    ...google,
    scope: googleScope + 'drive.metadata.readonly',
    name: 'Google Drive',
    operation: 'list_files',
    hint: 'Recent file names and IDs',
  },
  sheets: {
    ...google,
    scope: googleScope + 'spreadsheets.readonly',
    name: 'Google Sheets',
    operation: 'read_sheet',
    hint: 'Enter a spreadsheet ID to read A1 to J20',
  },
  github: {
    app: 'GITHUB',
    auth: 'https://github.com/login/oauth/authorize',
    token: 'https://github.com/login/oauth/access_token',
    pkce: true,
    scope: 'read:user',
    name: 'GitHub',
    operation: 'list_repositories',
    hint: 'Public repository names and descriptions',
  },
  slack: {
    app: 'SLACK',
    auth: 'https://slack.com/oauth/v2/authorize',
    token: 'https://slack.com/api/oauth.v2.access',
    scope: 'channels:read',
    name: 'Slack',
    operation: 'list_channels',
    hint: 'Public workspace channels',
  },
  notion: {
    app: 'NOTION',
    auth: 'https://api.notion.com/v1/oauth/authorize',
    token: 'https://api.notion.com/v1/oauth/token',
    name: 'Notion',
    operation: 'find_pages',
    hint: 'Search accessible pages by title',
  },
};
const redirect = () => config.frontendUrl.replace(/\/$/, '') + '/dashboard/ai/plugins';
const hash = (s) => crypto.createHash('sha256').update(s).digest('base64url');
function keys(p) {
  const prefix = 'STUDIO_' + p.app;
  return { client_id: process.env[prefix + '_CLIENT_ID'], client_secret: process.env[prefix + '_CLIENT_SECRET'] };
}
function ready(p) {
  const k = keys(p);
  return Boolean(k.client_id && k.client_secret && config.ghostAi.credentialEncryptionKey);
}
export async function catalog() {
  const { rows } = await query('SELECT * FROM studio_plugins ORDER BY provider');
  return rows.map((r) => {
    const p = plugins[r.provider];
    return { ...r, name: p.name, operation: p.operation, hint: p.hint, configured: ready(p), redirect: redirect() };
  });
}
async function request(url, init = {}) {
  const res = await fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw Error('Provider unavailable');
  const data = await res.json();
  if (data.error || data.ok === false) throw Error('Provider rejected request');
  return data;
}
async function tokens(p, params) {
  const creds = keys(p);
  const headers = { Accept: 'application/json' };
  let body;
  if (p.app === 'NOTION') {
    headers.Authorization = 'Basic ' + Buffer.from(creds.client_id + ':' + creds.client_secret).toString('base64');
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(params);
  } else body = new URLSearchParams({ ...creds, ...params });
  const data = await request(p.token, { method: 'POST', headers, body });
  if (!data.access_token) throw Error('Missing access');
  return data;
}
async function identify(provider, t) {
  const headers = { Authorization: 'Bearer ' + t.access_token };
  if (provider === 'slack') return [t.team?.id, t.team?.name];
  if (provider === 'notion') return [t.workspace_id, t.workspace_name || t.workspace_id];
  if (provider === 'github') {
    const a = await request('https://api.github.com/user', { headers });
    return [a.id, a.login];
  }
  const a = await request('https://openidconnect.googleapis.com/v1/userinfo', { headers });
  return [a.sub, a.email];
}
export async function begin(user, provider, id) {
  const p = plugins[provider];
  if (
    !Object.hasOwn(plugins, provider) ||
    !ready(p) ||
    !(await query('SELECT 1 FROM studio_plugins WHERE provider=$1 AND enabled', [provider])).rowCount
  )
    throw forbidden('This integration is unavailable.');
  if (
    id &&
    !(
      await query('SELECT 1 FROM studio_connections WHERE user_id=$1 AND id=$2 AND provider=$3', [
        user.id,
        id,
        provider,
      ])
    ).rowCount
  )
    throw notFound();
  const state = crypto.randomBytes(32).toString('base64url'),
    verifier = crypto.randomBytes(40).toString('base64url');
  await query('DELETE FROM studio_oauth WHERE expires<=now()');
  await query(
    'INSERT INTO studio_oauth(digest,user_id,account_version,provider,connection_id,verifier) VALUES($1,$2,$3,$4,$5,$6)',
    [hash(state), user.id, user.token_version, provider, id, encrypt(verifier)],
  );
  const url = new URL(p.auth);
  url.search = new URLSearchParams({
    client_id: keys(p).client_id,
    redirect_uri: redirect(),
    response_type: 'code',
    state,
    ...(p.scope ? { scope: p.scope } : { owner: 'user' }),
    ...(p.pkce ? { code_challenge: hash(verifier), code_challenge_method: 'S256' } : {}),
    ...(p.app === 'GOOGLE' ? { access_type: 'offline', prompt: 'consent select_account' } : {}),
  });
  return { url: url.href };
}
const seal = (t) => encrypt(JSON.stringify({ access: t.access_token, refresh: t.refresh_token }));
const expiry = (t) => (t.expires_in ? new Date(Date.now() + Number(t.expires_in) * 1000) : null);
async function capacity(client, user, exclude) {
  const {
    rows: [r],
  } = await client.query(
    `SELECT max((plan->>'plugin_limit')::int) AS n FROM studio_passes WHERE user_id=$1
    AND starts<=now() AND ends>now() AND stopped_at IS NULL`,
    [user],
  );
  const {
    rows: [total],
  } = await client.query(
    "SELECT count(*) AS n FROM studio_connections WHERE user_id=$1 AND status='active' AND id IS DISTINCT FROM $2",
    [user, exclude],
  );
  if (!r.n || total.n >= r.n) throw forbidden('Activate or upgrade a plan to connect more plugin accounts.');
}
export async function finish(user, { state, code }) {
  const {
    rows: [flow],
  } = await query(
    `DELETE FROM studio_oauth WHERE digest=$1 AND user_id=$2 AND account_version=$3 AND expires>now() RETURNING *`,
    [hash(state), user.id, user.token_version],
  );
  if (!flow) throw badRequest('Restart this connection from your dashboard.');
  const p = plugins[flow.provider];
  let auth, identity, label;
  try {
    auth = await tokens(p, {
      code,
      grant_type: 'authorization_code',
      redirect_uri: redirect(),
      ...(p.pkce ? { code_verifier: decrypt(flow.verifier) } : {}),
    });
    [identity, label] = await identify(flow.provider, auth);
    if (!identity || !label) throw Error();
  } catch {
    throw badRequest('Authorization failed. Check provider permissions and try again.');
  }
  return withTransaction(async (client) => {
    await client
      .query('SELECT id FROM users WHERE id=$1 AND token_version=$2 AND is_active FOR UPDATE', [
        user.id,
        user.token_version,
      ])
      .then((r) => {
        if (!r.rowCount) throw forbidden();
      });
    if (!(await client.query('SELECT 1 FROM studio_plugins WHERE provider=$1 AND enabled', [flow.provider])).rowCount)
      throw forbidden();
    const {
      rows: [prior],
    } = await client.query('SELECT id FROM studio_connections WHERE user_id=$1 AND provider=$2 AND identity=$3', [
      user.id,
      flow.provider,
      String(identity),
    ]);
    if (flow.connection_id && prior?.id !== flow.connection_id) throw conflict('Reconnect the original account.');
    await capacity(client, user.id, prior?.id);
    const {
      rows: [result],
    } = await client.query(
      `INSERT INTO studio_connections(user_id,provider,identity,label,ciphertext,status,expires)
      VALUES($1,$2,$3,$4,$5,'active',$6) ON CONFLICT(user_id,provider,identity) DO UPDATE SET
      label=excluded.label,ciphertext=excluded.ciphertext,status='active',expires=excluded.expires RETURNING id,label`,
      [user.id, flow.provider, String(identity), String(label).slice(0, 160), seal(auth), expiry(auth)],
    );
    return result;
  });
}
export async function permissions(user, id, agents) {
  return withTransaction(async (client) => {
    const {
      rows: [conn],
    } = await client.query(
      "SELECT provider FROM studio_connections WHERE id=$1 AND user_id=$2 AND status='active' FOR UPDATE",
      [id, user],
    );
    if (!conn) throw notFound();
    const { rows } = await client.query(
      `SELECT s.agent_id FROM ai_agent_subscriptions s JOIN ai_agents a ON a.id=s.agent_id WHERE s.user_id=$1 AND s.agent_id=ANY($2::uuid[])
      AND $3=ANY(a.integrations) AND ai_access_basis(s.id) IS NOT NULL`,
      [user, agents, conn.provider],
    );
    if (rows.length !== agents.length) throw forbidden();
    await client.query('DELETE FROM studio_grants WHERE user_id=$1 AND connection_id=$2', [user, id]);
    for (const agent of agents)
      await client.query('INSERT INTO studio_grants(user_id,agent_id,connection_id) VALUES($1,$2,$3)', [
        user,
        agent,
        id,
      ]);
  });
}
async function access(user, id) {
  return withTransaction(async (client) => {
    const {
      rows: [c],
    } = await client.query(
      "SELECT * FROM studio_connections WHERE id=$1 AND user_id=$2 AND status='active' FOR UPDATE",
      [id, user],
    );
    if (!c) throw forbidden();
    const auth = JSON.parse(decrypt(c.ciphertext));
    if (!c.expires || c.expires.getTime() > Date.now() + 60000) return auth.access;
    if (!auth.refresh) throw Error('Reconnect required');
    const t = await tokens(plugins[c.provider], { grant_type: 'refresh_token', refresh_token: auth.refresh });
    await client.query('UPDATE studio_connections SET ciphertext=$2,expires=$3 WHERE id=$1', [
      id,
      seal({ ...t, refresh_token: t.refresh_token || auth.refresh }),
      expiry(t),
    ]);
    return t.access_token;
  });
}
async function read(provider, token, input = '') {
  const headers = { Authorization: 'Bearer ' + token };
  switch (provider) {
    case 'gmail':
      return (
        (
          await request('https://gmail.googleapis.com/gmail/v1/users/me/messages?labelIds=INBOX&maxResults=10', {
            headers,
          })
        ).messages || []
      );
    case 'drive':
      return (
        await request(
          'https://www.googleapis.com/drive/v3/files?pageSize=10&orderBy=modifiedTime%20desc&fields=files(id,name,mimeType)',
          { headers },
        )
      ).files;
    case 'sheets':
      if (!/^[\w-]{10,180}$/.test(input)) throw badRequest('Enter a spreadsheet ID.');
      return (
        (await request('https://sheets.googleapis.com/v4/spreadsheets/' + input + '/values/A1:J20', { headers }))
          .values || []
      );
    case 'github':
      return (await request('https://api.github.com/user/repos?visibility=public&per_page=10', { headers })).map(
        (x) => ({ name: x.full_name, description: x.description }),
      );
    case 'slack':
      return (await request('https://slack.com/api/conversations.list?limit=20', { headers })).channels.map((x) => ({
        id: x.id,
        name: x.name,
      }));
    case 'notion':
      return (
        await request('https://api.notion.com/v1/search', {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json', 'Notion-Version': '2025-09-03' },
          body: JSON.stringify({ query: input, page_size: 10 }),
        })
      ).results.map((x) => ({
        id: x.id,
        url: x.url,
        title: (x.title || Object.values(x.properties || {}).find((v) => v.type === 'title')?.title || [])
          .map((t) => t.plain_text)
          .join(''),
      }));
    default:
      throw forbidden();
  }
}

export async function pluginTool(user, agent, steps, channel) {
  const pass = await passFor(user, channel);
  if (!pass || !pass.plan.plugin_limit) throw forbidden('An eligible service plan is required.');
  if (pass.plan.options?.integration_reads === false) throw forbidden('Integration reads are disabled on this plan.');
  if(channel==='workspace')await requireSlot(user,agent,pass,{query});
  if (channel === 'mcp' && !(await mcpAgents(user, pass)).some((a) => a.agent_id === agent)) throw forbidden();
  const { rows } = await query(
    `SELECT c.id,c.provider,c.label,p.cost FROM
    (SELECT id,provider,label,user_id FROM studio_connections WHERE user_id=$1 AND status='active' ORDER BY created_at,id LIMIT $3) c
    JOIN studio_plugins p ON p.provider=c.provider AND p.enabled
    JOIN studio_grants g ON g.user_id=c.user_id AND g.connection_id=c.id AND g.agent_id=$2
    JOIN ai_agents a ON a.id=g.agent_id AND c.provider=ANY(a.integrations)
    JOIN ai_agent_subscriptions s ON s.user_id=g.user_id AND s.agent_id=g.agent_id
    WHERE ai_access_basis(s.id) IS NOT NULL AND s.execution_status='active'`,
    [user, agent, pass.plan.plugin_limit],
  );
  if (!steps)
    return rows.map(({ id, provider, label }) => ({
      connection_id: id,
      provider,
      label,
      operation: plugins[provider].operation,
      hint: plugins[provider].hint,
    }));
  const batch = steps.map((step) => {
    const conn = rows.find((c) => c.id === step.connection_id && plugins[c.provider].operation === step.operation);
    if (!conn) throw forbidden('Connection or action not authorized.');
    return { conn, step };
  });
  const results = [];
  for (const { conn, step } of batch) {
    let success = false;
    const start = Date.now();
    try {
      const token = await access(user, conn.id);
      const data = await read(conn.provider, token, step.input);
      results.push({ operation: step.operation, connection_id: conn.id, data: JSON.stringify(data).slice(0, 12000) });
      success = true;
    } catch (err) {
      if (err instanceof HttpError) throw err;
      throw badRequest('Plugin unavailable. Check account permissions or reconnect.');
    } finally {
      await query(
        'INSERT INTO studio_actions(user_id,agent_id,connection_id,provider,channel,operation,success,latency,cost) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
        [
          user,
          agent,
          conn.id,
          conn.provider,
          channel,
          step.operation,
          success,
          Date.now() - start,
          conn.cost + pass.plan.tool_cost,
        ],
      );
    }
  }
  return results;
}
