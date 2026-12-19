import {customerPlatform} from './platform.js';
import {studio} from './studio.js';
import commandCentre from './command-centre.js';
import { memberYoutube } from './youtube-live.js';
import { memberBrain } from './brains.js';
import {runTool} from '../services/brain-tools.js';
import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db/pool.js';
import { publicUser, requireAuth } from '../middleware/auth.js';
import { ah, forbidden, notFound, parse } from '../utils/http.js';
import { optUrl, uuid } from '../utils/validators.js';
import { accessContext, sessionPermission } from '../services/access.js';
import { featuredProgram, getSettings, isFeatureEnabled, programPhase } from '../services/settings.js';
import {
  communityFor, mediaView, plansFor, programSchedule, programView, slotVideos,
} from '../services/content.js';
import { personalize } from '../services/notifications.js';
import {
  PHASE_MESSAGES, memberView, playbackFor, recordOpen, recordProgress, videosForMember,
} from '../services/content-videos.js';
import { HttpError } from '../utils/http.js';
import { featureCatalogue } from '../services/feature-cards.js';
import { roomsForMember } from '../services/live-rooms.js';
import { getForMember, listForMember, markRead, unreadCount } from '../services/announcements.js';
import { getAgentExecution, cancelAgentExecution, configureAgentForMember, activateAgentForMember, customerUsage } from '../services/agent-engine.js';
import { agentDetailsForMember } from '../services/agent-engine.js';
import { cancelAgentSubscription, customerSubscriptions, startAgentCheckout, verifyAgentBilling } from '../services/agent-billing.js';
import { customerFileSignature, registerCustomerAgentFile } from '../services/agent-files.js';
import { getCustomerProviderSetting, saveCustomerProviderSetting, removeCustomerProviderSetting } from '../services/ai-provider.js';

import { customerGate,switches } from '../services/platform-features.js';
const router = Router();
router.use(requireAuth);
router.get('/platform-features',ah(async(req,res)=>res.set('Cache-Control','private,no-store').json(await switches())));
router.use(customerGate);
router.use('/brain',memberBrain);

// Load the access context once per request.
router.use(ah(async (req, _res, next) => {
  req.access = await accessContext(req.user);
  next();
}));

router.use('/youtube-live',memberYoutube);
router.use('/command',commandCentre);
router.use('/studio',studio);
router.use('/platform',customerPlatform);
async function ensureEnrolled(userId, programId) {
  await query(
    'INSERT INTO program_enrollments (user_id, program_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
    [userId, programId],
  );
}

/** Everything a member dashboard shows. Content depends on the member's verified tier. */
/** The whole feature catalogue with open or locked status for this member. No protected links. */
router.get('/features', ah(async (req, res) => {
  res.json(await featureCatalogue(req.user, req.access));
}));

// Published Ghost AI listings are public to signed-in members. The projection intentionally
// excludes backend_agent_id and execution_config: those values stay behind the admin API.
router.get('/agents', ah(async (req, res) => {
  const filters = ["a.status = 'published' AND (a.sales_mode<>'hidden' OR ai_access_basis(s.id) IS NOT NULL)"];
  const params = [];
  if (req.query.search) {
    params.push(`%${String(req.query.search).trim().slice(0, 100)}%`);
    filters.push(`(a.name ILIKE $${params.length} OR a.description ILIKE $${params.length} OR a.slug ILIKE $${params.length})`);
  }
  if (req.query.folderId) {
    params.push(parse(uuid, req.query.folderId));
    filters.push(`a.folder_id = $${params.length}`);
  }
  const order = ({
    name: 'a.name ASC', price_asc: 'a.price_minor ASC, a.name ASC', price_desc: 'a.price_minor DESC, a.name ASC', newest: 'a.created_at DESC',
  })[String(req.query.sort || '')] || 'a.name ASC';
  const { rows } = await query(
    `SELECT a.id, a.slug, a.name, a.description, a.icon, a.cover_url, a.capabilities, a.price_minor, a.yearly_price_minor, a.currency,
            a.billing_period, a.trial_days, a.usage_limit, a.plan_only,a.included_tier,a.sales_mode,a.addon_price,a.integrations,a.use_cases,a.public_skills,a.public_workflows,ai_access_basis(s.id) AS access_basis,f.id AS folder_id, f.name AS folder_name,
            s.status AS subscription_status, s.execution_status
       FROM ai_agents a LEFT JOIN ai_agent_folders f ON f.id = a.folder_id
       LEFT JOIN ai_agent_subscriptions s ON s.agent_id = a.id AND s.user_id = $${params.length + 1}
      WHERE ${filters.join(' AND ')} ORDER BY ${order}`,
    [...params, req.user.id],
  );
  res.json({ items: rows });
}));

router.get('/agents/:id', ah(async (req, res) => {
  const agent = await agentDetailsForMember(parse(uuid, req.params.id), req.user.id);
  if (!agent) throw notFound('Agent not found.');
  res.json({ item: agent });
}));

router.post('/agents/:id/checkout', ah(async (req, res) => {
  const agentId = parse(uuid, req.params.id);
  const period = z.enum(['monthly', 'yearly', 'one_time']).parse(req.body?.period || 'monthly');
  res.status(201).json(await startAgentCheckout({ user: req.user, agentId, period,oauth:req.body?.oauth===true }));
}));

router.post('/agents/:id/files/signature', ah(async (req, res) => {
  const agentId = parse(uuid, req.params.id);
  const body = parse(z.object({ filename: z.string().trim().min(1).max(240), content_type: z.string().max(150), bytes: z.number().int().positive() }), req.body);
  res.json(await customerFileSignature(req.user.id, agentId, body));
}));
router.post('/agents/:id/files', ah(async (req, res) => {
  const agentId = parse(uuid, req.params.id);
  const upload = parse(z.object({ public_id: z.string().min(1).max(500), version: z.union([z.number(), z.string()]), signature: z.string().min(10).max(100), resource_type: z.literal('raw'), type: z.literal('authenticated'), bytes: z.number().int().positive(), format: z.string().max(12), original_filename: z.string().max(240), content_type: z.string().max(150) }), req.body);
  res.status(201).json({ item: await registerCustomerAgentFile({ userId: req.user.id, agentId, upload }) });
}));

router.get('/agents/:id/questionnaire', ah(async (req, res) => {
  const agentId = parse(uuid, req.params.id);
  const { rows: sub } = await query(`SELECT id FROM ai_agent_subscriptions WHERE user_id = $1 AND agent_id = $2 AND ai_access_basis(id) IS NOT NULL`, [req.user.id, agentId]);
  if (!sub.length) throw forbidden('Subscribe to this agent to configure it.');
  const { rows: forms } = await query(`SELECT id, title, description FROM ai_agent_questionnaires WHERE agent_id = $1 AND status = 'published'`, [agentId]);
  if (!forms.length) return res.json({ questionnaire: null, questions: [], answers: {} });
  const { rows: questions } = await query(`SELECT id, field_type, title, description, is_required, answer_options, validation, conditional_visibility, sort_order FROM ai_agent_questions WHERE questionnaire_id = $1 ORDER BY sort_order, created_at`, [forms[0].id]);
  const { rows: response } = await query('SELECT answers, updated_at FROM ai_agent_responses WHERE user_id = $1 AND agent_id = $2', [req.user.id, agentId]);
  res.json({ questionnaire: forms[0], questions, answers: response[0]?.answers || {}, updated_at: response[0]?.updated_at || null });
}));

router.put('/agents/:id/configuration', ah(async (req, res) => {
  res.json({ item: await configureAgentForMember({ userId: req.user.id, agentId: parse(uuid, req.params.id), answers: req.body?.answers }) });
}));

router.post('/agents/:id/activate', ah(async (req, res) => {
  res.json({ item: await activateAgentForMember(req.user.id, parse(uuid, req.params.id), true) });
}));
router.post('/agents/:id/pause', ah(async (req, res) => {
  res.json({ item: await activateAgentForMember(req.user.id, parse(uuid, req.params.id), false) });
}));

router.post('/agents/:id/run', ah(async (req, res) => {
  const result=await runTool('run_agent',{...req.body,agent_id:parse(uuid,req.params.id)},req.user.id);
  res.status(202).json(result);
}));

router.get('/agent-subscriptions', ah(async (req, res) => res.json({ items: await customerSubscriptions(req.user.id) })));
router.post('/agent-subscriptions/:id/cancel', ah(async (req, res) => res.json({ item: await cancelAgentSubscription(req.user.id, parse(uuid, req.params.id)) })));
router.get('/agent-subscriptions/:id/model-provider', ah(async (req, res) => res.json(await getCustomerProviderSetting(req.user.id, parse(uuid, req.params.id)))));
router.put('/agent-subscriptions/:id/model-provider', ah(async (req, res) => {
  const data = parse(z.object({ provider: z.enum(['openai','anthropic','openrouter','groq','together','gemini']), model: z.string().trim().min(1).max(200), api_key: z.string().min(8).max(4096) }), req.body);
  res.json(await saveCustomerProviderSetting(req.user.id, parse(uuid, req.params.id), data));
}));
router.delete('/agent-subscriptions/:id/model-provider', ah(async (req, res) => res.json(await removeCustomerProviderSetting(req.user.id, parse(uuid, req.params.id)))));
router.get('/agent-usage', ah(async (req, res) => res.json({ items: await customerUsage(req.user.id) })));
router.get('/agent-executions', ah(async (req, res) => {
  const { rows } = await query(`SELECT e.id, e.agent_id, a.name AS agent_name, e.source, e.status, e.error_message, e.created_at, e.finished_at
    FROM ai_agent_executions e JOIN ai_agents a ON a.id = e.agent_id WHERE e.user_id = $1 AND ai_access_basis(e.subscription_id) IS NOT NULL ORDER BY e.created_at DESC LIMIT 100`, [req.user.id]);
  res.json({ items: rows });
}));
router.get('/agent-executions/:id', ah(async (req, res) => {
  const item = await getAgentExecution(req.user.id, parse(uuid, req.params.id));
  if (!item) throw notFound('Agent execution not found.');
  res.json({ item });
}));
router.post('/agent-executions/:id/cancel', ah(async (req, res) => res.json({ item: await cancelAgentExecution(req.user.id, parse(uuid, req.params.id)) })));

// ---------------------------------------------------------------- Live rooms

router.get('/live', ah(async (req, res) => {
  const vvipVisible = req.access.tier === 'vvip' || (await isFeatureEnabled('vvip_purchase'));
  res.json({ rooms: await roomsForMember(req.user, req.access, { vvipVisible }), serverTime: new Date().toISOString() });
}));

// ---------------------------------------------------------------- Announcements
// Only announcements for this member's CURRENT tier (or that name them) are ever returned.

router.get('/announcements', ah(async (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 20, 1), 50);
  const page = Math.max(Number(req.query.page) || 1, 1);
  const data = await listForMember(req.user.id, req.access.tier, { limit, offset: (page - 1) * limit, unreadOnly: req.query.unread === 'true' });
  res.json({ ...data, page, limit });
}));

router.get('/announcements/unread-count', ah(async (req, res) => {
  res.json({ unread: await unreadCount(req.user.id, req.access.tier) });
}));

router.post('/announcements/read-all', ah(async (req, res) => {
  res.json({ marked: await markRead(req.user.id, req.access.tier) });
}));

router.get('/announcements/:id', ah(async (req, res) => {
  const a = await getForMember(parse(uuid, req.params.id), req.user.id, req.access.tier);
  if (!a) throw notFound('Announcement not found.');
  res.json({ announcement: a });
}));

router.post('/announcements/:id/read', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  if (!(await getForMember(id, req.user.id, req.access.tier))) throw notFound('Announcement not found.');
  await markRead(req.user.id, req.access.tier, [id]);
  res.json({ ok: true, unread: await unreadCount(req.user.id, req.access.tier) });
}));

router.get('/dashboard', ah(async (req, res) => {
  const ctx = req.access;
  const program = await featuredProgram();
  const visibleProgram = program && program.status === 'published' ? program : null;
  if (visibleProgram && req.user.role === 'member') await ensureEnrolled(req.user.id, visibleProgram.id);

  const welcomeSlot = ctx.tier === 'vvip' ? ['vip_welcome', 'vvip_welcome'] : ctx.tier === 'vip' ? ['vip_welcome'] : [];
  const [settings, schedule, community, plans, unread, announcements, videos, recent, progress] = await Promise.all([
    getSettings(['dashboard', 'onboarding']),
    visibleProgram ? programSchedule(visibleProgram.id, ctx) : [],
    communityFor(ctx),
    plansFor(ctx.tier),
    query('SELECT count(*)::int AS n FROM user_notifications WHERE user_id = $1 AND read_at IS NULL', [req.user.id]),
    query(
      `SELECT n.id, n.title, n.body, n.category, n.link_url, n.sent_at, un.read_at
         FROM user_notifications un JOIN notifications n ON n.id = un.notification_id
        WHERE un.user_id = $1 ORDER BY n.sent_at DESC NULLS LAST LIMIT 5`,
      [req.user.id],
    ),
    ctx.has('vip_welcome_experience') && welcomeSlot.length ? slotVideos(welcomeSlot) : {},
    query(
      `SELECT * FROM (
         SELECT id, 'video' AS type, title, description, thumbnail_url, category, min_tier, created_at AS published_at
           FROM videos WHERE is_published AND slot IS NULL
         UNION ALL
         SELECT id, 'recording', title, description, thumbnail_url, category, min_tier, COALESCE(published_at, created_at)
           FROM recordings WHERE is_published) x
        ORDER BY published_at DESC LIMIT 6`,
    ),
    query(
      `SELECT count(*) FILTER (WHERE completed_at IS NOT NULL)::int AS completed, count(*)::int AS started
         FROM learning_progress WHERE user_id = $1`,
      [req.user.id],
    ),
  ]);

  const dashText = settings.dashboard || {};
  const welcomeTemplate = ctx.tier === 'vvip' ? dashText.vvipWelcome : ctx.tier === 'vip' ? dashText.vipWelcome : dashText.freeWelcome;

  res.json({
    user: publicUser(req.user),
    tier: ctx.tier,
    permissions: ctx.perms,
    texts: { ...dashText, welcome: personalize(welcomeTemplate || 'Welcome, {{name}}.', req.user) },
    onboarding: settings.onboarding || {},
    program: visibleProgram ? { ...programView(visibleProgram), image_url: visibleProgram.image_url } : null,
    schedule,
    community,
    plans,
    unreadNotifications: unread.rows[0].n,
    announcements: announcements.rows.map((a) => ({ ...a, title: personalize(a.title, req.user), body: personalize(a.body, req.user) })),
    welcomeVideos: videos,
    recentContent: recent.rows.map((r) => ({ ...r, locked: !ctx.can(r.min_tier, r.type === 'video' ? 'training_videos' : 'recordings') })),
    progress: progress.rows[0],
    serverTime: new Date().toISOString(),
  });
}));

router.get('/programs', ah(async (req, res) => {
  const { rows } = await query(
    `SELECT p.*, EXISTS (SELECT 1 FROM program_enrollments e WHERE e.program_id = p.id AND e.user_id = $1) AS enrolled
       FROM programs p WHERE p.status = 'published' ORDER BY p.start_at NULLS LAST`,
    [req.user.id],
  );
  res.json({ programs: rows.map((p) => ({ ...programView(p), image_url: p.image_url, enrolled: p.enrolled, is_featured: p.is_featured })) });
}));

router.post('/programs/:id/enroll', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const { rows } = await query(`SELECT id FROM programs WHERE id = $1 AND status = 'published'`, [id]);
  if (!rows.length) throw notFound('Program not found.');
  await ensureEnrolled(req.user.id, id);
  res.json({ enrolled: true });
}));

router.get('/programs/:id', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const { rows } = await query(`SELECT * FROM programs WHERE id = $1 AND status = 'published'`, [id]);
  if (!rows.length) throw notFound('Program not found.');
  res.json({ program: { ...programView(rows[0]), image_url: rows[0].image_url }, schedule: await programSchedule(id, req.access) });
}));

/** A single session. The meeting link is only returned to members allowed to join. */
router.get('/sessions/:id', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const { rows } = await query(
    `SELECT s.* FROM sessions s JOIN program_days d ON d.id = s.program_day_id JOIN programs p ON p.id = d.program_id
      WHERE s.id = $1 AND s.is_published AND p.status = 'published'`,
    [id],
  );
  const s = rows[0];
  if (!s) throw notFound('Session not found.');
  if (!req.access.can(s.min_tier, sessionPermission(s.min_tier))) {
    throw forbidden(`This is a ${s.min_tier.toUpperCase()} session. Upgrade your membership to join.`);
  }
  res.json({ session: s });
}));

/** Video and recording library. Locked items are listed without their URLs. */
router.get('/library', ah(async (req, res) => {
  const ctx = req.access;
  const [videos, recordings, progress] = await Promise.all([
    query(
      `SELECT v.id, v.title, v.description, v.video_url, v.thumbnail_url, v.link_url, v.link_label, v.extra_html, v.category, v.min_tier, v.created_at,
              v.program_day_id, d.day_number, d.title AS day_title
         FROM videos v LEFT JOIN program_days d ON d.id = v.program_day_id
        WHERE v.is_published AND v.slot IS NULL ORDER BY d.day_number NULLS LAST, v.sort_order, v.created_at`,
    ),
    query(
      `SELECT r.id, r.title, r.description, r.video_url, r.thumbnail_url, r.category, r.min_tier, r.duration_minutes,
              COALESCE(r.published_at, r.created_at) AS published_at, r.program_day_id, d.day_number, d.title AS day_title
         FROM recordings r LEFT JOIN program_days d ON d.id = r.program_day_id
        WHERE r.is_published ORDER BY d.day_number NULLS LAST, published_at DESC`,
    ),
    query('SELECT content_type, content_id, progress_pct, completed_at FROM learning_progress WHERE user_id = $1', [req.user.id]),
  ]);
  const prog = Object.fromEntries(progress.rows.map((p) => [`${p.content_type}:${p.content_id}`, p]));
  const withProgress = (type) => (item) => ({ ...item, type, progress: prog[`${type}:${item.id}`] || null });
  res.json({
    videos: videos.rows.map((v) => mediaView(v, ctx, 'training_videos', 'video_url')).map(withProgress('video')),
    recordings: recordings.rows.map((r) => mediaView(r, ctx, 'recordings', 'video_url')).map(withProgress('recording')),
  });
}));

const progressSchema = z.object({
  contentType: z.enum(['video', 'recording']),
  contentId: uuid,
  progressPct: z.number().int().min(0).max(100),
});

router.post('/progress', ah(async (req, res) => {
  const data = parse(progressSchema, req.body);
  const table = data.contentType === 'video' ? 'videos' : 'recordings';
  const { rows } = await query(`SELECT min_tier FROM ${table} WHERE id = $1 AND is_published`, [data.contentId]);
  if (!rows.length) throw notFound();
  if (!req.access.can(rows[0].min_tier, data.contentType === 'video' ? 'training_videos' : 'recordings')) throw forbidden();
  const { rows: saved } = await query(
    `INSERT INTO learning_progress (user_id, content_type, content_id, progress_pct, completed_at, updated_at)
     VALUES ($1, $2, $3, $4, CASE WHEN $4 >= 90 THEN now() END, now())
     ON CONFLICT (user_id, content_type, content_id) DO UPDATE
       SET progress_pct = GREATEST(learning_progress.progress_pct, EXCLUDED.progress_pct),
           completed_at = COALESCE(learning_progress.completed_at, EXCLUDED.completed_at), updated_at = now()
     RETURNING *`,
    [req.user.id, data.contentType, data.contentId, data.progressPct],
  );
  res.json({ progress: saved[0] });
}));

router.get('/resources', ah(async (req, res) => {
  const { rows } = await query(
    `SELECT x.id, x.title, x.description, x.file_url, x.file_type, x.min_tier, x.created_at, d.day_number, d.title AS day_title
       FROM resources x LEFT JOIN program_days d ON d.id = x.program_day_id
      WHERE x.is_published ORDER BY d.day_number NULLS LAST, x.created_at DESC`,
  );
  res.json({ resources: rows.map((r) => mediaView(r, req.access, 'resources', 'file_url')) });
}));

router.get('/assignments', ah(async (req, res) => {
  const ctx = req.access;
  const { rows } = await query(
    `SELECT a.id, a.title, a.instructions, a.due_at, a.min_tier, d.day_number, d.title AS day_title,
            s.id AS submission_id, s.content AS submission_content, s.link_url AS submission_link,
            s.status AS submission_status, s.feedback, s.submitted_at
       FROM assignments a
       LEFT JOIN program_days d ON d.id = a.program_day_id
       LEFT JOIN assignment_submissions s ON s.assignment_id = a.id AND s.user_id = $1
      WHERE a.is_published ORDER BY d.day_number NULLS LAST, a.due_at NULLS LAST`,
    [req.user.id],
  );
  res.json({
    canSubmit: ctx.has('assignments') && (await isFeatureEnabled('assignment_submissions')),
    assignments: rows.map((a) => {
      const allowed = ctx.can(a.min_tier, 'assignments');
      // Locked assignments show the title only, not the instructions.
      return allowed ? { ...a, locked: false } : { id: a.id, title: a.title, min_tier: a.min_tier, day_number: a.day_number, day_title: a.day_title, locked: true };
    }),
  });
}));

const submissionSchema = z.object({
  content: z.string().trim().max(10_000).optional().default(''),
  linkUrl: optUrl,
}).refine((d) => d.content || d.linkUrl, { message: 'Write your answer or add a link.' });

router.post('/assignments/:id/submit', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const data = parse(submissionSchema, req.body);
  if (!(await isFeatureEnabled('assignment_submissions'))) throw forbidden('Assignment submissions are closed.');
  const { rows } = await query('SELECT min_tier FROM assignments WHERE id = $1 AND is_published', [id]);
  if (!rows.length) throw notFound('Assignment not found.');
  if (!req.access.can(rows[0].min_tier, 'assignments')) throw forbidden('Upgrade to submit practical assignments.');
  const { rows: saved } = await query(
    `INSERT INTO assignment_submissions (assignment_id, user_id, content, link_url)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (assignment_id, user_id) DO UPDATE
       SET content = EXCLUDED.content, link_url = EXCLUDED.link_url, status = 'submitted', submitted_at = now()
     RETURNING *`,
    [id, req.user.id, data.content, data.linkUrl],
  );
  res.status(201).json({ submission: saved[0] });
}));

router.get('/questions', ah(async (req, res) => {
  const { rows } = await query(
    `SELECT q.id, q.question, q.answer, q.answered_at, q.created_at, s.title AS session_title
       FROM member_questions q LEFT JOIN sessions s ON s.id = q.session_id
      WHERE q.user_id = $1 ORDER BY q.created_at DESC`,
    [req.user.id],
  );
  res.json({
    canAsk: req.access.has('ask_questions') && (await isFeatureEnabled('member_questions')),
    questions: rows,
  });
}));

router.post('/questions', ah(async (req, res) => {
  const data = parse(z.object({
    question: z.string().trim().min(5, 'Please write your question').max(2000),
    sessionId: z.union([uuid, z.literal(''), z.null()]).optional(),
  }), req.body);
  if (!(await isFeatureEnabled('member_questions'))) throw forbidden('Questions are closed at the moment.');
  if (!req.access.has('ask_questions')) throw forbidden('Asking the team questions is a VIP benefit. Upgrade to ask.');
  const { rows } = await query(
    'INSERT INTO member_questions (user_id, session_id, question) VALUES ($1, $2, $3) RETURNING *',
    [req.user.id, data.sessionId || null, data.question],
  );
  res.status(201).json({ question: rows[0] });
}));

router.get('/notifications', ah(async (req, res) => {
  const { rows } = await query(
    `SELECT n.id, n.title, n.body, n.category, n.link_url, n.sent_at, un.read_at
       FROM user_notifications un JOIN notifications n ON n.id = un.notification_id
      WHERE un.user_id = $1 ORDER BY n.sent_at DESC NULLS LAST LIMIT 100`,
    [req.user.id],
  );
  res.json({
    notifications: rows.map((n) => ({ ...n, title: personalize(n.title, req.user), body: personalize(n.body, req.user) })),
  });
}));

router.post('/notifications/read-all', ah(async (req, res) => {
  await query('UPDATE user_notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL', [req.user.id]);
  res.json({ ok: true });
}));

router.post('/notifications/:id/read', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  await query(
    'UPDATE user_notifications SET read_at = COALESCE(read_at, now()) WHERE user_id = $1 AND notification_id = $2',
    [req.user.id, id],
  );
  res.json({ ok: true });
}));

/** Community links, filtered on the server by verified membership. */
router.get('/community', ah(async (req, res) => {
  res.json({ community: await communityFor(req.access) });
}));

router.get('/countdown', ah(async (_req, res) => {
  const p = await featuredProgram();
  res.json({
    program: p && p.status === 'published' ? { id: p.id, title: p.title, start_at: p.start_at, end_at: p.end_at, phase: programPhase(p) } : null,
    serverTime: new Date().toISOString(),
  });
}));

// ---------------------------------------------------------------- Scheduled video lessons
// Lists never contain a playable URL. The URL is only returned by /play, after every check passes.

router.get('/content', ah(async (req, res) => {
  const rows = await videosForMember(req.user, req.access.tier);
  const series = new Map();
  for (const v of rows) {
    if (!v.series_id) continue;
    const s = series.get(v.series_id) || { id: v.series_id, title: v.series_title, paused: v.series_status === 'paused', lessons: 0, available: 0, completed: 0 };
    s.lessons++;
    if (v.phase === 'available') s.available++;
    if (v.completed_at) s.completed++;
    series.set(v.series_id, s);
  }
  res.set('Cache-Control', 'no-store');
  res.json({ serverTime: new Date().toISOString(), items: rows.map(memberView), series: [...series.values()] });
}));

async function loadForMember(req) {
  const [v] = await videosForMember(req.user, req.access.tier, { videoId: parse(uuid, req.params.id) });
  // Content not meant for this member is reported as not found, so its existence is not revealed.
  if (!v) throw notFound('This content was not found.');
  return v;
}

router.get('/content/:id/play', ah(async (req, res) => {
  let v = await loadForMember(req);
  if (v.phase !== 'available') {
    throw new HttpError(v.phase === 'expired' ? 410 : 403, PHASE_MESSAGES[v.phase] || 'This content is not available.', { phase: v.phase });
  }
  const playback = await playbackFor(v.id);
  if (!playback) throw notFound('This video file is missing. Please contact support.');
  if (req.user.role !== 'super_admin') {
    await recordOpen(v.id, req.user.id, req.access.tier, playback.kind === 'external' ? 'external' : 'player');
    [v] = await videosForMember(req.user, req.access.tier, { videoId: v.id });
  }
  res.set('Cache-Control', 'no-store');
  res.json({ playback, video: memberView(v) });
}));

router.post('/content/:id/progress', ah(async (req, res) => {
  const { progressPct } = parse(z.object({ progressPct: z.number().int().min(0).max(100) }), req.body);
  const v = await loadForMember(req);
  if (v.phase !== 'available') throw new HttpError(v.phase === 'expired' ? 410 : 403, PHASE_MESSAGES[v.phase] || 'This content is not available.');
  res.json({ progress: await recordProgress(v.id, req.user.id, progressPct) });
}));

export default router;
