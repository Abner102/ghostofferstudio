import { Suspense, useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  Users,
  Bell,
  BookOpen,
  Bot,
  CalendarDays,
  Clapperboard,
  ClipboardList,
  Crown,
  ChevronDown,
  FolderDown,
  Home,
  Key,
  LayoutGrid,
  LifeBuoy,
  LogOut,
  Megaphone,
  Menu,
  MessageCircleQuestion,
  Radio,
  Settings,
  X,
  Sparkles,
} from 'lucide-react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { Logo, TierBadge, PageLoader } from '../../components/ui';
import InstallApp from '../../components/InstallApp';

const NAV = [
  ['/dashboard', 'Home', Home, true],
  ['/dashboard/ai/agents', 'My AI Team', Users],
  ['/dashboard/ai/workspace', 'AI Workspace', Sparkles],
  ['/dashboard/ai/brain', 'My Business', BookOpen],
  ['/dashboard/ai/activity', 'My Tasks', ClipboardList],
  ['/dashboard/ai/settings', 'Settings', Settings],
];
const MORE_NAV = [
  ['/dashboard/agents', 'Explore AI employees', Bot],
  ['/dashboard/ai/plugins', 'Connected applications', LayoutGrid],
  ['/dashboard/ai/plans', 'Plan and payments', Crown],
  ['/dashboard/ai/automation', 'Scheduled briefings', CalendarDays],
  ['/dashboard/ai/conversations', 'Conversation history', MessageCircleQuestion],
  ['/dashboard/ai/connections', 'Connect ChatGPT or Claude', Sparkles],
  ['/dashboard/ai/usage', 'AI usage', Crown],
  ['/dashboard/ai/affiliates', 'Affiliate program', Users],
  ['/dashboard/api-tokens', 'Developer access', Key],
  ['/dashboard/live', 'Live sessions', Radio],
  ['/dashboard/program', 'Program schedule', CalendarDays],
  ['/dashboard/lessons', 'Video lessons', Clapperboard],
  ['/dashboard/library', 'Videos and recordings', BookOpen],
  ['/dashboard/resources', 'Learning resources', FolderDown],
  ['/dashboard/assignments', 'Assignments', ClipboardList],
  ['/dashboard/features', 'All features', LayoutGrid],
  ['/dashboard/questions', 'Help and support', MessageCircleQuestion],
  ['/dashboard/announcements', 'Announcements', Megaphone],
  ['/dashboard/notifications', 'Notifications', Bell],
  ['/dashboard/upgrade', 'Membership', Crown],
];

export default function MemberLayout() {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const [annUnread, setAnnUnread] = useState(0);
  const [live, setLive] = useState(false);
  const location = useLocation();

  useEffect(() => {
    setOpen(false);
  }, [location.pathname]);
  useEffect(() => {
    let alive = true;
    const load = () =>
      api('/member/notifications')
        .then((r) => alive && setUnread(r.notifications.filter((n) => !n.read_at).length))
        .catch(() => {});
    const loadAnn = () =>
      api('/member/announcements/unread-count')
        .then((r) => alive && setAnnUnread(r.unread))
        .catch(() => {});
    const loadLive = () =>
      api('/member/live')
        .then((r) => alive && setLive(r.rooms.some((x) => x.is_live && !x.locked)))
        .catch(() => {});
    load();
    loadAnn();
    loadLive();
    const t = setInterval(() => {
      load();
      loadAnn();
      loadLive();
    }, 60_000);
    // Announcement pages tell the layout when something was marked as read.
    window.addEventListener('announcements:read', loadAnn);
    return () => {
      alive = false;
      clearInterval(t);
      window.removeEventListener('announcements:read', loadAnn);
    };
  }, [location.pathname]);

  const premium = user.tier !== 'free';
  const sidebar = (
    <nav className="flex h-full flex-col" aria-label="Member">
      <div className="px-5 py-5">
        <Logo dark={premium} />
      </div>
      <div className={`mx-4 mb-4 rounded-xl p-3 ${premium ? 'bg-white/5 ring-1 ring-gold-400/30' : 'bg-slate-50'}`}>
        <p className={`truncate text-sm font-semibold ${premium ? 'text-white' : 'text-slate-900'}`}>{user.fullName}</p>
        <TierBadge tier={user.tier} className="mt-1" />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
      <ul className="space-y-1 px-3">
        {NAV.map(([to, label, Icon, end]) => (
          <li key={to}>
            <NavLink
              to={to}
              end={end}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition ${
                  isActive
                    ? premium
                      ? 'bg-gold-400 text-slate-900'
                      : 'bg-brand-blue text-white'
                    : premium
                      ? 'text-slate-300 hover:bg-white/10'
                      : 'text-slate-600 hover:bg-slate-100'
                }`
              }
            >
              <Icon className="h-4 w-4" /> <span className="flex-1">{label}</span>
              {to === '/dashboard/live' && live && (
                <span className="rounded-full bg-red-600 px-1.5 text-[10px] font-bold text-white">LIVE</span>
              )}
              {to === '/dashboard/notifications' && unread > 0 && (
                <span className="rounded-full bg-red-500 px-1.5 text-xs font-bold text-white">{unread}</span>
              )}
              {to === '/dashboard/announcements' && annUnread > 0 && (
                <span
                  className="rounded-full bg-red-500 px-1.5 text-xs font-bold text-white"
                  aria-label={`${annUnread} unread announcements`}
                >
                  {annUnread}
                </span>
              )}
            </NavLink>
          </li>
        ))}
      </ul>
      <details className="mx-3 mt-3 border-t border-slate-200/70 pt-2" open={MORE_NAV.some(([to]) => location.pathname === to)}>
        <summary className={`flex cursor-pointer list-none items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium ${premium ? 'text-slate-300 hover:bg-white/10' : 'text-slate-600 hover:bg-slate-100'}`}>
          <LayoutGrid className="h-4 w-4" />
          <span className="flex-1">More</span>
          <ChevronDown className="h-4 w-4 transition-transform open:rotate-180" />
        </summary>
        <ul className="mt-1 max-h-[36vh] space-y-1 overflow-y-auto pl-3">
          {MORE_NAV.map(([to, label, Icon]) => (
            <li key={to}>
              <NavLink
                to={to}
                className={({ isActive }) => `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition ${isActive ? premium ? 'bg-gold-400 text-slate-900' : 'bg-brand-blue text-white' : premium ? 'text-slate-300 hover:bg-white/10' : 'text-slate-600 hover:bg-slate-100'}`}
              >
                <Icon className="h-4 w-4" /> <span className="flex-1">{label}</span>
                {to === '/dashboard/notifications' && unread > 0 && <span className="rounded-full bg-red-500 px-1.5 text-xs font-bold text-white">{unread}</span>}
                {to === '/dashboard/announcements' && annUnread > 0 && <span className="rounded-full bg-red-500 px-1.5 text-xs font-bold text-white">{annUnread}</span>}
                {to === '/dashboard/live' && live && <span className="rounded-full bg-red-600 px-1.5 text-[10px] font-bold text-white">LIVE</span>}
              </NavLink>
            </li>
          ))}
        </ul>
      </details>
      </div>
      <div className="p-3">
        <NavLink
          to="/dashboard/questions"
          className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium ${premium ? 'text-emerald-200 hover:bg-white/10' : 'text-emerald-800 hover:bg-emerald-50'}`}
        >
          <LifeBuoy className="h-4 w-4" /> Get help
        </NavLink>
        <InstallApp
          className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium ${premium ? 'text-gold-300 hover:bg-white/10' : 'text-brand-blue hover:bg-slate-100'}`}
        />
        <button
          onClick={logout}
          className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium ${premium ? 'text-slate-300 hover:bg-white/10' : 'text-slate-600 hover:bg-slate-100'}`}
        >
          <LogOut className="h-4 w-4" /> Log out
        </button>
      </div>
    </nav>
  );

  const sideClass = premium ? 'bg-gradient-to-b from-slate-950 to-slate-900' : 'border-r border-slate-200 bg-white';

  return (
    <div className="min-h-screen bg-slate-50">
      <aside className={`fixed inset-y-0 left-0 z-30 hidden w-64 lg:block ${sideClass}`}>{sidebar}</aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/50" onClick={() => setOpen(false)} />
          <aside className={`absolute inset-y-0 left-0 w-72 ${sideClass}`}>
            <button
              className={`absolute right-3 top-5 ${premium ? 'text-white' : 'text-slate-600'}`}
              onClick={() => setOpen(false)}
              aria-label="Close menu"
            >
              <X className="h-5 w-5" />
            </button>
            {sidebar}
          </aside>
        </div>
      )}
      <div className="lg:pl-64">
        <header className="sticky top-0 z-20 flex items-center justify-between border-b border-slate-200 bg-white/90 px-4 pb-3 pt-[max(.75rem,env(safe-area-inset-top))] backdrop-blur lg:hidden">
          <button onClick={() => setOpen(true)} aria-label="Open menu">
            <Menu className="h-6 w-6 text-slate-700" />
          </button>
          <Logo />
          <NavLink to="/dashboard/notifications" className="relative" aria-label="Notifications">
            <Bell className="h-6 w-6 text-slate-700" />
            {unread > 0 && (
              <span className="absolute -right-1 -top-1 rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">
                {unread}
              </span>
            )}
          </NavLink>
        </header>
        <main
          className={
            location.pathname === '/dashboard/ai/workspace'
              ? 'w-full px-3 py-3 sm:px-4 lg:py-4'
              : 'mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:py-8'
          }
        >
          <Suspense fallback={<PageLoader />}>
            <div key={location.pathname} className="animate-page">
              <Outlet />
            </div>
          </Suspense>
        </main>
      </div>
    </div>
  );
}
