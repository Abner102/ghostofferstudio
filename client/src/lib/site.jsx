import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, getToken } from './api';

const SiteContext = createContext(null);

export const isPreviewMode = () => new URLSearchParams(window.location.search).get('preview') === '1' && Boolean(getToken());

/**
 * Loads all website content from the database. In preview mode (?preview=1, admin only)
 * unpublished drafts are shown instead of published content.
 */
// The last published content is kept in the browser so repeat visits show the page instantly;
// fresh content from the server replaces it a moment later.
const CACHE_KEY = 'gop_site_v1';
const readCache = () => {
  try { return JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'); } catch { return null; }
};
const writeCache = (data) => {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(data)); } catch { /* storage full or blocked */ }
};

export function SiteProvider({ children }) {
  const [preview] = useState(isPreviewMode);
  const [site, setSite] = useState(() => (preview ? null : readCache()));
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    try {
      const data = preview ? await api('/admin/cms/preview') : await api('/public/site');
      setSite(data);
      if (!preview) writeCache(data);
      setError(null);
    } catch (err) {
      if (preview) {
        // Not an admin: fall back to the public website.
        try {
          setSite(await api('/public/site'));
          return;
        } catch { /* fall through */ }
      }
      // A saved copy keeps the page usable; the error only shows when there is nothing to show.
      if (preview || !readCache()) setError(err.message);
    }
  }, [preview]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    const b = site?.branding;
    if (!b) return;
    document.title = `${b.siteName || 'Ghost Offers Partner'} | ${b.poweredBy || 'Powered by EasySalesExport'}`;
    if (b.faviconUrl) {
      const link = document.querySelector("link[rel='icon']");
      if (link) link.href = b.faviconUrl;
    }
  }, [site]);

  return <SiteContext.Provider value={{ site, error, reload: load, preview }}>{children}</SiteContext.Provider>;
}

export const useSite = () => useContext(SiteContext);

/** Text from a CMS section, with a fallback while loading. */
export function useText(section) {
  const { site } = useSite();
  return site?.[section] || {};
}
