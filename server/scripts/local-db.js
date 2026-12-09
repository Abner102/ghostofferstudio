// Local trial database: real PostgreSQL (PGlite) saved in ./.localdb, for running the
// platform on your own computer without Supabase. Not for production.
// Usage: npm run local-db   (then in another terminal: npm run dev)
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

const port = Number(process.env.LOCAL_DB_PORT || 54322);
const db = await PGlite.create('./.localdb');
const server = new PGLiteSocketServer({ db, port, host: '127.0.0.1', maxConnections: 10 });
await server.start();
console.log(`Local PostgreSQL running. Use DATABASE_URL=postgres://postgres:postgres@127.0.0.1:${port}/postgres and DATABASE_POOL_MAX=1`);
const stop = async () => { await server.stop(); await db.close(); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
