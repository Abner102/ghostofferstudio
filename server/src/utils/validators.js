import { z } from 'zod';

const isHttpUrl = (v) => {
  try {
    const u = new URL(v);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
};

/** Optional http(s) URL. Empty string becomes null. Blocks javascript: and other schemes. */
export const optUrl = z
  .union([z.string().trim().max(2000).refine(isHttpUrl, 'Enter a full link starting with https://'), z.literal('')])
  .nullable()
  .optional()
  .transform((v) => v || null);

/**
 * A Cloudinary video file used where a picture is expected (thumbnails, covers) becomes a still
 * frame of that video: same address with .jpg, which Cloudinary serves as an image.
 */
export function videoToStill(url) {
  if (!url) return url;
  return url.replace(
    // Public uploads only: a signed (private) link would stop working if its address changed.
    /^(https:\/\/res\.cloudinary\.com\/[^/]+\/video\/upload\/[^?#]+)\.(mp4|mov|webm|m4v|avi|mkv|ogv|3gp)(\?[^#]*)?$/i,
    '$1.jpg$3',
  );
}

/** Optional picture link (thumbnail, cover). A video file link is turned into a still frame. */
export const optImageUrl = optUrl.transform(videoToStill);

export const reqUrl = z.string().trim().max(2000).refine(isHttpUrl, 'Enter a full link starting with https://');

export const tier = z.enum(['free', 'vip', 'vvip']);
export const paidTier = z.enum(['vip', 'vvip']);
export const uuid = z.string().uuid();
export const optUuid = z.union([z.string().uuid(), z.literal('')]).nullable().optional().transform((v) => v || null);
export const optText = (max = 5000) => z.string().trim().max(max).nullable().optional().transform((v) => v || null);
export const optDate = z
  .union([z.string().trim().refine((v) => !Number.isNaN(Date.parse(v)), 'Enter a valid date and time'), z.literal('')])
  .nullable()
  .optional()
  .transform((v) => (v ? new Date(v).toISOString() : null));
export const optDay = z
  .union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the format YYYY-MM-DD'), z.literal('')])
  .nullable()
  .optional()
  .transform((v) => v || null);
export const stringList = z.array(z.string().trim().min(1).max(500)).max(50);

export const email = z.string().trim().toLowerCase().email('Enter a valid email address').max(254);
export const password = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password is too long')
  .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), 'Password must include letters and numbers');
export const whatsapp = z
  .string()
  .trim()
  .min(7, 'Enter your WhatsApp number')
  .max(20)
  .regex(/^\+?[0-9 ()-]{7,20}$/, 'Enter a valid WhatsApp number, for example +2348012345678');
export const fullName = z.string().trim().min(2, 'Enter your full name').max(120);
