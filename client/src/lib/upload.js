import { api } from './api';

let rulesCache = null;
export async function mediaRules() {
  if (!rulesCache) rulesCache = await api('/admin/media/rules');
  return rulesCache;
}

export function kindForFile(file) {
  const ext = file.name.split('.').pop().toLowerCase();
  if (file.type.startsWith('image/') && ext !== 'svg') return 'image';
  if (file.type.startsWith('video/')) return 'video';
  return 'document';
}

/** Checks type and size before anything is uploaded. Returns an error message or null. */
export async function validateFile(file, expectedKind) {
  const { configured, rules } = await mediaRules();
  if (!configured) return 'Media uploads are not configured on the server yet (Cloudinary keys are missing).';
  const kind = kindForFile(file);
  if (expectedKind && expectedKind !== 'any' && kind !== expectedKind) {
    return `Please choose ${expectedKind === 'image' ? 'an image' : expectedKind === 'video' ? 'a video' : 'a document'} file.`;
  }
  const rule = rules[kind];
  const ext = file.name.split('.').pop().toLowerCase();
  if (!rule.formats.includes(ext)) return `.${ext} files are not allowed. Allowed: ${rule.formats.join(', ')}.`;
  if (file.size > rule.maxMb * 1024 * 1024) return `This file is ${(file.size / 1024 / 1024).toFixed(0)} MB. The limit for ${kind}s is ${rule.maxMb} MB.`;
  return null;
}

const CHUNK = 20 * 1024 * 1024;

function xhrUpload(url, form, headers, onProgress, signal) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    Object.entries(headers).forEach(([k, v]) => xhr.setRequestHeader(k, v));
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded);
    xhr.onload = () => {
      let json = null;
      try { json = JSON.parse(xhr.responseText); } catch { /* ignore */ }
      if (xhr.status >= 200 && xhr.status < 300) resolve(json);
      else reject(new Error(json?.error?.message || `Upload failed (${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error('Network error during upload. Check your connection and try again.'));
    xhr.onabort = () => reject(new Error('Upload cancelled.'));
    signal?.addEventListener('abort', () => xhr.abort());
    xhr.send(form);
  });
}

/**
 * Uploads straight from the browser to Cloudinary using a server-issued signature,
 * then registers the file with the API (which verifies Cloudinary's signature).
 * Files over 20 MB are sent in chunks so large videos upload reliably.
 */
export async function uploadFile(file, { onProgress = () => {}, signal, title, private: isPrivate = false } = {}) {
  const kind = kindForFile(file);
  const sig = await api('/admin/media/signature', { method: 'POST', body: { kind, private: isPrivate } });
  const base = () => {
    const f = new FormData();
    f.append('api_key', sig.apiKey);
    f.append('timestamp', sig.timestamp);
    f.append('signature', sig.signature);
    f.append('folder', sig.folder);
    if (sig.type) f.append('type', sig.type);
    return f;
  };

  let result;
  if (file.size <= CHUNK) {
    const form = base();
    form.append('file', file);
    result = await xhrUpload(sig.uploadUrl, form, {}, (loaded) => onProgress(Math.round((loaded / file.size) * 100)), signal);
  } else {
    const uploadId = `gop-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    for (let start = 0; start < file.size; start += CHUNK) {
      const end = Math.min(start + CHUNK, file.size);
      const form = base();
      form.append('file', file.slice(start, end), file.name);
      result = await xhrUpload(sig.uploadUrl, form, {
        'X-Unique-Upload-Id': uploadId,
        'Content-Range': `bytes ${start}-${end - 1}/${file.size}`,
      }, (loaded) => onProgress(Math.round(((start + loaded) / file.size) * 100)), signal);
    }
  }
  onProgress(100);

  const { item } = await api('/admin/media', {
    method: 'POST',
    body: {
      public_id: result.public_id,
      version: result.version,
      signature: result.signature,
      resource_type: result.resource_type,
      type: result.type === 'authenticated' ? 'authenticated' : 'upload',
      format: result.format || file.name.split('.').pop().toLowerCase(),
      secure_url: result.secure_url,
      bytes: result.bytes,
      width: result.width ?? null,
      height: result.height ?? null,
      duration: result.duration ?? null,
      original_filename: file.name,
      title: title || file.name.replace(/\.[^.]+$/, ''),
    },
  });
  return item;
}
