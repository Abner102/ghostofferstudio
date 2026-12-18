import {Highlights} from './PlatformKit';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle, Bell, CalendarRange, CheckCircle2, ClipboardList, Crown, Download, Gem, KeyRound, Mail,
  MessageCircleQuestion, Power, RefreshCw, Search, Users, Wallet,
} from 'lucide-react';
import { api, download } from '../../lib/api';
import { formatDateTime, koboToNaira, naira, tierLabel } from '../../lib/format';
import {
  ErrorBox, Field, Modal, Notice, PageLoader, Spinner, StatusPill, TierBadge, Toggle, useApi, useToast,
} from '../../components/ui';
import { AdminTitle, MediaField, StringListEditor } from './adminKit';

// ---------------------------------------------------------------- Overview

function Kpi({ icon: Icon, label, value, tone = 'blue', to }) {
  const tones = {
    blue: 'from-blue-500 to-brand-blue shadow-blue-500/30',
    green: 'from-emerald-400 to-brand-green shadow-emerald-500/30',
    gold: 'from-gold-300 to-gold-500 shadow-gold-500/30',
    slate: 'from-slate-600 to-slate-900 shadow-slate-900/30',
  };
  const body = (
    <div className="card lift group relative flex h-full items-center gap-4 overflow-hidden p-5">
      <span className={`absolute -right-8 -top-8 h-24 w-24 rounded-full bg-gradient-to-br opacity-10 transition duration-500 group-hover:scale-125 ${tones[tone]}`} />
      <span className={`relative rounded-xl bg-gradient-to-br p-3 text-white shadow-lg ${tones[tone]}`}><Icon className="h-6 w-6" /></span>
      <div className="relative min-w-0"><p className="truncate text-2xl font-extrabold text-slate-900">{value}</p><p className="text-sm text-slate-500">{label}</p></div>
    </div>
  );
  return to ? <Link to={to}>{body}</Link> : body;
}

function OverviewSkeleton() {
  return (
    <div className="space-y-8" role="status" aria-label="Loading dashboard">
      <div className="skeleton h-10 w-48" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-24" />)}</div>
      <div className="grid gap-6 lg:grid-cols-3"><div className="skeleton h-64 lg:col-span-2" /><div className="skeleton h-64" /></div>
    </div>
  );
}

export function Overview() {
  const { data, loading, error, reload } = useApi(() => api('/admin/stats'));
  if (loading) return <OverviewSkeleton />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const s = data;
  const total = s.tiers.free + s.tiers.vip + s.tiers.vvip || 1;
  // Every one of the last 30 days gets a bar, so a single busy day no longer fills the whole chart.
  const byDay = new Map(s.signups.map((d) => [d.day, d.n]));
  const days = Array.from({ length: 30 }, (_, i) => {
    const day = new Date(Date.now() - (29 - i) * 86_400_000).toISOString().slice(0, 10);
    return { day, n: byDay.get(day) || 0 };
  });
  const max = Math.max(1, ...days.map((d) => d.n));
  const scaleTop = max <= 4 ? max : Math.ceil(max / 4) * 4;
  const shortDate = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  const signupTotal = days.reduce((a, d) => a + d.n, 0);

  return (
    <div className="stagger space-y-8">
      <AdminTitle title="Command Centre" subtitle="Customer activity, agent operations and membership revenue." actions={<button className="btn btn-outline btn-sm" onClick={reload}><RefreshCw className="h-4 w-4" /> Refresh</button>} />
      <Highlights/>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi icon={Users} label={`Registered members (${s.members.last7} this week)`} value={s.members.total} to="/admin/members" />
        <Kpi icon={Wallet} label="Verified membership revenue" value={naira(s.revenue.total)} tone="green" to="/admin/payments" />
        <Kpi icon={Crown} label="VIP members" value={s.tiers.vip} tone="gold" to="/admin/members?tier=vip" />
        <Kpi icon={Gem} label="VVIP members" value={s.tiers.vvip} tone="slate" to="/admin/memberships" />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="card p-5 lg:col-span-2">
          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-semibold text-slate-900">New registrations, last 30 days</h2>
            <span className="text-sm text-slate-500"><strong className="text-lg text-slate-900">{signupTotal}</strong> in total</span>
          </div>
          {signupTotal === 0 ? <p className="py-10 text-center text-sm text-slate-500">No registrations in the last 30 days.</p> : (
            <div role="img" aria-label={`Daily registrations chart, ${signupTotal} in the last 30 days`}>
              <div className="relative h-44">
                {[1, 0.5, 0].map((f) => (
                  <div key={f} className="absolute inset-x-0 flex items-center gap-2" style={{ bottom: `${f * 100}%`, transform: 'translateY(50%)' }}>
                    <span className="w-5 text-right text-[10px] tabular-nums text-slate-400">{Math.round(scaleTop * f)}</span>
                    <span className="h-px flex-1 border-t border-dashed border-slate-200" />
                  </div>
                ))}
                <div className="absolute inset-y-0 left-7 right-0 flex items-end gap-[3px]">
                  {days.map((d) => (
                    <div key={d.day} className="group relative flex h-full flex-1 items-end justify-center">
                      <div className={`chart-bar w-full max-w-[18px] rounded-t-md ${d.n ? 'bg-gradient-to-t from-brand-blue to-sky-400 group-hover:from-blue-800 group-hover:to-brand-blue' : 'bg-slate-100'}`}
                        style={{ height: d.n ? `${(d.n / scaleTop) * 100}%` : 3 }} />
                      <span className="pointer-events-none absolute bottom-full z-10 mb-1 hidden whitespace-nowrap rounded-md bg-slate-900 px-2 py-1 text-xs text-white shadow group-hover:block">{shortDate(d.day)}: {d.n}</span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="ml-7 mt-2 flex justify-between text-[10px] text-slate-400">
                <span>{shortDate(days[0].day)}</span><span>{shortDate(days[14].day)}</span><span>Today</span>
              </div>
            </div>
          )}
        </div>
        <div className="card p-5">
          <h2 className="mb-4 font-semibold text-slate-900">Membership mix</h2>
          {[['free', 'bg-slate-400'], ['vip', 'bg-gold-400'], ['vvip', 'bg-slate-900']].map(([t, c]) => (
            <div key={t} className="mb-3">
              <div className="mb-1 flex justify-between text-sm"><span>{tierLabel(t)}</span><span className="font-semibold">{s.tiers[t]}</span></div>
              <div className="h-2.5 overflow-hidden rounded-full bg-slate-100"><div className={`chart-fill h-full rounded-full ${c}`} style={{ width: `${(s.tiers[t] / total) * 100}%` }} /></div>
            </div>
          ))}
          <p className="mt-4 text-xs text-slate-500">{s.members.onboarded} members finished onboarding.</p>
          <p className="text-xs text-slate-500">VIP revenue {naira(s.revenue.vip)} · VVIP revenue {naira(s.revenue.vvip)}</p>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi icon={MessageCircleQuestion} label="Unanswered questions" value={s.content.open_questions} tone="gold" to="/admin/questions" />
        <Kpi icon={ClipboardList} label="Submissions to review" value={s.content.pending_submissions} tone="gold" to="/admin/assignments" />
        <Kpi icon={Bell} label="Scheduled notifications" value={s.notifications.scheduled} to="/admin/notifications" />
        <Kpi icon={Mail} label={`Emails sent this week (${s.notifications.emails_failed_7d} failed)`} value={s.notifications.emails_sent_7d} tone="green" to="/admin/email-logs" />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="card p-5">
          <h2 className="mb-3 font-semibold text-slate-900">Recent payments</h2>
          {s.recentPayments.length === 0 ? <p className="text-sm text-slate-500">No payments yet.</p> : (
            <ul className="divide-y divide-slate-100 text-sm">
              {s.recentPayments.map((p) => (
                <li key={p.reference} className="flex items-center justify-between gap-2 py-2">
                  <span className="min-w-0"><span className="block truncate font-medium">{p.full_name}</span><span className="text-xs text-slate-500">{tierLabel(p.tier)} · {formatDateTime(p.created_at)}</span></span>
                  <span className="text-right"><span className="block font-semibold">{koboToNaira(p.amount_kobo)}</span><StatusPill status={p.status} /></span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="card p-5">
          <h2 className="mb-3 font-semibold text-slate-900">Content</h2>
          <dl className="grid grid-cols-2 gap-3 text-sm">
            {[['Programs', s.content.programs], ['Sessions', s.content.sessions], ['Training videos', s.content.videos], ['Recordings', s.content.recordings], ['Resources', s.content.resources]].map(([l, v]) => (
              <div key={l} className="rounded-xl bg-slate-50 p-3"><dt className="text-slate-500">{l}</dt><dd className="text-xl font-bold text-slate-900">{v}</dd></div>
            ))}
          </dl>
          <Link to="/admin/programs" className="btn btn-outline btn-sm mt-4"><CalendarRange className="h-4 w-4" /> Manage programs</Link>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Members

export function Members() {
  const initialTier = new URLSearchParams(window.location.search).get('tier') || '';
  const [filters, setFilters] = useState({ search: '', tier: initialTier, page: 1 });
  const [search, setSearch] = useState('');
  const { data, loading, error, reload } = useApi(
    () => api(`/admin/users?search=${encodeURIComponent(filters.search)}&tier=${filters.tier}&page=${filters.page}&limit=25`),
    [filters],
  );
  const [selected, setSelected] = useState(null);

  useEffect(() => {
    const t = setTimeout(() => setFilters((f) => ({ ...f, search, page: 1 })), 350);
    return () => clearTimeout(t);
  }, [search]);

  return (
    <div>
      <AdminTitle title="Members" subtitle="Everyone who has registered." actions={<button className="btn btn-outline btn-sm" onClick={() => download('/admin/users/export.csv', 'members.csv')}><Download className="h-4 w-4" /> Export CSV</button>} />
      <div className="mb-4 flex flex-wrap gap-3">
        <div className="relative min-w-60 flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className="input pl-9" placeholder="Search name, email or WhatsApp" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <select className="input w-auto" value={filters.tier} onChange={(e) => setFilters({ ...filters, tier: e.target.value, page: 1 })} aria-label="Filter by membership">
          <option value="">All memberships</option><option value="free">Free</option><option value="vip">VIP</option><option value="vvip">VVIP</option>
        </select>
      </div>
      {loading ? <PageLoader /> : error ? <ErrorBox error={error} onRetry={reload} /> : (
        <>
          <div className="card overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500"><tr><th className="p-3">Member</th><th className="p-3">WhatsApp</th><th className="p-3">Membership</th><th className="p-3">Onboarding</th><th className="p-3">Registered</th><th className="p-3" /></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {data.items.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50/60">
                    <td className="p-3"><p className="font-medium text-slate-900">{u.full_name} {u.role === 'super_admin' && <span className="ml-1 rounded bg-slate-900 px-1.5 py-0.5 text-[10px] font-bold text-white">ADMIN</span>}</p><p className="text-xs text-slate-500">{u.email}</p></td>
                    <td className="p-3"><a className="text-brand-blue" href={`https://wa.me/${u.whatsapp.replace(/[^0-9]/g, '')}`} target="_blank" rel="noopener noreferrer">{u.whatsapp}</a></td>
                    <td className="p-3"><TierBadge tier={u.tier} /> {u.membership_status !== 'active' && <StatusPill status="suspended" />} {!u.is_active && <StatusPill status="cancelled" />}</td>
                    <td className="p-3 text-xs capitalize text-slate-600">{u.onboarding_step.replace('_', ' ')}</td>
                    <td className="p-3 text-xs text-slate-500">{formatDateTime(u.created_at)}</td>
                    <td className="p-3 text-right"><button className="btn btn-outline btn-sm" onClick={() => setSelected(u.id)}>Manage</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-4 flex items-center justify-between text-sm text-slate-600">
            <span>{data.total} member(s)</span>
            <div className="flex gap-2">
              <button className="btn btn-outline btn-sm" disabled={filters.page <= 1} onClick={() => setFilters({ ...filters, page: filters.page - 1 })}>Previous</button>
              <button className="btn btn-outline btn-sm" disabled={filters.page * data.limit >= data.total} onClick={() => setFilters({ ...filters, page: filters.page + 1 })}>Next</button>
            </div>
          </div>
        </>
      )}
      {selected && <MemberDrawer id={selected} onClose={() => { setSelected(null); reload(); }} />}
    </div>
  );
}

function MemberDrawer({ id, onClose }) {
  const { data, loading, error, reload } = useApi(() => api(`/admin/users/${id}`), [id]);
  const [m, setM] = useState(null);
  const [busy, setBusy] = useState(null);
  const [temp, setTemp] = useState(null);
  const toast = useToast();

  useEffect(() => {
    if (data) setM({ tier: data.item.tier, status: data.item.membership_status, notes: data.item.notes || '', notify: true });
  }, [data]);

  const run = async (key, fn, okMsg) => {
    setBusy(key);
    try {
      await fn();
      toast(okMsg);
      reload();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const u = data?.item;
  return (
    <Modal open onClose={onClose} title={u ? u.full_name : 'Member'} wide>
      {loading || !m ? <PageLoader /> : error ? <ErrorBox error={error} /> : (
        <div className="space-y-6">
          <div className="grid gap-3 text-sm sm:grid-cols-2">
            <p><span className="text-slate-500">Email:</span> {u.email}</p>
            <p><span className="text-slate-500">WhatsApp:</span> {u.whatsapp}</p>
            <p><span className="text-slate-500">Registered:</span> {formatDateTime(u.created_at)}</p>
            <p><span className="text-slate-500">Last login:</span> {formatDateTime(u.last_login_at)}</p>
            <p><span className="text-slate-500">Membership source:</span> <span className="capitalize">{u.membership_source}</span></p>
            <p><span className="text-slate-500">Learning:</span> {data.progress.completed} completed of {data.progress.started} started</p>
          </div>

          <section className="rounded-xl border border-slate-200 p-4">
            <h3 className="mb-3 font-semibold text-slate-900">Membership</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Tier">
                <select className="input" value={m.tier} onChange={(e) => setM({ ...m, tier: e.target.value })}>
                  <option value="free">Free</option><option value="vip">VIP</option><option value="vvip">VVIP</option>
                </select>
              </Field>
              <Field label="Status">
                <select className="input" value={m.status} onChange={(e) => setM({ ...m, status: e.target.value })}>
                  <option value="active">Active</option><option value="suspended">Suspended (treated as Free)</option>
                </select>
              </Field>
              <div className="sm:col-span-2"><Field label="Internal notes"><input className="input" value={m.notes} onChange={(e) => setM({ ...m, notes: e.target.value })} /></Field></div>
              <Toggle checked={m.notify} onChange={(v) => setM({ ...m, notify: v })} label="Notify the member" />
            </div>
            <p className="mt-2 text-xs text-slate-500">Manual changes work even when VVIP sales are switched off, so you can manage VVIP accounts directly.</p>
            <button className="btn btn-green btn-sm mt-3" disabled={busy === 'm'} onClick={() => run('m', () => api(`/admin/users/${id}/membership`, { method: 'PATCH', body: m }), 'Membership updated.')}>
              {busy === 'm' ? <Spinner className="h-4 w-4" /> : 'Save membership'}
            </button>
          </section>

          <section className="flex flex-wrap gap-2">
            <button className="btn btn-outline btn-sm" disabled={busy === 'pw'} onClick={() => run('pw', async () => setTemp((await api(`/admin/users/${id}/reset-password`, { method: 'POST' })).temporaryPassword), 'Temporary password created.')}>
              <KeyRound className="h-4 w-4" /> Reset password
            </button>
            <button className={`btn btn-sm ${u.is_active ? 'btn-danger' : 'btn-green'}`} onClick={() => window.confirm(u.is_active ? 'Deactivate this account? The member will be signed out.' : 'Reactivate this account?') && run('a', () => api(`/admin/users/${id}`, { method: 'PATCH', body: { is_active: !u.is_active } }), 'Account updated.')}>
              <Power className="h-4 w-4" /> {u.is_active ? 'Deactivate account' : 'Reactivate account'}
            </button>
            {u.role === 'member' && (
              <button className="btn btn-outline btn-sm" onClick={() => window.confirm('Make this person a Super Admin? They will have full control of the platform.') && run('r', () => api(`/admin/users/${id}`, { method: 'PATCH', body: { role: 'super_admin' } }), 'Promoted to Super Admin.')}>Make Super Admin</button>
            )}
          </section>
          {temp && <Notice tone="gold">Temporary password: <code className="select-all rounded bg-white px-2 py-0.5 font-mono">{temp}</code>. Share it privately with the member. It is shown only once.</Notice>}

          <section>
            <h3 className="mb-2 font-semibold text-slate-900">Payments</h3>
            {data.payments.length === 0 ? <p className="text-sm text-slate-500">No payments.</p> : (
              <ul className="divide-y divide-slate-100 text-sm">
                {data.payments.map((p) => <li key={p.id} className="flex justify-between py-2"><span>{tierLabel(p.tier)} · {koboToNaira(p.amount_kobo)} · <span className="font-mono text-xs">{p.reference}</span></span><StatusPill status={p.status} /></li>)}
              </ul>
            )}
          </section>
        </div>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------- Payments

export function Payments() {
  const [filters, setFilters] = useState({ status: '', search: '', page: 1 });
  const { data, loading, error, reload } = useApi(() => api(`/admin/payments?status=${filters.status}&search=${encodeURIComponent(filters.search)}&page=${filters.page}`), [filters]);
  const [busy, setBusy] = useState(null);
  const toast = useToast();

  const act = async (p, action) => {
    if (action === 'approve' && !window.confirm(`Approve this payment and grant ${tierLabel(p.tier)} to ${p.full_name}?`)) return;
    setBusy(p.id + action);
    try {
      await api(`/admin/payments/${p.id}/${action}`, { method: 'POST' });
      toast(action === 'approve' ? 'Payment approved and membership granted.' : 'Checked with Paystack.');
      reload();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div>
      <AdminTitle title="Payments" subtitle="Every Paystack transaction, verified on the server." />
      <div className="mb-4 flex flex-wrap gap-3">
        <input className="input max-w-sm" placeholder="Search reference, name or email" onKeyDown={(e) => e.key === 'Enter' && setFilters({ ...filters, search: e.target.value, page: 1 })} />
        <select className="input w-auto" value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value, page: 1 })} aria-label="Status">
          <option value="">All statuses</option>
          {['success', 'pending', 'review', 'failed', 'abandoned'].map((s) => <option key={s} value={s} className="capitalize">{s}</option>)}
        </select>
      </div>
      {loading ? <PageLoader /> : error ? <ErrorBox error={error} onRetry={reload} /> : (
        <>
          {data.items.some((p) => p.status === 'review') && (
            <div className="mb-4"><Notice tone="gold"><AlertTriangle className="mr-1 inline h-4 w-4" /> Some payments are held for review (for example, a VVIP payment made after VVIP sales were switched off). Check them and approve if appropriate.</Notice></div>
          )}
          <div className="card overflow-x-auto">
            <table className="w-full min-w-[860px] text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500"><tr><th className="p-3">Date</th><th className="p-3">Member</th><th className="p-3">Plan</th><th className="p-3">Amount</th><th className="p-3">Status</th><th className="p-3">Reference</th><th className="p-3" /></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {data.items.map((p) => (
                  <tr key={p.id} className="align-top">
                    <td className="p-3 text-xs text-slate-500">{formatDateTime(p.created_at)}</td>
                    <td className="p-3"><p className="font-medium">{p.full_name}</p><p className="text-xs text-slate-500">{p.email}</p></td>
                    <td className="p-3"><TierBadge tier={p.tier} /></td>
                    <td className="p-3 font-semibold">{koboToNaira(p.amount_kobo)}</td>
                    <td className="p-3"><StatusPill status={p.status} />{p.verified_via && <p className="mt-1 text-[11px] text-slate-400">via {p.verified_via}</p>}{p.review_reason && <p className="mt-1 max-w-56 text-xs text-orange-700">{p.review_reason}</p>}</td>
                    <td className="p-3 font-mono text-xs">{p.reference}</td>
                    <td className="whitespace-nowrap p-3 text-right">
                      {['pending', 'abandoned', 'failed'].includes(p.status) && <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => act(p, 'reverify')}>{busy === `${p.id}reverify` ? <Spinner className="h-4 w-4" /> : 'Check Paystack'}</button>}
                      {p.status === 'review' && <button className="btn btn-green btn-sm" disabled={busy} onClick={() => act(p, 'approve')}>Approve</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-4 flex items-center justify-between text-sm text-slate-600">
            <span>{data.total} payment(s)</span>
            <div className="flex gap-2">
              <button className="btn btn-outline btn-sm" disabled={filters.page <= 1} onClick={() => setFilters({ ...filters, page: filters.page - 1 })}>Previous</button>
              <button className="btn btn-outline btn-sm" disabled={filters.page * data.limit >= data.total} onClick={() => setFilters({ ...filters, page: filters.page + 1 })}>Next</button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Memberships, VVIP activation, plans, permissions

const PERMISSION_LABELS = {
  public_sessions: 'Public live sessions', premium_sessions: 'Private VIP/VVIP sessions', training_videos: 'Training videos',
  recordings: 'Session recordings', resources: 'Downloadable resources', assignments: 'Practical assignments',
  ask_questions: 'Ask the team questions', vip_welcome_experience: 'Exclusive welcome experience',
  community_public: 'Public WhatsApp channel', community_vip: 'VIP WhatsApp channel', community_vvip: 'VVIP WhatsApp community',
};

export function Memberships() {
  const vvip = useApi(() => api('/admin/vvip'));
  const plans = useApi(() => api('/admin/plans'));
  const perms = useApi(() => api('/admin/permissions'));
  const [busy, setBusy] = useState(false);
  const [editPlan, setEditPlan] = useState(null);
  const toast = useToast();

  const toggleVvip = async () => {
    const activating = !vvip.data.active;
    const msg = activating
      ? 'Activate VVIP? It will appear as an upgrade on Free and VIP dashboards and members can pay ₦325,000 through Paystack.'
      : 'Deactivate VVIP? New VVIP purchases stop immediately. Existing VVIP members keep their access.';
    if (!window.confirm(msg)) return;
    setBusy(true);
    try {
      await api(`/admin/vvip/${activating ? 'activate' : 'deactivate'}`, { method: 'POST' });
      toast(activating ? 'VVIP is now available for purchase.' : 'VVIP sales are switched off.');
      vvip.reload();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const setPerm = async (tier, key, allowed) => {
    try {
      await api('/admin/permissions', { method: 'PUT', body: { tier, permission_key: key, allowed } });
      perms.setData((d) => ({ items: d.items.map((p) => (p.tier === tier && p.permission_key === key ? { ...p, allowed } : p)) }));
      toast('Access rule updated.');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const savePlan = async (e) => {
    e.preventDefault();
    try {
      const body = { name: editPlan.name, tagline: editPlan.tagline, benefits: editPlan.benefits.filter(Boolean), image_url: editPlan.image_url || null };
      if (editPlan.tier === 'vip') body.price_naira = Number(editPlan.price_naira);
      await api(`/admin/plans/${editPlan.tier}`, { method: 'PATCH', body });
      toast('Plan saved. The website shows the change straight away.');
      setEditPlan(null);
      plans.reload();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const keys = perms.data ? [...new Set(perms.data.items.map((p) => p.permission_key))] : [];
  const permOf = (tier, key) => perms.data.items.find((p) => p.tier === tier && p.permission_key === key);

  return (
    <div className="space-y-8">
      <AdminTitle title="Memberships & VVIP" subtitle="Control VVIP sales, plan content and what each membership can access." />

      {/* VVIP activation control */}
      <section className={`rounded-2xl p-6 ${vvip.data?.active ? 'bg-gradient-to-br from-slate-950 to-slate-800 text-white ring-2 ring-gold-400' : 'card'}`}>
        {vvip.loading ? <PageLoader /> : vvip.error ? <ErrorBox error={vvip.error} /> : (
          <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <p className="mb-1 flex items-center gap-2 text-sm font-bold uppercase tracking-widest text-gold-500"><Gem className="h-4 w-4" /> VVIP activation</p>
              <h2 className="text-2xl font-bold">VVIP is {vvip.data.active ? 'ACTIVE' : 'INACTIVE'}</h2>
              <p className={`mt-1 max-w-xl text-sm ${vvip.data.active ? 'text-slate-300' : 'text-slate-600'}`}>
                {vvip.data.active
                  ? `Members can buy VVIP for ${naira(vvip.data.priceNaira)}. It shows as an upgrade on Free and VIP dashboards.`
                  : 'VVIP cannot be bought. Members see an "unavailable" message. Existing VVIP members keep their access, and you can still grant VVIP manually from Members.'}
              </p>
              {vvip.data.updatedAt && <p className={`mt-2 text-xs ${vvip.data.active ? 'text-slate-400' : 'text-slate-500'}`}>Last changed {formatDateTime(vvip.data.updatedAt)}{vvip.data.updatedBy ? ` by ${vvip.data.updatedBy}` : ''}</p>}
            </div>
            <button className={`btn px-6 py-3 ${vvip.data.active ? 'btn-danger' : 'btn-gold'}`} disabled={busy} onClick={toggleVvip}>
              {busy ? <Spinner className="h-4 w-4" /> : <><Power className="h-4 w-4" /> {vvip.data.active ? 'Deactivate VVIP' : 'Activate VVIP'}</>}
            </button>
          </div>
        )}
        {vvip.data?.members?.length > 0 && (
          <details className="mt-5">
            <summary className="cursor-pointer text-sm font-semibold">Existing VVIP members ({vvip.data.members.length})</summary>
            <ul className="mt-2 divide-y divide-white/10 text-sm">
              {vvip.data.members.map((m) => <li key={m.id} className="flex flex-wrap justify-between gap-2 py-2"><span>{m.full_name} · {m.email}</span><span className="text-xs opacity-75">{m.source} · {m.status} · {formatDateTime(m.activated_at)}</span></li>)}
            </ul>
            <p className="mt-2 text-xs opacity-75">Manage individual VVIP accounts from <Link to="/admin/members?tier=vvip" className="underline">Members</Link>.</p>
          </details>
        )}
      </section>

      {/* Plans */}
      <section>
        <h2 className="mb-3 text-lg font-semibold text-slate-900">Plans, prices and benefits</h2>
        {plans.loading ? <PageLoader /> : plans.error ? <ErrorBox error={plans.error} /> : (
          <div className="grid gap-4 md:grid-cols-2">
            {plans.data.items.map((p) => (
              <div key={p.tier} className="card p-5">
                <div className="flex items-start justify-between gap-3">
                  <div><TierBadge tier={p.tier} /><h3 className="mt-2 font-semibold text-slate-900">{p.name}</h3><p className="text-2xl font-bold">{koboToNaira(p.price_kobo)}</p></div>
                  <button className="btn btn-outline btn-sm" onClick={() => setEditPlan({ ...p, price_naira: p.price_kobo / 100 })}>Edit</button>
                </div>
                <ul className="mt-3 space-y-1 text-sm text-slate-600">{p.benefits.map((b) => <li key={b} className="flex gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-brand-green" />{b}</li>)}</ul>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Permissions matrix */}
      <section>
        <h2 className="mb-1 text-lg font-semibold text-slate-900">Membership access rules</h2>
        <p className="mb-3 text-sm text-slate-600">Enforced by the server on every request. Each item's own access level (Everyone, VIP, VVIP) also applies.</p>
        {perms.loading ? <PageLoader /> : perms.error ? <ErrorBox error={perms.error} /> : (
          <div className="card overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500"><tr><th className="p-3">Feature</th><th className="p-3 text-center">Free</th><th className="p-3 text-center">VIP</th><th className="p-3 text-center">VVIP</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {keys.map((k) => (
                  <tr key={k}>
                    <td className="p-3"><p className="font-medium text-slate-900">{PERMISSION_LABELS[k] || k}</p><p className="text-xs text-slate-500">{permOf('free', k)?.description}</p></td>
                    {['free', 'vip', 'vvip'].map((t) => <td key={t} className="p-3 text-center"><Toggle checked={permOf(t, k)?.allowed} onChange={(v) => setPerm(t, k, v)} /></td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Modal open={Boolean(editPlan)} onClose={() => setEditPlan(null)} title={`Edit ${editPlan?.name}`} wide
        footer={<><button className="btn btn-outline" onClick={() => setEditPlan(null)}>Cancel</button><button form="plan-form" className="btn btn-green">Save</button></>}>
        {editPlan && (
          <form id="plan-form" onSubmit={savePlan} className="space-y-4">
            <Field label="Plan name"><input className="input" value={editPlan.name} onChange={(e) => setEditPlan({ ...editPlan, name: e.target.value })} /></Field>
            <Field label="Short description"><input className="input" value={editPlan.tagline || ''} onChange={(e) => setEditPlan({ ...editPlan, tagline: e.target.value })} /></Field>
            <Field label="Price (₦)" hint={editPlan.tier === 'vvip' ? 'The VVIP price is fixed at ₦325,000.' : 'Changes apply to new payments only.'}>
              <input type="number" min="100" className="input" disabled={editPlan.tier === 'vvip'} value={editPlan.price_naira} onChange={(e) => setEditPlan({ ...editPlan, price_naira: e.target.value })} />
            </Field>
            <MediaField label="Membership image (optional)" kind="image" value={editPlan.image_url} onChange={(v) => setEditPlan({ ...editPlan, image_url: v })} />
            <StringListEditor label="Benefits" value={editPlan.benefits} onChange={(v) => setEditPlan({ ...editPlan, benefits: v })} />
          </form>
        )}
      </Modal>
    </div>
  );
}
