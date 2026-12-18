import { crc32 } from 'node:zlib';
import yauzl from 'yauzl';
import { badRequest } from '../utils/http.js';

export function validatePath(path) {
  if (
    !path ||
    path.length > 240 ||
    path.split('/').length > 12 ||
    path.split('/').some((p) => !p || p.startsWith('.') || /[. ]$/.test(p)) ||
    /[\\:\x00-\x1f]/.test(path)
  )
    throw badRequest('Invalid or hidden file path.');
}
export function decode(data) {
  const body = Buffer.from(data, 'base64');
  if (body.toString('base64') !== data || body.length > 5 * 1024 * 1024)
    throw badRequest('Expected a base64 file up to 5 MiB.');
  return body;
}
export function utf8(body) {
  try {
    const text = new TextDecoder('utf8', { fatal: true }).decode(body);
    if (!text.includes('\0')) return text;
  } catch {}
  throw badRequest('Expected UTF-8 text.');
}

// No extraction to disk. Meter actual output in addition to central directory sizes.
export function unpack(buffer, limit = 5 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const invalid = () => reject(badRequest('Invalid or oversized ZIP. Check paths, file types and compression.'));
    yauzl.fromBuffer(buffer, { lazyEntries: true, strictFileNames: true }, (err, zip) => {
      if (err || zip.entryCount > 320) return invalid();
      const files = [];
      let total = 0;
      zip.on('error', invalid);
      zip.on('end', () => resolve(files));
      zip.on('entry', (entry) => {
        const path = entry.fileName;
        const kind = (entry.externalFileAttributes >>> 16) & 0xf000;
        try {
          validatePath(path.replace(/\/$/, ''));
        } catch {
          return invalid();
        }
        if (
          entry.generalPurposeBitFlag & 1 ||
          ![0, 0x4000, 0x8000].includes(kind) ||
          total + entry.uncompressedSize > limit ||
          entry.uncompressedSize > Math.max(65536, entry.compressedSize * 150)
        )
          return invalid();
        if (path.endsWith('/')) return zip.readEntry();
        zip.openReadStream(entry, (error, stream) => {
          if (error) return invalid();
          const chunks = [];
          stream.on('error', invalid);
          stream.on('data', (chunk) => {
            total += chunk.length;
            if (total > limit) {
              stream.destroy();
              return invalid();
            }
            chunks.push(chunk);
          });
          stream.on('end', () => {
            const body = Buffer.concat(chunks);
            if (crc32(body) !== entry.crc32) return invalid();
            files.push({ path, body });
            zip.readEntry();
          });
        });
      });
      zip.readEntry();
    });
  });
}
