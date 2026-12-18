import { versionAdminEdit } from '../services/brain-registry.js';
import { adminBrain } from './brains.js';
import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db/pool.js';
import { ah, badRequest, notFound, parse } from '../utils/http.js';
import { optImageUrl, optText, uuid } from '../utils/validators.js';
import { audit } from '../services/audit.js';
import { v2 as cloudinary } from 'cloudinary';
import { cloudinaryConfigured, destroyAsset, uploadSignature } from '../services/cloudinary.js';
import { config } from '../config.js';

const router = Router();
router.use('/brain',adminBrain);
const slug = z.string().trim().toLowerCase().min(2).max(100).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase letters, numbers and hyphens.');
const folderInput = z.object({
  name: z.string().trim().min(1).max(120),
  slug,
  description: optText(1000),
  parent_folder_id: z.union([uuid, z.literal('')]).nullable().optional().transform((v) => v || null),
});
const agentInput = z.object({
  folder_id: z.union([uuid, z.literal('')]).nullable().optional().transform((v) => v || null),
  slug,
  name: z.string().trim().min(1).max(160),
  description: z.string().trim().max(5000).default(''),
  icon: z.string().trim().min(1).max(60).default('sparkles'),
  cover_url: optImageUrl,
  public_skills:z.string().trim().max(1000).default(''),
  public_workflows:z.string().trim().max(1000).default(''),
  capabilities: z.array(z.string().trim().min(1).max(240)).max(40).default([]),
  backend_agent_id: optText(240),
  system_prompt: z.string().trim().max(30000).default(''),
  execution_config: z.record(z.string(), z.unknown()).default({}),
  price_minor: z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER).default(0),
  yearly_price_minor: z.union([z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER), z.literal(''), z.null()]).optional().transform((v) => v === '' || v == null ? null : v),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/).default('NGN'),
  included_tier: z.enum(['vip','vvip']).nullable().default(null),
  plan_only: z.boolean().default(false),
  billing_period: z.enum(['monthly', 'yearly', 'one_time']).default('monthly'),
  trial_days: z.coerce.number().int().min(0).max(90).default(0),
  usage_limit: z.union([z.coerce.number().int().positive(), z.literal(''), z.null()]).optional().transform((v) => v === '' || v == null ? null : v),
  status: z.enum(['draft', 'published', 'disabled']).default('draft'),
});
const questionInput = z.object({
  id: uuid.optional(),
  field_type: z.enum(['short_text', 'long_text', 'single_choice', 'multiple_choice', 'yes_no', 'number', 'date', 'file_upload', 'url']),
  title: z.string().trim().min(1).max(500),
  description: z.string().trim().max(2000).default(''),
  is_required: z.boolean().default(false),
  answer_options: z.array(z.string().trim().min(1).max(300)).max(100).default([]),
  validation: z.record(z.string(), z.unknown()).default({}),
  conditional_visibility: z.record(z.string(), z.unknown()).default({}),
  sort_order: z.coerce.number().int().min(0).max(10000).default(0),
});
const questionnaireInput = z.object({
  title: z.string().trim().min(1).max(240),
  description: z.string().trim().max(2000).default(''),
  status: z.enum(['draft', 'published']),
  questions: z.array(questionInput).max(1000),
}).superRefine((data, ctx) => {
  if (data.status === 'published' && data.questions.length === 0) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['questions'], message: 'Add at least one question before publishing.' });
  data.questions.forEach((q, i) => {
    if (['single_choice', 'multiple_choice'].includes(q.field_type) && q.answer_options.length < 2) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['questions', i, 'answer_options'], message: 'Choice questions need at least two options.' });
  });
  const ids = data.questions.map((q) => q.id).filter(Boolean);
  if (new Set(ids).size !== ids.length) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['questions'], message: 'A question appears more than once.' });
});

const agentFileTypes = new Map([
  ['pdf', ['application/pdf']], ['txt', ['text/plain']], ['md', ['text/markdown', 'text/plain']], ['csv', ['text/csv', 'application/vnd.ms-excel']],
  ['json', ['application/json', 'text/json']], ['docx', ['application/vnd.openxmlformats-officedocument.wordprocessingml.document']],
]);
router.get('/agents/:id/files', ah(async (req, res) => {
  const agentId = parse(uuid, req.params.id);
  const { rows: agent } = await query('SELECT id FROM ai_agents WHERE id=$1', [agentId]);
  if (!agent.length) throw notFound('Agent not found.');
  const { rows } = await query(`SELECT id,original_filename,content_type,bytes,created_at FROM ai_agent_files WHERE agent_id=$1 ORDER BY created_at DESC`, [agentId]);
  res.json({ items: rows });
}));
router.post('/agents/:id/files/signature', ah(async (req, res) => {
  if (!cloudinaryConfigured()) throw badRequest('Private file storage is not configured.');
  const agentId = parse(uuid, req.params.id);
  const body = parse(z.object({ filename: z.string().trim().min(1).max(240), content_type: z.string().max(150), bytes: z.number().int().positive().max(25 * 1024 * 1024) }), req.body);
  const ext = body.filename.split('.').pop()?.toLowerCase();
  if (!agentFileTypes.has(ext) || !agentFileTypes.get(ext).includes(body.content_type)) throw badRequest('Allowed private files: PDF, TXT, Markdown, CSV, JSON or DOCX.');
  const { rows } = await query('SELECT id FROM ai_agents WHERE id=$1', [agentId]);
  if (!rows.length) throw notFound('Agent not found.');
  res.json(uploadSignature(`agent-files-${agentId}`, 'raw', { authenticated: true }));
}));
router.post('/agents/:id/files', ah(async (req, res) => {
  if (!cloudinaryConfigured()) throw badRequest('Private file storage is not configured.');
  const agentId = parse(uuid, req.params.id);
  const d = parse(z.object({ public_id: z.string().min(1).max(500), version: z.union([z.number(), z.string()]), signature: z.string().min(10).max(100), resource_type: z.literal('raw'), type: z.literal('authenticated'), bytes: z.number().int().positive().max(25 * 1024 * 1024), format: z.string().max(12), original_filename: z.string().max(240), content_type: z.string().max(150) }), req.body);
  if (!agentFileTypes.has(d.format.toLowerCase()) || !agentFileTypes.get(d.format.toLowerCase()).includes(d.content_type)) throw badRequest('File type is not allowed.');
  const folder = `${config.cloudinary.folder}/agent-files-${agentId}/`;
  if (!d.public_id.startsWith(folder) || !cloudinary.utils.verify_api_response_signature(d.public_id, d.version, d.signature)) {
    await destroyAsset(d.public_id, 'raw', { authenticated: true });
    throw badRequest('Private upload could not be verified.');
  }
  const asset = await cloudinary.api.resource(d.public_id, { resource_type: 'raw', type: 'authenticated' });
  const actualFormat = String(asset.format || '').toLowerCase();
  if (asset.type !== 'authenticated' || asset.resource_type !== 'raw' || Number(asset.bytes) > 25 * 1024 * 1024 || !agentFileTypes.has(actualFormat)) {
    await destroyAsset(d.public_id, 'raw', { authenticated: true });
    throw badRequest('Uploaded file metadata could not be verified.');
  }
  const actualMime = agentFileTypes.get(actualFormat).includes(d.content_type) ? d.content_type : agentFileTypes.get(actualFormat)[0];
  const { rows } = await query(`INSERT INTO ai_agent_files (agent_id,uploaded_by,storage_public_id,original_filename,content_type,bytes)
    VALUES ($1,$2,$3,$4,$5,$6) RETURNING id,original_filename,content_type,bytes,created_at`, [agentId, req.user.id, d.public_id, d.original_filename, actualMime, Number(asset.bytes)]);
  await audit(req, 'ghost_ai.file.uploaded', 'ai_agent_file', rows[0].id, { agent_id: agentId, bytes: d.bytes });
  res.status(201).json({ item: rows[0] });
}));
router.delete('/agents/:id/files/:fileId', ah(async (req, res) => {
  const agentId = parse(uuid, req.params.id); const fileId = parse(uuid, req.params.fileId);
  const { rows } = await query('DELETE FROM ai_agent_files WHERE id=$1 AND agent_id=$2 RETURNING storage_public_id', [fileId, agentId]);
  if (!rows.length) throw notFound('Agent file not found.');
  await destroyAsset(rows[0].storage_public_id, 'raw', { authenticated: true });
  await audit(req, 'ghost_ai.file.deleted', 'ai_agent_file', fileId, { agent_id: agentId });
  res.json({ ok: true });
}));

router.get('/overview', ah(async (_req, res) => {
  const [agents, subs, billing, executions, connections] = await Promise.all([
    query(`SELECT count(*)::int AS total, count(*) FILTER (WHERE status='published')::int AS published,
      count(*) FILTER (WHERE status='draft')::int AS drafts, count(*) FILTER (WHERE status='disabled')::int AS disabled FROM ai_agents`),
    query(`SELECT count(*)::int AS total, count(*) FILTER (WHERE status IN ('active','trialing') AND (current_period_end IS NULL OR current_period_end>now()))::int AS active,
      count(DISTINCT user_id)::int AS customers, COALESCE(sum(CASE WHEN status IN ('active','trialing') AND billing_period='monthly' THEN price_minor
        WHEN status IN ('active','trialing') AND billing_period='yearly' THEN price_minor/12 ELSE 0 END),0)::bigint AS mrr_minor FROM ai_agent_subscriptions`),
    query(`SELECT COALESCE(sum(amount_minor),0)::bigint AS total_minor, count(*) FILTER (WHERE status='paid')::int AS paid_count FROM agent_billing_records WHERE status='paid'`),
    query(`SELECT count(*)::int AS total, count(*) FILTER (WHERE status='failed')::int AS failed,
      COALESCE(sum(cost_microusd),0)::bigint AS cost_microusd FROM ai_agent_executions`),
    query(`SELECT provider,status,count(*)::int AS n FROM mcp_connections GROUP BY provider,status`),
  ]);
  res.json({ agents: agents.rows[0], subscriptions: subs.rows[0], revenue: billing.rows[0], executions: executions.rows[0], connections: connections.rows });
}));

router.get('/activity', ah(async (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
  const { rows } = await query(`SELECT e.id,e.user_id,u.email,a.name AS agent_name,e.source,e.status,e.error_message,e.input_tokens,e.output_tokens,e.cost_microusd,e.created_at,e.finished_at
    FROM ai_agent_executions e JOIN ai_agents a ON a.id=e.agent_id JOIN users u ON u.id=e.user_id ORDER BY e.created_at DESC LIMIT $1`, [limit]);
  res.json({ items: rows });
}));

router.get('/subscriptions', ah(async (_req, res) => {
  const { rows } = await query(`SELECT s.id,s.user_id,u.full_name,u.email,s.agent_id,a.name AS agent_name,s.status,s.execution_status,s.billing_period,s.price_minor,s.currency,s.current_period_end,s.cancel_at_period_end,s.created_at
    FROM ai_agent_subscriptions s JOIN users u ON u.id=s.user_id JOIN ai_agents a ON a.id=s.agent_id ORDER BY s.created_at DESC LIMIT 500`);
  res.json({ items: rows });
}));

router.get('/connections', ah(async (_req, res) => {
  const { rows } = await query(`SELECT c.id,c.user_id,u.full_name,u.email,c.provider,c.status,c.created_at,c.last_seen_at,c.revoked_at FROM mcp_connections c JOIN users u ON u.id=c.user_id ORDER BY c.created_at DESC LIMIT 500`);
  res.json({ items: rows });
}));
router.post('/connections/:id/revoke', ah(async (req, res) => {
  const { rows } = await query(`UPDATE mcp_connections SET status='revoked',revoked_at=now() WHERE id=$1 RETURNING id`, [parse(uuid, req.params.id)]);
  if (!rows.length) throw notFound('MCP connection not found.');
  await query('UPDATE oauth_refresh_tokens SET revoked_at=now() WHERE connection_id=$1 AND revoked_at IS NULL', [rows[0].id]);
  await audit(req, 'ghost_ai.connection.revoked', 'mcp_connection', rows[0].id, {});
  res.json({ ok: true });
}));

router.get('/agents/:id/questionnaire', ah(async (req, res) => {
  const agentId = parse(uuid, req.params.id);
  const { rows: agent } = await query('SELECT id FROM ai_agents WHERE id = $1', [agentId]);
  if (!agent.length) throw notFound('Agent not found.');
  const { rows: forms } = await query('SELECT * FROM ai_agent_questionnaires WHERE agent_id = $1', [agentId]);
  if (!forms.length) return res.json({ questionnaire: null, questions: [] });
  const { rows: questions } = await query('SELECT * FROM ai_agent_questions WHERE questionnaire_id = $1 ORDER BY sort_order, created_at', [forms[0].id]);
  res.json({ questionnaire: forms[0], questions });
}));

router.put('/agents/:id/questionnaire', ah(async (req, res) => {
  const agentId = parse(uuid, req.params.id);
  const data = parse(questionnaireInput, req.body);
  const result = await withTransaction(async (client) => {
    const { rows: agent } = await client.query('SELECT id FROM ai_agents WHERE id = $1 FOR UPDATE', [agentId]);
    if (!agent.length) throw notFound('Agent not found.');
    const { rows: savedForm } = await client.query(
      `INSERT INTO ai_agent_questionnaires (agent_id, title, description, status, published_at, updated_by)
       VALUES ($1, $2, $3, $4, CASE WHEN $4 = 'published' THEN now() ELSE NULL END, $5)
       ON CONFLICT (agent_id) DO UPDATE SET title = EXCLUDED.title, description = EXCLUDED.description, status = EXCLUDED.status,
         published_at = CASE WHEN EXCLUDED.status = 'published' THEN now() ELSE NULL END, updated_by = EXCLUDED.updated_by, updated_at = now()
       RETURNING *`, [agentId, data.title, data.description, data.status, req.user.id],
    );
    const questionnaire = savedForm[0];
    const { rows: existing } = await client.query('SELECT id FROM ai_agent_questions WHERE questionnaire_id = $1', [questionnaire.id]);
    const existingIds = new Set(existing.map((q) => q.id));
    for (const q of data.questions) if (q.id && !existingIds.has(q.id)) throw badRequest('A question ID does not belong to this agent questionnaire.');
    const kept = [];
    for (const [i, q] of data.questions.entries()) {
      const values = [questionnaire.id, q.field_type, q.title, q.description, q.is_required, JSON.stringify(q.answer_options), JSON.stringify(q.validation), JSON.stringify(q.conditional_visibility), q.sort_order ?? i * 10];
      if (q.id) {
        await client.query(
          `UPDATE ai_agent_questions SET field_type = $2, title = $3, description = $4, is_required = $5, answer_options = $6::jsonb,
             validation = $7::jsonb, conditional_visibility = $8::jsonb, sort_order = $9, updated_at = now()
           WHERE id = $10 AND questionnaire_id = $1`, [...values, q.id],
        );
        kept.push(q.id);
      } else {
        const { rows } = await client.query(
          `INSERT INTO ai_agent_questions (questionnaire_id, field_type, title, description, is_required, answer_options, validation, conditional_visibility, sort_order)
           VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8::jsonb, $9) RETURNING id`, values,
        );
        kept.push(rows[0].id);
      }
    }
    await client.query('DELETE FROM ai_agent_questions WHERE questionnaire_id = $1 AND NOT (id = ANY($2::uuid[]))', [questionnaire.id, kept]);
    const { rows: questions } = await client.query('SELECT * FROM ai_agent_questions WHERE questionnaire_id = $1 ORDER BY sort_order, created_at', [questionnaire.id]);
    return { questionnaire, questions };
  });
  await audit(req, 'ghost_ai.questionnaire.saved', 'ai_agent', agentId, { status: data.status, question_count: data.questions.length });
  res.json(result);
}));

router.get('/folders', ah(async (_req, res) => {
  const { rows } = await query(
    `SELECT f.*, (SELECT count(*)::int FROM ai_agents a WHERE a.folder_id = f.id) AS agent_count
       FROM ai_agent_folders f ORDER BY f.name`,
  );
  res.json({ items: rows });
}));

router.post('/folders', ah(async (req, res) => {
  const data = parse(folderInput, req.body);
  if (data.parent_folder_id === req.body.parent_folder_id && data.parent_folder_id) {
    const { rows } = await query('SELECT id FROM ai_agent_folders WHERE id = $1', [data.parent_folder_id]);
    if (!rows.length) throw badRequest('Parent folder was not found.');
  }
  const { rows } = await query(
    `INSERT INTO ai_agent_folders (parent_folder_id, name, slug, description, created_by, updated_by)
     VALUES ($1, $2, $3, $4, $5, $5) RETURNING *`,
    [data.parent_folder_id, data.name, data.slug, data.description, req.user.id],
  );
  await audit(req, 'ghost_ai.folder.created', 'ai_agent_folder', rows[0].id, { name: data.name });
  res.status(201).json({ item: rows[0] });
}));

router.patch('/folders/:id', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const { rows: existing } = await query('SELECT * FROM ai_agent_folders WHERE id = $1', [id]);
  if (!existing.length) throw notFound('Agent folder not found.');
  const data = parse(folderInput.partial(), req.body);
  if (data.parent_folder_id === id) throw badRequest('A folder cannot be its own parent.');
  if (data.parent_folder_id) {
    const { rows } = await query(
      `WITH RECURSIVE descendants(id) AS (
         SELECT id FROM ai_agent_folders WHERE parent_folder_id = $1
         UNION ALL SELECT f.id FROM ai_agent_folders f JOIN descendants d ON f.parent_folder_id = d.id
       ) SELECT id FROM descendants WHERE id = $2 LIMIT 1`, [id, data.parent_folder_id],
    );
    if (rows.length) throw badRequest('A folder cannot be moved inside one of its own subfolders.');
  }
  const keys = Object.keys(data);
  if (!keys.length) return res.json({ item: existing[0] });
  const { rows } = await query(
    `UPDATE ai_agent_folders SET ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')}, updated_by = $${keys.length + 2}, updated_at = now()
      WHERE id = $1 RETURNING *`, [id, ...keys.map((k) => data[k]), req.user.id],
  );
  await audit(req, 'ghost_ai.folder.updated', 'ai_agent_folder', id, { fields: keys });
  res.json({ item: rows[0] });
}));

router.delete('/folders/:id', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const { rows } = await query('DELETE FROM ai_agent_folders WHERE id = $1 RETURNING name', [id]);
  if (!rows.length) throw notFound('Agent folder not found.');
  await audit(req, 'ghost_ai.folder.deleted', 'ai_agent_folder', id, { name: rows[0].name });
  res.json({ ok: true });
}));

router.get('/agents', ah(async (req, res) => {
  const values = [];
  const where = [];
  if (req.query.status && ['draft', 'published', 'disabled'].includes(String(req.query.status))) {
    values.push(String(req.query.status));
    where.push(`a.status = $${values.length}`);
  }
  if (req.query.folderId) {
    values.push(parse(uuid, req.query.folderId));
    where.push(`a.folder_id = $${values.length}`);
  }
  const { rows } = await query(
    `SELECT a.*, f.name AS folder_name FROM ai_agents a LEFT JOIN ai_agent_folders f ON f.id = a.folder_id
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY a.updated_at DESC`, values,
  );
  res.json({ items: rows });
}));

router.post('/agents', ah(async (req, res) => {
  const data = parse(agentInput, req.body);
  if (data.plan_only && !data.included_tier) throw badRequest('Choose a membership plan.');
  if (data.status === 'published' && (!data.backend_agent_id || !data.system_prompt)) throw badRequest('Connect a real backend agent and add its private instructions before publishing.');
  const columns = Object.keys(data);
  const { rows } = await query(
    `INSERT INTO ai_agents (${columns.join(', ')}, created_by, updated_by)
     VALUES (${columns.map((_, i) => `$${i + 1}`).join(', ')}, $${columns.length + 1}, $${columns.length + 1}) RETURNING *`,
    columns.map((k) => ['capabilities', 'execution_config'].includes(k) ? JSON.stringify(data[k]) : data[k]).concat(req.user.id),
  );
  await audit(req, 'ghost_ai.agent.created', 'ai_agent', rows[0].id, { name: data.name, status: data.status });
  res.status(201).json({ item: rows[0] });
}));

router.post('/agents/:id/duplicate', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const { rows } = await query(`INSERT INTO ai_agents (folder_id,slug,name,description,icon,cover_url,capabilities,backend_agent_id,execution_config,
      system_prompt,price_minor,yearly_price_minor,currency,billing_period,trial_days,usage_limit,status,created_by,updated_by)
    SELECT folder_id, left(slug,82) || '-copy-' || substr(replace(gen_random_uuid()::text,'-',''),1,8), left(name,148) || ' (copy)',description,icon,cover_url,capabilities,
      backend_agent_id,execution_config,system_prompt,price_minor,yearly_price_minor,currency,billing_period,trial_days,usage_limit,'draft',$2,$2
      FROM ai_agents WHERE id=$1 RETURNING *`, [id, req.user.id]);
  if (!rows.length) throw notFound('Agent not found.');
  await audit(req, 'ghost_ai.agent.duplicated', 'ai_agent', rows[0].id, { source_agent_id: id, name: rows[0].name });
  res.status(201).json({ item: rows[0] });
}));

router.patch('/agents/:id', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const data = parse(agentInput.partial(), req.body);
  const keys = Object.keys(data);
  const item=await withTransaction(async client=>{
  const { rows: existing } = await client.query('SELECT * FROM ai_agents WHERE id = $1 FOR UPDATE', [id]);
  if (!existing.length) throw notFound('Agent not found.');
  const next = { ...existing[0], ...data };
  if(next.plan_only && !next.included_tier) throw badRequest('Choose a membership plan.');
  if (next.status === 'published' && (!next.backend_agent_id || !next.system_prompt)) throw badRequest('Connect a real backend agent and add its private instructions before publishing.');
  if (!keys.length) return existing[0];
  const values = keys.map((k) => ['capabilities', 'execution_config'].includes(k) ? JSON.stringify(data[k]) : data[k]);
  const { rows } = await client.query(
    `UPDATE ai_agents SET ${keys.map((k, i) => `${k} = $${i + 2}${['capabilities', 'execution_config'].includes(k) ? '::jsonb' : ''}`).join(', ')},
       updated_by = $${keys.length + 2}, updated_at = now() WHERE id = $1 RETURNING *`,
    [id, ...values, req.user.id],
  );
  await versionAdminEdit(client,existing[0],rows[0],req.user.id);
  return rows[0];
  });
  await audit(req, 'ghost_ai.agent.updated', 'ai_agent', id, { fields: keys });
  res.json({item});
}));

router.delete('/agents/:id', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const { rows } = await query('DELETE FROM ai_agents WHERE id = $1 RETURNING name', [id]);
  if (!rows.length) throw notFound('Agent not found.');
  await audit(req, 'ghost_ai.agent.deleted', 'ai_agent', id, { name: rows[0].name });
  res.json({ ok: true });
}));

export default router;
