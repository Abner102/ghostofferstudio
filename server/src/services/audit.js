import { query } from '../db/pool.js';
import { clientIp } from '../utils/http.js';

export async function audit(req, action, entityType, entityId, details) {
  try {
    await query(
      `INSERT INTO audit_logs (actor_id, actor_email, action, entity_type, entity_id, details, ip_address)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)`,
      [
        req?.user?.id || null,
        req?.user?.email || null,
        action,
        entityType || null,
        entityId ? String(entityId) : null,
        details ? JSON.stringify(details) : null,
        req ? clientIp(req) : null,
      ],
    );
  } catch (err) {
    console.error('[audit] failed to write', action, err.message);
  }
}
