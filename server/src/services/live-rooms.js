// Live rooms: one room each for Everyone, Free, VIP and VVIP members. The Super Admin adds a YouTube
// live link and/or a meeting link, then opens and closes the room. Links are only sent to members who
// may enter, and only while the room is open.
import { query } from '../db/pool.js';
import { sessionPermission } from './access.js';

export const ROOM_KEYS = ['everyone', 'free', 'vip', 'vvip'];
// Who is told when a room opens (VVIP members also have everything in VIP).
export const ROOM_AUDIENCE = { everyone: 'all', free: 'free', vip: 'vip_and_above', vvip: 'vvip' };

/** The 11-character video ID of a YouTube link, or null (e.g. for a channel address). */
export function youtubeId(url) {
  let u;
  try { u = new URL(url); } catch { return null; }
  const host = u.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
  const parts = u.pathname.split('/').filter(Boolean);
  let id = null;
  if (host === 'youtu.be') id = parts[0];
  else if (host === 'studio.youtube.com') id = parts[0] === 'video' ? parts[1] : null;
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    id = parts[0] === 'watch' ? u.searchParams.get('v') : ['live', 'embed', 'shorts', 'v'].includes(parts[0]) ? parts[1] : null;
  }
  return /^[\w-]{11}$/.test(id || '') ? id : null;
}

const ROOM_ORDER = `array_position(ARRAY['everyone','free','vip','vvip'], room_key)`;

export async function allRooms() {
  const { rows } = await query(`SELECT * FROM live_rooms ORDER BY ${ROOM_ORDER}`);
  return rows;
}

export function mayEnter(key, ctx, isAdmin) {
  if (isAdmin) return true;
  if (key === 'everyone') return ctx.can('free', sessionPermission('free'));
  if (key === 'free') return ctx.tier === 'free' && ctx.can('free', sessionPermission('free'));
  return ctx.can(key, sessionPermission(key));
}

/** Rooms that are open now or scheduled, as this member may see them. */
export async function roomsForMember(user, ctx, { vvipVisible }) {
  const isAdmin = user.role === 'super_admin';
  const { rows } = await query(
    `SELECT * FROM live_rooms WHERE is_live OR start_at > now() - interval '3 hours' ORDER BY is_live DESC, ${ROOM_ORDER}`,
  );
  return rows.flatMap((r) => {
    const allowed = mayEnter(r.room_key, ctx, isAdmin);
    // The Free room is not an upgrade, so paid members do not see it. VVIP stays hidden until it is on sale.
    if (!allowed && (!['vip', 'vvip'].includes(r.room_key) || (r.room_key === 'vvip' && !vvipVisible))) return [];
    const open = allowed && r.is_live;
    return [{
      key: r.room_key, title: r.title, description: r.description, start_at: r.start_at, is_live: r.is_live, locked: !allowed,
      youtube_id: open && r.youtube_url ? youtubeId(r.youtube_url) : null,
      show_chat: open && r.show_chat,
      room_url: open ? r.room_url : null,
      room_label: open ? r.room_label : null,
    }];
  });
}
