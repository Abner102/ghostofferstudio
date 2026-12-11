import sanitizeHtml from 'sanitize-html';
import { query } from '../db/pool.js';
import { badRequest } from '../utils/http.js';
import { allFeatures, featuredProgram } from './settings.js';
import { plansFor, programView } from './content.js';

/**
 * CMS sections. "draft" sections go through Save draft -> Preview -> Publish.
 * "live" sections (links that members act on) take effect as soon as they are saved.
 */
export const SECTIONS = {
  branding: { label: 'Branding and logo', mode: 'draft' },
  navigation: { label: 'Navigation labels', mode: 'draft' },
  landing: { label: 'Landing page', mode: 'draft' },
  banners: { label: 'Website banners', mode: 'draft', unpublishable: true },
  faq: { label: 'FAQ', mode: 'draft', unpublishable: true },
  footer: { label: 'Footer', mode: 'draft' },
  auth: { label: 'Login and registration pages', mode: 'draft' },
  onboarding: { label: 'Onboarding and welcome pages', mode: 'draft' },
  dashboard: { label: 'Member dashboard messages', mode: 'draft' },
  highfield: { label: 'Highfield registration link', mode: 'live' },
  community: { label: 'WhatsApp community links', mode: 'live' },
};

const PUBLIC_SECTIONS = ['branding', 'navigation', 'landing', 'banners', 'faq', 'footer', 'auth'];

const RICH = {
  allowedTags: ['p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'ul', 'ol', 'li', 'a', 'h2', 'h3', 'h4', 'blockquote', 'span'],
  allowedAttributes: { a: ['href', 'target', 'rel'] },
  allowedSchemes: ['http', 'https', 'mailto', 'tel'],
  transformTags: {
    a: sanitizeHtml.simpleTransform('a', { target: '_blank', rel: 'noopener noreferrer' }),
  },
};

/** Sanitizes one rich-text value (used for program descriptions). */
export const sanitizeRich = (html) => (html ? sanitizeHtml(String(html).slice(0, 50_000), RICH) : html);

/** Like sanitizeRich, and web addresses typed as plain text become links. Returns null when there is no text. */
export function sanitizeRichWithLinks(html) {
  const clean = sanitizeRich(html) || '';
  if (!clean.replace(/<[^>]*>|&nbsp;|\s/g, '')) return null;
  let inLink = false;
  return clean.split(/(<[^>]*>)/).map((part) => {
    if (part.startsWith('<')) {
      if (/^<a[\s>]/i.test(part)) inLink = true;
      else if (/^<\/a>/i.test(part)) inLink = false;
      return part;
    }
    if (inLink) return part;
    return part.replace(/https?:\/\/(?:(?!&nbsp;|&lt;|&gt;|&quot;)[^\s<>"])+/gi, (match) => {
      const url = match.replace(/[.,;:!?)\]]+$/, '');
      return `<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>${match.slice(url.length)}`;
    });
  }).join('');
}

const URL_KEY = /(^url$|Url$)/;
const isSafeLink = (v) => v === '' || v.startsWith('/') || /^https?:\/\//i.test(v) || /^(mailto|tel):/i.test(v);

/** Recursively cleans a section value: rich text is sanitized, links must be safe. */
export function cleanValue(value, path = '') {
  if (Array.isArray(value)) {
    if (value.length > 100) throw badRequest(`Too many items in ${path || 'list'}.`);
    return value.map((v, i) => cleanValue(v, `${path}[${i}]`));
  }
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (!/^[A-Za-z][A-Za-z0-9_]{0,60}$/.test(k)) throw badRequest(`Invalid field name ${k}.`);
      if (typeof v === 'string') {
        if (k.endsWith('Html')) {
          out[k] = sanitizeHtml(v.slice(0, 50_000), RICH);
        } else {
          const s = v.trim().slice(0, 5_000);
          if (URL_KEY.test(k) && !isSafeLink(s)) {
            throw badRequest(`${path ? `${path}.` : ''}${k} must be a full link starting with https://`);
          }
          out[k] = s;
        }
      } else {
        out[k] = cleanValue(v, path ? `${path}.${k}` : k);
      }
    }
    return out;
  }
  if (typeof value === 'string') return value.trim().slice(0, 5_000);
  if (typeof value === 'number' || typeof value === 'boolean' || value === null) return value;
  throw badRequest('Unsupported value.');
}

export function validateSection(key, value) {
  if (!SECTIONS[key]) throw badRequest('Unknown content section.');
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw badRequest('Content must be an object.');
  if (JSON.stringify(value).length > 300_000) throw badRequest('This section is too large.');
  const clean = cleanValue(value);
  if (key === 'community') {
    for (const tier of ['public', 'vip', 'vvip']) {
      const c = clean[tier] || {};
      if (c.url && !/^https:\/\//i.test(c.url)) throw badRequest(`The ${tier} community link must start with https://`);
      if (c.active && !c.url) throw badRequest(`Add a link before activating the ${tier} community.`);
      clean[tier] = { url: c.url || '', active: Boolean(c.active) };
    }
  }
  if (key === 'highfield' && clean.url && !/^https?:\/\//i.test(clean.url)) {
    throw badRequest('The Highfield link must start with https://');
  }
  return clean;
}

/** Published values, optionally overlaid with drafts for the admin preview. */
export async function sectionValues(keys, { preview = false } = {}) {
  const { rows } = await query(
    'SELECT setting_key, value, is_published FROM website_settings WHERE setting_key = ANY($1::text[])',
    [keys],
  );
  const out = {};
  for (const r of rows) out[r.setting_key] = r.is_published || preview ? r.value : null;
  if (preview) {
    const { rows: drafts } = await query(
      'SELECT setting_key, value FROM content_drafts WHERE setting_key = ANY($1::text[])',
      [keys],
    );
    for (const d of drafts) out[d.setting_key] = d.value;
  }
  return out;
}

// The public payload is the same for every visitor, so it is kept in memory for a short time.
// Any admin change (see routes/admin.js) clears it, so edits still show immediately.
// When the copy is older than the TTL, visitors get it at once while a fresh one is built in the
// background; if the database cannot be reached, the last good copy keeps the website up.
const SITE_TTL_MS = Number(process.env.SITE_CACHE_SECONDS ?? 60) * 1000;
let generation = 0; // bumped by every admin change
let lastGood = null; // { at, gen, data }
let refreshing = null; // { gen, promise }
export function invalidateSiteCache() { generation += 1; }

function refreshSite() {
  if (!refreshing || refreshing.gen !== generation) {
    const entry = { gen: generation };
    entry.promise = buildSitePayload()
      .then((data) => {
        if (!lastGood || entry.gen >= lastGood.gen) lastGood = { at: Date.now(), gen: entry.gen, data };
        return data;
      })
      .finally(() => { if (refreshing === entry) refreshing = null; });
    refreshing = entry;
  }
  return refreshing.promise;
}

/** Cached public payload; server_time is always fresh. */
export async function cachedSitePayload() {
  const stamp = (data) => ({ ...data, server_time: new Date().toISOString() });
  if (!SITE_TTL_MS) return stamp(await buildSitePayload());
  if (lastGood && lastGood.gen === generation) {
    if (Date.now() - lastGood.at > SITE_TTL_MS) refreshSite().catch((err) => console.error('[site] refresh failed:', err.message));
    return stamp(lastGood.data);
  }
  try {
    return stamp(await refreshSite());
  } catch (err) {
    if (lastGood) return stamp(lastGood.data);
    throw err;
  }
}

/** The payload behind the public website. With preview=true, drafts are shown instead. */
export async function buildSitePayload({ preview = false } = {}) {
  const [content, features, program, plans] = await Promise.all([
    sectionValues(PUBLIC_SECTIONS, { preview }),
    allFeatures(),
    featuredProgram(),
    plansFor(null),
  ]);
  let days = [];
  if (program) {
    const { rows } = await query(
      'SELECT day_number, title, description, day_date FROM program_days WHERE program_id = $1 ORDER BY day_number',
      [program.id],
    );
    days = rows;
  }
  const showProgram = program && (program.status === 'published' || preview);
  return {
    ...Object.fromEntries(PUBLIC_SECTIONS.map((k) => [k, content[k] ?? null])),
    program: showProgram ? { ...programView(program), image_url: program.image_url, days } : null,
    plans: plans.map(({ owned, purchasable, ...p }) => p),
    features: {
      registration: features.registration === true,
      vip_purchase: features.vip_purchase === true,
      vvip_purchase: features.vvip_purchase === true,
    },
    preview,
    server_time: new Date().toISOString(),
  };
}

export async function publishSection(key, value, userId, note = null) {
  await query(
    `INSERT INTO website_settings (setting_key, value, updated_by, updated_at, is_published, published_at)
     VALUES ($1, $2::jsonb, $3, now(), TRUE, now())
     ON CONFLICT (setting_key) DO UPDATE
       SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now(),
           is_published = TRUE, published_at = now()`,
    [key, JSON.stringify(value), userId],
  );
  await query(
    'INSERT INTO content_versions (setting_key, value, published_by, note) VALUES ($1, $2::jsonb, $3, $4)',
    [key, JSON.stringify(value), userId, note],
  );
  await query('DELETE FROM content_drafts WHERE setting_key = $1', [key]);
  // Keep the newest 30 versions per section.
  await query(
    `DELETE FROM content_versions WHERE setting_key = $1 AND id NOT IN (
       SELECT id FROM content_versions WHERE setting_key = $1 ORDER BY published_at DESC LIMIT 30)`,
    [key],
  );
}
