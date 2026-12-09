// Content & Video Management API (Super Admin only: mounted inside the admin router).
import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db/pool.js';
import { ah, badRequest, conflict, notFound, parse } from '../utils/http.js';
import { optImageUrl, optText, optUrl, optUuid, uuid } from '../utils/validators.js';
import { audit } from '../services/audit.js';
import {
  CONTENT_AUDIENCES, DEFAULT_TIMEZONE, ELIGIBLE_COUNT_SQL, PHASE_SQL, contentAnalytics, externalProvider, formatInZone,
  isValidTimeZone, kickContentJobs, playbackFor, rebuildJobs, zonedTimeToUtc,
} from '../services/content-videos.js';

const router = Router();

const TIMEZONES = [
  'Africa/Lagos', 'Africa/Accra', 'Africa/Nairobi', 'Africa/Johannesburg', 'Africa/Cairo', 'Europe/London', 'Europe/Paris',
  'Europe/Berlin', 'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'America/Toronto',
  'Asia/Dubai', 'Asia/Kolkata', 'Asia/Singapore', 'Asia/Tokyo', 'Australia/Sydney', 'UTC',
];

const timezone = z.string().trim().max(64).default(DEFAULT_TIMEZONE)
  .refine(isValidTimeZone, 'Unknown time zone');
const when = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a date'),
  hour: z.number().int().min(0).max(23),
  minute: z.number().int().min(0).max(59),
  timezone,
});
const toInstant = (w) => zonedTimeToUtc(w);

const videoSchema = z.object({
  title: z.string().trim().min(2, 'Enter a title').max(200),
  description: optText(5000),
  category: optText(80),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
  lessonNumber: z.number().int().min(0).max(100000).nullable().optional(),
  seriesId: optUuid,
  sourceType: z.enum(['upload', 'external']).default('upload'),
  mediaAssetId: optUuid,
  externalUrl: optUrl,
  thumbnailUrl: optImageUrl,
  coverUrl: optImageUrl,
  audiences: z.array(z.enum(CONTENT_AUDIENCES)).max(4).default([]),
  userIds: z.array(uuid).max(500).default([]),
  release: z.object({
    mode: z.enum(['now', 'schedule']).default('schedule'),
    date: z.string().optional(),
    hour: z.number().int().min(0).max(23).optional(),
    minute: z.number().int().min(0).max(59).optional(),
    timezone,
  }).default({ mode: 'schedule' }),
  expiry: z.object({
    mode: z.enum(['none', 'days', 'at']).default('none'),
    days: z.number().int().min(1).max(3650).optional(),
    at: when.optional(),
  }).default({ mode: 'none' }),
  accessWindowHours: z.number().int().min(1).max(8760).nullable().optional(),
  notifications: z.object({
    enabled: z.boolean().default(true),
    dashboard: z.boolean().default(true),
    email: z.boolean().default(true),
    push: z.boolean().default(true),
    atRelease: z.boolean().default(true),
    reminders: z.array(z.number().int().min(5).max(60 * 24 * 60)).max(10).default([1440, 60]),
  }).default({}),
  action: z.enum(['draft', 'publish']).default('draft'),
});

const confirmBody = z.object({ confirm: z.literal(true, { errorMap: () => ({ message: 'Please confirm this action.' }) }) });

async function loadVideo(id) {
  const { rows } = await query(
    `SELECT v.*, s.title AS series_title, s.status AS series_status, ${PHASE_SQL} AS phase, ${ELIGIBLE_COUNT_SQL} AS eligible,
            a.delivery_type, a.original_filename AS media_filename, a.bytes AS media_bytes, a.thumbnail_url AS media_thumbnail,
            (SELECT count(*) FROM content_video_views w WHERE w.video_id = v.id)::int AS opened,
            COALESCE((SELECT json_agg(json_build_object('id', u.id, 'full_name', u.full_name, 'email', u.email) ORDER BY u.full_name)
                        FROM content_video_members cm JOIN users u ON u.id = cm.user_id WHERE cm.video_id = v.id), '[]') AS members,
            COALESCE((SELECT json_agg(j ORDER BY j.run_at) FROM (SELECT kind, offset_minutes, run_at, status, recipients, last_error, attempts
                        FROM content_jobs WHERE video_id = v.id ORDER BY run_at DESC LIMIT 30) j), '[]') AS jobs
       FROM content_videos v
       LEFT JOIN content_series s ON s.id = v.series_id
       LEFT JOIN media_assets a ON a.id = v.media_asset_id
      WHERE v.id = $1`,
    [id],
  );
  if (!rows[0]) throw notFound('Video not found.');
  const v = rows[0];
  return {
    ...v,
    release_label: v.release_at ? formatInZone(v.release_at, v.release_timezone) : null,
    expires_label: v.expires_at ? formatInZone(v.expires_at, v.release_timezone) : null,
    protected: v.source_type === 'upload' ? v.delivery_type === 'authenticated' : false,
  };
}

/** Problems that stop a video from being published. */
async function publishProblems(row, userCount) {
  const problems = [];
  if (!row.audiences.length && !userCount) problems.push('Choose at least one audience or member.');
  if (row.source_type === 'upload') {
    if (!row.media_asset_id) problems.push('Upload a video or switch to an external link.');
  } else if (!row.external_url) {
    problems.push('Paste the video link.');
  }
  return problems;
}

/** Turns the form into database values. Times are converted from the chosen time zone to exact instants. */
async function toRow(d, existing = null) {
  let mediaAsset = null;
  if (d.sourceType === 'upload' && d.mediaAssetId) {
    const { rows } = await query(`SELECT id, kind, duration_seconds, thumbnail_url FROM media_assets WHERE id = $1`, [d.mediaAssetId]);
    if (!rows[0] || rows[0].kind !== 'video') throw badRequest('The selected file is not a video in the media library.');
    mediaAsset = rows[0];
  }
  let provider = null;
  if (d.sourceType === 'external' && d.externalUrl) {
    provider = externalProvider(d.externalUrl);
    if (!provider) throw badRequest('Use a YouTube, Vimeo, Loom or Google Drive link, or a direct https link to an .mp4, .webm or .m3u8 file.', { externalUrl: 'Not a supported video link' });
  }
  if (d.seriesId) {
    const { rowCount } = await query('SELECT 1 FROM content_series WHERE id = $1', [d.seriesId]);
    if (!rowCount) throw badRequest('That series no longer exists.');
  }

  const status = d.action === 'publish' ? 'published' : existing && existing.status !== 'draft' ? existing.status : 'draft';
  let releaseAt = existing?.release_at || null;
  if (d.release.mode === 'now' && d.action === 'publish') {
    // Keep the original release time when an already released video is re-saved.
    releaseAt = existing?.release_at && new Date(existing.release_at) <= new Date() ? existing.release_at : new Date();
  } else if (d.release.date !== undefined && d.release.hour !== undefined && d.release.minute !== undefined) {
    releaseAt = toInstant({ date: d.release.date, hour: d.release.hour, minute: d.release.minute, timezone: d.release.timezone });
    const unchanged = existing?.release_at && new Date(existing.release_at).getTime() === releaseAt.getTime();
    if (d.action === 'publish' && releaseAt <= new Date() && !unchanged) {
      throw badRequest('The release time is in the past. Choose a future time, or use Publish now.', { release: 'Choose a future time' });
    }
  } else if (d.action === 'publish' && !releaseAt) {
    throw badRequest('Choose a release date and time, or use Publish now.', { release: 'Required' });
  }

  let expiresAt = null;
  if (d.expiry.mode === 'days') {
    if (!d.expiry.days) throw badRequest('Enter the number of days.', { expiry: 'Required' });
    expiresAt = releaseAt ? new Date(new Date(releaseAt).getTime() + d.expiry.days * 86_400_000) : null;
  } else if (d.expiry.mode === 'at') {
    if (!d.expiry.at) throw badRequest('Choose the expiry date and time.', { expiry: 'Required' });
    expiresAt = toInstant(d.expiry.at);
    if (releaseAt && expiresAt <= new Date(releaseAt)) throw badRequest('The expiry must be after the release time.', { expiry: 'Too early' });
  }

  return {
    series_id: d.seriesId,
    lesson_number: d.lessonNumber ?? null,
    title: d.title,
    description: d.description,
    category: d.category,
    tags: [...new Set(d.tags)],
    source_type: d.sourceType,
    media_asset_id: d.sourceType === 'upload' ? d.mediaAssetId : null,
    external_url: d.sourceType === 'external' ? d.externalUrl : null,
    external_provider: provider,
    thumbnail_url: d.thumbnailUrl || mediaAsset?.thumbnail_url || null,
    cover_url: d.coverUrl,
    duration_seconds: mediaAsset?.duration_seconds ?? null,
    audiences: [...new Set(d.audiences)],
    status,
    release_at: releaseAt,
    release_timezone: d.release.timezone,
    expiry_mode: d.expiry.mode,
    expire_after_days: d.expiry.mode === 'days' ? d.expiry.days : null,
    expires_at: expiresAt,
    access_window_hours: d.accessWindowHours ?? null,
    notify_enabled: d.notifications.enabled,
    notify_dashboard: d.notifications.dashboard,
    notify_email: d.notifications.email,
    notify_push: d.notifications.push,
    notify_at_release: d.notifications.atRelease,
    reminder_minutes: [...new Set(d.notifications.reminders)].sort((a, b) => b - a),
  };
}

const COLUMNS = ['series_id', 'lesson_number', 'title', 'description', 'category', 'tags', 'source_type', 'media_asset_id',
  'external_url', 'external_provider', 'thumbnail_url', 'cover_url', 'duration_seconds', 'audiences', 'status', 'release_at',
  'release_timezone', 'expiry_mode', 'expire_after_days', 'expires_at', 'access_window_hours', 'notify_enabled',
  'notify_dashboard', 'notify_email', 'notify_push', 'notify_at_release', 'reminder_minutes'];

async function saveVideo(id, row, userIds, userId) {
  if (row.status === 'published') {
    const problems = await publishProblems(row, userIds.length);
    if (problems.length) throw badRequest(problems.join(' '));
  }
  if (userIds.length) {
    const { rows } = await query(`SELECT count(*)::int AS n FROM users WHERE id = ANY($1::uuid[])`, [userIds]);
    if (rows[0].n !== new Set(userIds).size) throw badRequest('One of the selected members no longer exists.');
  }
  const savedId = await withTransaction(async (client) => {
    let vid = id;
    if (id) {
      const sets = COLUMNS.map((c, i) => `${c} = $${i + 2}`).join(', ');
      const { rowCount } = await client.query(
        `UPDATE content_videos SET ${sets}, updated_by = $${COLUMNS.length + 2}, updated_at = now() WHERE id = $1`,
        [id, ...COLUMNS.map((c) => row[c]), userId],
      );
      if (!rowCount) throw notFound('Video not found.');
    } else {
      const { rows } = await client.query(
        `INSERT INTO content_videos (${COLUMNS.join(', ')}, created_by, updated_by, sort_order)
         VALUES (${COLUMNS.map((_, i) => `$${i + 1}`).join(', ')}, $${COLUMNS.length + 1}, $${COLUMNS.length + 1},
                 COALESCE((SELECT max(sort_order) + 1 FROM content_videos WHERE series_id IS NOT DISTINCT FROM $1), 0))
         RETURNING id`,
        [...COLUMNS.map((c) => row[c]), userId],
      );
      vid = rows[0].id;
    }
    await client.query('DELETE FROM content_video_members WHERE video_id = $1', [vid]);
    if (userIds.length) {
      await client.query(
        'INSERT INTO content_video_members (video_id, user_id) SELECT $1, unnest($2::uuid[]) ON CONFLICT DO NOTHING',
        [vid, [...new Set(userIds)]],
      );
    }
    return vid;
  });
  // A release moved into the future is not released any more.
  await query('UPDATE content_videos SET released_at = NULL WHERE id = $1 AND released_at IS NOT NULL AND release_at > now()', [savedId]);
  await rebuildJobs(savedId);
  kickContentJobs();
  return savedId;
}

// ---------------------------------------------------------------- Lists and details

router.get('/content-videos/meta', (_req, res) => {
  res.json({ timezones: TIMEZONES, defaultTimezone: DEFAULT_TIMEZONE, audiences: CONTENT_AUDIENCES });
});

router.get('/content-videos', ah(async (req, res) => {
  const params = [];
  const where = [];
  if (req.query.search) {
    params.push(`%${String(req.query.search).toLowerCase().slice(0, 100)}%`);
    where.push(`(lower(v.title) LIKE $${params.length} OR lower(COALESCE(v.category, '')) LIKE $${params.length} OR EXISTS (SELECT 1 FROM unnest(v.tags) t WHERE lower(t) LIKE $${params.length}))`);
  }
  if (req.query.seriesId) { params.push(parse(uuid, req.query.seriesId)); where.push(`v.series_id = $${params.length}`); }
  if (CONTENT_AUDIENCES.includes(req.query.audience)) { params.push(req.query.audience); where.push(`$${params.length} = ANY(v.audiences)`); }
  const phase = ['draft', 'scheduled', 'available', 'paused', 'locked', 'expired'].includes(req.query.phase) ? req.query.phase : null;
  const { rows } = await query(
    `SELECT * FROM (
       SELECT v.id, v.title, v.lesson_number, v.sort_order, v.category, v.tags, v.source_type, v.external_provider, v.thumbnail_url,
              v.audiences, v.status, v.manual_lock, v.release_at, v.release_timezone, v.expires_at, v.series_id, v.created_at,
              s.title AS series_title, ${PHASE_SQL} AS phase, ${ELIGIBLE_COUNT_SQL} AS eligible,
              (SELECT count(*) FROM content_video_members cm WHERE cm.video_id = v.id)::int AS member_count,
              (SELECT count(*) FROM content_video_views w WHERE w.video_id = v.id)::int AS opened
         FROM content_videos v LEFT JOIN content_series s ON s.id = v.series_id
         ${where.length ? `WHERE ${where.join(' AND ')}` : ''}) x
      ${phase ? `WHERE x.phase = '${phase}'` : ''}
      ORDER BY x.release_at DESC NULLS FIRST, x.created_at DESC`,
    params,
  );
  res.json({ items: rows.map((v) => ({ ...v, release_label: v.release_at ? formatInZone(v.release_at, v.release_timezone) : null })) });
}));

router.get('/content-videos/:id', ah(async (req, res) => {
  res.json({ video: await loadVideo(parse(uuid, req.params.id)) });
}));

/** Admin preview: the playable URL, without recording a view. */
router.get('/content-videos/:id/preview', ah(async (req, res) => {
  const v = await loadVideo(parse(uuid, req.params.id));
  const playback = await playbackFor(v.id);
  if (!playback) throw badRequest('This video has no file or link yet.');
  res.json({ playback, video: { id: v.id, title: v.title, thumbnail_url: v.thumbnail_url, phase: v.phase } });
}));

// ---------------------------------------------------------------- Create and edit

router.post('/content-videos', ah(async (req, res) => {
  const d = parse(videoSchema, req.body);
  const id = await saveVideo(null, await toRow(d), d.userIds, req.user.id);
  await audit(req, d.action === 'publish' ? 'content.published' : 'content.draft_saved', 'content_video', id, { title: d.title });
  res.status(201).json({ video: await loadVideo(id) });
}));

router.put('/content-videos/:id', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const d = parse(videoSchema, req.body);
  const { rows: [existing] } = await query('SELECT * FROM content_videos WHERE id = $1', [id]);
  if (!existing) throw notFound('Video not found.');
  await saveVideo(id, await toRow(d, existing), d.userIds, req.user.id);
  await audit(req, d.action === 'publish' && existing.status === 'draft' ? 'content.published' : 'content.updated', 'content_video', id, { title: d.title });
  res.json({ video: await loadVideo(id) });
}));

async function mutate(req, res, action, sql, params, { check, after } = {}) {
  const id = parse(uuid, req.params.id);
  const v = await loadVideo(id);
  if (check) check(v);
  await query(sql, [id, ...params]);
  if (after) await after(v);
  await rebuildJobs(id);
  kickContentJobs();
  await audit(req, action, 'content_video', id, { title: v.title });
  res.json({ video: await loadVideo(id) });
}

router.post('/content-videos/:id/publish-now', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const v = await loadVideo(id);
  const problems = await publishProblems(v, v.members.length);
  if (problems.length) throw badRequest(problems.join(' '));
  await mutate(req, res, 'content.published_now',
    `UPDATE content_videos SET status = 'published', release_at = now(),
            expires_at = CASE WHEN expiry_mode = 'days' THEN now() + make_interval(days => expire_after_days) ELSE expires_at END,
            updated_by = $2, updated_at = now() WHERE id = $1`, [req.user.id]);
}));

router.post('/content-videos/:id/schedule', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const { release } = parse(z.object({ release: when }), req.body);
  const at = toInstant(release);
  if (at <= new Date()) throw badRequest('Choose a future date and time.');
  const v = await loadVideo(id);
  const problems = await publishProblems(v, v.members.length);
  if (problems.length) throw badRequest(problems.join(' '));
  if (v.expiry_mode === 'at' && v.expires_at && new Date(v.expires_at) <= at) throw badRequest('The new release time is after the expiry. Change the expiry first.');
  await mutate(req, res, 'content.release_scheduled',
    `UPDATE content_videos SET status = 'published', release_at = $2, release_timezone = $3, released_at = NULL,
            expires_at = CASE WHEN expiry_mode = 'days' THEN $2::timestamptz + make_interval(days => expire_after_days) ELSE expires_at END,
            updated_by = $4, updated_at = now() WHERE id = $1`, [at, release.timezone, req.user.id]);
}));

router.post('/content-videos/:id/pause', ah((req, res) => mutate(req, res, 'content.release_paused',
  `UPDATE content_videos SET status = 'paused', updated_by = $2, updated_at = now() WHERE id = $1`, [req.user.id], {
    check: (v) => {
      if (v.status !== 'published') throw conflict('Only a scheduled release can be paused.');
      if (v.released_at || (v.release_at && new Date(v.release_at) <= new Date())) throw conflict('This video is already released. Use Lock content instead.');
    },
  })));

router.post('/content-videos/:id/resume', ah((req, res) => mutate(req, res, 'content.release_resumed',
  `UPDATE content_videos SET status = 'published', updated_by = $2, updated_at = now() WHERE id = $1`, [req.user.id], {
    check: (v) => { if (v.status !== 'paused') throw conflict('This release is not paused.'); },
  })));

router.post('/content-videos/:id/lock', ah((req, res) => mutate(req, res, 'content.locked',
  `UPDATE content_videos SET manual_lock = TRUE, updated_by = $2, updated_at = now() WHERE id = $1`, [req.user.id])));

router.post('/content-videos/:id/unlock', ah((req, res) => mutate(req, res, 'content.unlocked',
  `UPDATE content_videos SET manual_lock = FALSE, updated_by = $2, updated_at = now() WHERE id = $1`, [req.user.id])));

router.post('/content-videos/:id/expiry', ah(async (req, res) => {
  const d = parse(z.object({ mode: z.enum(['none', 'days', 'at']), days: z.number().int().min(1).max(3650).optional(), at: when.optional() }), req.body);
  const id = parse(uuid, req.params.id);
  const v = await loadVideo(id);
  let expiresAt = null;
  if (d.mode === 'days') {
    if (!d.days) throw badRequest('Enter the number of days.');
    expiresAt = v.release_at ? new Date(new Date(v.release_at).getTime() + d.days * 86_400_000) : null;
  } else if (d.mode === 'at') {
    if (!d.at) throw badRequest('Choose the expiry date and time.');
    expiresAt = toInstant(d.at);
    if (v.release_at && expiresAt <= new Date(v.release_at)) throw badRequest('The expiry must be after the release time.');
  }
  await mutate(req, res, d.mode === 'none' ? 'content.expiry_disabled' : 'content.expiry_changed',
    `UPDATE content_videos SET expiry_mode = $2, expire_after_days = $3, expires_at = $4, updated_by = $5, updated_at = now() WHERE id = $1`,
    [d.mode, d.mode === 'days' ? d.days : null, expiresAt, req.user.id]);
}));

router.post('/content-videos/:id/audience', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const d = parse(z.object({ audiences: z.array(z.enum(CONTENT_AUDIENCES)).max(4), userIds: z.array(uuid).max(500).default([]) }), req.body);
  const v = await loadVideo(id);
  if (v.status !== 'draft' && !d.audiences.length && !d.userIds.length) throw badRequest('Choose at least one audience or member.');
  await withTransaction(async (client) => {
    await client.query('UPDATE content_videos SET audiences = $2, updated_by = $3, updated_at = now() WHERE id = $1', [id, [...new Set(d.audiences)], req.user.id]);
    await client.query('DELETE FROM content_video_members WHERE video_id = $1', [id]);
    if (d.userIds.length) {
      await client.query('INSERT INTO content_video_members (video_id, user_id) SELECT $1, unnest($2::uuid[]) ON CONFLICT DO NOTHING', [id, [...new Set(d.userIds)]]);
    }
  });
  await audit(req, 'content.audience_changed', 'content_video', id, { audiences: d.audiences, members: d.userIds.length });
  res.json({ video: await loadVideo(id) });
}));

router.post('/content-videos/:id/duplicate', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const { rows } = await query(
    `INSERT INTO content_videos (${COLUMNS.join(', ')}, created_by, updated_by, sort_order)
     SELECT series_id, lesson_number, left(title || ' (copy)', 200), description, category, tags, source_type, media_asset_id,
            external_url, external_provider, thumbnail_url, cover_url, duration_seconds, audiences, 'draft', NULL,
            release_timezone, expiry_mode, expire_after_days, NULL, access_window_hours, notify_enabled, notify_dashboard,
            notify_email, notify_push, notify_at_release, reminder_minutes, $2, $2, sort_order + 1
       FROM content_videos WHERE id = $1 RETURNING id`,
    [id, req.user.id],
  );
  if (!rows[0]) throw notFound('Video not found.');
  await query('INSERT INTO content_video_members (video_id, user_id) SELECT $2, user_id FROM content_video_members WHERE video_id = $1', [id, rows[0].id]);
  await audit(req, 'content.duplicated', 'content_video', rows[0].id, { from: id });
  res.status(201).json({ video: await loadVideo(rows[0].id) });
}));

router.delete('/content-videos/:id', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  parse(confirmBody, req.body || {});
  const v = await loadVideo(id);
  await query('DELETE FROM content_videos WHERE id = $1', [id]);
  await audit(req, 'content.deleted', 'content_video', id, { title: v.title });
  res.json({ ok: true });
}));

// ---------------------------------------------------------------- Series

const seriesSchema = z.object({ title: z.string().trim().min(2).max(200), description: optText(3000), thumbnailUrl: optUrl });

router.get('/content-series', ah(async (_req, res) => {
  const { rows } = await query(
    `SELECT s.*, count(v.id)::int AS lessons,
            min(v.release_at) FILTER (WHERE v.status <> 'draft') AS first_release, max(v.release_at) FILTER (WHERE v.status <> 'draft') AS last_release
       FROM content_series s LEFT JOIN content_videos v ON v.series_id = s.id
      GROUP BY s.id ORDER BY s.created_at DESC`,
  );
  res.json({ items: rows });
}));

router.get('/content-series/:id', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const { rows: [series] } = await query('SELECT * FROM content_series WHERE id = $1', [id]);
  if (!series) throw notFound('Series not found.');
  const { rows: lessons } = await query(
    `SELECT v.id, v.title, v.lesson_number, v.sort_order, v.status, v.release_at, v.release_timezone, v.thumbnail_url, v.audiences,
            v.source_type, v.media_asset_id, v.external_url, ${PHASE_SQL} AS phase,
            (SELECT count(*) FROM content_video_members cm WHERE cm.video_id = v.id)::int AS member_count
       FROM content_videos v LEFT JOIN content_series s ON s.id = v.series_id
      WHERE v.series_id = $1 ORDER BY v.sort_order, v.lesson_number NULLS LAST, v.created_at`,
    [id],
  );
  res.json({
    series,
    lessons: lessons.map((l) => ({ ...l, release_label: l.release_at ? formatInZone(l.release_at, l.release_timezone) : null })),
  });
}));

router.post('/content-series', ah(async (req, res) => {
  const d = parse(seriesSchema, req.body);
  const { rows } = await query(
    'INSERT INTO content_series (title, description, thumbnail_url, created_by) VALUES ($1, $2, $3, $4) RETURNING *',
    [d.title, d.description, d.thumbnailUrl, req.user.id],
  );
  await audit(req, 'content_series.created', 'content_series', rows[0].id, { title: d.title });
  res.status(201).json({ series: rows[0] });
}));

router.put('/content-series/:id', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const d = parse(seriesSchema, req.body);
  const { rows } = await query(
    'UPDATE content_series SET title = $2, description = $3, thumbnail_url = $4, updated_at = now() WHERE id = $1 RETURNING *',
    [id, d.title, d.description, d.thumbnailUrl],
  );
  if (!rows[0]) throw notFound('Series not found.');
  await audit(req, 'content_series.updated', 'content_series', id);
  res.json({ series: rows[0] });
}));

router.delete('/content-series/:id', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  parse(confirmBody, req.body || {});
  const { rowCount } = await query('DELETE FROM content_series WHERE id = $1', [id]);
  if (!rowCount) throw notFound('Series not found.');
  await audit(req, 'content_series.deleted', 'content_series', id);
  res.json({ ok: true });
}));

router.post('/content-series/:id/order', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const { videoIds, renumber } = parse(z.object({ videoIds: z.array(uuid).min(1).max(500), renumber: z.boolean().default(true) }), req.body);
  await withTransaction(async (client) => {
    const { rows } = await client.query('SELECT id FROM content_videos WHERE series_id = $1', [id]);
    const inSeries = new Set(rows.map((r) => r.id));
    if (videoIds.length !== inSeries.size || !videoIds.every((v) => inSeries.has(v))) {
      throw badRequest('The list must contain every lesson in this series exactly once.');
    }
    for (let i = 0; i < videoIds.length; i++) {
      await client.query(
        `UPDATE content_videos SET sort_order = $2, lesson_number = CASE WHEN $3 THEN $2 + 1 ELSE lesson_number END, updated_at = now() WHERE id = $1`,
        [videoIds[i], i, renumber],
      );
    }
  });
  await audit(req, 'content_series.reordered', 'content_series', id);
  res.json({ ok: true });
}));

/** Drip schedule: releases the series' unreleased lessons one after another at a fixed interval. */
router.post('/content-series/:id/drip', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const d = parse(z.object({
    start: when,
    interval: z.enum(['daily', 'weekly', 'custom']),
    everyDays: z.number().int().min(0).max(365).optional(),
    everyHours: z.number().int().min(0).max(23).optional(),
  }), req.body);
  const stepMs = d.interval === 'daily' ? 86_400_000 : d.interval === 'weekly' ? 7 * 86_400_000
    : ((d.everyDays || 0) * 24 + (d.everyHours || 0)) * 3_600_000;
  if (stepMs <= 0) throw badRequest('Choose an interval of at least one hour.');
  const start = toInstant(d.start);
  if (start <= new Date()) throw badRequest('Choose a future start date and time.');

  const { rows: lessons } = await query(
    `SELECT v.*, (SELECT count(*) FROM content_video_members cm WHERE cm.video_id = v.id)::int AS member_count
       FROM content_videos v
      WHERE v.series_id = $1 AND v.released_at IS NULL AND NOT (v.status <> 'draft' AND v.release_at IS NOT NULL AND v.release_at <= now())
      ORDER BY v.sort_order, v.lesson_number NULLS LAST, v.created_at`,
    [id],
  );
  if (!lessons.length) throw badRequest('This series has no unreleased lessons.');
  const problems = [];
  for (const l of lessons) {
    const p = await publishProblems(l, l.member_count);
    if (p.length) problems.push(`"${l.title}": ${p.join(' ')}`);
  }
  if (problems.length) throw badRequest(`Finish these lessons first. ${problems.join(' ')}`);

  const schedule = [];
  for (let i = 0; i < lessons.length; i++) {
    const at = new Date(start.getTime() + i * stepMs);
    await query(
      `UPDATE content_videos SET status = 'published', release_at = $2, release_timezone = $3,
              expires_at = CASE WHEN expiry_mode = 'days' THEN $2::timestamptz + make_interval(days => expire_after_days) ELSE expires_at END,
              updated_by = $4, updated_at = now() WHERE id = $1`,
      [lessons[i].id, at, d.start.timezone, req.user.id],
    );
    await rebuildJobs(lessons[i].id);
    schedule.push({ id: lessons[i].id, title: lessons[i].title, release_at: at, release_label: formatInZone(at, d.start.timezone) });
  }
  kickContentJobs();
  await audit(req, 'content_series.drip_scheduled', 'content_series', id, { lessons: schedule.length, interval: d.interval });
  res.json({ schedule });
}));

router.post('/content-series/:id/pause', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  // Lessons already due stay available; only future releases wait.
  await query(`UPDATE content_videos SET released_at = now() WHERE series_id = $1 AND status = 'published' AND released_at IS NULL AND release_at <= now()`, [id]);
  const { rowCount } = await query(`UPDATE content_series SET status = 'paused', updated_at = now() WHERE id = $1 AND status = 'active'`, [id]);
  if (!rowCount) throw conflict('This series is already paused.');
  await audit(req, 'content_series.paused', 'content_series', id);
  res.json({ ok: true });
}));

router.post('/content-series/:id/resume', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const { rowCount } = await query(`UPDATE content_series SET status = 'active', updated_at = now() WHERE id = $1 AND status = 'paused'`, [id]);
  if (!rowCount) throw conflict('This series is not paused.');
  kickContentJobs();
  await audit(req, 'content_series.resumed', 'content_series', id);
  res.json({ ok: true });
}));

// ---------------------------------------------------------------- Analytics

router.get('/content-analytics', ah(async (req, res) => {
  const date = (v) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
  const from = date(req.query.from);
  const to = date(req.query.to);
  res.json(await contentAnalytics({
    videoId: req.query.videoId ? parse(uuid, req.query.videoId) : null,
    audience: CONTENT_AUDIENCES.includes(req.query.audience) ? req.query.audience : null,
    from: from ? zonedTimeToUtc({ date: from, hour: 0, minute: 0, timezone: DEFAULT_TIMEZONE }) : null,
    to: to ? new Date(zonedTimeToUtc({ date: to, hour: 0, minute: 0, timezone: DEFAULT_TIMEZONE }).getTime() + 86_400_000) : null,
  }));
}));

export default router;
