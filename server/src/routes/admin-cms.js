import { Router } from 'express';
import { z } from 'zod';
import { v2 as cloudinary } from 'cloudinary';
import { config } from '../config.js';
import { query } from '../db/pool.js';
import { ah, badRequest, HttpError, notFound, parse } from '../utils/http.js';
import { uuid } from '../utils/validators.js';
import { audit } from '../services/audit.js';
import { SECTIONS, buildSitePayload, publishSection, validateSection } from '../services/cms.js';
import { cloudinaryConfigured, destroyAsset, uploadSignature } from '../services/cloudinary.js';

const router = Router();

// ---------------------------------------------------------------- Content sections

const sectionKey = (k) => {
  if (!SECTIONS[k]) throw notFound('Unknown content section.');
  return k;
};

router.get('/cms/sections', ah(async (_req, res) => {
  const [{ rows: published }, { rows: drafts }] = await Promise.all([
    query(`SELECT s.setting_key, s.value, s.is_published, s.published_at, s.updated_at, u.email AS updated_by
             FROM website_settings s LEFT JOIN users u ON u.id = s.updated_by`),
    query('SELECT setting_key, value, updated_at FROM content_drafts'),
  ]);
  const pub = Object.fromEntries(published.map((r) => [r.setting_key, r]));
  const dr = Object.fromEntries(drafts.map((r) => [r.setting_key, r]));
  res.json({
    items: Object.entries(SECTIONS).map(([key, meta]) => ({
      key,
      ...meta,
      published: pub[key]?.value ?? {},
      is_published: pub[key]?.is_published ?? false,
      published_at: pub[key]?.published_at,
      updated_by: pub[key]?.updated_by,
      draft: dr[key]?.value ?? null,
      draft_updated_at: dr[key]?.updated_at ?? null,
    })),
  });
}));

router.get('/cms/sections/:key/versions', ah(async (req, res) => {
  const key = sectionKey(req.params.key);
  const { rows } = await query(
    `SELECT v.id, v.published_at, v.note, u.email AS published_by
       FROM content_versions v LEFT JOIN users u ON u.id = v.published_by
      WHERE v.setting_key = $1 ORDER BY v.published_at DESC LIMIT 30`,
    [key],
  );
  res.json({ items: rows });
}));

/** Save a draft. Live sections (links) are published immediately instead. */
router.put('/cms/sections/:key/draft', ah(async (req, res) => {
  const key = sectionKey(req.params.key);
  const value = validateSection(key, req.body?.value);
  if (SECTIONS[key].mode === 'live') {
    await publishSection(key, value, req.user.id, 'Saved');
    await audit(req, 'cms.live_saved', 'cms_section', key);
    return res.json({ published: true, value });
  }
  await query(
    `INSERT INTO content_drafts (setting_key, value, updated_by, updated_at) VALUES ($1, $2::jsonb, $3, now())
     ON CONFLICT (setting_key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [key, JSON.stringify(value), req.user.id],
  );
  await audit(req, 'cms.draft_saved', 'cms_section', key);
  res.json({ published: false, value });
}));

router.delete('/cms/sections/:key/draft', ah(async (req, res) => {
  const key = sectionKey(req.params.key);
  await query('DELETE FROM content_drafts WHERE setting_key = $1', [key]);
  await audit(req, 'cms.draft_discarded', 'cms_section', key);
  res.json({ ok: true });
}));

/** Publish the draft (or the value sent with the request). */
router.post('/cms/sections/:key/publish', ah(async (req, res) => {
  const key = sectionKey(req.params.key);
  let value;
  if (req.body?.value) {
    value = validateSection(key, req.body.value);
  } else {
    const { rows } = await query('SELECT value FROM content_drafts WHERE setting_key = $1', [key]);
    if (rows.length) value = rows[0].value;
    else {
      // No draft: re-publish the current content (used to undo "Unpublish").
      const { rows: cur } = await query('SELECT value FROM website_settings WHERE setting_key = $1', [key]);
      if (!cur.length) throw badRequest('There is nothing to publish.');
      value = cur[0].value;
    }
  }
  await publishSection(key, value, req.user.id, req.body?.note || null);
  await audit(req, 'cms.published', 'cms_section', key);
  res.json({ ok: true, value });
}));

router.post('/cms/sections/:key/unpublish', ah(async (req, res) => {
  const key = sectionKey(req.params.key);
  if (!SECTIONS[key].unpublishable) throw badRequest('This section is required by the website and cannot be unpublished.');
  await query('UPDATE website_settings SET is_published = FALSE, updated_by = $2, updated_at = now() WHERE setting_key = $1', [key, req.user.id]);
  await audit(req, 'cms.unpublished', 'cms_section', key);
  res.json({ ok: true });
}));

/** Load an earlier published version into the draft, ready to preview and publish. */
router.post('/cms/sections/:key/restore/:versionId', ah(async (req, res) => {
  const key = sectionKey(req.params.key);
  const versionId = parse(uuid, req.params.versionId);
  const { rows } = await query('SELECT value FROM content_versions WHERE id = $1 AND setting_key = $2', [versionId, key]);
  if (!rows.length) throw notFound('Version not found.');
  if (SECTIONS[key].mode === 'live') {
    await publishSection(key, rows[0].value, req.user.id, 'Restored');
  } else {
    await query(
      `INSERT INTO content_drafts (setting_key, value, updated_by, updated_at) VALUES ($1, $2::jsonb, $3, now())
       ON CONFLICT (setting_key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [key, JSON.stringify(rows[0].value), req.user.id],
    );
  }
  await audit(req, 'cms.version_restored', 'cms_section', key, { versionId });
  res.json({ ok: true, value: rows[0].value, mode: SECTIONS[key].mode });
}));

/** The public website payload with drafts applied. Used by the Preview Website button. */
router.get('/cms/preview', ah(async (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(await buildSitePayload({ preview: true }));
}));

// ---------------------------------------------------------------- Media library (Cloudinary)

const MB = 1024 * 1024;
export const MEDIA_RULES = {
  image: { formats: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif'], maxBytes: Number(process.env.MAX_IMAGE_MB || 10) * MB },
  video: { formats: ['mp4', 'mov', 'webm', 'm4v', 'mkv', 'avi'], maxBytes: Number(process.env.MAX_VIDEO_MB || 2048) * MB },
  document: {
    formats: ['pdf', 'doc', 'docx', 'ppt', 'pptx', 'xls', 'xlsx', 'csv', 'txt', 'zip'],
    maxBytes: Number(process.env.MAX_DOCUMENT_MB || 100) * MB,
  },
};

const requireCloudinary = () => {
  if (!cloudinaryConfigured()) {
    throw new HttpError(503, 'Media uploads are not configured. Add the Cloudinary keys to the server environment.');
  }
};

router.get('/media/rules', (_req, res) => {
  res.json({
    configured: cloudinaryConfigured(),
    rules: Object.fromEntries(Object.entries(MEDIA_RULES).map(([k, v]) => [k, { formats: v.formats, maxMb: v.maxBytes / MB }])),
    chunkSizeMb: 20,
  });
});

router.post('/media/signature', ah(async (req, res) => {
  requireCloudinary();
  const { kind, private: isPrivate } = parse(z.object({ kind: z.enum(['image', 'video', 'document']), private: z.boolean().optional() }), req.body);
  // Private uploads are for protected lesson videos: delivered only through signed URLs.
  const authenticated = Boolean(isPrivate) && kind === 'video';
  res.json(uploadSignature(authenticated ? 'private-videos' : `${kind}s`, kind, { authenticated }));
}));

const registerSchema = z.object({
  public_id: z.string().min(1).max(300),
  version: z.union([z.number(), z.string()]),
  signature: z.string().min(10).max(100),
  resource_type: z.enum(['image', 'video', 'raw']),
  type: z.enum(['upload', 'authenticated']).optional(),
  format: z.string().max(20).optional().nullable(),
  secure_url: z.string().url().max(2000),
  bytes: z.number().int().min(0),
  width: z.number().int().nullable().optional(),
  height: z.number().int().nullable().optional(),
  duration: z.number().nullable().optional(),
  original_filename: z.string().max(300).nullable().optional(),
  title: z.string().trim().max(200).optional(),
  alt_text: z.string().trim().max(300).optional(),
});

function kindFor(format, resourceType) {
  const f = (format || '').toLowerCase();
  for (const [kind, rule] of Object.entries(MEDIA_RULES)) if (rule.formats.includes(f)) return kind;
  if (resourceType === 'video') return 'video';
  return null;
}

function thumbnailFor(asset) {
  const priv = asset.type === 'authenticated' ? { type: 'authenticated', sign_url: true } : {};
  if (asset.resource_type === 'video') {
    return cloudinary.url(asset.public_id, {
      resource_type: 'video', format: 'jpg', secure: true, ...priv,
      transformation: [{ start_offset: 'auto', width: 640, crop: 'limit' }],
    });
  }
  if (asset.resource_type === 'image') {
    return cloudinary.url(asset.public_id, {
      secure: true, format: 'jpg', transformation: [{ width: 640, crop: 'limit', page: 1, quality: 'auto' }],
    });
  }
  return null;
}

/**
 * Records an upload after the browser sends the file directly to Cloudinary.
 * Cloudinary's response signature is verified so the record cannot be forged.
 */
router.post('/media', ah(async (req, res) => {
  requireCloudinary();
  const d = parse(registerSchema, req.body);
  const valid = cloudinary.utils.verify_api_response_signature(d.public_id, d.version, d.signature);
  if (!valid) throw badRequest('Upload could not be verified. Please upload the file again.');
  if (!d.public_id.startsWith(`${config.cloudinary.folder}/`)) throw badRequest('Upload is outside the media folder.');
  if (!d.secure_url.startsWith('https://res.cloudinary.com/')) throw badRequest('Unexpected media address.');

  const format = d.format || d.secure_url.split('.').pop()?.split('?')[0];
  const kind = kindFor(format, d.resource_type);
  const rule = MEDIA_RULES[kind];
  if (!kind || !rule) {
    await destroyAsset(d.public_id, d.resource_type);
    throw badRequest(`Files of type .${format} are not allowed.`);
  }
  if (d.bytes > rule.maxBytes) {
    await destroyAsset(d.public_id, d.resource_type);
    throw badRequest(`This ${kind} is larger than the ${rule.maxBytes / MB} MB limit.`);
  }

  const { rows } = await query(
    `INSERT INTO media_assets (public_id, resource_type, kind, format, url, thumbnail_url, bytes, width, height,
                               duration_seconds, original_filename, folder, title, alt_text, created_by, delivery_type)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
     ON CONFLICT (public_id) DO UPDATE SET url = EXCLUDED.url, bytes = EXCLUDED.bytes, thumbnail_url = EXCLUDED.thumbnail_url
     RETURNING *`,
    [d.public_id, d.resource_type, kind, format, d.secure_url, thumbnailFor(d), d.bytes, d.width ?? null, d.height ?? null,
      d.duration ?? null, d.original_filename ?? null, d.public_id.split('/').slice(0, -1).join('/'),
      d.title || d.original_filename || null, d.alt_text || null, req.user.id, d.type === 'authenticated' ? 'authenticated' : 'upload'],
  );
  await audit(req, 'media.uploaded', 'media_asset', rows[0].id, { kind, bytes: d.bytes, name: d.original_filename });
  res.status(201).json({ item: rows[0] });
}));

router.get('/media', ah(async (req, res) => {
  const params = [];
  const where = [];
  if (['image', 'video', 'document'].includes(req.query.kind)) {
    params.push(req.query.kind);
    where.push(`kind = $${params.length}`);
  }
  if (req.query.search) {
    params.push(`%${String(req.query.search).slice(0, 100).toLowerCase()}%`);
    where.push(`(lower(COALESCE(title,'')) LIKE $${params.length} OR lower(COALESCE(original_filename,'')) LIKE $${params.length})`);
  }
  const { rows } = await query(
    `SELECT * FROM media_assets ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY created_at DESC LIMIT 300`,
    params,
  );
  res.json({ items: rows });
}));

router.patch('/media/:id', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const d = parse(z.object({ title: z.string().trim().max(200).optional(), alt_text: z.string().trim().max(300).optional() }), req.body);
  const { rows } = await query(
    'UPDATE media_assets SET title = COALESCE($2, title), alt_text = COALESCE($3, alt_text) WHERE id = $1 RETURNING *',
    [id, d.title ?? null, d.alt_text ?? null],
  );
  if (!rows.length) throw notFound();
  res.json({ item: rows[0] });
}));

router.delete('/media/:id', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const { rows } = await query('SELECT * FROM media_assets WHERE id = $1', [id]);
  const asset = rows[0];
  if (!asset) throw notFound();
  await destroyAsset(asset.public_id, asset.resource_type);
  await query('DELETE FROM media_assets WHERE id = $1', [id]);
  await audit(req, 'media.deleted', 'media_asset', id, { name: asset.original_filename, url: asset.url });
  res.json({ ok: true });
}));

export default router;
