import { Suspense, useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  Settings2,Cpu, BarChart3, Bell, CalendarRange, Clapperboard, Layers, LayoutGrid, PieChart, PlusSquare, Radio, ClipboardList, CreditCard, Crown, Eye, Film, FolderOpen, Bot, FolderTree,
  History, ImageIcon, Inbox, Megaphone, PenSquare, ShieldOff, Activity, LayoutTemplate, LogOut, Mail, Menu, MessageCircle, MessageCircleQuestion, Plug, ToggleRight,
  Newspaper, Send, Users, Video, X,
} from 'lucide-react';
import { useAuth } from '../../lib/auth';
import { Logo, PageLoader } from '../../components/ui';
import InstallApp from '../../components/InstallApp';

const GROUPS = [
  ['Overview', [['/admin', 'Dashboard', BarChart3, true]]],
  ['Messages', [
    ['/admin/messages', 'Send a message', Send],
    ['/admin/announcements', 'Announcements', Newspaper],
    ['/admin/notifications', 'Push notifications', Bell],
    ['/admin/campaigns/history', 'Sent emails', Inbox],
    ['/admin/email-logs', 'Email log', Mail],
  ]],
  ['Members', [
    ['/admin/members', 'Members', Users],
    ['/admin/payments', 'Payments', CreditCard],
    ['/admin/memberships', 'Memberships & VVIP', Crown],
    ['/admin/feature-cards', 'Feature catalogue', LayoutGrid],
  ]],
  ['GHOST AI MANAGEMENT', [
    ['/admin/ghost-ai', 'Agent management', Bot],
    ['/admin/ghost-ai/folders', 'Agent folders', FolderTree],
  ]],
  ['Training', [
    ['/admin/studio','Agent Plans & Subscriptions',Cpu],
    ['/admin/ghost-ai?view=brain','Central Agent Repository',FolderTree],
    ['/admin/team','Main Admin Management',Users],
    ['/admin/team?view=create','Create Main Admin',PlusSquare],
    ['/admin/team?view=permissions','Admin Permissions',Settings2],
    ['/admin/team?view=logs','Admin Activity Logs',History],
    ['/admin/youtube-live', 'YouTube Live Scheduler', CalendarRange],
    ['/admin/live', 'Live rooms', Radio],
    ['/admin/programs', 'Programs & schedule', CalendarRange],
    ['/admin/videos', 'Video centre', Video],
    ['/admin/recordings', 'Recordings', Film],
    ['/admin/resources', 'Resources', FolderOpen],
    ['/admin/assignments', 'Assignments', ClipboardList],
    ['/admin/questions', 'Member questions', MessageCircleQuestion],
  ]],
  ['Website', [
    ['/admin/content', 'Website content (CMS)', LayoutTemplate],
    ['/admin/media', 'Media library', ImageIcon],
    ['/admin/community', 'WhatsApp communities', MessageCircle],
  ]],
  ['Content & Video Management', [
    ['/admin/content-videos', 'Scheduled videos', Clapperboard, true],
    ['/admin/content-videos/new', 'Add video', PlusSquare],
    ['/admin/content-videos/series', 'Video series', Layers],
    ['/admin/content-videos/analytics', 'Video analytics', PieChart],
  ]],
  ['Email tools', [
    ['/admin/campaigns', 'Email overview', Megaphone, true],
    ['/admin/campaigns/new', 'Write an email', PenSquare],
    ['/admin/campaigns/audience', 'Unsubscribes & blocks', ShieldOff],
    ['/admin/campaigns/reports', 'Delivery reports', Activity],
  ]],
  ['System', [
    ['/admin/features', 'Feature controls', ToggleRight],
    ['/admin/integrations', 'Paystack & integrations', Plug],
    ['/admin/audit', 'Audit logs', History],
  ]],
];

export default function AdminLayout() {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const location = useLocation();
  useEffect(() => setOpen(false), [location.pathname,location.search]);

  const nav = (
    <nav className="flex h-full flex-col" aria-label="Admin">
      <div className="px-5 py-5"><Logo dark /></div>
      <p className="mx-5 mb-3 rounded-lg bg-gold-400/10 px-3 py-1.5 text-xs font-bold uppercase tracking-widest text-gold-300">Super Admin</p>
      <div className="flex-1 space-y-5 overflow-y-auto px-3 pb-4">
        {GROUPS.map(([group, links]) => (
          <div key={group}>
            <p className="mb-1 px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-500">{group}</p>
            <ul className="space-y-0.5">
              {links.map(([to, label, Icon, end]) => (
                <li key={to}>
                  <NavLink to={to} end={end} className={({ isActive }) => `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition ${isActive && (!to.includes('?') || to===location.pathname+location.search) && !(to==='/admin/team'&&location.search) ? 'bg-white text-slate-900' : 'text-slate-300 hover:bg-white/10'}`}>
                    <Icon className="h-4 w-4" /> {label}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="space-y-1 border-t border-white/10 p-3">
        <a href="/?preview=1" target="_blank" rel="noopener noreferrer" className="flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-gold-300 hover:bg-white/10"><Eye className="h-4 w-4" /> Preview website</a>
        <InstallApp className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-slate-300 hover:bg-white/10" />
        <p className="truncate px-3 text-xs text-slate-500">{user.email}</p>
        <button onClick={logout} className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-slate-300 hover:bg-white/10"><LogOut className="h-4 w-4" /> Log out</button>
      </div>
    </nav>
  );

  return (
    <div className="min-h-screen bg-slate-50">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 bg-slate-950 lg:block">{nav}</aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/50" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 bg-slate-950">
            <button className="absolute right-3 top-5 text-white" onClick={() => setOpen(false)} aria-label="Close menu"><X className="h-5 w-5" /></button>
            {nav}
          </aside>
        </div>
      )}
      <div className="lg:pl-64">
        <header className="sticky top-0 z-20 flex items-center justify-between border-b border-slate-200 bg-white/90 px-4 pb-3 pt-[max(.75rem,env(safe-area-inset-top))] backdrop-blur lg:hidden">
          <button onClick={() => setOpen(true)} aria-label="Open menu"><Menu className="h-6 w-6 text-slate-700" /></button>
          <span className="text-sm font-bold text-slate-900">Super Admin</span>
          <a href="/?preview=1" target="_blank" rel="noopener noreferrer" aria-label="Preview website"><Eye className="h-5 w-5 text-slate-700" /></a>
        </header>
        <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:py-8">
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

