import { Router } from 'express';
import { query } from '../db/pool.js';
import { ah, notFound, parse } from './http.js';
import { uuid } from './validators.js';
import { audit } from '../services/audit.js';

/**
 * A small CRUD router for admin content tables. Only columns declared in the zod schema
 * can be written, so table and column names are never taken from the request.
 *
 * options.list(req) -> { where, params, order } to filter the list
 * options.afterSave(row, before, req) for side effects (e.g. recording notifications)
 */
export function crudRouter({ table, entity, schema, listSql, order = 'created_at DESC', afterSave, beforeSave }) {
  const router = Router();
  const columns = Object.keys(schema.shape);
  const partial = schema.partial();

  router.get('/', ah(async (req, res) => {
    const filters = [];
    const params = [];
    for (const key of ['program_id', 'program_day_id', 'session_id']) {
      if (columns.includes(key) && req.query[key]) {
        params.push(parse(uuid, req.query[key]));
        filters.push(`t.${key} = $${params.length}`);
      }
    }
    const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
    const sql = listSql
      ? listSql(where)
      : `SELECT t.* FROM ${table} t ${where} ORDER BY ${order}`;
    const { rows } = await query(sql, params);
    res.json({ items: rows });
  }));

  router.get('/:id', ah(async (req, res) => {
    const { rows } = await query(`SELECT * FROM ${table} WHERE id = $1`, [parse(uuid, req.params.id)]);
    if (!rows.length) throw notFound();
    res.json({ item: rows[0] });
  }));

  router.post('/', ah(async (req, res) => {
    let data = parse(schema, req.body);
    if (beforeSave) data = await beforeSave(data, null, req);
    const keys = Object.keys(data).filter((k) => columns.includes(k));
    const { rows } = await query(
      `INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING *`,
      keys.map((k) => data[k]),
    );
    await audit(req, `${entity}.created`, entity, rows[0].id, { title: rows[0].title });
    if (afterSave) await afterSave(rows[0], null, req);
    res.status(201).json({ item: rows[0] });
  }));

  router.patch('/:id', ah(async (req, res) => {
    const id = parse(uuid, req.params.id);
    const { rows: existing } = await query(`SELECT * FROM ${table} WHERE id = $1`, [id]);
    if (!existing.length) throw notFound();
    let data = parse(partial, req.body);
    if (beforeSave) data = await beforeSave(data, existing[0], req);
    const keys = Object.keys(data).filter((k) => columns.includes(k) && data[k] !== undefined);
    if (!keys.length) return res.json({ item: existing[0] });
    const { rows } = await query(
      `UPDATE ${table} SET ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')}, updated_at = now()
        WHERE id = $1 RETURNING *`,
      [id, ...keys.map((k) => data[k])],
    );
    await audit(req, `${entity}.updated`, entity, id, { fields: keys });
    if (afterSave) await afterSave(rows[0], existing[0], req);
    res.json({ item: rows[0] });
  }));

  router.delete('/:id', ah(async (req, res) => {
    const id = parse(uuid, req.params.id);
    const { rows } = await query(`DELETE FROM ${table} WHERE id = $1 RETURNING id, title`, [id]);
    if (!rows.length) throw notFound();
    await audit(req, `${entity}.deleted`, entity, id, { title: rows[0].title });
    res.json({ ok: true });
  }));

  return router;
}
