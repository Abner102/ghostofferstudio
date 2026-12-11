import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db/pool.js';
import { ah, badRequest, notFound, parse } from '../utils/http.js';
import { crudRouter } from '../utils/crud.js';
import { optDate, optDay, optImageUrl, optText, optUrl, optUuid, stringList, tier, uuid } from '../utils/validators.js';
import { audit } from '../services/audit.js';
import { sanitizeRich, sanitizeRichWithLinks } from '../services/cms.js';
import { audienceForTier, createNotification, notifyFromRule } from '../services/notifications.js';

const router = Router();

// ---------------------------------------------------------------- Programs

const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || 'program';

const programSchema = z.object({
  title: z.string().trim().min(2).max(200),
  slug: z.string().trim().max(80).regex(/^[a-z0-9-]*$/, 'Use lowercase letters, numbers and dashes').optional(),
  summary: optText(500),
  description: optText(50_000).transform((v) => sanitizeRich(v) || null),
  image_url: optUrl,
  start_at: optDate,
  end_at: optDate,
  status: z.enum(['draft', 'published', 'archived']).default('draft'),
  what_you_learn: stringList.default([]),
  tools: stringList.default([]),
  preparation: stringList.default([]),
  days: z.number().int().min(0).max(30).optional(),
});

const checkDates = (d) => {
  if (d.start_at && d.end_at && new Date(d.end_at) <= new Date(d.start_at)) {
    throw badRequest('The end date must be after the start date.', { end_at: 'Must be after the start' });
  }
};

router.get('/programs', ah(async (_req, res) => {
  const { rows } = await query(
    `SELECT p.*,
            (SELECT count(*)::int FROM program_days d WHERE d.program_id = p.id) AS day_count,
            (SELECT count(*)::int FROM program_enrollments e WHERE e.program_id = p.id) AS enrolled
       FROM programs p ORDER BY p.is_featured DESC, p.start_at DESC NULLS LAST, p.created_at DESC`,
  );
  res.json({ items: rows });
}));

router.post('/programs', ah(async (req, res) => {
  const data = parse(programSchema, req.body);
  checkDates(data);
  const slug = data.slug || `${slugify(data.title)}-${Date.now().toString(36)}`;
  const program = await withTransaction(async (client) => {
    const { rows } = await client.query(
      `INSERT INTO programs (title, slug, summary, description, image_url, start_at, end_at, status, what_you_learn, tools, preparation)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10::jsonb,$11::jsonb) RETURNING *`,
      [data.title, slug, data.summary, data.description, data.image_url, data.start_at, data.end_at, data.status,
        JSON.stringify(data.what_you_learn), JSON.stringify(data.tools), JSON.stringify(data.preparation)],
    );
    const dayCount = data.days ?? 4;
    for (let n = 1; n <= dayCount; n++) {
      await client.query('INSERT INTO program_days (program_id, day_number, title) VALUES ($1, $2, $3)', [rows[0].id, n, `Day ${n}`]);
    }
    return rows[0];
  });
  await audit(req, 'program.created', 'program', program.id, { title: program.title });
  res.status(201).json({ item: program });
}));

router.get('/programs/:id', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const { rows } = await query('SELECT * FROM programs WHERE id = $1', [id]);
  if (!rows.length) throw notFound('Program not found.');
  const [{ rows: days }, { rows: sessions }] = await Promise.all([
    query('SELECT * FROM program_days WHERE program_id = $1 ORDER BY day_number', [id]),
    query(
      `SELECT s.* FROM sessions s JOIN program_days d ON d.id = s.program_day_id
        WHERE d.program_id = $1 ORDER BY s.start_at NULLS LAST, s.created_at`,
      [id],
    ),
  ]);
  res.json({
    item: rows[0],
    days: days.map((d) => ({ ...d, sessions: sessions.filter((s) => s.program_day_id === d.id) })),
  });
}));

router.patch('/programs/:id', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const data = parse(programSchema.partial(), req.body);
  const { rows: before } = await query('SELECT * FROM programs WHERE id = $1', [id]);
  if (!before.length) throw notFound('Program not found.');
  checkDates({ start_at: data.start_at ?? before[0].start_at, end_at: data.end_at ?? before[0].end_at });
  const cols = ['title', 'slug', 'summary', 'description', 'image_url', 'start_at', 'end_at', 'status'];
  const jsonCols = ['what_you_learn', 'tools', 'preparation'];
  const sets = [];
  const params = [id];
  for (const c of cols) if (data[c] !== undefined) { params.push(data[c]); sets.push(`${c} = $${params.length}`); }
  for (const c of jsonCols) if (data[c] !== undefined) { params.push(JSON.stringify(data[c])); sets.push(`${c} = $${params.length}::jsonb`); }
  if (!sets.length) return res.json({ item: before[0] });
  const { rows } = await query(`UPDATE programs SET ${sets.join(', ')}, updated_at = now() WHERE id = $1 RETURNING *`, params);
  await audit(req, 'program.updated', 'program', id, { fields: Object.keys(data) });
  res.json({ item: rows[0] });
}));

/** Make this the program shown on the landing page, onboarding and the countdown. */
router.post('/programs/:id/feature', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  await withTransaction(async (client) => {
    const { rowCount } = await client.query('SELECT 1 FROM programs WHERE id = $1', [id]);
    if (!rowCount) throw notFound('Program not found.');
    await client.query('UPDATE programs SET is_featured = FALSE WHERE is_featured AND id <> $1', [id]);
    await client.query('UPDATE programs SET is_featured = TRUE, updated_at = now() WHERE id = $1', [id]);
  });
  await audit(req, 'program.featured', 'program', id);
  res.json({ ok: true });
}));

router.delete('/programs/:id', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const { rows } = await query('DELETE FROM programs WHERE id = $1 RETURNING title', [id]);
  if (!rows.length) throw notFound('Program not found.');
  await audit(req, 'program.deleted', 'program', id, { title: rows[0].title });
  res.json({ ok: true });
}));

// ---------------------------------------------------------------- Days

const daySchema = z.object({
  day_number: z.number().int().min(1).max(60),
  title: z.string().trim().min(1).max(200),
  description: optText(20_000),
  day_date: optDay,
  assignment_note: optText(5000),
});

router.post('/programs/:id/days', ah(async (req, res) => {
  const programId = parse(uuid, req.params.id);
  const data = parse(daySchema, req.body);
  const { rows } = await query(
    `INSERT INTO program_days (program_id, day_number, title, description, day_date, assignment_note)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
    [programId, data.day_number, data.title, data.description, data.day_date, data.assignment_note],
  );
  await audit(req, 'program_day.created', 'program_day', rows[0].id);
  res.status(201).json({ item: rows[0] });
}));

router.patch('/days/:id', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const data = parse(daySchema.partial(), req.body);
  const keys = Object.keys(data).filter((k) => data[k] !== undefined);
  if (!keys.length) throw badRequest('Nothing to update.');
  const { rows } = await query(
    `UPDATE program_days SET ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')}, updated_at = now() WHERE id = $1 RETURNING *`,
    [id, ...keys.map((k) => data[k])],
  );
  if (!rows.length) throw notFound();
  await audit(req, 'program_day.updated', 'program_day', id, { fields: keys });
  res.json({ item: rows[0] });
}));

router.delete('/days/:id', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const { rowCount } = await query('DELETE FROM program_days WHERE id = $1', [id]);
  if (!rowCount) throw notFound();
  await audit(req, 'program_day.deleted', 'program_day', id);
  res.json({ ok: true });
}));

// ---------------------------------------------------------------- Sessions, videos, recordings, resources, assignments

const sessionSchema = z.object({
  program_day_id: uuid,
  title: z.string().trim().min(2).max(200),
  description: optText(20_000),
  session_type: z.enum(['live', 'demonstration', 'qa', 'workshop']).default('live'),
  start_at: optDate,
  end_at: optDate,
  meeting_link: optUrl,
  min_tier: tier.default('free'),
  is_published: z.boolean().default(true),
});

router.use('/sessions', crudRouter({
  table: 'sessions',
  entity: 'session',
  schema: sessionSchema,
  order: 't.start_at NULLS LAST',
  beforeSave: (data, before) => {
    checkDates({ start_at: data.start_at ?? before?.start_at, end_at: data.end_at ?? before?.end_at });
    return data;
  },
}));

const contentFields = {
  program_id: optUuid,
  program_day_id: optUuid,
  session_id: optUuid,
  title: z.string().trim().min(2).max(200),
  description: optText(20_000),
  min_tier: tier,
  is_published: z.boolean(),
  media_asset_id: optUuid,
};

const videoSchema = z.object({
  ...contentFields,
  video_url: optUrl,
  thumbnail_url: optImageUrl,
  // Optional button shown under the video, e.g. a form or a product page.
  link_url: optUrl,
  link_label: optText(60),
  // Optional formatted text under the video, with any number of links.
  extra_html: optText(50_000).transform(sanitizeRichWithLinks),
  category: z.enum(['onboarding', 'training', 'demonstration', 'additional']).default('training'),
  min_tier: tier.default('free'),
  is_published: z.boolean().default(true),
  sort_order: z.number().int().min(0).max(10_000).default(0),
});

// Onboarding slot videos keep their slot; slots are fixed and cannot be created or deleted.
router.get('/videos/slots', ah(async (_req, res) => {
  const { rows } = await query(
    `SELECT * FROM videos WHERE slot IS NOT NULL
      ORDER BY array_position(ARRAY['intro_1','intro_2','program_intro','vip_welcome','vvip_welcome'], slot)`,
  );
  res.json({ items: rows });
}));

// Slot videos are edited with PATCH /videos/:id. Guard against deleting them.
router.delete('/videos/:id', ah(async (req, _res, next) => {
  const { rows } = await query('SELECT slot FROM videos WHERE id = $1', [parse(uuid, req.params.id)]);
  if (rows[0]?.slot) throw badRequest('Onboarding videos cannot be deleted. Replace the video or unpublish it instead.');
  next();
}));

router.use('/videos', crudRouter({
  table: 'videos',
  entity: 'video',
  schema: videoSchema,
  listSql: (where) => `SELECT t.*, d.day_number FROM videos t LEFT JOIN program_days d ON d.id = t.program_day_id
                        ${where ? `${where} AND` : 'WHERE'} t.slot IS NULL
                        ORDER BY d.day_number NULLS LAST, t.sort_order, t.created_at DESC`,
}));

const recordingSchema = z.object({
  ...contentFields,
  video_url: z.string().trim().url().max(2000).refine((v) => /^https?:\/\//i.test(v), 'Enter a full https:// link'),
  thumbnail_url: optImageUrl,
  category: optText(100),
  duration_minutes: z.number().int().min(0).max(1000).nullable().optional(),
  min_tier: tier.default('vip'),
  is_published: z.boolean().default(false),
});

async function recordingPublished(row, before) {
  if (!row.is_published || before?.is_published) return;
  await query('UPDATE recordings SET published_at = COALESCE(published_at, now()) WHERE id = $1', [row.id]);
  await notifyFromRule('recording_published', { title: row.title }, {
    audience: audienceForTier(row.min_tier),
    linkUrl: '/dashboard/library',
    triggerKey: `recording_published:${row.id}`,
  });
}

router.use('/recordings', crudRouter({
  table: 'recordings',
  entity: 'recording',
  schema: recordingSchema,
  listSql: (where) => `SELECT t.*, d.day_number FROM recordings t LEFT JOIN program_days d ON d.id = t.program_day_id
                        ${where} ORDER BY t.created_at DESC`,
  afterSave: recordingPublished,
}));

const resourceSchema = z.object({
  ...contentFields,
  file_url: z.string().trim().max(2000).refine((v) => /^https?:\/\//i.test(v), 'Enter a full https:// link'),
  file_type: optText(40),
  min_tier: tier.default('vip'),
  is_published: z.boolean().default(true),
});

router.use('/resources', crudRouter({
  table: 'resources',
  entity: 'resource',
  schema: resourceSchema,
  listSql: (where) => `SELECT t.*, d.day_number FROM resources t LEFT JOIN program_days d ON d.id = t.program_day_id
                        ${where} ORDER BY t.created_at DESC`,
}));

const assignmentSchema = z.object({
  program_id: optUuid,
  program_day_id: optUuid,
  title: z.string().trim().min(2).max(200),
  instructions: optText(20_000),
  due_at: optDate,
  min_tier: tier.default('vip'),
  is_published: z.boolean().default(true),
});

router.use('/assignments', crudRouter({
  table: 'assignments',
  entity: 'assignment',
  schema: assignmentSchema,
  listSql: (where) => `SELECT t.*, d.day_number,
                              (SELECT count(*)::int FROM assignment_submissions s WHERE s.assignment_id = t.id) AS submissions
                         FROM assignments t LEFT JOIN program_days d ON d.id = t.program_day_id
                        ${where} ORDER BY t.created_at DESC`,
}));

// ---------------------------------------------------------------- Submissions and questions

router.get('/submissions', ah(async (_req, res) => {
  const { rows } = await query(
    `SELECT s.*, a.title AS assignment_title, u.full_name, u.email
       FROM assignment_submissions s JOIN assignments a ON a.id = s.assignment_id JOIN users u ON u.id = s.user_id
      ORDER BY s.submitted_at DESC LIMIT 500`,
  );
  res.json({ items: rows });
}));

router.patch('/submissions/:id', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const { feedback } = parse(z.object({ feedback: z.string().trim().min(1).max(5000) }), req.body);
  const { rows } = await query(
    `UPDATE assignment_submissions SET feedback = $2, status = 'reviewed', reviewed_at = now() WHERE id = $1
     RETURNING *, (SELECT title FROM assignments WHERE id = assignment_id) AS assignment_title`,
    [id, feedback],
  );
  if (!rows.length) throw notFound();
  await createNotification({
    title: 'Feedback on your assignment',
    body: `The team reviewed your submission for "${rows[0].assignment_title}". Open Assignments to read the feedback.`,
    category: 'assignment', audience: 'user', targetUserId: rows[0].user_id, linkUrl: '/dashboard/assignments', createdBy: req.user.id, sendPush: true,
  });
  await audit(req, 'submission.reviewed', 'assignment_submission', id);
  res.json({ item: rows[0] });
}));

router.get('/questions', ah(async (_req, res) => {
  const { rows } = await query(
    `SELECT q.*, u.full_name, u.email, s.title AS session_title, COALESCE(m.tier, 'free') AS tier
       FROM member_questions q JOIN users u ON u.id = q.user_id
       LEFT JOIN memberships m ON m.user_id = u.id LEFT JOIN sessions s ON s.id = q.session_id
      ORDER BY (q.answer IS NULL) DESC, q.created_at DESC LIMIT 500`,
  );
  res.json({ items: rows });
}));

router.patch('/questions/:id', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const { answer } = parse(z.object({ answer: z.string().trim().min(1).max(10_000) }), req.body);
  const { rows } = await query(
    `UPDATE member_questions SET answer = $2, answered_by = $3, answered_at = now() WHERE id = $1 RETURNING *`,
    [id, answer, req.user.id],
  );
  if (!rows.length) throw notFound();
  await createNotification({
    title: 'The team answered your question',
    body: answer.length > 300 ? `${answer.slice(0, 300)}…` : answer,
    category: 'question', audience: 'user', targetUserId: rows[0].user_id, linkUrl: '/dashboard/questions', createdBy: req.user.id, sendPush: true,
  });
  await audit(req, 'question.answered', 'member_question', id);
  res.json({ item: rows[0] });
}));

export default router;
