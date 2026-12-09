// Super Admin: the feature catalogue shown on member dashboards.
import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db/pool.js';
import { ah, badRequest, notFound, parse } from '../utils/http.js';
import { optText, stringList, tier, uuid } from '../utils/validators.js';
import { audit } from '../services/audit.js';
import { isFeatureEnabled } from '../services/settings.js';
import { CARD_ICONS } from '../services/feature-cards.js';

const router = Router();

// Only pages inside the member area may be linked, never outside links (those could leak private URLs).
const linkPath = z.union([
  z.string().trim().max(200).regex(/^\/dashboard(\/[A-Za-z0-9_\-/]*)?(#[A-Za-z0-9_-]+)?$/, 'Use a member page such as /dashboard/library'),
  z.literal(''),
]).nullable().optional().transform((v) => v || null);
const imageUrl = z.union([z.string().trim().max(2000).regex(/^https:\/\//, 'Use an https image link'), z.literal('')])
  .nullable().optional().transform((v) => v || null);

const cardBody = z.object({
  title: z.string().trim().min(2).max(120),
  description: optText(1000),
  benefits: stringList.default([]),
  icon: z.enum(CARD_ICONS).default('sparkles'),
  image_url: imageUrl,
  required_tier: tier,
  permission_key: optText(80),
  link_path: linkPath,
  is_visible: z.boolean().default(true),
  is_active: z.boolean().default(true),
});

async function checkPermissionKey(key) {
  if (!key) return;
  const { rows } = await query('SELECT 1 FROM membership_permissions WHERE permission_key = $1 LIMIT 1', [key]);
  if (!rows[0]) throw badRequest('That permission does not exist.');
}

router.get('/feature-cards', ah(async (_req, res) => {
  const [{ rows: items }, { rows: plans }, { rows: perms }, vvipActive] = await Promise.all([
    query('SELECT * FROM feature_cards ORDER BY sort_order, created_at'),
    query('SELECT tier, name, price_kobo FROM membership_plans ORDER BY price_kobo'),
    query('SELECT DISTINCT permission_key, description FROM membership_permissions WHERE tier = $1 ORDER BY permission_key', ['vvip']),
    isFeatureEnabled('vvip_purchase'),
  ]);
  res.json({ items, plans, permissions: perms, icons: CARD_ICONS, vvipActive });
}));

router.post('/feature-cards', ah(async (req, res) => {
  const d = parse(cardBody, req.body);
  await checkPermissionKey(d.permission_key);
  const { rows } = await query(
    `INSERT INTO feature_cards (title, description, benefits, icon, image_url, required_tier, permission_key, link_path,
                                is_visible, is_active, sort_order, updated_by)
     VALUES ($1, $2, $3::jsonb, $4, $5, $6, $7, $8, $9, $10,
             (SELECT COALESCE(max(sort_order), 0) + 10 FROM feature_cards), $11) RETURNING *`,
    [d.title, d.description, JSON.stringify(d.benefits), d.icon, d.image_url, d.required_tier, d.permission_key,
      d.link_path, d.is_visible, d.is_active, req.user.id],
  );
  await audit(req, 'feature_card.created', 'feature_card', rows[0].id, { title: d.title, tier: d.required_tier });
  res.status(201).json({ item: rows[0] });
}));

router.put('/feature-cards/:id', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const d = parse(cardBody, req.body);
  await checkPermissionKey(d.permission_key);
  const { rows } = await query(
    `UPDATE feature_cards SET title = $2, description = $3, benefits = $4::jsonb, icon = $5, image_url = $6, required_tier = $7,
            permission_key = $8, link_path = $9, is_visible = $10, is_active = $11, updated_by = $12, updated_at = now()
      WHERE id = $1 RETURNING *`,
    [id, d.title, d.description, JSON.stringify(d.benefits), d.icon, d.image_url, d.required_tier, d.permission_key,
      d.link_path, d.is_visible, d.is_active, req.user.id],
  );
  if (!rows[0]) throw notFound('Feature card not found.');
  await audit(req, 'feature_card.updated', 'feature_card', id, { title: d.title, tier: d.required_tier, visible: d.is_visible, active: d.is_active });
  res.json({ item: rows[0] });
}));

router.post('/feature-cards/order', ah(async (req, res) => {
  const { ids } = parse(z.object({ ids: z.array(uuid).min(1).max(500) }), req.body);
  await query(
    `UPDATE feature_cards c SET sort_order = x.ord * 10, updated_at = now()
       FROM unnest($1::uuid[]) WITH ORDINALITY AS x(id, ord) WHERE c.id = x.id`,
    [ids],
  );
  await audit(req, 'feature_card.reordered', 'feature_card', null, { count: ids.length });
  res.json({ ok: true });
}));

router.delete('/feature-cards/:id', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const { confirm } = parse(z.object({ confirm: z.literal(true, { errorMap: () => ({ message: 'Please confirm the deletion.' }) }) }), req.body || {});
  const { rows } = await query('SELECT id, title, card_key FROM feature_cards WHERE id = $1', [id]);
  if (!rows[0]) throw notFound('Feature card not found.');
  // Built-in cards would come back on the next restart, so they are hidden instead.
  if (rows[0].card_key) throw badRequest('Built-in cards cannot be deleted. Hide the card instead.');
  void confirm;
  await query('DELETE FROM feature_cards WHERE id = $1', [id]);
  await audit(req, 'feature_card.deleted', 'feature_card', id, { title: rows[0].title });
  res.json({ ok: true });
}));

export default router;
