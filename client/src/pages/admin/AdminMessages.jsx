// Send a message: one place to choose who gets a message (Everyone, Free, VIP, VVIP) and how
// (email, dashboard announcement or push notification). Each choice opens the matching editor, pre-filled.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, BellRing, Crown, Gem, Inbox, Mail, Newspaper, Sparkles, Users } from 'lucide-react';
import { api } from '../../lib/api';
import { AdminTitle } from './adminKit';

const GROUPS = [
  { key: 'everyone', label: 'Everyone', hint: 'All registered members', icon: Users, count: (o) => o.totalRegistered, tone: 'from-slate-700 to-slate-900' },
  { key: 'free', label: 'Free', hint: 'Free members only', icon: Sparkles, count: (o) => o.free, tone: 'from-sky-500 to-blue-700' },
  { key: 'vip', label: 'VIP', hint: 'VIP members only', icon: Crown, count: (o) => o.vip, tone: 'from-amber-400 to-amber-600' },
  { key: 'vvip', label: 'VVIP', hint: 'VVIP members only', icon: Gem, count: (o) => o.vvip, tone: 'from-fuchsia-500 to-purple-700' },
];

// Each editor names the groups a little differently.
const NOTIFY_AUDIENCE = { everyone: 'all', free: 'free', vip: 'vip', vvip: 'vvip' };

const CHANNELS = [
  {
    key: 'email', title: 'Email', icon: Mail, accent: 'text-blue-600 bg-blue-50',
    text: 'Goes to their inbox. Best for longer messages, links, images and files.',
    to: (g) => `/admin/campaigns/new?to=${g}`, cta: 'Write email',
  },
  {
    key: 'announcement', title: 'Announcement', icon: Newspaper, accent: 'text-emerald-600 bg-emerald-50',
    text: 'Shows on their member dashboard. You can also send it by email and push at the same time.',
    to: (g) => `/admin/announcements?new=1&to=${g}`, cta: 'Write announcement',
  },
  {
    key: 'push', title: 'Push notification', icon: BellRing, accent: 'text-amber-600 bg-amber-50',
    text: 'Pops up on their phone or computer straight away. Best for short, urgent news.',
    to: (g) => `/admin/notifications?new=1&to=${NOTIFY_AUDIENCE[g]}`, cta: 'Write notification',
  },
];

export default function AdminMessages() {
  const [group, setGroup] = useState('everyone');
  const [overview, setOverview] = useState(null);

  useEffect(() => {
    api('/admin/campaigns/estimate', { method: 'POST', body: { audiences: [], individuals: [] } })
      .then((r) => setOverview(r.overview))
      .catch(() => setOverview(null));
  }, []);

  const chosen = GROUPS.find((g) => g.key === group);

  return (
    <div className="mx-auto max-w-5xl">
      <AdminTitle title="Send a message" subtitle="Pick who should get it, then how to reach them." />

      <section className="card p-5 sm:p-6">
        <p className="mb-4 text-xs font-semibold uppercase tracking-wider text-slate-500">1 · Who should get it?</p>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {GROUPS.map((g) => {
            const active = g.key === group;
            const Icon = g.icon;
            const n = overview ? g.count(overview) : null;
            return (
              <button key={g.key} type="button" onClick={() => setGroup(g.key)} aria-pressed={active}
                className={`group relative overflow-hidden rounded-xl border p-4 text-left transition ${active ? 'border-transparent shadow-lg ring-2 ring-slate-900' : 'border-slate-200 hover:border-slate-300 hover:shadow-sm'}`}>
                <span className={`mb-3 inline-flex h-10 w-10 items-center justify-center rounded-lg bg-gradient-to-br text-white ${g.tone}`}><Icon className="h-5 w-5" /></span>
                <p className="font-semibold text-slate-900">{g.label}</p>
                <p className="text-xs text-slate-500">{g.hint}</p>
                <p className="mt-2 text-sm font-semibold tabular-nums text-slate-700">{n == null ? ' ' : `${n.toLocaleString()} ${n === 1 ? 'person' : 'people'}`}</p>
              </button>
            );
          })}
        </div>
      </section>

      <section className="mt-6">
        <p className="mb-4 text-xs font-semibold uppercase tracking-wider text-slate-500">2 · How do you want to reach {chosen.label === 'Everyone' ? 'everyone' : `${chosen.label} members`}?</p>
        <div className="grid gap-4 md:grid-cols-3">
          {CHANNELS.map((c) => {
            const Icon = c.icon;
            return (
              <Link key={c.key} to={c.to(group)} className="card group flex flex-col p-5 transition hover:-translate-y-0.5 hover:shadow-lg">
                <span className={`mb-4 inline-flex h-11 w-11 items-center justify-center rounded-xl ${c.accent}`}><Icon className="h-5 w-5" /></span>
                <h2 className="text-lg font-semibold text-slate-900">{c.title}</h2>
                <p className="mt-1 flex-1 text-sm text-slate-600">{c.text}</p>
                <span className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                  {c.cta} <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" />
                </span>
              </Link>
            );
          })}
        </div>
      </section>

      <section className="mt-8 grid gap-3 sm:grid-cols-3">
        <Link to="/admin/announcements" className="card flex items-center gap-3 p-4 text-sm hover:shadow-md"><Newspaper className="h-5 w-5 text-slate-500" /><span><strong className="block text-slate-900">Announcements</strong><span className="text-slate-500">Edit, pin or remove posts</span></span></Link>
        <Link to="/admin/campaigns/history" className="card flex items-center gap-3 p-4 text-sm hover:shadow-md"><Inbox className="h-5 w-5 text-slate-500" /><span><strong className="block text-slate-900">Sent emails</strong><span className="text-slate-500">Every email you have sent</span></span></Link>
        <Link to="/admin/email-logs" className="card flex items-center gap-3 p-4 text-sm hover:shadow-md"><Mail className="h-5 w-5 text-slate-500" /><span><strong className="block text-slate-900">Email log</strong><span className="text-slate-500">Delivery results, retry or delete</span></span></Link>
      </section>
    </div>
  );
}
