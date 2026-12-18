import { query } from '../db/pool.js';
import { mayEnter } from './live-rooms.js';

// The database clock is authoritative on reads even while a worker sleeps.
export const phase = `CASE WHEN status='cancelled' THEN 'cancelled'
 WHEN end_at<=now() THEN 'completed' WHEN start_at>now() THEN 'scheduled'
 ELSE 'available' END`;

// The scheduler only controls the dashboard window. Broadcast status belongs to the player.
export async function syncYoutube() {
  await query(`UPDATE youtube_live_sessions SET status=${phase},updated_at=now()
    WHERE status NOT IN ('completed','cancelled') AND status<>(${phase})`);
}

export async function youtubeTitle(videoId) {
  // Only send the parsed identifier to YouTube, never the admin's original query string.
  const url = new URL('https://www.youtube.com/oembed');
  url.searchParams.set('url', 'https://www.youtube.com/watch?v=' + videoId);
  url.searchParams.set('format', 'json');
  try {
    const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(3000) });
    if (response.ok) {
      const { title } = await response.json();
      if (typeof title === 'string' && title.trim()) return title.trim().slice(0, 200);
    }
  } catch {
    // Missing public metadata must never block a valid schedule.
  }
  return 'YouTube live session';
}

export async function youtubeFor(user, ctx, id = null) {
  const { rows } = await query(
    `SELECT id,title,description,time_zone,start_at,end_at,youtube_id,updated_at,now() AS server_time,${phase} AS state,
    audience,$1=ANY(user_ids) AS selected FROM youtube_live_sessions WHERE end_at>now() AND status<>'cancelled'
    AND ($2::uuid IS NULL OR id=$2) ORDER BY start_at,id`,
    [user.id, id],
  );
  return rows.filter((r) =>
    r.audience === 'selected'
      ? r.selected && ctx.has('public_sessions')
      : mayEnter(r.audience, ctx, user.role === 'super_admin'),
  );
}
