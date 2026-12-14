import { v2 as cloudinary } from 'cloudinary';
import { config } from '../config.js';
import { query } from '../db/pool.js';
import { cloudinaryConfigured, uploadSignature } from './cloudinary.js';
import { badRequest, forbidden, notFound } from '../utils/http.js';

const MAX_BYTES = 2 * 1024 * 1024;
const formats = new Map([
  ['txt', ['text/plain']], ['md', ['text/markdown', 'text/plain']], ['csv', ['text/csv', 'application/vnd.ms-excel']], ['json', ['application/json', 'text/json']],
]);
const active = `status IN ('active','trialing') AND (current_period_end IS NULL OR current_period_end>now())`;

export async function customerFileSignature(userId, agentId, details) {
  if (!cloudinaryConfigured()) throw badRequest('Private file storage is not configured.');
  const { rows } = await query(`SELECT id FROM ai_agent_subscriptions WHERE user_id=$1 AND agent_id=$2 AND ${active}`, [userId, agentId]);
  if (!rows.length) throw forbidden('Subscribe to this agent before uploading setup files.');
  const extension = details.filename.split('.').pop()?.toLowerCase();
  if (!formats.has(extension) || !formats.get(extension).includes(details.content_type) || details.bytes > MAX_BYTES) throw badRequest('Setup files must be TXT, Markdown, CSV, or JSON up to 2 MB.');
  return uploadSignature(`agent-customer-files-${userId}`, 'raw', { authenticated: true });
}

export async function registerCustomerAgentFile({ userId, agentId, upload }) {
  if (!cloudinaryConfigured()) throw badRequest('Private file storage is not configured.');
  const { rows: subs } = await query(`SELECT id FROM ai_agent_subscriptions WHERE user_id=$1 AND agent_id=$2 AND ${active}`, [userId, agentId]);
  if (!subs.length) throw forbidden('Subscribe to this agent before uploading setup files.');
  const extension = String(upload.format).toLowerCase();
  if (!formats.has(extension) || !formats.get(extension).includes(upload.content_type) || upload.bytes > MAX_BYTES) throw badRequest('Setup files must be TXT, Markdown, CSV, or JSON up to 2 MB.');
  const prefix = `${config.cloudinary.folder}/agent-customer-files-${userId}/`;
  if (!upload.public_id.startsWith(prefix) || !cloudinary.utils.verify_api_response_signature(upload.public_id, upload.version, upload.signature)) throw badRequest('Private upload could not be verified.');
  const asset = await cloudinary.api.resource(upload.public_id, { resource_type: 'raw', type: 'authenticated' });
  if (asset.type !== 'authenticated' || asset.resource_type !== 'raw' || String(asset.format).toLowerCase() !== extension || Number(asset.bytes) > MAX_BYTES) throw badRequest('Uploaded file metadata could not be verified.');
  const { rows } = await query(`INSERT INTO ai_agent_files (agent_id,uploaded_by,storage_public_id,original_filename,content_type,bytes)
    VALUES ($1,$2,$3,$4,$5,$6) RETURNING id,original_filename,content_type,bytes,created_at`, [agentId,userId,upload.public_id,upload.original_filename,formats.get(extension)[0],Number(asset.bytes)]);
  return { ...rows[0], answer: `agent-file:${rows[0].id}` };
}

export async function expandCustomerFileAnswers(userId, agentId, answers) {
  const expanded = { ...answers };
  let totalCharacters = 0;
  for (const [questionId, answer] of Object.entries(answers || {})) {
    if (typeof answer !== 'string' || !answer.startsWith('agent-file:')) continue;
    const fileId = answer.slice('agent-file:'.length);
    const { rows } = await query(`SELECT storage_public_id,original_filename,content_type,bytes FROM ai_agent_files WHERE id=$1 AND agent_id=$2 AND uploaded_by=$3`, [fileId,agentId,userId]);
    const file = rows[0];
    if (!file || Number(file.bytes) > MAX_BYTES) throw notFound('A setup file could not be found. Please upload it again.');
    const url = cloudinary.utils.private_download_url(file.storage_public_id, file.original_filename.split('.').pop(), {
      resource_type: 'raw', type: 'authenticated', expires_at: Math.floor(Date.now() / 1000) + 300,
    });
    const response = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    if (!response.ok) throw badRequest('A private setup file could not be read. Please upload it again.');
    const text = await response.text();
    if (Buffer.byteLength(text, 'utf8') > MAX_BYTES || text.includes('\u0000')) throw badRequest('Setup file is too large or is not a text file.');
    totalCharacters += text.length;
    if (text.length > 20_000 || totalCharacters > 50_000) throw badRequest('Setup files contain too much text. Keep each file under 20,000 characters and the total under 50,000.');
    expanded[questionId] = { filename: file.original_filename, text };
  }
  return expanded;
}
