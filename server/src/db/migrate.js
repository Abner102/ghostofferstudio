import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { pool } from './pool.js';
import {
  FEATURE_CARD_DEFAULTS,
  FEATURE_DEFAULTS,
  NOTIFICATION_RULE_DEFAULTS,
  PERMISSION_DEFAULTS,
  PLAN_DEFAULTS,
  SETTING_DEFAULTS,
  VIDEO_SLOTS,
  defaultProgram,
} from './defaults.js';
import { config, VVIP_PRICE_KOBO } from '../config.js';

const here = path.dirname(fileURLToPath(import.meta.url));
export const retryableMigrationError = (err) => ['40P01', '55P03'].includes(err?.code);

export async function migrate({ log = console.log, retry = 0 } = {}) {
  const sql = await readFile(path.join(here, 'schema.sql'), 'utf8');
  const client = await pool.connect();
  let retryMigration = false;
  try {
    await client.query('BEGIN');
    // Multiple app instances can start against the same database during a deploy. Serialize
    // their schema and default-data migrations to avoid DDL lock-order deadlocks.
    await client.query('SELECT pg_advisory_xact_lock(731946205)');
    // A rolling deploy can overlap old app queries that hold locks in a different order. Do not wait
    // while holding earlier DDL locks: roll back quickly and retry the whole migration instead.
    await client.query("SET LOCAL lock_timeout = '750ms'");
    await client.query("SET LOCAL idle_in_transaction_session_timeout = '60s'");
    await client.query(sql);
    await client.query(await readFile(path.join(here, 'platform.sql'), 'utf8'));
    await client.query(await readFile(path.join(here, 'management.sql'), 'utf8'));
    await client.query(await readFile(path.join(here, 'superadmin-test.sql'), 'utf8'));
    await client.query(await readFile(path.join(here, 'tokens.sql'), 'utf8'));
    await client.query(await readFile(path.join(here, 'renewals.sql'), 'utf8'));
    await client.query(await readFile(path.join(here, 'notifications-templates.sql'), 'utf8'));
    await client.query(await readFile(path.join(here, 'affiliate.sql'), 'utf8'));
    await client.query(await readFile(path.join(here, 'support.sql'), 'utf8'));
    await client.query(await readFile(path.join(here, 'workflows.sql'), 'utf8'));
    await client.query(await readFile(path.join(here, 'three-tier-models.sql'), 'utf8'));

    await client.query(await readFile(path.join(here, 'workforce.sql'), 'utf8'));
    await client.query(await readFile(path.join(here,'chat.sql'),'utf8'));
    await client.query(await readFile(path.join(here,'member-offer.sql'),'utf8'));

    // Never overwrite an administrator's choices during a rolling deployment.
    for (const [code,{provider,modelId}] of Object.entries(config.ghostAi.models)) {
      const [family,input,output] = {basic:['Qwen',90000,550000],pro:['DeepSeek',259000,800000],premium:['Claude Sonnet',2000000,10000000]}[code];
      const {rows:[existing]}=await client.query('SELECT env_model FROM studio_tier_models WHERE code=$1',[code]);
      if (existing?.env_model===modelId) continue;
      await client.query(`INSERT INTO studio_models(label,provider,model,enabled,premium,input_cost,output_cost)
        VALUES($1,$2,$3,true,$4,$5,$6) ON CONFLICT(provider,model) DO NOTHING`,[family,provider,modelId,code!=='basic',input,output]);
      await client.query(`INSERT INTO studio_tier_models(code,model_id,env_model) SELECT $1,id,$3 FROM studio_models WHERE provider=$2 AND model=$3 ON CONFLICT(code) DO UPDATE SET model_id=excluded.model_id,env_model=excluded.env_model,updated_at=now()`,[code,provider,modelId]);
    }
    for (const p of PLAN_DEFAULTS) {
      await client.query(
        `INSERT INTO membership_plans (tier, name, price_kobo, tagline, benefits)
         VALUES ($1, $2, $3, $4, $5::jsonb) ON CONFLICT (tier) DO NOTHING`,
        [p.tier, p.name, p.price_kobo, p.tagline, JSON.stringify(p.benefits)],
      );
    }
    // The VVIP price is a fixed business rule.
    await client.query(`UPDATE membership_plans SET price_kobo = $1 WHERE tier = 'vvip'`, [VVIP_PRICE_KOBO]);

    for (const [key, description, byTier] of PERMISSION_DEFAULTS) {
      for (const tier of ['free', 'vip', 'vvip']) {
        await client.query(
          `INSERT INTO membership_permissions (tier, permission_key, allowed, description)
           VALUES ($1, $2, $3, $4) ON CONFLICT (tier, permission_key) DO NOTHING`,
          [tier, key, byTier[tier], description],
        );
      }
    }

    for (const [key, enabled, label, description] of FEATURE_DEFAULTS) {
      await client.query(
        `INSERT INTO feature_settings (feature_key, enabled, label, description)
         VALUES ($1, $2, $3, $4) ON CONFLICT (feature_key) DO NOTHING`,
        [key, enabled, label, description],
      );
    }

    for (const [key, value] of Object.entries(SETTING_DEFAULTS)) {
      await client.query(
        // New default fields are added; values the admin has already edited are kept.
        `INSERT INTO website_settings (setting_key, value, published_at) VALUES ($1, $2::jsonb, now())
         ON CONFLICT (setting_key) DO UPDATE SET value = $2::jsonb || website_settings.value`,
        [key, JSON.stringify(value)],
      );
    }

    for (const [i, [key, tier, perm, icon, link, title, description, benefits]] of FEATURE_CARD_DEFAULTS.entries()) {
      await client.query(
        `INSERT INTO feature_cards (card_key, required_tier, permission_key, icon, link_path, title, description, benefits, sort_order)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9) ON CONFLICT (card_key) DO NOTHING`,
        [key, tier, perm, icon, link, title, description, JSON.stringify(benefits), i * 10],
      );
    }

    for (const [slot, title, description] of VIDEO_SLOTS) {
      const minTier = slot === 'vvip_welcome' ? 'vvip' : slot === 'vip_welcome' ? 'vip' : 'free';
      await client.query(
        `INSERT INTO videos (slot, title, description, min_tier, category)
         VALUES ($1, $2, $3, $4, 'onboarding') ON CONFLICT (slot) DO NOTHING`,
        [slot, title, description, minTier],
      );
    }

    for (const [key, label, title, body] of NOTIFICATION_RULE_DEFAULTS) {
      await client.query(
        `INSERT INTO notification_rules (rule_key, label, title_template, body_template)
         VALUES ($1, $2, $3, $4) ON CONFLICT (rule_key) DO NOTHING`,
        [key, label, title, body],
      );
    }

    // A draft skeleton of the four-day program, created only on a fresh database.
    const { rows } = await client.query('SELECT count(*)::int AS n FROM programs');
    if (rows[0].n === 0) {
      const p = defaultProgram();
      const { rows: created } = await client.query(
        `INSERT INTO programs (title, slug, summary, description, status, is_featured, what_you_learn, tools, preparation)
         VALUES ($1, $2, $3, $4, 'draft', TRUE, $5::jsonb, $6::jsonb, $7::jsonb) RETURNING id`,
        [p.title, p.slug, p.summary, p.description,
          JSON.stringify(p.what_you_learn), JSON.stringify(p.tools), JSON.stringify(p.preparation)],
      );
      for (const [n, title] of p.days) {
        await client.query(
          'INSERT INTO program_days (program_id, day_number, title) VALUES ($1, $2, $3)',
          [created[0].id, n, title],
        );
      }
      log('[migrate] created draft four-day program skeleton');
    }

    await client.query('COMMIT');
    log('[migrate] schema and defaults are up to date');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    if (retryableMigrationError(err) && retry < 10) {
      retryMigration = true;
      log(`[migrate] database lock contention (${err.code}); retrying the rolled-back migration (${retry + 1}/10)`);
    } else {
      throw err;
    }
  } finally {
    client.release();
  }
  if (retryMigration) {
    const backoff = Math.min(500 * 2 ** retry, 5000) + Math.floor(Math.random() * 250);
    await new Promise((resolve) => setTimeout(resolve, backoff));
    return migrate({ log, retry: retry + 1 });
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  migrate()
    .then(() => pool.end())
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
