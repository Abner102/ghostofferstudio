import { Suspense, useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  Settings2,
  Cpu,
  BarChart3,
  Bell,
  CalendarRange,
  Clapperboard,
  Layers,
  LayoutGrid,
  PieChart,
  PlusSquare,
  Radio,
  Search,
  ClipboardList,
  CreditCard,
  Crown,
  Eye,
  Film,
  FolderOpen,
  Bot,
  History,
  ImageIcon,
  Inbox,
  Megaphone,
  PenSquare,
  ShieldOff,
  Activity,
  LayoutTemplate,
  LogOut,
  Mail,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  MessageCircle,
  MessageCircleQuestion,
  Plug,
  ToggleRight,
  Newspaper,
  Send,
  Users,
  Video,
  X,
} from 'lucide-react';
import { useAuth } from '../../lib/auth';
import { Logo, PageLoader } from '../../components/ui';
import InstallApp from '../../components/InstallApp';

const GROUPS = [
  [
    'Platform',
    [
      ['/admin', 'Command Centre', BarChart3, true],
      ['/admin/members', 'Customers', Users, true],
      ['/admin/studio', 'Subscription Management', Crown],
      ['/admin/finance', 'Finance and Revenue', PieChart],
      ['/admin/credits', 'AI Credit Management', CreditCard],
      ['/admin/payments', 'Payments', CreditCard],
      ['/admin/memberships', 'Memberships and plans', Crown],
    ],
  ],
  [
    'AI System',
    [
      ['/admin/ghost-ai', 'AI Chat', Bot, true],
      ['/admin/ghost-ai?view=brain', 'Agent setup', Bot, true],
      ['/admin/models', 'AI Model Management', Cpu],
      ['/admin/brains', 'Business Brain Management', Layers],
      ['/admin/mcp', 'MCP Management', Plug],
      ['/admin/plugins', 'Plugin Management', LayoutGrid],
      ['/admin/studio?view=ideas', 'Ghost Intelligence', Bot],
    ],
  ],
  [
    'Operations',
    [
      ['/admin/automation', 'Automations and briefings', CalendarRange],
      ['/admin/questions', 'Customer Support', MessageCircleQuestion],
      ['/admin/campaigns', 'Communications', Megaphone, true],
      ['/admin/messages', 'Send a message', Send],
      ['/admin/notifications', 'Notifications', Bell],
      ['/admin/email-logs', 'Email logs', Mail],
      ['/admin/campaigns/history', 'Sent emails', Inbox],
      ['/admin/integrations', 'Paystack and integrations', Plug],
    ],
  ],
  [
    'Growth',
    [
      ['/admin/affiliates', 'Affiliate Management', Users],
      ['/admin/announcements', 'Announcements', Newspaper],
      ['/admin/content', 'Website Content', LayoutTemplate],
      ['/admin/feature-cards', 'Feature catalogue', LayoutGrid],
      ['/admin/community', 'Business communities', MessageCircle],
      ['/admin/media', 'Media library', ImageIcon],
      ['/admin/content-videos', 'Scheduled videos', Clapperboard, true],
      ['/admin/content-videos/new', 'Add a video', PlusSquare],
      ['/admin/content-videos/series', 'Video series', Layers],
      ['/admin/content-videos/analytics', 'Video analytics', PieChart],
      ['/admin/campaigns/new', 'Write an email', PenSquare],
      ['/admin/campaigns/audience', 'Email blocks and unsubscribes', ShieldOff],
      ['/admin/campaigns/reports', 'Email delivery reports', Activity],
    ],
  ],
  [
    'People and Learning',
    [
      ['/admin/team', 'Staff access and permissions', Users],
      ['/admin/team?view=create', 'Invite a staff member', PlusSquare],
      ['/admin/team?view=permissions', 'Staff permissions', Settings2],
      ['/admin/team?view=logs', 'Staff activity history', History],
      ['/admin/youtube-live', 'YouTube Live Scheduler', CalendarRange],
      ['/admin/live', 'Live rooms', Radio],
      ['/admin/programs', 'Programs and schedule', CalendarRange],
      ['/admin/videos', 'Video centre', Video],
      ['/admin/recordings', 'Recordings', Film],
      ['/admin/resources', 'Resources', FolderOpen],
      ['/admin/assignments', 'Assignments', ClipboardList],
    ],
  ],
  [
    'System',
    [
      ['/admin/infrastructure', 'System health', Activity],
      ['/admin/audit', 'Security and permissions', ShieldOff],
      ['/admin/features', 'System settings', Settings2],
    ],
  ],
];

export default function AdminLayout() {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const [navQuery, setNavQuery] = useState('');
  const location = useLocation();
  const chat = location.pathname === '/admin/ghost-ai' && !new URLSearchParams(location.search).has('view');
  const [collapsed, setCollapsed] = useState(chat);
  useEffect(() => { setCollapsed(chat); }, [chat]);
  useEffect(() => setOpen(false), [location.pathname, location.search]);
  const q = navQuery.trim().toLowerCase();
  const visibleGroups = GROUPS.map(([group, links]) => [
    group,
    q && group.toLowerCase().includes(q) ? links : links.filter(([, label]) => label.toLowerCase().includes(q)),
  ]).filter(([, links]) => links.length);

  const nav = (
    <nav className="flex h-full flex-col" aria-label="Admin">
      <div className={`flex items-center ${collapsed ? 'justify-center px-2' : 'justify-between px-5'} py-5`}>
        <div className={collapsed ? 'lg:hidden' : ''}><Logo dark /></div>
        {collapsed && <a href="/admin" className="hidden lg:block" aria-label="Admin home"><img src="/favicon.svg" alt="" className="h-9 w-9" /></a>}
        <button type="button" className="hidden rounded-lg p-2 text-slate-400 hover:bg-white/10 hover:text-white lg:block" onClick={() => setCollapsed(!collapsed)} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>{collapsed ? <PanelLeftOpen size={18}/> : <PanelLeftClose size={18}/>}</button>
      </div>
      <p className={`mx-4 mb-3 rounded-lg bg-white/5 px-3 py-2 text-xs font-bold uppercase tracking-widest text-gold-300 ${collapsed ? 'text-center lg:mx-2' : ''}`} title={collapsed ? 'Super Admin' : undefined}>
        Super Admin
      </p>
      {collapsed && <button className="mx-auto mb-3 hidden p-2 text-slate-300 lg:block" aria-label="Search admin pages"
        onClick={() => {setCollapsed(false);requestAnimationFrame(()=>document.querySelector('input[aria-label="Find an admin page"]')?.focus());}}><Search size={18}/></button>}
      <label className={`mx-4 mb-4 flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-slate-300 focus-within:border-emerald-400 ${collapsed ? 'lg:hidden' : ''}`}>
        <Search className="h-4 w-4 shrink-0" />
        <input
          type="search"
          className={`min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-slate-500 ${collapsed ? 'lg:hidden' : ''}`}
          placeholder="Find an admin page"
          aria-label="Find an admin page"
          value={navQuery}
          onChange={(e) => setNavQuery(e.target.value)}
        />
      </label>
      <div className={`min-h-0 flex-1 space-y-5 overflow-y-auto pb-4 ${collapsed ? 'px-2' : 'px-3'}`}>
        {visibleGroups.length ? visibleGroups.map(([group, links]) => (
          <div key={group}>
            <p className={`mb-1 px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-500 ${collapsed ? 'lg:hidden' : ''}`}>{group}</p>
            <ul className="space-y-0.5">
              {links.map(([to, label, Icon, end]) => (
                <li key={to}>
                  <NavLink
                    to={to}
                    end={end}
                    className={({ isActive }) =>
                      `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${collapsed ? 'lg:justify-center lg:px-2' : ''} ${isActive && (!to.includes('?') || to === location.pathname + location.search) && !(['/admin/team', '/admin/studio', '/admin/ghost-ai'].includes(to) && location.search) ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-300 hover:bg-white/10'}`
                    }
                    title={collapsed ? label : undefined}
                    aria-label={collapsed ? label : undefined}
                  >
                    <Icon className="h-[18px] w-[18px] shrink-0" /> <span className={collapsed ? 'lg:hidden' : ''}>{label}</span>
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        )) : <p className="px-3 py-4 text-sm text-slate-400">No admin pages match “{navQuery}”.</p>}
      </div>
      <div className="space-y-1 border-t border-white/10 p-3">
        <a
          href="/?preview=1"
          target="_blank"
          rel="noopener noreferrer"
          title="Preview website" aria-label="Preview website"
          className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-gold-300 hover:bg-white/10 ${collapsed ? 'lg:justify-center' : ''}`}
        >
          <Eye className="h-4 w-4" /><span className={collapsed ? 'lg:hidden' : ''}>Preview website</span>
        </a>
        <div className={collapsed ? 'lg:hidden' : ''}>
          <InstallApp className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-slate-300 hover:bg-white/10" />
          <p className="truncate px-3 text-xs text-slate-500">{user.email}</p>
        </div>
        <button
          onClick={logout}
          title="Log out" aria-label="Log out"
          className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-slate-300 hover:bg-white/10 ${collapsed ? 'lg:justify-center' : ''}`}
        >
          <LogOut className="h-4 w-4" /><span className={collapsed ? 'lg:hidden' : ''}>Log out</span>
        </button>
      </div>
    </nav>
  );

  const sideWidth = collapsed ? 'lg:w-[5.25rem]' : 'lg:w-64';
  const contentOffset = collapsed ? 'lg:pl-[5.25rem]' : 'lg:pl-64';

  return (
    <div className="min-h-screen bg-slate-50">
      <aside className={`fixed inset-y-0 left-0 z-30 hidden ${sideWidth} bg-slate-950 transition-[width] duration-200 lg:block`}>{nav}</aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/50" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 bg-slate-950">
            <button
              className="absolute right-3 top-5 text-white"
              onClick={() => setOpen(false)}
              aria-label="Close menu"
            >
              <X className="h-5 w-5" />
            </button>
            {nav}
          </aside>
        </div>
      )}
      <div className={contentOffset}>
        <header className="sticky top-0 z-20 flex items-center justify-between border-b border-slate-200 bg-white/90 px-4 pb-3 pt-[max(.75rem,env(safe-area-inset-top))] backdrop-blur lg:hidden">
          <button onClick={() => setOpen(true)} aria-label="Open menu">
            <Menu className="h-6 w-6 text-slate-700" />
          </button>
          <span className="text-sm font-bold text-slate-900">Super Admin</span>
          <a href="/?preview=1" target="_blank" rel="noopener noreferrer" aria-label="Preview website">
            <Eye className="h-5 w-5 text-slate-700" />
          </a>
        </header>
        <main className={chat ? 'w-full px-3 py-3 sm:px-4 lg:py-4' : 'mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:py-8'}>
          <Suspense fallback={<PageLoader />}>
            <div key={location.pathname} className="animate-page">
              {[
                '/admin/audit',
                '/admin/features',
                '/admin/questions',
                '/admin/members',
                '/admin/campaigns',
              ].includes(location.pathname) && (
                <div className="mb-4 flex flex-wrap gap-2">
                  {{
                    '/admin/audit': [
                      ['team', 'Main Admin accounts'],
                      ['team?view=permissions', 'Permissions'],
                      ['team?view=logs', 'Staff activity'],
                    ],
                    '/admin/features': [
                      ['integrations', 'Integrations'],
                      ['infrastructure', 'Setup status'],
                    ],
                    '/admin/questions': [
                      ['studio?view=subscriptions', 'Subscription requests'],
                      ['members', 'Members'],
                    ],
                    '/admin/members': [
                      ['payments', 'Payments'],
                      ['memberships', 'Memberships & VIP'],
                    ],
                    '/admin/campaigns': [
                      ['messages', 'Messages'],
                      ['notifications', 'Push notifications'],
                      ['announcements', 'Announcements'],
                      ['email-logs', 'Email logs'],
                    ],
                  }[location.pathname].map(([url, label]) => (
                    <NavLink key={url} to={'/admin/' + url} className="btn btn-outline btn-sm">
                      {label}
                    </NavLink>
                  ))}
                </div>
              )}
              <Outlet />
            </div>
          </Suspense>
        </main>
      </div>
    </div>
  );
}
