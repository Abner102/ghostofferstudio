import { z } from 'zod';
import { query, withTransaction } from '../db/pool.js';
import { badRequest, conflict, forbidden } from '../utils/http.js';
import { provision } from './studio-billing.js';

const label = z.string().trim().min(1).max(40);
const help = z.string().trim().min(1).max(500);
export const offerSchema = z.object({
  daily_messages: z.number().int().min(1).max(1000),
  trial_days: z.number().int().min(0).max(60),
  trial_tasks: z.number().int().min(1).max(1000),
  trial_plugins: z.number().int().min(0).max(100),
  trial_agents: z.array(z.string().uuid()).max(100),
  labels: z.object({ basic:label, pro:label, premium:label }).strict(),
  descriptions: z.object({basic:help,pro:help,premium:help}).strict(),
  instructions: z.object({ChatGPT:help,Claude:help,Other:help}).strict(),
  mcp_help: help,
}).strict();

export async function offerSettings(db = { query }) {
  return (await db.query(`SELECT daily_messages,trial_days,trial_tasks,trial_plugins,
    trial_agents,labels,mcp_help,descriptions,instructions FROM studio_member_offer WHERE singleton`)).rows[0];
}

export async function saveOffer(data) {
  return withTransaction(async db => {
    const ids = data.trial_agents;
    if (data.trial_days && !ids.length) throw badRequest('Choose at least one published trial agent or set the duration to zero.');
    const agents = await db.query("SELECT id FROM ai_agents WHERE id=ANY($1::uuid[]) AND status='published' AND sales_mode<>'hidden' FOR SHARE",[ids]);
    if (agents.rowCount !== ids.length) throw badRequest('Choose distinct published agents.');
    await db.query(`UPDATE studio_member_offer SET daily_messages=$1,trial_days=$2,trial_tasks=$3,
      trial_plugins=$4,trial_agents=$5,labels=$6,mcp_help=$7,descriptions=$8,instructions=$9,updated_at=now() WHERE singleton`,
      [data.daily_messages,data.trial_days,data.trial_tasks,data.trial_plugins,ids,data.labels,data.mcp_help,
        data.descriptions,data.instructions]);
    return {ok:true};
  });
}

export async function memberOffer(user, db = {query}) {
  const settings = await offerSettings(db);
  const { rows:[usage] } = await db.query(
    `SELECT coalesce((SELECT requests FROM studio_free_usage WHERE user_id=$1 AND usage_date=(now() AT TIME ZONE 'UTC')::date),0) AS used,
      EXISTS(SELECT FROM studio_passes WHERE user_id=$1 AND kind='workspace' AND access_source='trial') AS tried,
      EXISTS(SELECT FROM studio_passes WHERE user_id=$1 AND kind='workspace' AND stopped_at IS NULL AND ends>now()) AS subscribed`,
    [user]);
  const {rows:agents} = await db.query(
    `SELECT id,name,description,capabilities FROM ai_agents WHERE id=ANY($1::uuid[])
     AND status='published' AND sales_mode<>'hidden' ORDER BY name`,[settings.trial_agents]);
  const {trial_agents, ...publicSettings} = settings;
  return {...publicSettings, agents, remaining: Math.max(0,settings.daily_messages-usage.used), tried:usage.tried,
    eligible: !usage.tried && !usage.subscribed && settings.trial_days > 0 && agents.length > 0 };
}

export async function startTrial(user) {
  if (user.role !== 'member') throw forbidden('Trials are available to members only.');
  return withTransaction(async db => {
    await db.query('SELECT id FROM users WHERE id=$1 FOR UPDATE',[user.id]);
    const offer = await memberOffer(user.id,db);
    if (!offer.eligible) throw conflict('The trial has already been used or is unavailable for this account.');
    const agents = offer.agents.map(a=>a.id);
    const plan = {
      code:'member-trial',kind:'workspace',name:'Agent trial',trial:true,price:0,tokens:0,
      days:offer.trial_days,selected:agents,agents,agent_limit:agents.length,plugin_limit:offer.trial_plugins,
      request_limit:offer.trial_tasks,execution_limit:offer.trial_tasks,rpm:10,tool_cost:0,
      options:{ intelligence:'basic',storage:50,file_limit:20,attachments:3,integration_reads:offer.trial_plugins>0,
        chat_email:false,automations:false,collaboration:false,concurrent:1,include_mcp:false },
    };
    const {rows:[pass]}=await db.query(
      `INSERT INTO studio_passes(user_id,kind,plan,ends,access_source)
       VALUES($1,'workspace',$2,now()+interval '1 day'*$3::int,'trial') RETURNING *`,
      [user.id,plan,plan.days]);
    await provision(db,user.id,pass,agents);
    return {trial:true,ends:pass.ends,passId:pass.id};
  });
}
