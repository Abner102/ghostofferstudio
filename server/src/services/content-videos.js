// Scheduled video lessons: audiences, release phases, signed playback, the persistent job queue
// for release notifications and reminders, and real view analytics.
// The database clock (now()) is the source of truth for every release and expiry decision.
import { v2 as cloudinary } from 'cloudinary';
import { config } from '../config.js';
import { deliverPush } from './push.js';
import { query } from '../db/pool.js';
import { sendEmail } from './email.js';
import { renderCampaign } from './campaigns.js';
import { cloudinaryConfigured } from './cloudinary.js';
import { isFeatureEnabled } from './settings.js';

export const CONTENT_AUDIENCES = ['everyone', 'free', 'vip', 'vvip'];
export const DEFAULT_TIMEZONE = 'Africa/Lagos';
const JOB_RETRY_MINUTES = 2;
const JOB_MAX_ATTEMPTS = 5;

// ---------------------------------------------------------------- Time zones

export function isValidTimeZone(tz) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function zoneOffsetMs(utcMs, timeZone) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(new Date(utcMs)).map((p) => [p.type, p.value]),
  );
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}

/**
 * Converts a wall-clock time in a time zone ("15 Dec 2026, 20:00, Africa/Lagos") to an exact UTC instant.
 * Checked twice so it is right across daylight-saving changes.
 */
export function zonedTimeToUtc({ date, hour, minute, timezone }) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date || ''));
  if (!m) throw new Error('Invalid date');
  const local = Date.UTC(+m[1], +m[2] - 1, +m[3], Number(hour), Number(minute), 0);
  let utc = local - zoneOffsetMs(local, timezone);
  utc = local - zoneOffsetMs(utc, timezone);
  return new Date(utc);
}

/** "Tuesday, 15 December 2026 at 8:00 PM WAT" in the video's own time zone. */
export function formatInZone(value, timeZone = DEFAULT_TIMEZONE) {
  if (!value) return 'to be announced';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true, timeZoneName: 'short',
  }).format(new Date(value));
}

// ---------------------------------------------------------------- External video links

const PROVIDERS = [
  ['youtube', /(^|\.)youtube\.com$|^youtu\.be$/],
  ['vimeo', /(^|\.)vimeo\.com$/],
  ['loom', /(^|\.)loom\.com$/],
  ['google_drive', /^drive\.google\.com$/],
];

/** Which permitted provider a link belongs to, or null. Direct https video files are allowed too. */
export function externalProvider(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:') return null;
  const host = u.hostname.replace(/^www\./, '').toLowerCase();
  for (const [name, re] of PROVIDERS) if (re.test(host)) return name;
  if (/\.(mp4|webm|m3u8|mov)$/i.test(u.pathname)) return 'file';
  return null;
}

// ---------------------------------------------------------------- SQL building blocks

// A suspended membership counts as Free, exactly like access control. VVIP means an active VVIP membership,
// which only exists after Super Admin activation (or a verified payment while VVIP sales are open).
export const EFFECTIVE_TIER = `(CASE WHEN m.status = 'active' THEN COALESCE(m.tier, 'free') ELSE 'free' END)`;

/** Phase of video v (joined with series s), decided by the database clock. */
export const PHASE_SQL = `(CASE
  WHEN v.status = 'draft' THEN 'draft'
  WHEN v.manual_lock THEN 'locked'
  WHEN v.release_at IS NULL OR NOT (v.release_at <= now() AND (v.released_at IS NOT NULL OR (v.status <> 'paused' AND COALESCE(s.status, 'active') <> 'paused')))
    THEN CASE WHEN v.status = 'paused' OR s.status = 'paused' THEN 'paused' ELSE 'scheduled' END
  WHEN v.expires_at IS NOT NULL AND v.expires_at <= now() THEN 'expired'
  ELSE 'available' END)`;

/** True when user u (with membership m) is in the audience of video v. */
const ELIGIBLE_USER_SQL = `('everyone' = ANY(v.audiences) OR ${EFFECTIVE_TIER} = ANY(v.audiences)
  OR EXISTS (SELECT 1 FROM content_video_members cm WHERE cm.video_id = v.id AND cm.user_id = u.id))`;

export const ELIGIBLE_COUNT_SQL = `(SELECT count(*) FROM users u LEFT JOIN memberships m ON m.user_id = u.id
  WHERE u.is_active AND u.role = 'member' AND ${ELIGIBLE_USER_SQL})::int`;

// ---------------------------------------------------------------- Member access

/**
 * Videos a member may see (any phase except draft), with their phase and the member's own view record.
 * Super Admins see everything.
 */
export async function videosForMember(user, tier, { videoId = null } = {}) {
  const admin = user.role === 'super_admin';
  const { rows } = await query(
    `SELECT v.id, v.series_id, v.lesson_number, v.sort_order, v.title, v.description, v.category, v.tags, v.source_type,
            v.external_provider, v.thumbnail_url, v.cover_url, v.duration_seconds, v.audiences, v.release_at, v.release_timezone,
            v.expires_at, v.access_window_hours, v.created_at,
            s.title AS series_title, s.status AS series_status, ${PHASE_SQL} AS phase, now() AS db_now,
            w.first_opened_at, w.last_opened_at, w.progress_pct, w.completed_at, w.source AS view_source,
            EXISTS (SELECT 1 FROM content_video_members cm WHERE cm.video_id = v.id AND cm.user_id = $1) AS personal
       FROM content_videos v
       LEFT JOIN content_series s ON s.id = v.series_id
       LEFT JOIN content_video_views w ON w.video_id = v.id AND w.user_id = $1
      WHERE v.status <> 'draft'
        AND ($3::boolean OR 'everyone' = ANY(v.audiences) OR $2 = ANY(v.audiences)
             OR EXISTS (SELECT 1 FROM content_video_members cm WHERE cm.video_id = v.id AND cm.user_id = $1))
        AND ($4::uuid IS NULL OR v.id = $4)
      ORDER BY v.series_id NULLS LAST, v.sort_order, v.lesson_number NULLS LAST, v.release_at NULLS LAST, v.created_at`,
    [user.id, tier, admin, videoId],
  );
  return rows.map(applyPersonalWindow);
}

/** "Limited access after first opening": the member's own window can end before the video's expiry. */
function applyPersonalWindow(v) {
  let personalExpiresAt = null;
  if (v.access_window_hours && v.first_opened_at) {
    personalExpiresAt = new Date(new Date(v.first_opened_at).getTime() + v.access_window_hours * 3_600_000);
    if (v.phase === 'available' && personalExpiresAt <= new Date(v.db_now)) v.phase = 'expired';
  }
  return { ...v, personal_expires_at: personalExpiresAt };
}

/** What a member's browser receives. Never contains a playable URL. */
export function memberView(v) {
  return {
    id: v.id,
    series_id: v.series_id,
    series_title: v.series_title,
    lesson_number: v.lesson_number,
    title: v.title,
    description: v.description,
    category: v.category,
    tags: v.tags,
    thumbnail_url: v.thumbnail_url,
    cover_url: v.cover_url,
    duration_seconds: v.duration_seconds ? Number(v.duration_seconds) : null,
    source_type: v.source_type,
    external_provider: v.external_provider,
    phase: v.phase,
    release_at: ['scheduled', 'available', 'expired'].includes(v.phase) ? v.release_at : null,
    release_timezone: v.release_timezone,
    release_label: v.phase === 'scheduled' ? formatInZone(v.release_at, v.release_timezone) : null,
    expires_at: v.phase === 'available' ? (minDate(v.expires_at, v.personal_expires_at)) : null,
    access_window_hours: v.access_window_hours,
    personal: v.personal,
    progress: v.first_opened_at
      ? { opened_at: v.first_opened_at, progress_pct: v.progress_pct, completed_at: v.completed_at, source: v.view_source }
      : null,
  };
}

const minDate = (a, b) => (a && b ? (new Date(a) < new Date(b) ? a : b) : a || b || null);

export const PHASE_MESSAGES = {
  scheduled: 'This content has not been released yet.',
  paused: 'The release of this content is paused.',
  locked: 'This content is locked at the moment.',
  expired: 'THIS CONTENT IS NO LONGER AVAILABLE.',
};

/** The URL to play a video. Private Cloudinary videos get a signed delivery URL. */
export async function playbackFor(videoId) {
  const { rows: [v] } = await query(
    `SELECT v.source_type, v.external_url, v.external_provider, a.public_id, a.format, a.url, a.delivery_type
       FROM content_videos v LEFT JOIN media_assets a ON a.id = v.media_asset_id WHERE v.id = $1`,
    [videoId],
  );
  if (!v) return null;
  if (v.source_type === 'external') {
    return { kind: 'external', provider: v.external_provider, url: v.external_url, protected: false };
  }
  if (!v.public_id) return null;
  if (v.delivery_type === 'authenticated' && cloudinaryConfigured()) {
    const url = cloudinary.url(v.public_id, {
      resource_type: 'video', type: 'authenticated', sign_url: true, secure: true, format: v.format || 'mp4',
    });
    return { kind: 'upload', provider: 'cloudinary', url, protected: true };
  }
  return { kind: 'upload', provider: 'cloudinary', url: v.url, protected: false };
}

// ---------------------------------------------------------------- Job queue

/**
 * Re-creates the pending notification jobs for a video after it is saved, scheduled, paused or resumed.
 * Jobs that already ran keep their dedupe key, so the same release never notifies twice.
 */
export async function rebuildJobs(videoId) {
  await query(`DELETE FROM content_jobs WHERE video_id = $1 AND status = 'pending'`, [videoId]);
  const { rows: [v] } = await query('SELECT * FROM content_videos WHERE id = $1', [videoId]);
  if (!v || v.status !== 'published' || !v.release_at) return 0;
  const ts = new Date(v.release_at).getTime();
  const jobs = [['release', 0, v.release_at, `release:${v.id}:${ts}`]];
  if (v.notify_enabled) {
    for (const mins of new Set(v.reminder_minutes || [])) {
      const runAt = new Date(ts - mins * 60_000);
      if (runAt > new Date()) jobs.push(['reminder', mins, runAt, `reminder:${v.id}:${mins}:${ts}`]);
    }
  }
  let created = 0;
  for (const [kind, offset, runAt, key] of jobs) {
    const r = await query(
      `INSERT INTO content_jobs (video_id, kind, offset_minutes, for_release_at, run_at, dedupe_key)
       VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (dedupe_key) DO NOTHING`,
      [v.id, kind, offset, v.release_at, runAt, key],
    );
    created += r.rowCount;
  }
  return created;
}

const humanOffset = (mins) => {
  if (mins % 1440 === 0) return `${mins / 1440} day${mins === 1440 ? '' : 's'}`;
  if (mins % 60 === 0) return `${mins / 60} hour${mins === 60 ? '' : 's'}`;
  return `${mins} minutes`;
};

const TIER_MESSAGE = {
  free: 'This lesson is included in your free membership.',
  vip: 'As a VIP member, you have full access to this lesson.',
  vvip: 'As a VVIP member, you have full access to this lesson.',
  personal: 'This lesson has been shared with you personally.',
};

/**
 * Sends one release or reminder notification to every eligible member: dashboard inbox and/or email.
 * Safe to run again after a crash: inbox rows are unique and emails go only to people not yet emailed.
 */
async function notifyEligible(v, job) {
  const isRelease = job.kind === 'release';
  const when = formatInZone(v.release_at, v.release_timezone);
  const title = isRelease ? `Now available: ${v.title}` : `Coming in ${humanOffset(job.offset_minutes)}: ${v.title}`;
  const intro = isRelease
    ? `{{name}}, "${v.title}" is now available in your dashboard.`
    : `{{name}}, "${v.title}" will be released on ${when}.`;
  const body = [intro, v.description ? v.description.slice(0, 600) : null].filter(Boolean).join('\n\n');

  const { rows: inserted } = await query(
    `INSERT INTO notifications (title, body, category, link_url, audience, send_email, status, trigger_key, scheduled_for,
                                send_push, push_category, image_url)
     VALUES ($1, $2, $3, '/dashboard/videos', 'custom', $4, 'sending', $5, now(), $6, 'offers', $7)
     ON CONFLICT (trigger_key) DO NOTHING RETURNING *`,
    [title, body, isRelease ? 'content_release' : 'content_reminder', v.notify_email, job.dedupe_key,
      Boolean(v.notify_push), v.cover_url || v.thumbnail_url || null],
  );
  let n = inserted[0];
  if (!n) {
    n = (await query('SELECT * FROM notifications WHERE trigger_key = $1', [job.dedupe_key])).rows[0];
    if (n.status === 'sent') return n.recipients;
  }

  const { rows: people } = await query(
    `SELECT u.id, u.full_name, lower(u.email) AS email, u.email_opt_in, ${EFFECTIVE_TIER} AS tier,
            EXISTS (SELECT 1 FROM content_video_members cm WHERE cm.video_id = v.id AND cm.user_id = u.id) AS personal,
            EXISTS (SELECT 1 FROM email_suppressions es WHERE es.email = lower(u.email)) AS suppressed
       FROM content_videos v
       JOIN users u ON u.is_active AND u.role = 'member'
       LEFT JOIN memberships m ON m.user_id = u.id
      WHERE v.id = $1 AND ${ELIGIBLE_USER_SQL}`,
    [v.id],
  );

  if (v.notify_dashboard && people.length) {
    await query(
      `INSERT INTO user_notifications (notification_id, user_id) SELECT $1, unnest($2::uuid[]) ON CONFLICT DO NOTHING`,
      [n.id, people.map((p) => p.id)],
    );
  }

  // Push to everyone eligible for this video (each member's push categories are checked in deliverPush).
  if (v.notify_push && people.length) await deliverPush(n, people.map((p) => p.id));

  if (v.notify_email && people.length && (await isFeatureEnabled('email_notifications'))) {
    const { rows: done } = await query(
      'SELECT DISTINCT user_id FROM email_logs WHERE notification_id = $1 AND user_id IS NOT NULL',
      [n.id],
    );
    const already = new Set(done.map((d) => d.user_id));
    // Release emails are member updates, so unsubscribe and email preferences are respected.
    const targets = people.filter((p) => p.email_opt_in && !p.suppressed && !already.has(p.id));
    const cta = `${config.frontendUrl}/dashboard/videos`;
    for (let i = 0; i < targets.length; i += 5) {
      await Promise.all(targets.slice(i, i + 5).map((p) => {
        const tierLine = p.personal && !CONTENT_AUDIENCES.some((a) => (a === 'everyone' || a === p.tier) && v.audiences.includes(a))
          ? TIER_MESSAGE.personal : TIER_MESSAGE[p.tier];
        const paragraphs = [
          intro,
          v.description ? v.description.slice(0, 1200) : null,
          isRelease ? `Released: ${when}` : `Release time: ${when}`,
          tierLine,
        ].filter(Boolean);
        const msg = renderCampaign({
          subject: title,
          heading: title,
          preheader: isRelease ? 'Your new lesson is ready.' : `Your next lesson unlocks on ${when}.`,
          body_html: paragraphs.map((t) => `<p>${escapeHtml(t)}</p>`).join(''),
          cta_label: isRelease ? 'Watch now' : 'Open my dashboard',
          cta_url: cta,
        }, { name: p.full_name, email: p.email });
        return sendEmail({
          to: p.email, subject: msg.subject, text: msg.text, html: msg.html, headers: msg.headers,
          userId: p.id, notificationId: n.id, template: n.category,
        });
      }));
    }
  }

  await query(`UPDATE notifications SET status = 'sent', sent_at = now(), recipients = $2 WHERE id = $1`, [n.id, people.length]);
  return people.length;
}

const escapeHtml = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

let working = false;

/**
 * Runs due content jobs. Called by the scheduler every minute, by POST /api/cron/tick, and right after
 * "Publish now". Jobs are rows in the database, so nothing is lost when the server restarts.
 */
export async function processContentJobs() {
  if (working) return { busy: true };
  working = true;
  const summary = { done: 0, skipped: 0, failed: 0, retried: 0, recovered: 0 };
  try {
    // A job cut off by a restart goes back in the queue. Re-running it cannot double-notify (see notifyEligible).
    summary.recovered = (await query(
      `UPDATE content_jobs SET status = 'pending', run_at = now()
        WHERE status = 'running' AND started_at < now() - interval '10 minutes'`,
    )).rowCount;
    // Reminders held back by a pause are dropped once the release time has passed.
    summary.skipped += (await query(
      `UPDATE content_jobs SET status = 'skipped', finished_at = now(), last_error = 'The release time passed before this reminder could be sent.'
        WHERE status = 'pending' AND kind = 'reminder' AND for_release_at <= now()`,
    )).rowCount;

    const { rows: jobs } = await query(
      `UPDATE content_jobs SET status = 'running', attempts = attempts + 1, started_at = now()
        WHERE id IN (
          SELECT j.id FROM content_jobs j
            JOIN content_videos v ON v.id = j.video_id
            LEFT JOIN content_series s ON s.id = v.series_id
           WHERE j.status = 'pending' AND j.run_at <= now()
             AND v.status = 'published' AND NOT v.manual_lock AND COALESCE(s.status, 'active') = 'active'
           ORDER BY j.run_at LIMIT 25
           FOR UPDATE OF j SKIP LOCKED)
        RETURNING *`,
    );
    for (const job of jobs) {
      try {
        const { rows: [v] } = await query('SELECT * FROM content_videos WHERE id = $1', [job.video_id]);
        if (!v || !v.release_at || new Date(v.release_at).getTime() !== new Date(job.for_release_at).getTime()) {
          await query(`UPDATE content_jobs SET status = 'skipped', finished_at = now(), last_error = 'The release time was changed.' WHERE id = $1`, [job.id]);
          summary.skipped++;
          continue;
        }
        let recipients = 0;
        if (job.kind === 'release') {
          await query('UPDATE content_videos SET released_at = COALESCE(released_at, now()) WHERE id = $1', [v.id]);
          if (v.notify_enabled && v.notify_at_release && (v.notify_dashboard || v.notify_email || v.notify_push)) recipients = await notifyEligible(v, job);
        } else if (v.notify_enabled && (v.notify_dashboard || v.notify_email || v.notify_push)) {
          recipients = await notifyEligible(v, job);
        }
        await query(`UPDATE content_jobs SET status = 'done', finished_at = now(), recipients = $2, last_error = NULL WHERE id = $1`, [job.id, recipients]);
        summary.done++;
      } catch (err) {
        console.error('[content-jobs]', job.id, err.message);
        const retry = job.attempts < JOB_MAX_ATTEMPTS;
        await query(
          `UPDATE content_jobs SET status = $2, last_error = $3, run_at = now() + make_interval(mins => $4),
                  finished_at = CASE WHEN $2 = 'failed' THEN now() END WHERE id = $1`,
          [job.id, retry ? 'pending' : 'failed', String(err.message).slice(0, 500), JOB_RETRY_MINUTES],
        );
        if (retry) summary.retried++; else summary.failed++;
      }
    }
    return summary;
  } finally {
    working = false;
  }
}

export function kickContentJobs() {
  setImmediate(() => processContentJobs().catch((err) => console.error('[content-jobs]', err.message)));
}

export async function waitForContentJobs() {
  while (working) await new Promise((r) => setTimeout(r, 20));
}

// ---------------------------------------------------------------- Views and progress

export async function recordOpen(videoId, userId, tier, source) {
  await query(
    `INSERT INTO content_video_views (video_id, user_id, tier_at_open, source)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (video_id, user_id) DO UPDATE
       SET last_opened_at = now(), open_count = content_video_views.open_count + 1`,
    [videoId, userId, tier, source],
  );
}

export async function recordProgress(videoId, userId, pct) {
  const { rows } = await query(
    `UPDATE content_video_views
        SET progress_pct = GREATEST(COALESCE(progress_pct, 0), $3),
            completed_at = COALESCE(completed_at, CASE WHEN $3 >= 90 THEN now() END),
            last_opened_at = now()
      WHERE video_id = $1 AND user_id = $2 AND source = 'player'
      RETURNING progress_pct, completed_at`,
    [videoId, userId, pct],
  );
  return rows[0] || null;
}

// ---------------------------------------------------------------- Analytics

/** Real numbers only: opens come from the play endpoint, progress only from our own player. */
export async function contentAnalytics({ videoId = null, audience = null, from = null, to = null } = {}) {
  const viewFilter = `($2::timestamptz IS NULL OR w.first_opened_at >= $2) AND ($3::timestamptz IS NULL OR w.first_opened_at < $3)`;
  const [{ rows: [totals] }, { rows: videos }, { rows: [unique] }] = await Promise.all([
    query(
      `SELECT count(*)::int AS total,
              count(*) FILTER (WHERE phase = 'draft')::int AS drafts,
              count(*) FILTER (WHERE phase = 'scheduled')::int AS scheduled,
              count(*) FILTER (WHERE phase = 'available')::int AS published,
              count(*) FILTER (WHERE phase IN ('locked', 'paused'))::int AS locked,
              count(*) FILTER (WHERE phase = 'expired')::int AS expired,
              count(*) FILTER (WHERE source_type = 'upload')::int AS uploaded,
              count(*) FILTER (WHERE source_type = 'external')::int AS external
         FROM (SELECT v.source_type, ${PHASE_SQL} AS phase FROM content_videos v LEFT JOIN content_series s ON s.id = v.series_id) x`,
    ),
    query(
      `SELECT v.id, v.title, v.lesson_number, v.source_type, v.external_provider, v.audiences, v.release_at, v.created_at,
              s.title AS series_title, ${PHASE_SQL} AS phase, ${ELIGIBLE_COUNT_SQL} AS eligible,
              count(w.user_id) FILTER (WHERE ${viewFilter})::int AS opened,
              COALESCE(sum(w.open_count) FILTER (WHERE ${viewFilter}), 0)::int AS opens,
              count(w.user_id) FILTER (WHERE ${viewFilter} AND w.source = 'player')::int AS player_viewers,
              count(w.user_id) FILTER (WHERE ${viewFilter} AND w.source = 'external')::int AS external_clicks,
              count(w.user_id) FILTER (WHERE ${viewFilter} AND w.completed_at IS NOT NULL)::int AS completed,
              round(avg(w.progress_pct) FILTER (WHERE ${viewFilter} AND w.source = 'player' AND w.progress_pct IS NOT NULL))::int AS avg_progress,
              count(w.user_id) FILTER (WHERE ${viewFilter} AND w.tier_at_open = 'free')::int AS opened_free,
              count(w.user_id) FILTER (WHERE ${viewFilter} AND w.tier_at_open = 'vip')::int AS opened_vip,
              count(w.user_id) FILTER (WHERE ${viewFilter} AND w.tier_at_open = 'vvip')::int AS opened_vvip
         FROM content_videos v
         LEFT JOIN content_series s ON s.id = v.series_id
         LEFT JOIN content_video_views w ON w.video_id = v.id
        WHERE ($1::uuid IS NULL OR v.id = $1) AND ($4::text IS NULL OR $4 = ANY(v.audiences))
        GROUP BY v.id, s.title, s.status
        ORDER BY opened DESC, v.created_at DESC`,
      [videoId, from, to, audience],
    ),
    query(
      `SELECT count(DISTINCT u.id)::int AS eligible_members
         FROM users u LEFT JOIN memberships m ON m.user_id = u.id
         JOIN content_videos v ON v.status <> 'draft'
        WHERE u.is_active AND u.role = 'member' AND ${ELIGIBLE_USER_SQL}`,
    ),
  ]);
  const { rows: tiers } = await query(
    `SELECT ${EFFECTIVE_TIER} AS tier, count(*)::int AS n FROM users u LEFT JOIN memberships m ON m.user_id = u.id
      WHERE u.is_active AND u.role = 'member' GROUP BY 1`,
  );
  const viewed = videos.filter((v) => v.phase !== 'draft');
  return {
    totals: { ...totals, eligibleMembers: unique.eligible_members },
    membersByTier: Object.fromEntries(tiers.map((t) => [t.tier, t.n])),
    videos,
    mostViewed: [...viewed].sort((a, b) => b.opened - a.opened).slice(0, 5),
    leastViewed: [...viewed].filter((v) => v.phase === 'available' || v.phase === 'expired').sort((a, b) => a.opened - b.opened).slice(0, 5),
  };
}
