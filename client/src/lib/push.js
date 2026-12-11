// Web push through the official OneSignal Web SDK (v16), loaded from OneSignal's CDN only when needed.
//
// - The App ID is public (VITE_ONESIGNAL_APP_ID). The REST API key is never in the browser: every
//   push is sent by the server.
// - The browser's permission dialog is only opened from a click on "Enable notifications".
// - Signed-in users are linked to OneSignal with OneSignal.login(<random push ID from our API>),
//   and unlinked with OneSignal.logout() when they sign out, so a shared device stops receiving
//   the previous person's private notifications.
// - The OneSignal service worker lives in its own folder and scope (/push/onesignal/), so it never
//   replaces or clashes with another service worker of the site.
import { api } from './api';

// The live site's App ID is the default in production builds; VITE_ONESIGNAL_APP_ID replaces it.
const LIVE_APP_ID = import.meta.env.PROD ? '9d40a781-5564-44e4-b377-a4ab8dc6dd10' : '';
const APP_ID = (import.meta.env.VITE_ONESIGNAL_APP_ID || LIVE_APP_ID).trim();
const SDK_URL = 'https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js';
const SW_PATH = 'push/onesignal/OneSignalSDKWorker.js';
const SW_SCOPE = '/push/onesignal/';
const LINKED_KEY = 'gop_push_xid'; // the push ID this browser is logged in to OneSignal with

export const pushAvailable = Boolean(APP_ID);

const isIOS = () => typeof navigator !== 'undefined'
  && (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;

/**
 * Can this browser receive web push?
 * reason: off (not set up) | insecure | ios-home-screen | unsupported
 */
export function pushSupport() {
  if (!pushAvailable) return { ok: false, reason: 'off' };
  if (typeof window === 'undefined') return { ok: false, reason: 'unsupported' };
  if (!window.isSecureContext) return { ok: false, reason: 'insecure' };
  // iPhone and iPad (iOS/iPadOS 16.4+) support web push only for sites added to the Home Screen.
  if (isIOS() && !isStandalone()) return { ok: false, reason: 'ios-home-screen' };
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    return { ok: false, reason: 'unsupported' };
  }
  return { ok: true };
}

export const browserPermission = () => (typeof Notification === 'undefined' ? 'unsupported' : Notification.permission);

/** Another service worker already controlling OneSignal's scope would be replaced: never do that. */
async function scopeIsFree() {
  try {
    const regs = await navigator.serviceWorker.getRegistrations();
    const scopeUrl = new URL(SW_SCOPE, window.location.origin).href;
    const clash = regs.find((r) => r.scope === scopeUrl && !/OneSignalSDK/i.test(r.active?.scriptURL || r.installing?.scriptURL || r.waiting?.scriptURL || ''));
    if (clash) console.warn('[push] another service worker uses', SW_SCOPE, '- push not started');
    return !clash;
  } catch {
    return true;
  }
}

let sdk = null;
let failed = null; // OneSignal can be initialised only once per page: after a failure, do not try again
const FRIENDLY_ERROR = 'Notifications could not be turned on right now. Please try again later.';

/** Loads and initialises OneSignal once. Resolves to the OneSignal object, or null when unavailable. */
export function loadPush() {
  if (!pushSupport().ok) return Promise.resolve(null);
  if (failed) return Promise.reject(failed);
  if (sdk) return sdk;
  sdk = (async () => {
    if (!(await scopeIsFree())) return null;
    return new Promise((resolve, reject) => {
      window.OneSignalDeferred = window.OneSignalDeferred || [];
      window.OneSignalDeferred.push(async (OneSignal) => {
        try {
          await OneSignal.init({
            appId: APP_ID,
            serviceWorkerPath: SW_PATH,
            serviceWorkerParam: { scope: SW_SCOPE },
            // Needed when the OneSignal app is set up as "Typical site": otherwise its dashboard's worker path is used.
            serviceWorkerOverrideForTypical: true,
            allowLocalhostAsSecureOrigin: window.location.hostname === 'localhost',
            autoResubscribe: true,
            notifyButton: { enable: false },
            // Our own invitation asks first; OneSignal never prompts by itself.
            promptOptions: { slidedown: { prompts: [{ type: 'push', autoPrompt: false }] } },
          });
          resolve(OneSignal);
        } catch (err) {
          reject(err);
        }
      });
      const s = document.createElement('script');
      s.src = SDK_URL;
      s.defer = true;
      s.onerror = () => reject(new Error('The notification service could not be loaded. Check your connection or ad blocker.'));
      document.head.appendChild(s);
    });
  })().catch((err) => {
    // The technical reason goes to the console; the person sees a plain message.
    console.warn('[push]', err?.message || err);
    failed = new Error(/ad blocker/.test(err?.message || '') ? err.message : FRIENDLY_ERROR);
    throw failed;
  });
  return sdk;
}

const subscribed = (OneSignal) => Boolean(OneSignal?.User?.PushSubscription?.optedIn) && browserPermission() === 'granted';

/** State of this device: { support, permission, subscribed }. Loads the SDK only if permission was given before. */
export async function pushState() {
  const support = pushSupport();
  const permission = browserPermission();
  if (!support.ok) return { support, permission, subscribed: false };
  if (permission !== 'granted') return { support, permission, subscribed: false };
  try {
    return { support, permission, subscribed: subscribed(await loadPush()) };
  } catch {
    return { support, permission, subscribed: false, error: true };
  }
}

let pushIdCache = null;
async function myPushId() {
  if (!pushIdCache) pushIdCache = api('/push/me').then((r) => r.externalId).catch((err) => { pushIdCache = null; throw err; });
  return pushIdCache;
}

/** Links this browser's OneSignal subscription to the signed-in user (only once per user and push ID). */
async function linkUser(OneSignal) {
  const xid = await myPushId();
  if (localStorage.getItem(LINKED_KEY) === xid && (OneSignal.User?.externalId ?? xid) === xid) return;
  await OneSignal.login(xid);
  localStorage.setItem(LINKED_KEY, xid);
}

/**
 * Called from a click. Asks the browser for permission, subscribes this device and, when signed in,
 * links it to the account. Returns the new state.
 */
export async function enablePush({ signedIn }) {
  const OneSignal = await loadPush();
  if (!OneSignal) throw new Error('Notifications are not available in this browser.');
  if (browserPermission() !== 'granted') await OneSignal.Notifications.requestPermission();
  if (browserPermission() === 'denied') return pushState();
  if (browserPermission() === 'granted') {
    await OneSignal.User.PushSubscription.optIn();
    if (signedIn) await linkUser(OneSignal).catch((err) => console.warn('[push] link failed', err.message));
  }
  return pushState();
}

/** Turns push off on this device only (other devices of the account keep theirs). */
export async function disablePush() {
  const OneSignal = await loadPush();
  if (OneSignal) await OneSignal.User.PushSubscription.optOut();
  return pushState();
}

/** On start and after sign-in: a device that already allowed notifications is linked to the current user. */
export async function syncPushIdentity(user) {
  if (!user || !pushSupport().ok || browserPermission() !== 'granted') return;
  try {
    const OneSignal = await loadPush();
    if (OneSignal) await linkUser(OneSignal);
  } catch (err) {
    console.warn('[push] could not link this device', err?.message || err);
  }
}

/** The push ID changes with the password: forget the cached one and link again. */
export function refreshPushIdentity(user) {
  pushIdCache = null;
  return syncPushIdentity(user);
}

/** On sign-out: unlink this device so it no longer receives the previous user's private notifications. */
export async function unlinkPushUser() {
  pushIdCache = null;
  if (!localStorage.getItem(LINKED_KEY)) return;
  localStorage.removeItem(LINKED_KEY);
  try {
    const OneSignal = await loadPush();
    if (OneSignal) await OneSignal.logout();
  } catch (err) {
    console.warn('[push] could not unlink this device', err?.message || err);
  }
}

// ---------------------------------------------------------------- Invitation frequency

const PROMPT_KEY = 'gop_push_prompt';
const PROMPT_GAP_MS = 14 * 24 * 3600_000; // after "Maybe later", ask again in two weeks
const PROMPT_MAX = 3; // and never more than three times

export function shouldInvite() {
  const support = pushSupport();
  if (support.reason === 'off' || support.reason === 'insecure' || support.reason === 'unsupported') return false;
  if (support.ok && browserPermission() !== 'default') return false; // already allowed or blocked: never nag
  try {
    const seen = JSON.parse(localStorage.getItem(PROMPT_KEY) || '{}');
    if ((seen.count || 0) >= PROMPT_MAX) return false;
    if (seen.done) return false;
    return !seen.last || Date.now() - seen.last > PROMPT_GAP_MS;
  } catch {
    return true;
  }
}

export function rememberInvite({ done = false } = {}) {
  try {
    const seen = JSON.parse(localStorage.getItem(PROMPT_KEY) || '{}');
    localStorage.setItem(PROMPT_KEY, JSON.stringify({ count: (seen.count || 0) + 1, last: Date.now(), done: done || seen.done || false }));
  } catch { /* private mode */ }
}
