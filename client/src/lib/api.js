// Never point a hosted Studio browser at a developer machine.
const configured=(import.meta.env.VITE_API_URL||'').trim().replace(/\/+$/,'');
const productionSite=['ghostofferstudio.com','www.ghostofferstudio.com'].includes(window.location.hostname);
export const API_URL=productionSite&&(!configured||/^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(configured))
  ?'https://api.ghostofferstudio.com':configured||(import.meta.env.DEV?'http://localhost:4000':'');
const TOKEN_KEY = 'gop_token';
export const getToken = () => localStorage.getItem(TOKEN_KEY);
export const setToken = (t) => {
  if (t) { localStorage.setItem(TOKEN_KEY, t); return; }
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem('gop_user'); // the remembered profile goes with the session
};

export class ApiError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

/** Calls the API. Throws ApiError with the server's message on failure. */
export async function api(path, { method = 'GET', body, signal, onFrame } = {}) {
  const token = getToken();
  let res;
  try {
    res = await fetch(`${API_URL}/api${path}`, {
      method,
      signal,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new ApiError(0, 'Cannot reach the server. Check your internet connection and try again.');
  }
  if(onFrame&&res.ok){
    const reader=res.body.getReader(),decoder=new TextDecoder();
    let pending='';
    try{
      while(true){
        const {value,done}=await reader.read();
        pending+=decoder.decode(value,{stream:!done});
        const lines=pending.split('\n');pending=lines.pop();
        for(const line of lines)if(line.trim())onFrame(JSON.parse(line));
        if(done)break;
      }
      if(pending.trim())onFrame(JSON.parse(pending));
    }finally{reader.releaseLock()}
    return;
  }
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401 && token) {
      setToken(null);
      window.dispatchEvent(new Event('gop:logout'));
    }
    throw new ApiError(res.status, data?.error || `Request failed (${res.status})`, data?.details);
  }
  if (res.status !== 204 && data === null) throw new ApiError(502,'Invalid API response. Check the API origin.');
  return data;
}

/** Download a file from an authenticated endpoint. */
export async function download(path, filename) {
  const res = await fetch(`${API_URL}/api${path}`, { headers: { Authorization: `Bearer ${getToken()}` } });
  if (!res.ok) throw new ApiError(res.status, 'Download failed');
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
