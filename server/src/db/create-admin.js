// Creates or promotes the Super Admin account.
// Usage: ADMIN_EMAIL=you@company.com ADMIN_PASSWORD='long-password' ADMIN_NAME='Your Name' npm run create-admin
import bcrypt from 'bcryptjs';
import { pool } from './pool.js';

const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
const password = process.env.ADMIN_PASSWORD || '';
const name = process.env.ADMIN_NAME || 'Super Admin';
const whatsapp = process.env.ADMIN_WHATSAPP || '-';

if (!email || password.length < 10) {
  console.error('Set ADMIN_EMAIL and ADMIN_PASSWORD (at least 10 characters).');
  process.exit(1);
}

const hash = await bcrypt.hash(password, 12);
const { rows } = await pool.query(
  `INSERT INTO users (full_name, email, whatsapp, password_hash, role, onboarding_step)
   VALUES ($1, $2, $3, $4, 'super_admin', 'complete')
   ON CONFLICT ((lower(email))) DO UPDATE
     SET role = 'super_admin', password_hash = EXCLUDED.password_hash,
         token_version = users.token_version + 1, updated_at = now()
   RETURNING id`,
  [name, email, whatsapp, hash],
);
await pool.query(
  `INSERT INTO memberships (user_id, tier, source) VALUES ($1, 'free', 'admin') ON CONFLICT (user_id) DO NOTHING`,
  [rows[0].id],
);
console.log(`Super Admin ready: ${email}`);
await pool.end();
