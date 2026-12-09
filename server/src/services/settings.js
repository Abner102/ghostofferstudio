import { query } from '../db/pool.js';

export async function getSetting(key, client = { query }) {
  const { rows } = await client.query('SELECT value FROM website_settings WHERE setting_key = $1', [key]);
  return rows[0]?.value ?? null;
}

export async function getSettings(keys) {
  const { rows } = await query(
    'SELECT setting_key, value FROM website_settings WHERE setting_key = ANY($1::text[])',
    [keys],
  );
  return Object.fromEntries(rows.map((r) => [r.setting_key, r.value]));
}

export async function setSetting(key, value, userId) {
  await query(
    `INSERT INTO website_settings (setting_key, value, updated_by, updated_at)
     VALUES ($1, $2::jsonb, $3, now())
     ON CONFLICT (setting_key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [key, JSON.stringify(value), userId || null],
  );
}

export async function isFeatureEnabled(key, client = { query }) {
  const { rows } = await client.query('SELECT enabled FROM feature_settings WHERE feature_key = $1', [key]);
  return rows[0]?.enabled === true;
}

export async function allFeatures() {
  const { rows } = await query('SELECT feature_key, enabled FROM feature_settings');
  return Object.fromEntries(rows.map((r) => [r.feature_key, r.enabled]));
}

/** The program shown on the landing page and countdown. */
export async function featuredProgram() {
  const { rows } = await query(
    `SELECT * FROM programs WHERE is_featured AND status <> 'archived' LIMIT 1`,
  );
  return rows[0] || null;
}

export function programPhase(program, now = new Date()) {
  if (!program?.start_at) return 'unscheduled';
  const start = new Date(program.start_at);
  const end = program.end_at ? new Date(program.end_at) : null;
  if (now < start) return 'upcoming';
  if (!end || now <= end) return 'live';
  return 'completed';
}
