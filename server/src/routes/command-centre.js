import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db/pool.js';
import { config } from '../config.js';
import { ah, parse, notFound } from '../utils/http.js';
import { assignments, integrationState } from '../services/agent-access.js';
import { customerSubscriptions } from '../services/agent-billing.js';
import { entitlement } from '../services/business-brain.js';

const router = Router();
router.use((_req, res, next) => {
  res.set('Cache-Control', 'private,no-store');
  next();
});
router.get(
  '/',
  ah(async (req, res) => {
    const id = req.user.id;
    const agents = await assignments(id);
    const {
      rows: [overview],
    } = await query(
      `SELECT
    (SELECT profile->>'company' FROM ai_brains WHERE user_id=$1) AS company,
    EXISTS(SELECT 1 FROM ai_brains WHERE user_id=$1 AND profile<>'{}'::jsonb) AS profile_saved,
    (SELECT count(*)::int FROM ai_documents WHERE user_id=$1 AND status='ready') AS documents,
    (SELECT count(*)::int FROM mcp_connections WHERE user_id=$1 AND account_version=$2 AND status='active') AS connections,
    count(*) FILTER(WHERE status='succeeded')::int AS completed,count(*) FILTER(WHERE status='running')::int AS running,
    count(*) FILTER(WHERE status='queued')::int AS pending,count(*) FILTER(WHERE status='failed')::int AS failed
    FROM ai_agent_executions WHERE user_id=$1`,
      [id, req.user.token_version],
    );
    res.json({
      ...overview,
      agents,
      integration: integrationState(agents),
      account: req.user.is_active ? 'Active' : 'Disabled',
      membership: req.user.tier,
      membership_status: req.user.membership_status,
      endpoint: config.mcp.issuerUrl,
    });
  }),
);
router.get(
  '/billing',
  ah(async (req, res) => {
    const { rows } = await query(
      `SELECT b.reference,a.name,b.amount_minor,b.currency,b.status,b.created_at
    FROM agent_billing_records b JOIN ai_agents a ON a.id=b.agent_id WHERE b.user_id=$1
    UNION ALL SELECT reference,upper(tier)||' membership',amount_kobo,currency,status,created_at FROM payments WHERE user_id=$1
    ORDER BY created_at DESC LIMIT 50 OFFSET $2`,
      [req.user.id, parse(z.coerce.number().int().min(0).max(100000), req.query.offset || 0)],
    );
    res.json({ payments: rows, subscriptions: await customerSubscriptions(req.user.id) });
  }),
);
router.get(
  '/history',
  ah(async (req, res) => {
    const args = parse(
      z.object({
        view: z.enum(['conversations', 'activity']),
        search: z.string().max(150).default(''),
        agent: z.string().uuid().optional(),
        source: z.enum(['website', 'chatgpt', 'claude', 'mcp']).optional(),
        status: z.enum(['succeeded', 'failed', 'running', 'queued', 'cancelled']).optional(),
        offset: z.coerce.number().int().min(0).max(100000).default(0),
      }),
      req.query,
    );
    const threads = args.view === 'conversations';
    const { rows } = await query(
      `SELECT * FROM (
    SELECT ${threads ? 'DISTINCT ON(c.id)' : ''} e.id,e.agent_id,a.name,c.id AS conversation_id,c.title,e.source,
      e.status,e.created_at,e.started_at,e.finished_at,e.error_message,
      ${threads ? 'min(e.created_at) OVER (PARTITION BY c.id)' : 'e.created_at'} AS first_at,
      left(e.request_data->>'task',500) AS task,
      ${threads ? 'c.updated_at' : 'e.created_at'} AS activity_at
    FROM ai_agent_executions e JOIN ai_agents a ON a.id=e.agent_id
    ${threads ? 'JOIN' : 'LEFT JOIN'} ai_conversations c ON c.id=e.conversation_id AND c.user_id=e.user_id AND c.agent_id=e.agent_id
    WHERE e.user_id=$1 AND ai_access_basis(e.subscription_id) IS NOT NULL AND ($2::uuid IS NULL OR e.agent_id=$2)
    ORDER BY ${threads ? 'c.id,' : ''}e.created_at DESC,e.id) h
    WHERE ($3::text IS NULL OR source=$3) AND ($4::text IS NULL OR status=$4)
      AND strpos(lower(coalesce(title,'')||' '||name||' '||coalesce(task,'')),lower($5))>0
    ORDER BY activity_at DESC,id LIMIT 25 OFFSET $6`,
      [req.user.id, args.agent, args.source, args.status, args.search, args.offset],
    );
    res.json({ items: rows });
  }),
);
router.get(
  '/documents/:id',
  ah(async (req, res) => {
    await entitlement(req.user.id);
    const { rows } = await query(
      `SELECT position,content FROM ai_chunks WHERE document_id=$1 AND user_id=$2 AND position>=$3 ORDER BY position LIMIT 10`,
      [
        parse(z.string().uuid(), req.params.id),
        req.user.id,
        parse(z.coerce.number().int().min(1), req.query.from || 1),
      ],
    );
    if (!rows.length) throw notFound();
    res.json({ chunks: rows });
  }),
);
export default router;
