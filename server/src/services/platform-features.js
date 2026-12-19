import { query } from '../db/pool.js';
import { ah, forbidden } from '../utils/http.js';

export const controls = [
  ['ai_chatbot',true,'AI Chatbot','Show the private Workspace and allow customer AI requests.'],
  ['mcp_integration',true,'MCP Integration','Allow eligible accounts to connect external assistants.'],
  ['ai_agents',true,'AI Agents','Run specialists, connected tools and scheduled agent work.'],
  ['ai_brain',true,'AI Brain','Use and manage saved business information and knowledge.'],
  ['file_uploads',true,'File Uploads','Accept new documents, images, videos and audio.'],
  ['voice_input',true,'Voice Input','Allow microphone input and voice note attachments.'],
];
export async function switches(db={query}) {
  const {rows}=await db.query('SELECT feature_key,enabled FROM feature_settings WHERE feature_key=ANY($1::text[])',[controls.map(x=>x[0])]);
  const values=Object.fromEntries(rows.map(x=>[x.feature_key,x.enabled]));
  return Object.fromEntries(controls.map(([key])=>[key,values[key]===true]));
}
export function requireOn(flags,key) {
  if(!flags[key]) throw forbidden(controls.find(c=>c[0]===key)[2]+' is currently turned off.');
}
export function toolAllowed(f,name) {
  if(!f.ai_chatbot) return false;
  if(name==='upload_business_document' && !f.file_uploads) return false;
  if(!f.ai_brain && /business_|memory|agent_context|configure_agent/.test(name)) return false;
  return f.ai_agents || /^(authenticate_customer|get_customer_profile|get_subscription_status|.*_business_document[s]?|search_business_knowledge)$/.test(name);
}
export const remoteGate=ah(async(req,res,next)=>{
  const f=req.platform=await switches();
  requireOn(f,'mcp_integration');
  requireOn(f,'ai_chatbot');
  next();
});

export const customerGate=ah(async(req,res,next)=>{
  const path=req.path.toLowerCase().replace(/\/+$/,'');
  if(!/^\/(studio|brain|command|platform|agents?|agent-\w+|api-tokens|assignments)(\/|$)/.test(path))return next();
  const f=req.platform=await switches();
  if(path.startsWith('/assignments')){
    if(req.method==='POST')requireOn(f,'file_uploads');
    return next();
  }
  // Existing receipts and cancellations remain accessible during maintenance.
  if(/^\/studio\/(verify\/|cancel$)|^\/agent-subscriptions\/[^/]+\/cancel$/.test(path))return next();
  requireOn(f,'ai_chatbot');
  if(/^\/brain(?!\/tools)|^\/command\/documents|^\/studio\/(chat\/onboarding|settings)/.test(path)) requireOn(f,'ai_brain');
  if(/^\/(agent|platform)|^\/studio\/(trial|project|select|settings|connect|callback|permissions|decision|chat\/(send|initialize|draft|approve|stream))/.test(path))requireOn(f,'ai_agents');
  if(/\/files(\/|$)/.test(path) || (path==='/studio/chat/media' && req.method==='POST'))requireOn(f,'file_uploads');
  if(path==='/studio/settings' && req.body?.mcp_enabled)requireOn(f,'mcp_integration');
  if(['/studio/free','/studio/chat/send'].includes(path)){
    if(req.body?.documents?.length) requireOn(f,'ai_brain');
    if(!f.voice_input && typeof req.body?.media==='string'){
      const {rowCount}=await query("SELECT 1 FROM studio_chat_media WHERE user_id=$1 AND id::text=lower($2) AND mime LIKE 'audio/%'",[req.user.id,req.body.media]);
      if(rowCount)requireOn(f,'voice_input');
    }
  }
  next();
});
