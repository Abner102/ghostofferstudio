import { Router } from 'express';
import { z } from 'zod';
import { ah, badRequest, parse } from '../utils/http.js';
import {uuid} from '../utils/validators.js';
import { requireAuth,requireSuperAdmin } from '../middleware/auth.js';
import {
  createToken,
  listTokens,
  getToken,
  revokeToken,
  validateToken,
  updateTokenUsage,
  hasPermission,
  isResourceAuthorized,
  markExpiredTokens
} from '../services/api-tokens.js';

const router = Router();

// Schema for token creation
const createTokenSchema = z.object({
  token_name: z.string().trim().min(1).max(100),
  permissions: z.array(z.string()).default([]),
  authorized_resources: z.record(z.unknown()).default({}),
  expires_at: z.string().datetime().nullable().optional()
});

// Get all tokens for the authenticated user
router.get('/', requireAuth, ah(async (req, res) => {
  const tokens = await listTokens(req.user.id);
  res.json({ items: tokens });
}));

// Get a specific token
router.get('/:id', requireAuth, ah(async (req, res) => {
  const tokenId = parse(uuid, req.params.id);
  const token = await getToken(req.user.id, tokenId);
  res.json(token);
}));

// Create a new token
router.post('/', requireAuth, ah(async (req, res) => {
  const data = parse(createTokenSchema, req.body);
  const result = await createToken(req.user.id, data);
  res.status(201).json(result);
}));

// Revoke a token
router.post('/:id/revoke', requireAuth, ah(async (req, res) => {
  const tokenId = parse(uuid, req.params.id);
  const result = await revokeToken(req.user.id, tokenId);
  res.json(result);
}));

// Middleware to authenticate via API token (for external API access)
export async function requireApiToken(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing or invalid Authorization header. Use: Bearer <token>' });
  }

  const token = authHeader.substring(7); // Remove 'Bearer ' prefix
  
  const { rows } = await import('../db/pool.js').then(m => m.query(
    `SELECT customer_id, permissions, authorized_resources, token_hash
     FROM customer_api_tokens
     WHERE status = 'active' AND token_prefix=$1 AND EXISTS(SELECT 1 FROM users WHERE id=customer_id AND is_active) AND (expires_at IS NULL OR expires_at > now())`,[token.slice(0,8)]
  ));
  
  let tokenData = null;
  let matchedHash = null;
  
  for (const row of rows) {
    const isValid = await import('../services/api-tokens.js').then(m => m.verifyToken(token, row.token_hash));
    if (isValid) {
      tokenData = {
        customer_id: row.customer_id,
        permissions: row.permissions,
        authorized_resources: row.authorized_resources
      };
      matchedHash = row.token_hash;
      break;
    }
  }
  
  if (!tokenData) {
    return res.status(401).json({ error: 'Invalid or expired API token' });
  }

  // Update last used timestamp
  await updateTokenUsage(matchedHash);

  // Attach token data to request for use in route handlers
  req.apiToken = tokenData;
  req.user = { id: tokenData.customer_id };
  
  next();
}

// Helper middleware to check specific permissions
export function requireTokenPermission(permission) {
  return (req, res, next) => {
    if (!req.apiToken) {
      return res.status(401).json({ error: 'API token required' });
    }
    if (!hasPermission(req.apiToken, permission)) {
      return res.status(403).json({ error: `Missing required permission: ${permission}` });
    }
    next();
  };
}

// Helper middleware to check resource authorization
export function requireResourceAuthorization(resourceType) {
  return (req, res, next) => {
    if (!req.apiToken) {
      return res.status(401).json({ error: 'API token required' });
    }
    const resourceId = req.params.id || req.params.agent_id || req.params.resource_id;
    if (!resourceId) {
      return res.status(400).json({ error: 'Resource ID required' });
    }
    if (!isResourceAuthorized(req.apiToken, resourceType, resourceId)) {
      return res.status(403).json({ error: 'Not authorized to access this resource' });
    }
    next();
  };
}

// Admin endpoint to mark expired tokens (called by scheduler)
router.post('/admin/mark-expired', requireAuth,requireSuperAdmin, ah(async (req, res) => {
  await markExpiredTokens();
  res.json({ success: true });
}));

export default router;
