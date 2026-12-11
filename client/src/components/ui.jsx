import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Crown, Gem, Loader2, Lock, User, X } from 'lucide-react';
import { optimized } from '../lib/img';
import { useSite } from '../lib/site';

export function Spinner({ className = 'h-5 w-5' }) {
  return <Loader2 className={`animate-spin ${className}`} aria-hidden="true" />;
}

export function PageLoader({ label = 'Loading…' }) {
  return (
    <div className="flex min-h-[40vh] flex-col items-center justify-center gap-4 text-slate-500 animate-page" role="status">
      <div className="relative h-14 w-14">
        <div className="loader-ring absolute inset-0 rounded-full border-[3px] border-slate-200 border-t-gold-500 border-r-brand-blue" />
        <div className="loader-core absolute inset-[14px] rounded-full bg-gradient-to-br from-gold-300 to-gold-500 shadow-[0_0_18px_rgba(227,179,65,.55)]" />
      </div>
      <div className="loader-bar h-1 w-28 rounded-full bg-slate-200" aria-hidden="true" />
      <span className="text-sm font-medium tracking-wide">{label}</span>
    </div>
  );
}

/** Grey shimmering blocks shown while a dashboard loads. */
export function SkeletonCards({ count = 4 }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => <div key={i} className="skeleton h-28" />)}
    </div>
  );
}

export function ErrorBox({ error, onRetry }) {
  if (!error) return null;
  return (
    <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800" role="alert">
      <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
      <div className="flex-1">{typeof error === 'string' ? error : error.message}</div>
      {onRetry && <button className="btn btn-sm btn-outline" onClick={onRetry}>Try again</button>}
    </div>
  );
}

export function Notice({ children, tone = 'blue' }) {
  const tones = {
    blue: 'border-blue-200 bg-blue-50 text-blue-900',
    green: 'border-green-200 bg-green-50 text-green-900',
    gold: 'border-gold-200 bg-gold-50 text-gold-700',
    slate: 'border-slate-200 bg-slate-50 text-slate-700',
    red: 'border-red-200 bg-red-50 text-red-900',
  };
  return <div className={`rounded-xl border p-4 text-sm ${tones[tone]}`}>{children}</div>;
}

export function Logo({ size = 'md', dark = false }) {
  const { site } = useSite() || {};
  const b = site?.branding || {};
  const big = size === 'lg';
  return (
    <Link to="/" className="flex items-center gap-3" aria-label={`${b.siteName || 'Ghost Offers Partner'} home`}>
      {b.logoUrl ? (
        <img src={optimized(b.logoUrl, big ? 320 : 240)} alt="" decoding="async" className={big ? 'h-12 w-auto' : 'h-9 w-auto'} />
      ) : (
        <img src="/favicon.svg" alt="" className={big ? 'h-12 w-12' : 'h-9 w-9'} />
      )}
      <span className="leading-tight">
        <span className={`block font-extrabold tracking-wider ${big ? 'text-xl' : 'text-sm sm:text-base'} ${dark ? 'text-white' : 'text-slate-900'}`}>
          {(b.siteName || 'Ghost Offers Partner').toUpperCase()}
        </span>
        <span className={`block text-[10px] font-semibold tracking-[0.18em] ${dark ? 'text-gold-300' : 'text-brand-blue'}`}>
          {(b.poweredBy || 'Powered by EasySalesExport').toUpperCase()}
        </span>
      </span>
    </Link>
  );
}

export function TierBadge({ tier, className = '' }) {
  if (tier === 'vvip') {
    return (
      <span className={`inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-slate-900 to-slate-700 px-2.5 py-0.5 text-xs font-bold text-gold-300 ring-1 ring-gold-400 ${className}`}>
        <Gem className="h-3.5 w-3.5" /> VVIP
      </span>
    );
  }
  if (tier === 'vip') {
    return (
      <span className={`inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-gold-300 to-gold-400 px-2.5 py-0.5 text-xs font-bold text-slate-900 ${className}`}>
        <Crown className="h-3.5 w-3.5" /> VIP
      </span>
    );
  }
  return (
    <span className={`inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700 ${className}`}>
      <User className="h-3.5 w-3.5" /> Free
    </span>
  );
}

export function StatusPill({ status }) {
  const map = {
    success: 'bg-green-100 text-green-800', sent: 'bg-green-100 text-green-800', active: 'bg-green-100 text-green-800', published: 'bg-green-100 text-green-800',
    pending: 'bg-amber-100 text-amber-800', scheduled: 'bg-blue-100 text-blue-800', sending: 'bg-blue-100 text-blue-800', draft: 'bg-slate-100 text-slate-700',
    review: 'bg-orange-100 text-orange-800', skipped: 'bg-slate-100 text-slate-600', abandoned: 'bg-slate-100 text-slate-600',
    failed: 'bg-red-100 text-red-800', cancelled: 'bg-slate-100 text-slate-600', suspended: 'bg-red-100 text-red-800', archived: 'bg-slate-100 text-slate-600',
    live: 'bg-red-100 text-red-700', upcoming: 'bg-blue-100 text-blue-800', completed: 'bg-slate-200 text-slate-700',
    paused: 'bg-amber-100 text-amber-800', quota_wait: 'bg-amber-100 text-amber-800',
  };
  const label = status === 'quota_wait' ? 'waiting for quota' : String(status ?? '').replace(/_/g, ' ');
  return <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold capitalize ${map[status] || 'bg-slate-100 text-slate-700'}`}>{label}</span>;
}

export function RichText({ html, className = '' }) {
  // Content is sanitized by the server when it is saved.
  if (!html) return null;
  return <div className={`rich-text ${className}`} dangerouslySetInnerHTML={{ __html: html }} />;
}

export function Modal({ open, onClose, title, children, wide = false, footer }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && onClose?.();
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [open, onClose]);
  if (!open) return null;
  // Rendered on <body>: inside an animated page, "fixed" would only cover the page area, not the screen.
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div role="dialog" aria-modal="true" aria-label={title}
        className={`flex max-h-[95vh] w-full flex-col rounded-t-2xl bg-white shadow-xl sm:rounded-2xl ${wide ? 'sm:max-w-4xl' : 'sm:max-w-xl'}`}>
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Close"><X className="h-5 w-5" /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 px-5 py-3">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

const ToastContext = createContext(() => {});
export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const push = useCallback((message, tone = 'success') => {
    const id = Math.random();
    setToasts((t) => [...t, { id, message, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4500);
  }, []);
  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-[min(92vw,380px)] flex-col gap-2" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`pointer-events-auto flex items-start gap-2 rounded-xl px-4 py-3 text-sm text-white shadow-lg ${t.tone === 'error' ? 'bg-red-600' : 'bg-slate-900'}`}>
            {t.tone === 'error' ? <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> : <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-green-400" />}
            <span>{t.message}</span>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
export const useToast = () => useContext(ToastContext);

export function Field({ label, error, hint, children, htmlFor }) {
  return (
    <div>
      {label && <label className="label" htmlFor={htmlFor}>{label}</label>}
      {children}
      {hint && !error && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
    </div>
  );
}

export function Toggle({ checked, onChange, label, disabled }) {
  return (
    <label className={`inline-flex items-center gap-3 ${disabled ? 'opacity-60' : 'cursor-pointer'}`}>
      <button type="button" role="switch" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)}
        className={`relative h-6 w-11 rounded-full transition ${checked ? 'bg-brand-green' : 'bg-slate-300'}`}>
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition ${checked ? 'left-[22px]' : 'left-0.5'}`} />
      </button>
      {label && <span className="text-sm text-slate-700">{label}</span>}
    </label>
  );
}

export function EmptyState({ icon: Icon, title, text, action }) {
  return (
    <div className="rounded-2xl border border-dashed border-slate-300 p-8 text-center">
      {Icon && <Icon className="mx-auto mb-3 h-8 w-8 text-slate-400" />}
      <p className="font-semibold text-slate-800">{title}</p>
      {text && <p className="mt-1 text-sm text-slate-500">{text}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function LockedOverlay({ tier = 'vip', text }) {
  return (
    <div className="flex items-center gap-2 rounded-lg bg-slate-900/5 px-3 py-2 text-xs font-medium text-slate-600">
      <Lock className="h-4 w-4 text-gold-500" />
      <span>{text || `${tier === 'vvip' ? 'VVIP' : 'VIP'} members only.`} <Link to="/dashboard/upgrade" className="font-semibold text-brand-blue underline">Upgrade</Link></span>
    </div>
  );
}

export function SectionTitle({ eyebrow, title, subtitle, center = false }) {
  return (
    <div className={center ? 'mx-auto max-w-2xl text-center' : ''}>
      {eyebrow && <p className="mb-2 text-xs font-bold uppercase tracking-[0.2em] text-brand-blue">{eyebrow}</p>}
      <h2 className="text-2xl font-bold text-slate-900 sm:text-3xl">{title}</h2>
      {subtitle && <p className="mt-2 text-slate-600">{subtitle}</p>}
    </div>
  );
}

/** Small hook for loading data from the API with loading and error state. */
export function useApi(loader, deps = []) {
  const [state, setState] = useState({ data: null, loading: true, error: null });
  const load = useCallback(async () => {
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const data = await loader();
      setState({ data, loading: false, error: null });
    } catch (error) {
      setState({ data: null, loading: false, error });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => { load(); }, [load]);
  return { ...state, reload: load, setData: (fn) => setState((s) => ({ ...s, data: typeof fn === 'function' ? fn(s.data) : fn })) };
}
