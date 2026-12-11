import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Eye, Mail, Menu, MessageCircle, X } from 'lucide-react';
import { Logo, RichText } from './ui';
import InstallApp from './InstallApp';
import { useSite } from '../lib/site';
import { homePathFor, useAuth } from '../lib/auth';

export function PreviewBanner() {
  const { preview } = useSite();
  if (!preview) return null;
  return (
    <div className="sticky top-0 z-50 flex flex-wrap items-center justify-center gap-3 bg-gold-400 px-4 py-2 text-center text-sm font-semibold text-slate-900">
      <Eye className="h-4 w-4" /> Preview mode: you are seeing unpublished drafts. Visitors still see the published website.
      <Link to="/admin/content" className="underline">Back to Content Manager</Link>
    </div>
  );
}

export function PublicHeader({ transparent = false }) {
  const { site } = useSite();
  const { user } = useAuth();
  const nav = site?.navigation || {};
  const [open, setOpen] = useState(false);
  const links = [
    ['#benefits', nav.benefits || 'Benefits'],
    ['#program', nav.program || 'Program'],
    ['#membership', nav.membership || 'Membership'],
    ...(site?.faq ? [['#faq', nav.faq || 'FAQ']] : []),
  ];
  const linkClass = transparent ? 'text-white/90 hover:text-white' : 'text-slate-600 hover:text-slate-900';

  return (
    <header className={`${transparent ? 'absolute inset-x-0 top-0 z-30' : 'sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur'}`}>
      <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-4 sm:px-6">
        <Logo dark={transparent} />
        <nav className="hidden items-center gap-6 md:flex" aria-label="Main">
          {transparent && links.map(([href, label]) => <a key={href} href={href} className={`text-sm font-medium ${linkClass}`}>{label}</a>)}
          {user ? (
            <Link to={homePathFor(user)} className="btn btn-green">{nav.dashboard || 'My dashboard'}</Link>
          ) : (
            <>
              <Link to="/login" className={`text-sm font-semibold ${linkClass}`}>{nav.login || 'Log in'}</Link>
              <Link to="/register" className="btn btn-gold">{nav.register || 'Register'}</Link>
            </>
          )}
        </nav>
        <button className={`md:hidden ${transparent ? 'text-white' : 'text-slate-700'}`} onClick={() => setOpen(!open)} aria-label="Menu" aria-expanded={open}>
          {open ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
        </button>
      </div>
      {open && (
        <div className="mx-4 mb-4 space-y-1 rounded-2xl bg-white p-4 shadow-xl md:hidden">
          {transparent && links.map(([href, label]) => (
            <a key={href} href={href} onClick={() => setOpen(false)} className="block rounded-lg px-3 py-2 text-slate-700 hover:bg-slate-50">{label}</a>
          ))}
          {user ? (
            <Link to={homePathFor(user)} className="btn btn-green w-full">{nav.dashboard || 'My dashboard'}</Link>
          ) : (
            <div className="grid grid-cols-2 gap-2 pt-2">
              <Link to="/login" className="btn btn-outline">{nav.login || 'Log in'}</Link>
              <Link to="/register" className="btn btn-gold">{nav.register || 'Register'}</Link>
            </div>
          )}
        </div>
      )}
    </header>
  );
}

export function PublicFooter() {
  const { site } = useSite();
  const f = site?.footer || {};
  const b = site?.branding || {};
  return (
    <footer className="border-t border-slate-200 bg-slate-50">
      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-12 sm:px-6 md:grid-cols-3">
        <div className="md:col-span-2">
          <Logo />
          <RichText html={f.aboutHtml} className="mt-4 max-w-xl text-sm text-slate-600" />
        </div>
        <div className="space-y-2 text-sm">
          {b.supportEmail && <a href={`mailto:${b.supportEmail}`} className="flex items-center gap-2 text-slate-600 hover:text-slate-900"><Mail className="h-4 w-4" />{b.supportEmail}</a>}
          {b.supportWhatsapp && (
            <a href={`https://wa.me/${b.supportWhatsapp.replace(/[^0-9]/g, '')}`} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 text-slate-600 hover:text-slate-900">
              <MessageCircle className="h-4 w-4" />{b.supportWhatsapp}
            </a>
          )}
          {(f.links || []).map((l) => (
            <a key={`${l.label}${l.url}`} href={l.url} className="block text-slate-600 hover:text-slate-900" {...(l.url?.startsWith('http') ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>{l.label}</a>
          ))}
          <InstallApp className="btn btn-outline btn-sm" />
        </div>
      </div>
      <div className="border-t border-slate-200 py-4 text-center text-xs text-slate-500">
        {f.copyright || '© Ghost Offers Partner'} · {b.poweredBy || 'Powered by EasySalesExport'}
      </div>
    </footer>
  );
}
