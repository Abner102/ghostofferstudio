import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from './auth';
import { useSite } from './site';

/** Fades out the loading screen from index.html. Safe to call more than once. */
export function hideSplash() {
  const el = document.getElementById('splash');
  if (!el || el.dataset.hiding) return;
  el.dataset.hiding = '1';
  el.classList.add('hide');
  setTimeout(() => el.remove(), 500);
}

/**
 * Keeps the loading screen up until the first page has what it needs (the signed-in user and,
 * on the public pages, the website content), so visitors never see a half-drawn page.
 * Gives up after 10 seconds so a slow network still shows something.
 */
export function SplashGate() {
  const { loading } = useAuth();
  const { site, error } = useSite();
  const { pathname } = useLocation();
  const needsSite = !pathname.startsWith('/admin') && !pathname.startsWith('/dashboard');
  const ready = !loading && (!needsSite || site || error);
  useEffect(() => { if (ready) hideSplash(); }, [ready]);
  useEffect(() => {
    const t = setTimeout(hideSplash, 10_000);
    return () => clearTimeout(t);
  }, []);
  return null;
}
