import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db/pool.js';
import { ah, badRequest, notFound, parse } from '../utils/http.js';
import { audit } from '../services/audit.js';
import { youtubeId } from '../services/live-rooms.js';
import { phase, youtubeFor, youtubeTitle } from '../services/youtube-live.js';

export const adminYoutube = Router(),
  memberYoutube = Router();
const uuid = z.string().uuid();
const wall = z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?$/);
const input = z.object({
  youtube_url: z
    .string()
    .trim()
    .url()
    .max(1000)
    .refine((v) => /^https?:\/\//i.test(v) && !!youtubeId(v), 'Use a YouTube video or live link.'),
  title: z.string().trim().max(200).default(''),
  description: z.string().trim().max(4000).default(''),
  start: wall,
  end: wall,
  time_zone: z
    .string()
    .max(80)
    .refine((zone) => {
      try {
        new Intl.DateTimeFormat('en', { timeZone: zone });
        return true;
      } catch {
        return false;
      }
    }, 'Unknown time zone.'),
  audience: z.enum(['everyone', 'free', 'vip', 'vvip', 'selected']),
  emails: z.array(z.string().trim().email().toLowerCase()).max(500).default([]),
});

adminYoutube.get(
  '/',
  ah(async (_req, res) => {
    const { rows } = await query(`SELECT s.*,${phase} AS status_now,
    to_char(start_at AT TIME ZONE time_zone,'YYYY-MM-DD"T"HH24:MI:SS') AS start,
    to_char(end_at AT TIME ZONE time_zone,'YYYY-MM-DD"T"HH24:MI:SS') AS "end",
    ARRAY(SELECT email FROM users WHERE id=ANY(s.user_ids)) AS emails
    FROM youtube_live_sessions s ORDER BY start_at DESC`);
    res.json({
      items: rows.map(({ status_now, ...r }) => ({ ...r, status: status_now })),
    });
  }),
);

async function save(req, res) {
  const data = parse(input, req.body);
  const id = req.params.id ? parse(uuid, req.params.id) : null;
  const selected = data.audience === 'selected' ? [...new Set(data.emails)] : [];
  const users = selected.length
    ? (await query('SELECT id FROM users WHERE lower(email)=ANY($1::text[]) AND is_active', [selected])).rows
    : [];
  if (data.audience === 'selected' && (!users.length || users.length !== selected.length))
    throw badRequest('Enter registered, active member emails.');
  let times;
  try {
    times = (
      await query(
        `WITH wall AS (SELECT $1::timestamp AS a,$2::timestamp AS b,$3::text AS zone),
      instants AS (SELECT *,a AT TIME ZONE zone AS starts,b AT TIME ZONE zone AS ends FROM wall)
      SELECT starts,ends, starts<=now() AS opened, ends>now() AND ends>starts AND
      (starts AT TIME ZONE zone)=a AND (ends AT TIME ZONE zone)=b AS valid FROM instants`,
        [data.start, data.end, data.time_zone],
      )
    ).rows[0];
  } catch (err) {
    if (err.code?.startsWith('22')) throw badRequest('Invalid time or time zone.');
    throw err;
  }
  if (!times.valid) throw badRequest('Choose valid local times and an end after both the start and the current time.');
  const videoId = youtubeId(data.youtube_url);
  const args = [
    videoId,
    data.youtube_url,
    data.title || (await youtubeTitle(videoId)),
    data.description,
    times.starts,
    times.ends,
    data.time_zone,
    data.audience,
    users.map((u) => u.id),
    times.opened ? 'available' : 'scheduled',
  ];
  const { rows } = id
    ? await query(
        `UPDATE youtube_live_sessions SET youtube_id=$1,youtube_url=$2,title=$3,description=$4,start_at=$5,end_at=$6,time_zone=$7,audience=$8,user_ids=$9,status=$10,updated_at=now()
    WHERE id=$11 AND status<>'cancelled' AND end_at>now() RETURNING id`,
        [...args, id],
      )
    : await query(
        `INSERT INTO youtube_live_sessions(youtube_id,youtube_url,title,description,start_at,end_at,time_zone,audience,user_ids,status,created_by)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
        [...args, req.user.id],
      );
  if (!rows.length) throw notFound('This session has already closed.');
  await audit(req, id ? 'youtube.updated' : 'youtube.created', 'youtube_session', rows[0].id);
  res.status(id ? 200 : 201).json(rows[0]);
}
adminYoutube.post('/', ah(save));
adminYoutube.put('/:id', ah(save));
adminYoutube.post(
  '/:id/:action',
  ah(async (req, res) => {
    const id = parse(uuid, req.params.id),
      action = parse(z.enum(['cancel', 'end', 'extend']), req.params.action);
    const assignments = {
      cancel: "status='cancelled'",
      end: "status='completed',end_at=now()",
      extend: "end_at=end_at+$2::int*interval '1 minute'",
    };
    const params = action === 'extend' ? [id, parse(z.number().int().min(1).max(1440), req.body.minutes)] : [id];
    const { rowCount } = await query(
      `UPDATE youtube_live_sessions SET ${assignments[action]},updated_at=now()
    WHERE id=$1 AND end_at>now() AND status<>'cancelled' ${action === 'end' ? 'AND start_at<now()' : ''}`,
      params,
    );
    if (!rowCount) throw badRequest('Session cannot be changed in its current state.');
    await audit(req, 'youtube.' + action, 'youtube_session', id);
    res.json({ ok: true });
  }),
);

memberYoutube.get(
  '/',
  ah(async (req, res) => {
    const allowed = await youtubeFor(req.user, req.access);
    const items = allowed.map(({ audience, selected, youtube_id, server_time, ...r }) =>
      r.state === 'scheduled' ? r : { ...r, youtube_id },
    );
    res.set('Cache-Control', 'private, no-store').json({ server_time: allowed[0]?.server_time ?? new Date(), items });
  }),
);
// Never put an unlisted video's identifier in the countdown or browser thumbnail URL.
memberYoutube.get(
  '/:id/thumbnail',
  ah(async (req, res) => {
    const [session] = await youtubeFor(req.user, req.access, parse(uuid, req.params.id));
    if (!session) throw notFound();
    try {
      const image = await fetch('https://i.ytimg.com/vi/' + session.youtube_id + '/hqdefault.jpg', {
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
      });
      if (!image.ok || !image.headers.get('content-type')?.startsWith('image/jpeg')) throw Error();
      res
        .set('Cache-Control', 'private, no-store')
        .type('jpg')
        .send(Buffer.from(await image.arrayBuffer()));
    } catch {
      res.sendStatus(404);
    }
  }),
);
