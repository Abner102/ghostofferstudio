import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, getToken, setToken } from './api';
import { syncPushIdentity, unlinkPushUser } from './push';

const AuthContext = createContext(null);

// The signed-in user is remembered in the browser so pages open instantly on the next visit.
// It only decides what the screen shows: the server checks the token on every request, and
// /auth/me (below) replaces it, or clears it if the token is no longer valid.
const USER_KEY = 'gop_user';
const cachedUser = () => {
  if (!getToken()) return null;
  try { return JSON.parse(localStorage.getItem(USER_KEY) || 'null'); } catch { return null; }
};
const rememberUser = (u) => {
  try { if (u) localStorage.setItem(USER_KEY, JSON.stringify(u)); else localStorage.removeItem(USER_KEY); } catch { /* ignore */ }
};

export function AuthProvider({ children }) {
  const [user, setUserState] = useState(cachedUser);
  const [loading, setLoading] = useState(() => Boolean(getToken()) && !cachedUser());
  const setUser = useCallback((u) => {
    setUserState((prev) => {
      const next = typeof u === 'function' ? u(prev) : u;
      rememberUser(next);
      return next;
    });
  }, []);

  const refresh = useCallback(async () => {
    if (!getToken()) {
      setUser(null);
      setLoading(false);
      return null;
    }
    try {
      const { user: u } = await api('/auth/me', { signal: AbortSignal.timeout(10000) });
      setUser(u);
      return u;
    } catch (err) {
      // A rejected token signs the person out; a network problem keeps the saved session on screen.
      if ((err?.status !== 0 && err?.name !== 'AbortError') || !cachedUser()) setUser(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, [setUser]);

  useEffect(() => {
    refresh();
    const onLogout = () => { unlinkPushUser(); setUser(null); };
    // A login or logout in another tab invalidates every mounted account view.
    const onStorage = event => {
      if (event.key === 'gop_token' || event.key === null) window.location.reload();
    };
    window.addEventListener('gop:logout', onLogout);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('gop:logout', onLogout);
      window.removeEventListener('storage', onStorage);
    };
  }, [refresh]);

  // A device that already allows notifications is linked to whoever is signed in (see lib/push.js).
  useEffect(() => {
    if (!user?.id) return undefined;
    const t = setTimeout(() => syncPushIdentity(user), 2500); // after the page has settled
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const value = useMemo(() => ({
    user,
    loading,
    refresh,
    setUser,
    async login(email, password,code) {
      const r = await api('/auth/login', { method: 'POST', body: { email, password,code } });
      if(r.mfa)return r;
      setToken(r.token);
      setUser(r.user);
      return r.user;
    },
    async register(data) {
      const r = await api('/auth/register', { method: 'POST', body: data });
      setToken(r.token);
      setUser(r.user);
      return r.user;
    },
    acceptToken(token, u) {
      setToken(token);
      setUser(u);
    },
    logout() {
      api("/auth/sessions/current",{method:"DELETE"}).catch(()=>{});
      unlinkPushUser(); // this device stops receiving this person's private notifications
      setToken(null);
      setUser(null);
    },
  }), [user, loading, refresh, setUser]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);

/** Optional course onboarding never blocks a customer's AI Workspace. */
export function homePathFor(user) {
  if (!user) return '/login';
  if (user.role === 'super_admin') return '/admin/ghost-ai';
  if(user.role==='main_admin')return '/operations';
  return '/dashboard/ai/workspace';
}

export function coursePathFor(user) {
  if (user?.role !== 'member') return homePathFor(user);
  switch (user.onboardingStep) {
    case 'intro': return '/welcome';
    case 'membership': return '/membership';
    case 'program_intro': return '/program-intro';
    case 'vip_welcome': return '/vip-welcome';
    default: return '/dashboard/ai/workspace';
  }
}
