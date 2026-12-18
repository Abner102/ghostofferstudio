import { Link } from 'react-router-dom';
import { ArrowRight, Bot, CheckCircle2, Clock3, Database, Sparkles, Users } from 'lucide-react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { ErrorBox, PageLoader, useApi } from '../../components/ui';
import { formatDateTime, formatTime, tierLabel } from '../../lib/format';

const shortDate = (value) => (value ? new Date(value).toLocaleDateString() : '');
const count = (value) => Number(value || 0).toLocaleString();

export function SessionRow({ s }) {
  const now = Date.now();
  const live = s.start_at && new Date(s.start_at) <= now && (!s.end_at || new Date(s.end_at) >= now);
  const over = s.end_at && new Date(s.end_at) < now;
  return (
    <li className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-2 font-medium text-slate-900">
          {s.title}
          {s.min_tier !== 'free' && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs">{tierLabel(s.min_tier)}</span>}
          {live && <span className="rounded-full bg-red-600 px-2 py-0.5 text-xs font-bold text-white">LIVE</span>}
        </p>
        <p className="text-sm text-slate-500">
          {s.start_at ? `${formatDateTime(s.start_at)}${s.end_at ? ` – ${formatTime(s.end_at)}` : ''}` : 'Time to be announced'} ·{' '}
          <span className="capitalize">{s.session_type}</span>
        </p>
        {s.description && <p className="mt-1 text-sm text-slate-600">{s.description}</p>}
      </div>
      {s.locked ? (
        <Link to="/dashboard/upgrade" className="text-sm font-semibold text-slate-600">Upgrade to join</Link>
      ) : s.meeting_link && !over ? (
        <a href={s.meeting_link} target="_blank" rel="noopener noreferrer" className="btn btn-sm btn-green">
          {live ? 'Join now' : 'Session link'}
        </a>
      ) : over ? (
        <Link to="/dashboard/library" className="text-sm font-semibold text-brand-blue">Watch recording</Link>
      ) : (
        <span className="text-sm text-slate-500">Link coming soon</span>
      )}
    </li>
  );
}

function OverviewCard({ icon: Icon, title, value, detail, to }) {
  return (
    <Link to={to} className="group rounded-2xl border border-slate-200 bg-white p-4 transition hover:-translate-y-0.5 hover:border-emerald-300 hover:shadow-md sm:p-5">
      <span className="grid h-10 w-10 place-items-center rounded-xl bg-emerald-50 text-emerald-800"><Icon size={19} /></span>
      <p className="mt-4 text-2xl font-semibold tracking-tight text-slate-950">{value}</p>
      <p className="mt-1 text-sm font-medium text-slate-800">{title}</p>
      <p className="mt-1 text-xs text-slate-500">{detail}</p>
    </Link>
  );
}

function activityLabel(row) {
  if (row.status === 'succeeded') return 'Completed';
  if (row.status === 'running') return 'In progress';
  if (row.status === 'queued') return 'Waiting to start';
  if (row.status === 'failed') return 'Needs attention';
  return row.status;
}

export default function Dashboard() {
  const { user } = useAuth();
  const overview = useApi(() => api('/member/command'));
  const activity = useApi(() => api('/member/command/history?view=activity'));
  if (overview.loading) return <PageLoader label="Getting your business workspace ready…" />;
  if (overview.error) return <ErrorBox error={overview.error} onRetry={overview.reload} />;

  const data = overview.data;
  const employees = data.agents.filter((agent) => agent.execution_status === 'active');
  const working = data.running + data.pending;
  const name = user.fullName?.trim().split(/\s+/)[0] || 'there';

  return (
    <div className="mx-auto max-w-6xl space-y-8 pb-8">
      <header className="flex flex-col gap-5 rounded-3xl border border-emerald-100 bg-gradient-to-br from-white via-white to-emerald-50 p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8">
        <div>
          <p className="text-sm font-medium text-emerald-800">Your AI business assistant</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight text-slate-950">Welcome back, {name}</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
            Your AI team is ready to help you grow and manage your business.
          </p>
        </div>
        <Link to="/dashboard/ai/workspace" className="btn btn-green shrink-0 px-5 py-3">
          <Sparkles size={17} /> Start a conversation
        </Link>
      </header>

      <section aria-label="Business overview">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <OverviewCard icon={Users} title="AI employees" value={employees.length} detail="Ready to help" to="/dashboard/ai/agents" />
          <OverviewCard icon={Clock3} title="Tasks in progress" value={working} detail="Being handled by your team" to="/dashboard/ai/activity?status=running" />
          <OverviewCard icon={CheckCircle2} title="Completed tasks" value={count(data.completed)} detail="Finished work from your team" to="/dashboard/ai/activity?status=succeeded" />
          <OverviewCard icon={Database} title="Business information" value={data.profile_saved ? 'Added' : 'Not added'} detail={`${count(data.documents)} business documents`} to="/dashboard/ai/brain" />
        </div>
      </section>

      <section>
        <div className="mb-4 flex items-end justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold text-slate-950">My AI team</h2>
            <p className="mt-1 text-sm text-slate-600">Your active employees and the help they provide.</p>
          </div>
          <Link to="/dashboard/ai/agents" className="hidden items-center gap-1 text-sm font-semibold text-emerald-800 sm:flex">
            Manage team <ArrowRight size={16} />
          </Link>
        </div>
        {employees.length ? (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {employees.slice(0, 6).map((agent) => (
              <article key={agent.agent_id} className="rounded-2xl border border-slate-200 bg-white p-5">
                <div className="flex items-center gap-3">
                  {agent.cover_url ? (
                    <img src={agent.cover_url} alt="" className="h-11 w-11 rounded-xl object-cover" />
                  ) : (
                    <span className="grid h-11 w-11 place-items-center rounded-xl bg-emerald-50 text-emerald-800"><Bot size={21} /></span>
                  )}
                  <div className="min-w-0">
                    <h3 className="truncate font-semibold text-slate-950">{agent.name}</h3>
                    <p className="text-xs text-emerald-800">Ready to help</p>
                  </div>
                </div>
                <p className="mt-4 line-clamp-3 text-sm leading-6 text-slate-600">{agent.description || 'Your AI employee is ready to work with you.'}</p>
                <p className="mt-3 line-clamp-2 text-xs text-slate-500">{agent.capabilities.slice(0, 3).join(' · ')}</p>
                <p className="mt-3 text-xs text-slate-500">Recent work: {agent.last_activity ? shortDate(agent.last_activity) : 'No tasks yet'}</p>
                <Link to={`/dashboard/ai/workspace?agent=${agent.agent_id}`} className="btn btn-outline btn-sm mt-4 w-full">Chat with {agent.name}</Link>
              </article>
            ))}
          </div>
        ) : (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 sm:p-8">
            <div className="mx-auto max-w-lg text-center">
              <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-emerald-50 text-emerald-800"><Bot size={24} /></span>
              <h3 className="mt-4 text-lg font-semibold text-slate-950">Choose your first AI employee</h3>
              <p className="mt-2 text-sm leading-6 text-slate-600">Pick an assistant for the kind of work you need help with. You can add more later.</p>
              <Link to="/dashboard/agents" className="btn btn-green mt-4">Explore AI employees <ArrowRight size={16} /></Link>
            </div>
          </div>
        )}
        <Link to="/dashboard/ai/agents" className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-emerald-800 sm:hidden">
          Manage my team <ArrowRight size={16} />
        </Link>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-950">Recent task activity</h2>
            <p className="mt-1 text-sm text-slate-600">Updates from work your AI team actually ran.</p>
          </div>
          <Link to="/dashboard/ai/activity" className="text-sm font-semibold text-emerald-800">View all</Link>
        </div>
        {activity.loading ? (
          <p className="py-4 text-sm text-slate-500">Loading recent tasks…</p>
        ) : activity.error ? (
          <ErrorBox error={activity.error} onRetry={activity.reload} />
        ) : activity.data.items.length ? (
          <ul className="divide-y divide-slate-100">
            {activity.data.items.slice(0, 5).map((row) => (
              <li key={row.id} className="flex flex-wrap items-center gap-3 py-3">
                <span className={`h-2.5 w-2.5 rounded-full ${row.status === 'succeeded' ? 'bg-emerald-500' : row.status === 'failed' ? 'bg-rose-500' : 'bg-amber-400'}`} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-slate-900">{row.task || 'Task details unavailable'}</p>
                  <p className="mt-0.5 text-xs text-slate-500">{row.name} · {shortDate(row.activity_at)}</p>
                </div>
                <span className="text-xs font-medium text-slate-600">{activityLabel(row)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-4 text-sm text-slate-500">No tasks yet. Start a conversation when you’re ready.</p>
        )}
      </section>
    </div>
  );
}
