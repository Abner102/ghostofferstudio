import { v2 as cloudinary } from 'cloudinary';
import { config } from '../config.js';

export const cloudinaryConfigured = () =>
  Boolean(config.cloudinary.cloudName && config.cloudinary.apiKey && config.cloudinary.apiSecret);

if (cloudinaryConfigured()) {
  cloudinary.config({
    cloud_name: config.cloudinary.cloudName,
    api_key: config.cloudinary.apiKey,
    api_secret: config.cloudinary.apiSecret,
    secure: true,
    // Only set in automated tests, to send API calls to a local stub.
    ...(process.env.CLOUDINARY_UPLOAD_PREFIX ? { upload_prefix: process.env.CLOUDINARY_UPLOAD_PREFIX } : {}),
  });
}

/**
 * Signature for a direct browser-to-Cloudinary upload. Large videos go straight to
 * Cloudinary instead of through the API server. Only Super Admin can request one.
 */
export function uploadSignature(subfolder = 'media', kind = 'image', { authenticated = false } = {}) {
  const timestamp = Math.round(Date.now() / 1000);
  const folder = `${config.cloudinary.folder}/${String(subfolder).replace(/[^a-z0-9_-]/gi, '')}`;
  // "authenticated" files can only be opened through URLs signed by this server.
  const paramsToSign = { folder, timestamp, ...(authenticated ? { type: 'authenticated' } : {}) };
  const signature = cloudinary.utils.api_sign_request(paramsToSign, config.cloudinary.apiSecret);
  return {
    cloudName: config.cloudinary.cloudName,
    apiKey: config.cloudinary.apiKey,
    folder,
    timestamp,
    signature,
    ...(authenticated ? { type: 'authenticated' } : {}),
    // Videos use the video endpoint, which accepts chunked uploads for large files.
    uploadUrl: `https://api.cloudinary.com/v1_1/${config.cloudinary.cloudName}/${kind === 'video' ? 'video' : kind === 'raw' ? 'raw' : 'auto'}/upload`,
  };
}

/** Deletes a stored file. Never throws: a failed delete is logged, not shown to the admin as an error. */
export async function destroyAsset(publicId, resourceType, { authenticated = false } = {}) {
  if (!cloudinaryConfigured()) return false;
  try {
    await cloudinary.uploader.destroy(publicId, { resource_type: resourceType, ...(authenticated ? { type: 'authenticated' } : {}), invalidate: true });
    return true;
  } catch (err) {
    console.error('[media] could not delete from Cloudinary', publicId, err?.message || err);
    return false;
  }
}
