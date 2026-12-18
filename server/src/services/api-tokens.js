import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { query, withTransaction } from '../db/pool.js';
import { badRequest, forbidden, notFound, HttpError } from '../utils/http.js';

const SALT_ROUNDS = 12;
const TOKEN_LENGTH = 64;
const PREFIX_LENGTH = 8;

export async function generateToken() {
  const token = randomUUID().replace(/-/g, '') + randomUUID().replace(/-/g, '');
  return token.substring(0, TOKEN_LENGTH);
}

export async function hashToken(token) {
  return await bcrypt.hash(token, SALT_ROUNDS);
}

export async function verifyToken(token, hash) {
  return await bcrypt.compare(token, hash);
}

export async function createToken(userId, data) {
  const tokenName = String(data.token_name || '').trim();
  if (tokenName.length < 1 || tokenName.length > 100) {
    throw badRequest('Token name must be between 1 and 100 characters.');
  }

  const permissions = Array.isArray(data.permissions) ? data.permissions : [];
  const validPermissions = ['read:profile', 'read:brain', 'write:brain', 'read:agents', 'execute:agents', 'read:subscriptions'];
  const invalidPermissions = permissions.filter(p => !validPermissions.includes(p));
  if (invalidPermissions.length > 0) {
    throw badRequest(`Invalid permissions: ${invalidPermissions.join(', ')}`);
  }

  const authorizedResources = data.authorized_resources || {};
  if (typeof authorizedResources !== 'object' || authorizedResources === null) {
    throw badRequest('Authorized resources must be an object.');
  }

  const expiresAt = data.expires_at ? new Date(data.expires_at) : null;
  if (expiresAt && expiresAt <= new Date()) {
    throw badRequest('Expiration date must be in the future.');
  }

  const token = await generateToken();
  const tokenHash = await hashToken(token);
  const tokenPrefix = token.substring(0, PREFIX_LENGTH);

  const { rows } = await query(
    `INSERT INTO customer_api_tokens (customer_id, token_name, token_hash, token_prefix, permissions, authorized_resources, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING id, token_name, token_prefix, permissions, authorized_resources, expires_at, created_at`,
    [userId, tokenName, tokenHash, tokenPrefix, permissions, authorizedResources, expiresAt]
  );

  return {
    token, // Only shown once at creation
    ...rows[0]
  };
}

export async function listTokens(userId) {
  const { rows } = await query(
    `SELECT id, token_name, token_prefix, permissions, authorized_resources, expires_at, last_used_at, status, created_at
     FROM customer_api_tokens
     WHERE customer_id = $1
     ORDER BY created_at DESC`,
    [userId]
  );
  return rows;
}

export async function getToken(userId, tokenId) {
  const { rows } = await query(
    `SELECT id, token_name, token_prefix, permissions, authorized_resources, expires_at, last_used_at, status, created_at
     FROM customer_api_tokens
     WHERE id = $1 AND customer_id = $2`,
    [tokenId, userId]
  );
  if (!rows.length) throw notFound('Token not found.');
  return rows[0];
}

export async function revokeToken(userId, tokenId) {
  const { rowCount } = await query(
    `UPDATE customer_api_tokens
     SET status = 'revoked', revoked_at = now(), revoked_by = $1, updated_at = now()
     WHERE id = $2 AND customer_id = $1 AND status = 'active'`,
    [userId, tokenId]
  );
  if (!rowCount) throw notFound('Active token not found.');
  return { success: true };
}

export async function validateToken(tokenHash) {
  const { rows } = await query(
    `SELECT customer_id, permissions, authorized_resources
     FROM validate_api_token($1)`,
    [tokenHash]
  );
  if (!rows.length) return null;
  return rows[0];
}

export async function updateTokenUsage(tokenHash) {
  await query('SELECT update_token_last_used($1)', [tokenHash]);
}

export async function markExpiredTokens() {
  await query('SELECT mark_expired_tokens()');
}

export async function hasPermission(tokenData, requiredPermission) {
  if (!tokenData || !tokenData.permissions) return false;
  return tokenData.permissions.includes(requiredPermission);
}

export async function isResourceAuthorized(tokenData, resourceType, resourceId) {
  if (!tokenData || !tokenData.authorized_resources) return false;
  const resources = tokenData.authorized_resources[resourceType];
  if (!resources) return false;
  if (resources === '*') return true;
  if (Array.isArray(resources)) return resources.includes(resourceId);
  return false;
}
