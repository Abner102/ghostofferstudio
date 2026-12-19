import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db/pool.js';
import { ah, badRequest, forbidden, notFound, parse } from '../utils/http.js';
import { decode, validatePath } from './brain-archive.js';
import { checkFileStorage } from './business-brain.js';
import { passFor } from './studio-billing.js';

const id = z.string().uuid();
export const chatMedia = Router();
const types = {
  'image/png': ['png', '89504e470d0a1a0a'],
  'image/jpeg': ['jpe?g', 'ffd8ff'],
  'image/webp': ['webp', '52494646'],
  'video/mp4': ['mp4', '66747970', 4],
  'video/webm': ['webm', '1a45dfa3'],
  'audio/webm': ['webm', '1a45dfa3'],
  'audio/mp4': ['m4a|mp4', '66747970', 4],
  'audio/ogg': ['ogg', '4f676753'],
};
function validateMedia(name, mime, body) {
  validatePath(name);
  const [extension, magic, offset = 0] = types[mime];
  if (name.includes('/') || !new RegExp('\\.(' + extension + ')$', 'i').test(name) ||
      body.length < 32 || body.subarray(offset, offset + magic.length / 2).toString('hex') !== magic ||
      (mime === 'image/webp' && body.toString('ascii', 8, 12) !== 'WEBP') ||
      (mime.endsWith('webm') && !body.subarray(0, 128).includes('webm')))
    throw badRequest('That file does not match a supported media format.');
}

// Accept only bounded browser-generated JPEG previews, never arbitrary data URLs.
function previewBytes(data) {
  const bytes = decode(data);
  const invalid = () => badRequest('Invalid media preview.');
  if (bytes.length > 196608 || bytes.length < 32 || bytes.readUInt16BE(0) !== 0xffd8 ||
      bytes.readUInt16BE(bytes.length - 2) !== 0xffd9) throw invalid();
  for (let p = 2; p + 9 < bytes.length && bytes[p] === 255;) {
    const len = bytes.readUInt16BE(p + 2);
    if (len < 2 || p + len + 2 > bytes.length) break;
    if ([192,194].includes(bytes[p+1])) {
      const h = bytes.readUInt16BE(p+5), w = bytes.readUInt16BE(p+7);
      if (h && w && h <= 960 && w <= 960) return bytes;
      break;
    }
    p += len + 2;
  }
  throw invalid();
}

chatMedia.post('/', ah(async (req, res) => {
  const { name, mime, data, preview } = parse(z.object({
    name: z.string().trim().min(1).max(180), mime: z.enum(Object.keys(types)),
    data: z.string().max(6990508), preview: z.string().max(262144).optional(),
  }).strict(), req.body);
  if(mime.startsWith('audio/') && !req.platform.voice_input)throw forbidden('Voice input is turned off.');
  const body = decode(data);
  validateMedia(name, mime, body);
  if (preview && mime.startsWith('audio/')) throw badRequest('Audio cannot have a visual preview.');
  const frame = preview ? previewBytes(preview) : null;
  res.status(201).json(await withTransaction(async db => {
    const user = req.user.id;
    await db.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [user]);
    const pass = await passFor(user, 'workspace', db);
    if ((!pass && req.user.role !== 'member') || pass?.plan.options?.attachments === 0) throw forbidden('Media uploads are unavailable on this plan.');
    await checkFileStorage(db, user, pass, body.length + (frame?.length || 0));
    return (await db.query(
      'INSERT INTO studio_chat_media(user_id,name,mime,body,preview) VALUES($1,$2,$3,$4,$5) RETURNING id,name,mime',
      [user,name,mime,body,frame])).rows[0];
  }));
}));
chatMedia.get('/', ah(async (req, res) => {
  const { rows } = await query('SELECT id,name,mime,created_at FROM studio_chat_media WHERE user_id=$1 ORDER BY created_at DESC LIMIT 100', [req.user.id]);
  res.json({items:rows});
}));
chatMedia.get('/:id', ah(async (req,res) => {
  const { rows:[item] } = await query('SELECT id,name,mime,body FROM studio_chat_media WHERE user_id=$1 AND id=$2',
    [req.user.id,parse(id,req.params.id)]);
  if (!item) throw notFound('Media unavailable.');
  res.json({ ...item,body:item.body.toString('base64') });
}));
chatMedia.delete('/:id', ah(async (req,res) => {
  const result = await query('DELETE FROM studio_chat_media WHERE user_id=$1 AND id=$2',[req.user.id,parse(id,req.params.id)]);
  if (!result.rowCount) throw notFound('Media unavailable.');
  res.json({ ok:true });
}));

export const visionEnabled = model => model?.provider === 'anthropic' ||
  (model?.provider === 'openrouter' && /^qwen\/qwen.*-vl(?:-|$)/i.test(model.model));

export async function mediaContext(user, media, model) {
  if (!media) return { text: '' };
  const {rows:[item]} = await query('SELECT mime,preview FROM studio_chat_media WHERE user_id=$1 AND id=$2',[user,media]);
  if (!item) throw notFound('This attachment has been removed.');
  const frame = visionEnabled(model) && item.preview?.toString('base64');
  const text = frame
    ? item.mime.startsWith('video/') ? 'Only three sampled video frames are visible, in order. No audio.' : 'One resized image is visible.'
    : 'The attached ' + item.mime.split('/')[0] + ' is stored privately. You cannot see or hear it. Use only the user description or transcript and mention this limitation if relevant.';
  return { text: '\nAttachment context: ' + text, frame };
}
