import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db/pool.js';
import { ah, badRequest, parse } from '../utils/http.js';
import { optDate, optText, optUrl } from '../utils/validators.js';
import { audit } from '../services/audit.js';
import { createNotification } from '../services/notifications.js';
import { ROOM_AUDIENCE, ROOM_KEYS, allRooms, youtubeId } from '../services/live-rooms.js';

const router = Router(); // mounted inside the admin router: Super Admin only

const roomKey = z.enum(ROOM_KEYS);
const roomSchema = z.object({
  title: z.string().trim().min(2, 'Enter a title').max(150),
  description: optText(2000),
  youtube_url: optUrl.refine((v) => !v || youtubeId(v), 'This is not a YouTube video link. Open your live on YouTube, press Share and copy the link (not your channel address).'),
  room_url: optUrl,
  room_label: optText(60),
  start_at: optDate,
  show_chat: z.boolean().default(true),
});

router.get('/live-rooms', ah(async (_req, res) => res.json({ items: await allRooms() })));

router.put('/live-rooms/:key', ah(async (req, res) => {
  const key = parse(roomKey, req.params.key);
  const d = parse(roomSchema, req.body);
  const { rows } = await query(
    `UPDATE live_rooms SET title = $2, description = $3, youtube_url = $4, room_url = $5, room_label = $6, start_at = $7,
            show_chat = $8, updated_at = now()
      WHERE room_key = $1 AND NOT (is_live AND $4::text IS NULL AND $5::text IS NULL) RETURNING *`,
    [key, d.title, d.description, d.youtube_url, d.room_url, d.room_label, d.start_at, d.show_chat],
  );
  if (!rows[0]) throw badRequest('This room is open, so it needs at least one link. Close the room first to remove both links.');
  await audit(req, 'live_room.updated', 'live_room', key);
  res.json({ item: rows[0] });
}));

router.post('/live-rooms/:key/open', ah(async (req, res) => {
  const key = parse(roomKey, req.params.key);
  const d = parse(z.object({ notify: z.boolean().default(false), email: z.boolean().default(false) }), req.body || {});
  const { rows: [room] } = await query('SELECT * FROM live_rooms WHERE room_key = $1', [key]);
  if (!room.youtube_url && !room.room_url) throw badRequest('Add a YouTube live link or a room link first.');
  // Only the click that really opens the room sends a notification, so a double click never sends two.
  const { rows: [opened] } = await query(
    `UPDATE live_rooms SET is_live = TRUE, updated_at = now() WHERE room_key = $1 AND NOT is_live RETURNING *`, [key],
  );
  if (opened && (d.notify || d.email)) {
    // Not awaited: emailing a large group can take minutes.
    createNotification({
      title: `We are live: ${opened.title}`,
      body: `Hello {{name}}, we are live now. Open your dashboard to join.${opened.description ? `\n\n${opened.description}` : ''}`,
      category: 'session', linkUrl: '/dashboard/live', audience: ROOM_AUDIENCE[key],
      sendPush: d.notify, sendEmail: d.email, createdBy: req.user.id,
    }).catch((err) => console.error('[live] notification failed', err.message));
  }
  await audit(req, 'live_room.opened', 'live_room', key, d);
  res.json({ item: opened || room });
}));

router.post('/live-rooms/:key/close', ah(async (req, res) => {
  const key = parse(roomKey, req.params.key);
  // The start time is cleared so the finished live is not shown as upcoming.
  const { rows } = await query(
    `UPDATE live_rooms SET is_live = FALSE, start_at = NULL, updated_at = now() WHERE room_key = $1 RETURNING *`, [key],
  );
  await audit(req, 'live_room.closed', 'live_room', key);
  res.json({ item: rows[0] });
}));

export default router;
