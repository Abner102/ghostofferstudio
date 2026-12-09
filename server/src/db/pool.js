import pg from 'pg';
import { config } from '../config.js';

// Return BIGINT (kobo amounts, counts) as JS numbers. Values stay far below 2^53.
pg.types.setTypeParser(20, (v) => (v === null ? null : Number(v)));

export const pool = new pg.Pool({
  connectionString: config.databaseUrl,
  ssl: config.databaseSsl ? { rejectUnauthorized: false } : false,
  max: Number(process.env.DATABASE_POOL_MAX || 10),
  // Opening a TLS connection to the database is slow (hundreds of ms or more), so idle connections
  // are kept for 5 minutes instead of 10 seconds, with TCP keep-alive so they are not dropped silently.
  idleTimeoutMillis: Number(process.env.DATABASE_IDLE_MS || 300_000),
  connectionTimeoutMillis: 20_000,
  keepAlive: true,
});

pool.on('error', (err) => {
  console.error('[db] idle client error', err.message);
});

export function query(text, params) {
  return pool.query(text, params);
}

/** Run fn inside a transaction. fn receives a client with .query(). */
export async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
