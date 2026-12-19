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
  Key,
  LayoutGrid,
  LifeBuoy,
  LogOut,
  Megaphone,
  Menu,
  MessageCircleQuestion,
  PanelLeftClose,
  PanelLeftOpen,
  CreditCard,
  Plug,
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
  ['/dashboard/ai/workspace', 'AI Workspace', Sparkles],
  ['/dashboard/ai/brain', 'My Business', BookOpen],
  ['/dashboard/ai/activity', 'My Tasks', ClipboardList],
  ['/dashboard/ai/plans', 'Plans & usage', CreditCard],
  ['/dashboard/ai/plugins', 'Connected apps', Plug],
  ['/dashboard/ai/settings', 'Settings', Settings],
];
const MORE_NAV = [
  ['/dashboard/ai/agents', 'Specialist permissions', Users],
  ['/dashboard/agents', 'Explore AI employees', Bot],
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
  const [collapsed, setCollapsed] = useState(() => location.pathname === '/dashboard/ai/workspace');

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

  const isWorkspace = location.pathname === '/dashboard/ai/workspace';
  const pageLabel = [...NAV, ...MORE_NAV].find(([to]) => to === location.pathname)?.[1] || 'Workspace';
  const sidebar = (
    <nav className="flex h-full flex-col" aria-label="Member">
      <div className={`flex items-center ${collapsed ? 'justify-center px-2' : 'justify-between px-5'} py-5`}>
        <div className={collapsed ? 'lg:hidden' : ''}><Logo /></div>
        {collapsed && <NavLink to="/dashboard/ai/workspace" className="hidden lg:block" aria-label="Ghost Offers home"><img src="/favicon.svg" alt="" className="h-9 w-9" /></NavLink>}
        <button type="button" className="hidden rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900 lg:block" onClick={() => setCollapsed(!collapsed)} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
          {collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
        </button>
      </div>
      <div className={`mx-3 mb-4 rounded-xl border border-slate-200 bg-slate-50 p-3 ${collapsed ? 'lg:mx-2 lg:flex lg:justify-center lg:p-2' : ''}`} title={collapsed ? user.fullName : undefined}>
        {collapsed && <span className="hidden text-xs font-bold text-emerald-800 lg:block">{user.fullName?.trim().split(/\s+/).slice(0,2).map(word=>word[0]).join('').toUpperCase() || 'Me'}</span>}
        <p className={`truncate text-sm font-semibold text-slate-900 ${collapsed ? 'lg:hidden' : ''}`}>{user.fullName}</p>
        {user.role === 'super_admin' ? <span className={`inline-flex rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-800 ${collapsed ? 'mt-1 lg:hidden' : 'mt-1'}`}>Super Admin</span> : <TierBadge tier={user.tier} className={collapsed ? 'mt-1 lg:hidden' : 'mt-1'} />}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
      <ul className={`space-y-1 ${collapsed ? 'px-2' : 'px-3'}`}>
        {NAV.map(([to, label, Icon, end]) => (
          <li key={to}>
            <NavLink
              to={to}
              end={end}
              className={({ isActive }) =>
                `group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${collapsed ? 'lg:justify-center lg:px-2' : ''} ${isActive ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-950'}`
              }
              title={collapsed ? label : undefined}
              aria-label={collapsed ? label : undefined}
            >
              <Icon className="h-[18px] w-[18px] shrink-0" /> <span className={`flex-1 ${collapsed ? 'lg:hidden' : ''}`}>{label}</span>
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
      <details className={`mt-3 border-t border-slate-200/70 pt-2 ${collapsed ? 'mx-2' : 'mx-3'}`} open={MORE_NAV.some(([to]) => location.pathname === to)}>
        <summary className={`flex cursor-pointer list-none items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-100 ${collapsed ? 'lg:justify-center lg:px-2' : ''}`} title={collapsed ? 'More' : undefined}>
          <LayoutGrid className="h-[18px] w-[18px] shrink-0" />
          <span className={`flex-1 ${collapsed ? 'lg:hidden' : ''}`}>More</span>
          <ChevronDown className={`h-4 w-4 transition-transform open:rotate-180 ${collapsed ? 'lg:hidden' : ''}`} />
        </summary>
        <ul className="mt-1 space-y-1 pl-3">
          {MORE_NAV.map(([to, label, Icon]) => (
            <li key={to}>
              <NavLink
                to={to}
                className={({ isActive }) => `flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition ${collapsed ? 'lg:justify-center lg:px-2' : ''} ${isActive ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'}`}
                title={collapsed ? label : undefined}
                aria-label={collapsed ? label : undefined}
              >
                <Icon className="h-4 w-4 shrink-0" /> <span className={`flex-1 ${collapsed ? 'lg:hidden' : ''}`}>{label}</span>
                {to === '/dashboard/notifications' && unread > 0 && <span className="rounded-full bg-red-500 px-1.5 text-xs font-bold text-white">{unread}</span>}
                {to === '/dashboard/announcements' && annUnread > 0 && <span className="rounded-full bg-red-500 px-1.5 text-xs font-bold text-white">{annUnread}</span>}
                {to === '/dashboard/live' && live && <span className="rounded-full bg-red-600 px-1.5 text-[10px] font-bold text-white">LIVE</span>}
              </NavLink>
            </li>
          ))}
        </ul>
      </details>
      </div>
      <div className={`space-y-1 border-t border-slate-200 p-3 ${collapsed ? 'lg:px-2' : ''}`}>
        {user.role === 'super_admin' && <NavLink to="/admin" className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold text-emerald-900 hover:bg-emerald-50 ${collapsed ? 'lg:justify-center lg:px-2' : ''}`} title={collapsed ? 'Admin console' : undefined}><Settings className="h-[18px] w-[18px] shrink-0" /><span className={collapsed ? 'lg:hidden' : ''}>Admin console</span></NavLink>}
        <NavLink
          to="/dashboard/questions"
          className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-100 ${collapsed ? 'lg:justify-center lg:px-2' : ''}`}
          title={collapsed ? 'Get help' : undefined}
        >
          <LifeBuoy className="h-[18px] w-[18px] shrink-0" /> <span className={collapsed ? 'lg:hidden' : ''}>Get help</span>
        </NavLink>
        <InstallApp
          className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-100 ${collapsed ? 'lg:justify-center lg:px-2' : ''}`}
        />
        <button
          onClick={logout}
          className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-100 ${collapsed ? 'lg:justify-center lg:px-2' : ''}`}
          title={collapsed ? 'Log out' : undefined}
        >
          <LogOut className="h-[18px] w-[18px] shrink-0" /> <span className={collapsed ? 'lg:hidden' : ''}>Log out</span>
        </button>
      </div>
    </nav>
  );

  const sideClass = 'border-r border-slate-200 bg-white';
  const sideWidth = collapsed ? 'lg:w-[5.25rem]' : 'lg:w-64';
  const contentOffset = collapsed ? 'lg:pl-[5.25rem]' : 'lg:pl-64';

  return (
    <div className="min-h-screen bg-[#f7f8fa] text-slate-900">
      <aside className={`fixed inset-y-0 left-0 z-30 hidden ${sideWidth} lg:block ${sideClass} transition-[width] duration-200`}>{sidebar}</aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/50" onClick={() => setOpen(false)} />
          <aside className={`absolute inset-y-0 left-0 w-72 ${sideClass}`}>
            <button
              className="absolute right-3 top-5 rounded-lg p-2 text-slate-600 hover:bg-slate-100"
              onClick={() => setOpen(false)}
              aria-label="Close menu"
            >
              <X className="h-5 w-5" />
            </button>
            {sidebar}
          </aside>
        </div>
      )}
      <div className={contentOffset}>
        {!isWorkspace && <div className="sticky top-0 z-20 hidden h-14 items-center justify-between border-b border-slate-200/80 bg-white/90 px-6 backdrop-blur lg:flex xl:px-8">
          <p className="text-sm text-slate-500"><span>Workspace</span><span className="mx-2 text-slate-300">/</span><span className="font-medium text-slate-900">{pageLabel}</span></p>
          <div className="flex items-center gap-3"><NavLink to="/dashboard/notifications" className="relative rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label="Notifications"><Bell size={18}/>{unread > 0 && <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-rose-500"/>}</NavLink><div className="border-l border-slate-200 pl-3"><p className="max-w-48 truncate text-sm font-medium text-slate-900">{user.fullName}</p><p className="text-xs capitalize text-slate-500">{user.role === 'super_admin' ? 'Super Admin' : user.tier + ' plan'}</p></div></div>
        </div>}
        <header className="sticky top-0 z-20 flex items-center justify-between border-b border-slate-200 bg-white/95 px-4 pb-3 pt-[max(.75rem,env(safe-area-inset-top))] backdrop-blur lg:hidden">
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
          className={isWorkspace ? 'w-full px-3 py-3 sm:px-4 lg:py-4' : 'mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8'}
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
