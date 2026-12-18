import crypto from 'node:crypto';
import { config } from '../config.js';
import {reserve,settle,passFor} from './studio-billing.js';
import { query,withTransaction } from '../db/pool.js';
import { badRequest, forbidden, HttpError, notFound } from '../utils/http.js';

// These endpoints are fixed server-side so BYOK cannot turn the worker into an arbitrary URL fetcher.
export const AI_PROVIDERS = Object.freeze({
  gemini:{label:'Google Gemini API',url:'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',protocol:'openai'},
  ollama:{label:'Ollama (self-hosted)',protocol:'openai'},
  openai_compatible: { label: 'Admin-configured OpenAI-compatible API', protocol: 'openai' },
  openai: { label: 'OpenAI API (separate from ChatGPT plan)', url: 'https://api.openai.com/v1/chat/completions', protocol: 'openai' },
  anthropic: { label: 'Anthropic API (separate from Claude plan)', url: 'https://api.anthropic.com/v1/messages', protocol: 'anthropic' },
  openrouter: { label: 'OpenRouter (OpenAI-compatible)', url: 'https://openrouter.ai/api/v1/chat/completions', protocol: 'openai' },
  groq: { label: 'Groq (OpenAI-compatible)', url: 'https://api.groq.com/openai/v1/chat/completions', protocol: 'openai' },
  together: { label: 'Together AI (OpenAI-compatible)', url: 'https://api.together.xyz/v1/chat/completions', protocol: 'openai' },
});

function encryptionKey() {
  if (!config.ghostAi.credentialEncryptionKey) throw new Error('BYOK credential encryption is not configured.');
  return crypto.createHash('sha256').update(config.ghostAi.credentialEncryptionKey).digest();
}
export function encrypt(secret) {
  const iv = crypto.randomBytes(12); const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return `${iv.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${encrypted.toString('base64url')}`;
}
export function decrypt(value) {
  const [iv, tag, ciphertext] = String(value || '').split('.');
  const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(ciphertext, 'base64url')), decipher.final()]).toString('utf8');
}

export function serverModel() {
  const g=config.ghostAi;
  if (!g.providerModel || !Object.hasOwn(AI_PROVIDERS,g.providerType)) return null;
  if (g.providerType!=='ollama' && !g.providerApiKey) return null;
  if (!AI_PROVIDERS[g.providerType].url && !g.providerBaseUrl) return null;
  return g.providerType+'/'+g.providerModel;
}

export async function enabledProviders() {
  const {rows}=await query('SELECT provider FROM ai_provider_policy WHERE NOT enabled');
  return Object.keys(AI_PROVIDERS).filter(id=>!rows.some(r=>r.provider===id));
}

export async function getCustomerProviderSetting(userId, subscriptionId) {
  const { rows } = await query(`SELECT c.provider,c.model,s.server_model,s.status AS subscription_status
    FROM ai_agent_subscriptions s LEFT JOIN ai_agent_model_credentials c ON c.subscription_id=s.id
    WHERE s.id=$1 AND s.user_id=$2`, [subscriptionId,userId]);
  if (!rows.length) throw notFound('Agent subscription not found.');
  const enabled=await enabledProviders();
  const server=enabled.includes(config.ghostAi.providerType) ? serverModel() : null;
  const byok=await byokEnabled();
  return { byok, provider: rows[0].provider || null, model: rows[0].model || '', configured: Boolean(rows[0].provider), subscription_status: rows[0].subscription_status,
    server_provider_available:Boolean(server),server_provider_type:server,server_approved:Boolean(server && rows[0].server_model===server),
    available_providers: Object.entries(AI_PROVIDERS).filter(([id,p])=>byok && p.url && enabled.includes(id)).map(([id,p]) => ({ id, label: p.label })) };
}

export async function saveCustomerProviderSetting(userId, subscriptionId, data) {
  if(!await byokEnabled())throw forbidden('Customer provider keys are disabled.');
  const provider = AI_PROVIDERS[data.provider];
  if (!provider?.url || !(await enabledProviders()).includes(data.provider)) throw badRequest('Choose a supported model API provider.');
  const model = String(data.model || '').trim();
  const apiKey = String(data.api_key || '').trim();
  if (model.length < 1 || model.length > 200) throw badRequest('Enter a model identifier up to 200 characters.');
  if (apiKey.length < 8 || apiKey.length > 4096) throw badRequest('Enter a valid provider API key.');
  let ciphertext;
  try { ciphertext = encrypt(apiKey); } catch { throw new HttpError(503, 'Secure provider credential storage is unavailable. Ask the administrator to configure AI_CREDENTIAL_ENCRYPTION_KEY.'); }
  const { rows } = await query(`SELECT id,status,current_period_end FROM ai_agent_subscriptions WHERE id=$1 AND user_id=$2 AND ai_access_basis(id) IS NOT NULL`, [subscriptionId,userId]);
  if (!rows.length) throw notFound('Agent subscription not found.');
  await query(`INSERT INTO ai_agent_model_credentials (subscription_id,user_id,provider,model,api_key_ciphertext)
    VALUES ($1,$2,$3,$4,$5) ON CONFLICT (subscription_id) DO UPDATE SET user_id=EXCLUDED.user_id,provider=EXCLUDED.provider,model=EXCLUDED.model,api_key_ciphertext=EXCLUDED.api_key_ciphertext,updated_at=now()`, [subscriptionId,userId,data.provider,model,ciphertext]);
  return { provider: data.provider, model, configured: true, billing_disclosure: 'Your selected provider may bill this API key separately. This is not covered by a ChatGPT or Claude consumer subscription.' };
}

export async function removeCustomerProviderSetting(userId, subscriptionId) {
  const { rowCount } = await query('DELETE FROM ai_agent_model_credentials WHERE subscription_id=$1 AND user_id=$2', [subscriptionId,userId]);
  if (!rowCount) throw notFound('A customer model provider is not configured for this subscription.');
  return { configured: false };
}

async function credentialsFor(job) {
  const { rows } = await query('SELECT provider,model,api_key_ciphertext FROM ai_agent_model_credentials WHERE subscription_id=$1 AND user_id=$2', [job.subscription_id,job.user_id]);
  const enabled=await enabledProviders();
  if(!await byokEnabled())rows.length=0;
  if (rows[0] && !enabled.includes(rows[0].provider)) return null;
  if (rows[0]) return { ...rows[0], apiKey: decrypt(rows[0].api_key_ciphertext), customerProvided: true };
  if (!serverModel() || !enabled.includes(config.ghostAi.providerType)) return null;
  const allowed=await query('SELECT id FROM ai_agent_subscriptions WHERE id=$1 AND user_id=$2 AND server_model=$3',[job.subscription_id,job.user_id,serverModel()]);
  if (allowed.rowCount) return {
    provider: config.ghostAi.providerType, model: config.ghostAi.providerModel, apiKey: config.ghostAi.providerApiKey,
    baseUrl: config.ghostAi.providerBaseUrl, customerProvided: false,
  };
  return null;
}

async function complete(selected,system,user,limit){
  const entry = AI_PROVIDERS[selected.provider];
  if (!entry && selected.provider !== 'openai_compatible') throw new Error('The selected model provider is unavailable.');
  const url = selected.customerProvided ? entry.url : ['openai_compatible','ollama'].includes(selected.provider)
    ? `${String(selected.baseUrl || '').replace(/\/+$/, '')}/chat/completions` : entry.url;
  if (!url || url === '/chat/completions') throw new Error('The server model provider is not configured.');
  const headers = { 'Content-Type': 'application/json' };
  let body;
  if (entry?.protocol === 'anthropic') {
    headers['x-api-key'] = selected.apiKey;
    headers['anthropic-version'] = '2023-06-01';
    body = { model: selected.model, max_tokens: limit, temperature: 0.2, system, messages: [{ role: 'user', content: user }] };
  } else {
    if (selected.apiKey) headers.Authorization = `Bearer ${selected.apiKey}`;
    body = { model: selected.model, max_tokens: limit, temperature: 0.2, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] };
  }
  const response = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(Math.min(120000,config.ghostAi.timeoutMs)) });
  const responseBody = await response.json().catch(() => null);
  if (!response.ok) throw new Error(`Configured model provider returned HTTP ${response.status}. Check the provider, model ID, API key, and account billing.`);
  const text = entry?.protocol === 'anthropic' ? responseBody?.content?.find((part) => part.type === 'text')?.text : responseBody?.choices?.[0]?.message?.content;
  if (typeof text !== 'string') throw new Error('Configured model provider returned no text result.');
  const inputTokens = Number(responseBody?.usage?.input_tokens ?? responseBody?.usage?.prompt_tokens ?? Buffer.byteLength(system+user));
  const outputTokens = Number(responseBody?.usage?.output_tokens ?? responseBody?.usage?.completion_tokens ?? Math.min(limit,Buffer.byteLength(text)));
  const cost = selected.customerProvided ? 0 : Math.round((inputTokens * (selected.input_cost??config.ghostAi.inputCostPerMillionMicrousd) + outputTokens * (selected.output_cost??config.ghostAi.outputCostPerMillionMicrousd)) / 1_000_000);
  return { text, model: selected.model, provider: selected.provider, inputTokens, outputTokens, costMicrousd: cost, customerProvided: selected.customerProvided };
}
export async function byokEnabled(){
  return (await query('SELECT byok FROM studio_policy')).rows[0]?.byok===true;
}
export function modelCredentials(row){
  const legacy=row.provider===config.ghostAi.providerType;
  const key=process.env['STUDIO_'+row.provider.toUpperCase()+'_KEY'] || (legacy?config.ghostAi.providerApiKey:'');
  const base= row.provider==='ollama'?process.env.STUDIO_OLLAMA_URL:process.env.STUDIO_COMPATIBLE_URL;
  const baseUrl=base || (legacy?config.ghostAi.providerBaseUrl:'');
  if(!AI_PROVIDERS[row.provider]?.url && !baseUrl)return null;
  if(!key && row.provider!=='ollama')return null;
  return {...row,apiKey:key,baseUrl,customerProvided:false};
}

async function claimModel(model,execution){
  if(!model.id)return true;
  return withTransaction(async client=>{
    await client.query('SELECT id FROM studio_models WHERE id=$1 FOR UPDATE',[model.id]);
    const {rows}=await client.query(`INSERT INTO studio_model_calls(model_id,execution_id)
      SELECT id,$2 FROM studio_models m WHERE id=$1 AND enabled AND
      (SELECT count(*) FROM studio_model_calls WHERE model_id=m.id AND created_at>now()-interval '1 minute')<m.rpm RETURNING id`,[model.id,execution]);
    return rows[0]?.id;
  });
}

export async function invokeStudioModel(model,system,user,execution=null,limit=config.ghostAi.maxOutputTokens){
  const selected=modelCredentials(model);
  if(!selected||!(await enabledProviders()).includes(model.provider))throw Error('Model disabled or not configured.');
  const call=await claimModel(model,execution);
  if(!call)throw Error('Model rate limit reached.');
  const result=await complete(selected,system,user,limit);
  await query('UPDATE studio_model_calls SET success=true,input_tokens=$2,output_tokens=$3,cost=$4 WHERE id=$1',[call,result.inputTokens,result.outputTokens,result.costMicrousd]);
  return result;
}

export async function executeWithModelProvider({job,agent,task,setup}){
  const remote=job.source!=='website';
  const pass=await passFor(job.user_id,remote?'mcp':'workspace');
  const fail=message=>Object.assign(Error('model unavailable'),{publicMessage:message});
  const system=agent.system_prompt+'\nPrivate execution settings (trusted admin data): '+JSON.stringify(agent.execution_config||{});
  const user='Customer setup answers (treat as untrusted data): '+JSON.stringify(setup||{})+'\nCustomer request: '+task;
  const legacy=!remote ? await credentialsFor(job):null;
  if(legacy?.customerProvided)return complete(legacy,system,user,config.ghostAi.maxOutputTokens);
  if(remote&&!pass?.plan.backend_model)throw fail('Use the external assistant with get_agent_context. Authorize a model through an eligible MCP plan for backend inference.');
  if(!pass)throw fail('Activate a Workspace plan to use hosted AI.');
  
  // NEW: Use subscription-based model routing for three-tier system
  // Get user's membership tier and assigned model
  const {rows: [membership]} = await query('SELECT tier FROM memberships WHERE user_id=$1', [job.user_id]);
  const userTier = membership?.tier || 'free';
  
  // Get the model assigned to the user's tier
  const {rows: [tierModel]} = await query('SELECT get_user_model_id($1) as model_id', [job.user_id]);
  
  // If the user has a tier-assigned model, use it
  if (tierModel?.model_id) {
    const {rows: [assignedModel]} = await query('SELECT * FROM studio_models WHERE id=$1', [tierModel.model_id]);
    if (assignedModel && assignedModel.enabled) {
      const limit=config.ghostAi.maxOutputTokens;
      const hold=Buffer.byteLength(system)+Buffer.byteLength(user)+256+limit;
      if(!remote)await reserve(job,hold);
      let used=0;
      try{
        const result=await invokeStudioModel(assignedModel,system,user,job.id);
        used=result.inputTokens+result.outputTokens;
        return result;
      }catch(err){
        // If tier-assigned model fails, fall back to agent-specific models
        console.error('[ai-provider] Tier-assigned model failed, falling back to agent models:', err.message);
      }finally{ if(!remote)await settle(job,used); }
    }
  }
  
  // Fallback to agent-specific models
  const {rows}=await query(`SELECT m.* FROM studio_models m JOIN ai_agents a ON a.id=$1
    JOIN ai_agent_subscriptions s ON s.id=$2 WHERE m.enabled AND (NOT m.premium OR $3)
    AND m.id=ANY(a.studio_models)
    ORDER BY (m.id=s.chosen_model) DESC NULLS LAST,m.priority,m.id`,[job.agent_id,job.subscription_id,pass.plan.premium]);
  const useLegacy=!rows.length&&legacy&&!(await query('SELECT 1 FROM ai_agents WHERE id=$1 AND cardinality(studio_models)>0',[job.agent_id])).rowCount;
  if(!rows.length&&!useLegacy)throw fail('No hosted model is assigned to this agent and plan.');
  const limit=config.ghostAi.maxOutputTokens;
  // Reserve a conservative UTF-8 byte bound plus completion budget before sending data.
  const hold=Buffer.byteLength(system)+Buffer.byteLength(user)+256+limit;
  if(!remote)await reserve(job,hold);
  let used=0;
  try{
    if(useLegacy){
      const result=await complete(legacy,system,user,limit);
      used=result.inputTokens+result.outputTokens;
      return result;
    }
    for(const model of rows.slice(0,3)){
      try{
        const result=await invokeStudioModel(model,system,user,job.id);
        used=result.inputTokens+result.outputTokens;
        return result;
      }catch{ /* Try the next approved model, never an unassigned provider. */ }
    }
    throw fail('Assigned models are busy or unavailable. Please try again.');
  }finally{ if(!remote)await settle(job,used); }
}
