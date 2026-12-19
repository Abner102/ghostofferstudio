import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { BellRing, Share, Smartphone, SquarePlus, X } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { enablePush, loadPush, pushSupport, rememberInvite, shouldInvite } from '../lib/push';
import { useToast } from './ui';

// Pages where the invitation may appear: the landing page and the member area (never on sign-in,
// payment or admin screens, where it would get in the way).
const ALLOWED = (path) => path === '/' || (path.startsWith('/dashboard') && path !== '/dashboard/ai/workspace');

/**
 * A friendly invitation to turn on notifications. It never opens the browser's permission dialog by
 * itself: that only happens after a click on "Enable notifications". "Maybe later" hides it for two
 * weeks, and it is shown at most three times.
 */
export default function PushPrompt() {
  const { pathname } = useLocation();
  const { user } = useAuth();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const support = pushSupport();
  const ios = support.reason === 'ios-home-screen';

  useEffect(() => {
    if (open || !ALLOWED(pathname) || !shouldInvite()) return undefined;
    // Wait until the visitor has had a look around.
    const t = setTimeout(() => {
      if (!shouldInvite()) return;
      setOpen(true);
      if (support.ok) loadPush().catch(() => {}); // ready before the click, so the permission request is instant
    }, 8000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  if (!open || !ALLOWED(pathname)) return null;

  const later = () => { rememberInvite(); setOpen(false); };
  const enable = async () => {
    setBusy(true);
    try {
      const s = await enablePush({ signedIn: Boolean(user) });
      rememberInvite({ done: true });
      setOpen(false);
      if (s.subscribed) toast('Notifications are on. You will hear from us when something important happens.');
      else if (s.permission === 'denied') toast('Notifications are blocked in your browser settings. You can allow them later from your profile.', 'error');
    } catch (err) {
      toast(err.message || 'Notifications could not be turned on.', 'error');
      setOpen(false);
      rememberInvite();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-x-3 bottom-3 z-[60] sm:inset-x-auto sm:bottom-6 sm:right-6 sm:w-[400px]" role="dialog" aria-labelledby="push-title" aria-describedby="push-text">
      <div className="animate-fade-up relative overflow-hidden rounded-3xl bg-white p-5 shadow-2xl ring-1 ring-slate-200 sm:p-6">
        <div className="pointer-events-none absolute -right-10 -top-10 h-32 w-32 rounded-full bg-gold-300/30 blur-2xl" />
        <button onClick={later} className="absolute right-3 top-3 rounded-full p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600" aria-label="Close">
          <X className="h-4 w-4" />
        </button>
        <div className="relative flex gap-4">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-gold-300 to-gold-500 text-slate-900 shadow-lg shadow-gold-500/30">
            {ios ? <Smartphone className="h-6 w-6" /> : <BellRing className="h-6 w-6 animate-[wiggle_2.4s_ease-in-out_infinite]" />}
          </span>
          <div className="min-w-0 pr-4">
            <h2 id="push-title" className="text-lg font-bold leading-tight text-slate-900">Never miss an opportunity!</h2>
            {ios ? (
              <p id="push-text" className="mt-1.5 text-sm leading-relaxed text-slate-600">
                To get notifications on iPhone or iPad, add this site to your Home Screen: tap <Share className="inline h-4 w-4 align-text-bottom" /> <strong>Share</strong>, then <SquarePlus className="inline h-4 w-4 align-text-bottom" /> <strong>Add to Home Screen</strong>. Open it from there and turn on notifications in your profile.
              </p>
            ) : (
              <p id="push-text" className="mt-1.5 text-sm leading-relaxed text-slate-600">
                Enable notifications to receive new offers, important account updates, payment confirmations and exclusive rewards directly on your device.
              </p>
            )}
          </div>
        </div>
        <div className="relative mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button onClick={later} className="btn btn-ghost justify-center" disabled={busy}>{ios ? 'Got it' : 'Maybe later'}</button>
          {!ios && (
            <button onClick={enable} className="btn btn-gold justify-center px-5" disabled={busy}>
              {busy ? 'Waiting for your browser…' : <><BellRing className="h-4 w-4" /> Enable notifications</>}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
