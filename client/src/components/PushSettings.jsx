import { useEffect, useState } from 'react';
import { BellOff, BellRing, CheckCircle2, Share, ShieldAlert, Smartphone } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { disablePush, enablePush, pushState } from '../lib/push';
import { Notice, Spinner, useToast } from './ui';

const HELP = {
  off: 'Push notifications are not set up on this website yet.',
  insecure: 'Notifications need a secure (https) connection.',
  unsupported: 'This browser does not support web push notifications. Chrome, Edge, Firefox and Safari 16 or newer do.',
};

function StatusBadge({ state }) {
  if (!state) return <span className="inline-flex items-center gap-1.5 text-xs text-slate-500"><Spinner className="h-3.5 w-3.5" /> Checking…</span>;
  const [cls, text] = state.subscribed
    ? ['bg-green-50 text-green-700 ring-green-200', 'On for this device']
    : state.permission === 'denied'
      ? ['bg-red-50 text-red-700 ring-red-200', 'Blocked in this browser']
      : !state.support.ok
        ? ['bg-slate-100 text-slate-600 ring-slate-200', state.support.reason === 'ios-home-screen' ? 'Needs Home Screen' : 'Not available']
        : ['bg-slate-100 text-slate-600 ring-slate-200', 'Off for this device'];
  return <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ${cls}`}>{text}</span>;
}

/**
 * Push notification settings: this device on/off (stored by the browser and OneSignal) and which
 * categories the account wants (stored on our server and applied to every device of the account).
 */
export default function PushSettings({ showCategories = true }) {
  const { user } = useAuth();
  const toast = useToast();
  const [state, setState] = useState(null);
  const [prefs, setPrefs] = useState(null);
  const [busy, setBusy] = useState(null);

  useEffect(() => {
    let live = true;
    pushState().then((s) => live && setState(s));
    if (showCategories) api('/push/me').then((p) => live && setPrefs(p)).catch(() => live && setPrefs({ error: true }));
    return () => { live = false; };
  }, [showCategories]);

  const turnOn = async () => {
    setBusy('device');
    try {
      const s = await enablePush({ signedIn: Boolean(user) });
      setState(s);
      if (s.subscribed) toast('Notifications are on for this device.');
      else if (s.permission === 'denied') toast('Your browser blocked notifications. See the steps below to allow them.', 'error');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(null);
    }
  };
  const turnOff = async () => {
    setBusy('device');
    try {
      setState(await disablePush());
      toast('Notifications are off for this device.');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(null);
    }
  };
  const toggleCategory = async (key) => {
    const next = prefs.categories.includes(key) ? prefs.categories.filter((k) => k !== key) : [...prefs.categories, key];
    const before = prefs;
    setPrefs({ ...prefs, categories: next });
    setBusy(key);
    try {
      setPrefs(await api('/push/me', { method: 'PUT', body: { categories: next } }));
    } catch (err) {
      setPrefs(before);
      toast(err.message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const reason = state?.support?.reason;
  return (
    <section className="card space-y-5 p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-gold-300 to-gold-500 text-slate-900 shadow shadow-gold-500/30"><BellRing className="h-5 w-5" /></span>
          <div>
            <h2 className="font-semibold text-slate-900">Push notifications</h2>
            <p className="text-sm text-slate-500">Alerts on this device, even when the website is closed.</p>
          </div>
        </div>
        <StatusBadge state={state} />
      </div>

      {state && (
        state.subscribed ? (
          <div className="flex flex-wrap items-center gap-3">
            <p className="flex items-center gap-2 text-sm text-green-700"><CheckCircle2 className="h-4 w-4" /> This device receives your notifications.</p>
            <button className="btn btn-outline btn-sm" onClick={turnOff} disabled={busy === 'device'}><BellOff className="h-4 w-4" /> Turn off on this device</button>
          </div>
        ) : state.permission === 'denied' ? (
          <Notice tone="red">
            <p className="flex items-center gap-2 font-semibold"><ShieldAlert className="h-4 w-4" /> Notifications are blocked for this site</p>
            <p className="mt-1 text-sm">Click the lock or settings icon next to the address bar, set <strong>Notifications</strong> to <strong>Allow</strong>, then reload this page. On Android: browser menu → Settings → Site settings → Notifications.</p>
          </Notice>
        ) : reason === 'ios-home-screen' ? (
          <Notice tone="blue">
            <p className="flex items-center gap-2 font-semibold"><Smartphone className="h-4 w-4" /> iPhone and iPad</p>
            <p className="mt-1 text-sm">Notifications work on iOS and iPadOS 16.4 or newer for sites on the Home Screen. In Safari, tap <Share className="inline h-4 w-4 align-text-bottom" /> <strong>Share</strong> → <strong>Add to Home Screen</strong>, open the site from your Home Screen, sign in and come back here.</p>
          </Notice>
        ) : !state.support.ok ? (
          <Notice tone="slate">{HELP[reason] || HELP.unsupported}</Notice>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <button className="btn btn-gold" onClick={turnOn} disabled={busy === 'device'}>
              {busy === 'device' ? <><Spinner className="h-4 w-4" /> Waiting for your browser…</> : <><BellRing className="h-4 w-4" /> Enable notifications on this device</>}
            </button>
            <p className="text-xs text-slate-500">Your browser will ask for permission.</p>
          </div>
        )
      )}

      {showCategories && (
        <div>
          <h3 className="text-sm font-semibold text-slate-900">What should we notify you about?</h3>
          <p className="mb-3 text-xs text-slate-500">Applies to all your devices.</p>
          {!prefs ? <Spinner className="h-4 w-4" /> : prefs.error ? <Notice tone="red">Your choices could not be loaded. Reload the page to try again.</Notice> : (
            <div className="grid gap-2 sm:grid-cols-2">
              {prefs.options.map((o) => {
                const on = prefs.categories.includes(o.key);
                return (
                  <label key={o.key} className={`flex cursor-pointer gap-3 rounded-xl p-3 ring-1 transition ${on ? 'bg-gold-50/60 ring-gold-200' : 'bg-white ring-slate-200 hover:bg-slate-50'}`}>
                    <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[#c99a1a]" checked={on} disabled={busy === o.key} onChange={() => toggleCategory(o.key)} />
                    <span><span className="block text-sm font-medium text-slate-900">{o.label}</span><span className="block text-xs text-slate-500">{o.description}</span></span>
                  </label>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
