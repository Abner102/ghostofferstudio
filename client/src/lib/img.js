/**
 * Smaller, faster images from Cloudinary: asks for a modern format (WebP/AVIF), automatic quality
 * and no more pixels than the layout needs. Other URLs (and signed Cloudinary URLs, which must not
 * be changed) are returned as they are.
 */
export function optimized(url, width = 1200) {
  if (!url || typeof url !== 'string') return url;
  const m = url.match(/^(https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)(.*)$/);
  if (!m || /^s--/.test(m[2]) || /(^|\/)(f_auto|q_auto)/.test(m[2])) return url;
  const dpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;
  return `${m[1]}f_auto,q_auto,c_limit,w_${Math.round(width * dpr)}/${m[2]}`;
}
