import { ZodError } from 'zod';

export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export const badRequest = (msg, details) => new HttpError(400, msg, details);
export const unauthorized = (msg = 'Please log in to continue.') => new HttpError(401, msg);
export const forbidden = (msg = 'Your membership does not include this.') => new HttpError(403, msg);
export const notFound = (msg = 'Not found.') => new HttpError(404, msg);
export const conflict = (msg) => new HttpError(409, msg);

/** Wrap an async route handler so rejected promises reach the error middleware. */
export const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/** A readable name for a form field key, e.g. thumbnail_url -> "Thumbnail", meetingLink -> "Meeting link". */
function fieldLabel(path) {
  const key = [...path].reverse().find((p) => typeof p === 'string');
  if (!key) return null;
  const words = key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').replace(/\s+(url|id)$/i, '').trim().toLowerCase();
  return words ? words[0].toUpperCase() + words.slice(1) : null;
}

/** Parse with a zod schema and throw a 400 with field messages on failure. */
export function parse(schema, data) {
  const result = schema.safeParse(data);
  if (!result.success) {
    const fields = {};
    for (const issue of result.error.issues) {
      fields[issue.path.join('.') || '_'] = issue.message;
    }
    // The first problem, naming the field so the person knows which box to fix.
    const first = result.error.issues[0];
    const label = first ? fieldLabel(first.path) : null;
    const message = first ? (label ? `${label}: ${first.message}` : first.message) : 'Invalid input.';
    throw badRequest(message, fields);
  }
  return result.data;
}

export function errorHandler(err, req, res, _next) {
  if (err instanceof ZodError) {
    return res.status(400).json({ error: 'Invalid input.', details: err.flatten() });
  }
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message, details: err.details });
  }
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request is too large.' });
  }
  if (err?.code === '23505') {
    return res.status(409).json({ error: 'That record already exists.' });
  }
  if (err?.code === '23503') {
    return res.status(400).json({ error: 'A linked record does not exist.' });
  }
  console.error('[error]', req.method, req.originalUrl, err);
  return res.status(500).json({ error: 'Something went wrong on our side. Please try again.' });
}

export function clientIp(req) {
  return (req.headers['x-forwarded-for']?.toString().split(',')[0].trim()) || req.socket?.remoteAddress || null;
}
