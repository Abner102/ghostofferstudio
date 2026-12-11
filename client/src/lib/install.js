// Installing the website as an app (PWA): registers the service worker and keeps the browser's install offer.
import { useEffect, useState } from 'react';

let offer = null;
const listeners = new Set();
const changed = () => listeners.forEach((fn) => fn());

export const isInstalled = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/** Called once at start: the browser makes its install offer early, before the page is drawn. */
export function setupApp() {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); offer = e; changed(); });
  window.addEventListener('appinstalled', () => { offer = null; changed(); });
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch((err) => console.warn('[app]', err.message)));
  }
}

/** mode: prompt (the browser can install now) | ios (Share -> Add to Home Screen) | null (installed or not offered) */
export function useInstall() {
  const [, redraw] = useState(0);
  useEffect(() => {
    const fn = () => redraw((n) => n + 1);
    listeners.add(fn);
    return () => listeners.delete(fn);
  }, []);
  const install = async () => {
    const e = offer;
    if (!e) return;
    offer = null; // an offer can be used only once
    await e.prompt();
    changed();
  };
  return { mode: isInstalled() ? null : offer ? 'prompt' : isIOS() ? 'ios' : null, install };
}
