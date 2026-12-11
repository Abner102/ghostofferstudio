import PushSettings from '../../components/PushSettings';
import { refreshPushIdentity } from '../../lib/push';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bell, BookOpen, CalendarDays, CheckCircle2, ClipboardList, Download, FileText, Lock, MessageCircleQuestion, PlayCircle,
} from 'lucide-react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { formatDate, formatDateTime, koboToNaira, timeAgo, tierLabel } from '../../lib/format';
import VideoPlayer, { isEmbedded } from '../../components/VideoPlayer';
import PlanCards from '../../components/PlanCards';
import Countdown from '../../components/Countdown';
import { SessionRow } from './Dashboard';
import {
  EmptyState, ErrorBox, Field, LockedOverlay, Modal, Notice, PageLoader, StatusPill, TierBadge, Toggle, useApi, useToast,
} from '../../components/ui';

const PageTitle = ({ title, subtitle, icon: Icon }) => (
  <div className="mb-6">
    <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">{Icon && <Icon className="h-6 w-6 text-brand-blue" />}{title}</h1>
    {subtitle && <p className="mt-1 text-slate-600">{subtitle}</p>}
  </div>
);

// ---------------------------------------------------------------- Program schedule

export function ProgramPage() {
  const { data, loading, error, reload } = useApi(() => api('/member/dashboard'));
  if (loading) return <PageLoader />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const { program, schedule, tier } = data;
  if (!program) return <EmptyState icon={CalendarDays} title="No program scheduled yet" text="You will be notified when the next program is announced." />;

  return (
    <div>
      <PageTitle icon={CalendarDays} title={program.title} subtitle={program.summary} />
      <div className="card mb-6 flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm text-slate-500">Starts</p>
          <p className="font-semibold text-slate-900">{formatDateTime(program.start_at)}</p>
          {program.end_at && <p className="text-sm text-slate-500">Ends {formatDateTime(program.end_at)}</p>}
        </div>
        <Countdown startAt={program.start_at} endAt={program.end_at} serverTime={data.serverTime} label="" compact />
      </div>
      {tier === 'free' && (
        <div className="mb-6"><Notice tone="gold">Sessions marked VIP or VVIP are private sessions with the team. <Link to="/dashboard/upgrade" className="font-semibold underline">Upgrade</Link> to join them and get the recordings.</Notice></div>
      )}
      <div className="space-y-6">
        {schedule.map((d) => (
          <section key={d.id} className="card p-5 sm:p-6">
            <div className="flex flex-wrap items-start gap-4">
              <span className="flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-2xl bg-gradient-to-br from-gold-300 to-gold-500 text-slate-900">
                <span className="text-[10px] font-bold uppercase">Day</span>
                <span className="text-xl font-extrabold leading-none">{d.day_number}</span>
              </span>
              <div className="min-w-0 flex-1">
                <h2 className="text-lg font-semibold text-slate-900">{d.title}</h2>
                <p className="text-sm text-brand-blue">{formatDate(d.day_date)}</p>
                {d.description && <p className="mt-2 text-sm text-slate-600">{d.description}</p>}
                <div className="mt-3 flex flex-wrap gap-2 text-xs">
                  {d.counts.videos > 0 && <Link to="/dashboard/library" className="rounded-full bg-blue-50 px-2.5 py-1 font-medium text-brand-blue">{d.counts.videos} training video(s)</Link>}
                  {d.counts.recordings > 0 && <Link to="/dashboard/library" className="rounded-full bg-blue-50 px-2.5 py-1 font-medium text-brand-blue">{d.counts.recordings} recording(s)</Link>}
                  {d.counts.resources > 0 && <Link to="/dashboard/resources" className="rounded-full bg-green-50 px-2.5 py-1 font-medium text-brand-green">{d.counts.resources} resource(s)</Link>}
                  {d.counts.assignments > 0 && <Link to="/dashboard/assignments" className="rounded-full bg-gold-50 px-2.5 py-1 font-medium text-gold-700">{d.counts.assignments} assignment(s)</Link>}
                </div>
                {d.assignment_note && <p className="mt-3 rounded-lg bg-slate-50 p-3 text-sm text-slate-700"><strong>Practical activity:</strong> {d.assignment_note}</p>}
              </div>
            </div>
            {d.sessions.length > 0 ? (
              <ul className="mt-4 divide-y divide-slate-100 border-t border-slate-100">{d.sessions.map((s) => <SessionRow key={s.id} s={s} />)}</ul>
            ) : <p className="mt-4 border-t border-slate-100 pt-4 text-sm text-slate-500">Session times will be announced.</p>}
          </section>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Video and recording library

export function LibraryPage() {
  const { data, loading, error, reload, setData } = useApi(() => api('/member/library'));
  const [filter, setFilter] = useState('all');
  const [category, setCategory] = useState('all');
  const [playing, setPlaying] = useState(null);

  const items = useMemo(() => {
    if (!data) return [];
    return [...data.recordings, ...data.videos]
      .filter((i) => filter === 'all' || i.type === filter)
      .filter((i) => category === 'all' || (i.category || 'other') === category);
  }, [data, filter, category]);
  const categories = useMemo(() => [...new Set([...(data?.videos || []), ...(data?.recordings || [])].map((i) => i.category || 'other'))], [data]);

  if (loading) return <PageLoader />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;

  const all = [...data.videos, ...data.recordings].filter((i) => !i.locked);
  const done = all.filter((i) => i.progress?.completed_at).length;

  const saveProgress = async (item, pct) => {
    try {
      const r = await api('/member/progress', { method: 'POST', body: { contentType: item.type, contentId: item.id, progressPct: pct } });
      const key = item.type === 'video' ? 'videos' : 'recordings';
      setData((d) => ({ ...d, [key]: d[key].map((x) => (x.id === item.id ? { ...x, progress: r.progress } : x)) }));
    } catch { /* progress is best-effort */ }
  };

  return (
    <div>
      <PageTitle icon={BookOpen} title="Videos & recordings" subtitle="Watch training videos and rewatch completed sessions." />
      <div className="card mb-6 p-5">
        <div className="mb-2 flex justify-between text-sm"><span className="font-medium text-slate-700">Your learning progress</span><span className="text-slate-500">{done} of {all.length} completed</span></div>
        <div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full bg-brand-green transition-all" style={{ width: `${all.length ? (done / all.length) * 100 : 0}%` }} /></div>
      </div>
      <div className="mb-6 flex flex-wrap gap-2">
        {[['all', 'All'], ['recording', 'Recordings'], ['video', 'Training videos']].map(([k, l]) => (
          <button key={k} className={`btn btn-sm ${filter === k ? 'btn-blue' : 'btn-outline'}`} onClick={() => setFilter(k)}>{l}</button>
        ))}
        <select className="input w-auto py-1.5 text-xs" value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category">
          <option value="all">All categories</option>
          {categories.map((c) => <option key={c} value={c} className="capitalize">{c}</option>)}
        </select>
      </div>
      {items.length === 0 ? <EmptyState icon={PlayCircle} title="Nothing here yet" text="New videos and recordings will appear here when they are published." /> : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((i) => (
            <article key={`${i.type}${i.id}`} className="card flex flex-col overflow-hidden">
              <button className="relative aspect-video bg-slate-200 text-left" onClick={() => !i.locked && setPlaying(i)} disabled={i.locked} aria-label={`Play ${i.title}`}>
                {i.thumbnail_url && <img src={i.thumbnail_url} alt="" className="h-full w-full object-cover" loading="lazy" />}
                <span className="absolute inset-0 flex items-center justify-center bg-slate-900/25">
                  {i.locked ? <Lock className="h-8 w-8 text-white" /> : <PlayCircle className="h-12 w-12 text-white drop-shadow" />}
                </span>
                {i.progress?.completed_at && <span className="absolute right-2 top-2 rounded-full bg-brand-green p-1 text-white"><CheckCircle2 className="h-4 w-4" /></span>}
              </button>
              <div className="flex flex-1 flex-col p-4">
                <div className="mb-1 flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-semibold uppercase text-brand-blue">{i.type === 'recording' ? 'Recording' : i.category || 'Video'}</span>
                  {i.day_number && <span className="text-slate-500">Day {i.day_number}</span>}
                  {i.min_tier !== 'free' && <TierBadge tier={i.min_tier} />}
                </div>
                <h3 className="font-semibold text-slate-900">{i.title}</h3>
                {i.description && <p className="mt-1 line-clamp-3 text-sm text-slate-600">{i.description}</p>}
                <div className="mt-auto pt-3">
                  {i.locked ? <LockedOverlay tier={i.min_tier} /> : i.progress && !i.progress.completed_at && (
                    <div className="h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full bg-brand-blue" style={{ width: `${i.progress.progress_pct}%` }} /></div>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
      <Modal open={Boolean(playing)} onClose={() => setPlaying(null)} title={playing?.title} wide
        footer={playing && isEmbedded(playing.video_url) && !playing.progress?.completed_at && (
          <button className="btn btn-green" onClick={() => { saveProgress(playing, 100); setPlaying(null); }}><CheckCircle2 className="h-4 w-4" /> Mark as watched</button>
        )}>
        {playing && (
          <>
            <VideoPlayer url={playing.video_url} poster={playing.thumbnail_url} title={playing.title} linkUrl={playing.link_url} linkLabel={playing.link_label} extraHtml={playing.extra_html} onProgress={(pct) => saveProgress(playing, pct)} />
            {playing.description && <p className="mt-4 whitespace-pre-line text-slate-600">{playing.description}</p>}
          </>
        )}
      </Modal>
    </div>
  );
}

// ---------------------------------------------------------------- Resources

export function ResourcesPage() {
  const { data, loading, error, reload } = useApi(() => api('/member/resources'));
  if (loading) return <PageLoader />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  return (
    <div>
      <PageTitle icon={Download} title="Downloadable resources" subtitle="Templates, guides and training materials." />
      {data.resources.length === 0 ? <EmptyState icon={FileText} title="No resources yet" /> : (
        <ul className="grid gap-4 md:grid-cols-2">
          {data.resources.map((r) => (
            <li key={r.id} className="card flex gap-4 p-5">
              <span className="h-fit rounded-xl bg-green-50 p-3 text-brand-green"><FileText className="h-6 w-6" /></span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-semibold text-slate-900">{r.title}</h3>
                  {r.min_tier !== 'free' && <TierBadge tier={r.min_tier} />}
                </div>
                <p className="text-xs uppercase text-slate-500">{r.file_type || 'file'}{r.day_number ? ` · Day ${r.day_number}` : ''}</p>
                {r.description && <p className="mt-1 text-sm text-slate-600">{r.description}</p>}
                <div className="mt-3">
                  {r.locked ? <LockedOverlay tier={r.min_tier} /> : (
                    <a href={r.file_url} target="_blank" rel="noopener noreferrer" className="btn btn-sm btn-green"><Download className="h-4 w-4" /> Download</a>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Assignments

export function AssignmentsPage() {
  const { data, loading, error, reload } = useApi(() => api('/member/assignments'));
  const [open, setOpen] = useState(null);
  const [form, setForm] = useState({ content: '', linkUrl: '' });
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState(null);
  const toast = useToast();

  if (loading) return <PageLoader />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;

  const start = (a) => {
    setOpen(a);
    setForm({ content: a.submission_content || '', linkUrl: a.submission_link || '' });
    setFormError(null);
  };
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setFormError(null);
    try {
      await api(`/member/assignments/${open.id}/submit`, { method: 'POST', body: form });
      toast('Your assignment was submitted.');
      setOpen(null);
      reload();
    } catch (err) {
      setFormError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageTitle icon={ClipboardList} title="Practical assignments" subtitle="Apply what you learn and get feedback from the team." />
      {!data.canSubmit && <div className="mb-6"><Notice tone="gold">Practical assignments with team feedback are part of VIP membership. <Link to="/dashboard/upgrade" className="font-semibold underline">Upgrade to take part.</Link></Notice></div>}
      {data.assignments.length === 0 ? <EmptyState icon={ClipboardList} title="No assignments yet" text="Assignments are added during the program." /> : (
        <ul className="space-y-4">
          {data.assignments.map((a) => (
            <li key={a.id} className="card p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-semibold text-slate-900">{a.title}</h3>
                    {a.day_number && <span className="text-xs text-slate-500">Day {a.day_number}</span>}
                    {a.min_tier !== 'free' && <TierBadge tier={a.min_tier} />}
                  </div>
                  {a.due_at && <p className="text-xs text-slate-500">Due {formatDateTime(a.due_at)}</p>}
                  {a.instructions && <p className="mt-2 whitespace-pre-line text-sm text-slate-600">{a.instructions}</p>}
                </div>
                {a.locked ? <LockedOverlay tier={a.min_tier} /> : (
                  <div className="flex items-center gap-2">
                    {a.submission_status && <StatusPill status={a.submission_status === 'reviewed' ? 'success' : 'pending'} />}
                    {data.canSubmit && <button className="btn btn-sm btn-green" onClick={() => start(a)}>{a.submission_id ? 'Edit submission' : 'Submit'}</button>}
                  </div>
                )}
              </div>
              {a.feedback && <div className="mt-3 rounded-lg bg-green-50 p-3 text-sm text-green-900"><strong>Team feedback:</strong> {a.feedback}</div>}
            </li>
          ))}
        </ul>
      )}
      <Modal open={Boolean(open)} onClose={() => setOpen(null)} title={open?.title}>
        <form onSubmit={submit} className="space-y-4">
          <ErrorBox error={formError} />
          <Field label="Your answer" htmlFor="content"><textarea id="content" rows={6} className="input" value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })} /></Field>
          <Field label="Link (optional)" htmlFor="link" hint="A Google Doc, Drive folder or anything you created."><input id="link" type="url" className="input" value={form.linkUrl} onChange={(e) => setForm({ ...form, linkUrl: e.target.value })} placeholder="https://" /></Field>
          <button className="btn btn-green w-full" disabled={busy}>{busy ? 'Submitting…' : 'Submit assignment'}</button>
        </form>
      </Modal>
    </div>
  );
}

// ---------------------------------------------------------------- Questions

export function QuestionsPage() {
  const { data, loading, error, reload } = useApi(() => api('/member/questions'));
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState(null);
  const toast = useToast();
  if (loading) return <PageLoader />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;

  const ask = async (e) => {
    e.preventDefault();
    setBusy(true);
    setFormError(null);
    try {
      await api('/member/questions', { method: 'POST', body: { question } });
      setQuestion('');
      toast('Your question was sent to the team.');
      reload();
    } catch (err) {
      setFormError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageTitle icon={MessageCircleQuestion} title="Ask the team" subtitle="Get direct implementation guidance on your business." />
      {data.canAsk ? (
        <form onSubmit={ask} className="card mb-6 space-y-3 p-5">
          <ErrorBox error={formError} />
          <label className="label" htmlFor="q">Your question</label>
          <textarea id="q" rows={4} className="input" value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="For example: how can I use AI to reply to customers on WhatsApp?" required minLength={5} />
          <button className="btn btn-green" disabled={busy}>{busy ? 'Sending…' : 'Send question'}</button>
        </form>
      ) : (
        <div className="mb-6"><Notice tone="gold">Asking the team questions is a VIP benefit. <Link to="/dashboard/upgrade" className="font-semibold underline">Upgrade to ask.</Link></Notice></div>
      )}
      {data.questions.length === 0 ? <EmptyState icon={MessageCircleQuestion} title="No questions yet" /> : (
        <ul className="space-y-3">
          {data.questions.map((q) => (
            <li key={q.id} className="card p-5">
              <p className="font-medium text-slate-900">{q.question}</p>
              <p className="text-xs text-slate-400">{timeAgo(q.created_at)}</p>
              {q.answer ? <p className="mt-3 whitespace-pre-line rounded-lg bg-blue-50 p-3 text-sm text-slate-800"><strong>Team:</strong> {q.answer}</p> : <p className="mt-2 text-sm text-slate-500">Waiting for an answer from the team.</p>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Notifications

export function NotificationsPage() {
  const { data, loading, error, reload, setData } = useApi(() => api('/member/notifications'));
  if (loading) return <PageLoader />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;

  const markAll = async () => {
    await api('/member/notifications/read-all', { method: 'POST' });
    setData((d) => ({ notifications: d.notifications.map((n) => ({ ...n, read_at: n.read_at || new Date().toISOString() })) }));
  };
  const markOne = async (n) => {
    if (n.read_at) return;
    await api(`/member/notifications/${n.id}/read`, { method: 'POST' }).catch(() => {});
    setData((d) => ({ notifications: d.notifications.map((x) => (x.id === n.id ? { ...x, read_at: new Date().toISOString() } : x)) }));
  };

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PageTitle icon={Bell} title="Notifications" subtitle="Program announcements, reminders and updates." />
        {data.notifications.some((n) => !n.read_at) && <button className="btn btn-outline btn-sm" onClick={markAll}>Mark all as read</button>}
      </div>
      {data.notifications.length === 0 ? <EmptyState icon={Bell} title="No notifications yet" /> : (
        <ul className="space-y-2">
          {data.notifications.map((n) => (
            <li key={n.id}>
              <div role="button" tabIndex={0} onClick={() => markOne(n)} onKeyDown={(e) => e.key === 'Enter' && markOne(n)}
                className={`card flex cursor-pointer gap-3 p-4 ${n.read_at ? '' : 'border-blue-200 bg-blue-50/60'}`}>
                <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.read_at ? 'bg-transparent' : 'bg-brand-blue'}`} />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-slate-900">{n.title}</p>
                  <p className="mt-0.5 whitespace-pre-line text-sm text-slate-600">{n.body}</p>
                  <div className="mt-1 flex items-center gap-3 text-xs text-slate-400">
                    <span>{timeAgo(n.sent_at)}</span>
                    {n.link_url && (n.link_url.startsWith('/')
                      ? <Link to={n.link_url} className="font-semibold text-brand-blue">Open</Link>
                      : <a href={n.link_url} target="_blank" rel="noopener noreferrer" className="font-semibold text-brand-blue">Open</a>)}
                  </div>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Membership / upgrade

export function UpgradePage() {
  const { user } = useAuth();
  const { data, loading, error, reload } = useApi(() => Promise.all([api('/member/dashboard'), api('/payments/history')]));
  if (loading) return <PageLoader />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const [dash, history] = data;

  return (
    <div>
      <PageTitle title="Membership" subtitle="Your membership details and upgrade options." />
      <div className="card mb-8 flex flex-wrap items-center justify-between gap-4 p-5">
        <div>
          <p className="text-sm text-slate-500">Current membership</p>
          <div className="mt-1 flex items-center gap-2"><TierBadge tier={dash.tier} /><span className="text-sm text-slate-600">{user.membershipStatus === 'active' ? 'Active' : 'Suspended'}</span></div>
        </div>
        {user.membershipActivatedAt && <p className="text-sm text-slate-500">Since {formatDate(user.membershipActivatedAt)}</p>}
      </div>
      {dash.plans.some((p) => !p.owned) ? <PlanCards plans={dash.plans} currentTier={dash.tier} /> : (
        <Notice tone="green"><CheckCircle2 className="mr-1 inline h-4 w-4" /> You have our highest membership. Thank you!</Notice>
      )}
      <h2 className="mb-3 mt-10 text-lg font-semibold text-slate-900">Payment history</h2>
      {history.payments.length === 0 ? <p className="text-sm text-slate-500">No payments yet.</p> : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500"><tr><th className="p-3">Date</th><th className="p-3">Membership</th><th className="p-3">Amount</th><th className="p-3">Status</th><th className="p-3">Reference</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {history.payments.map((p) => (
                <tr key={p.reference}><td className="p-3">{formatDate(p.created_at)}</td><td className="p-3">{tierLabel(p.tier)}</td><td className="p-3">{koboToNaira(p.amount_kobo)}</td><td className="p-3"><StatusPill status={p.status} /></td><td className="p-3 font-mono text-xs">{p.reference}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Profile

export function ProfilePage() {
  const { user, setUser, acceptToken } = useAuth();
  const toast = useToast();
  const [profile, setProfile] = useState({ fullName: user.fullName, whatsapp: user.whatsapp, emailOptIn: user.emailOptIn });
  const [pw, setPw] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(null);

  const saveProfile = async (e) => {
    e.preventDefault();
    setBusy('profile');
    setErrors({});
    try {
      const r = await api('/auth/profile', { method: 'PATCH', body: profile });
      setUser(r.user);
      toast('Profile saved.');
    } catch (err) {
      setErrors({ profile: err.message });
    } finally {
      setBusy(null);
    }
  };
  const changePassword = async (e) => {
    e.preventDefault();
    setBusy('pw');
    setErrors({});
    try {
      const r = await api('/auth/change-password', { method: 'POST', body: pw });
      acceptToken(r.token, r.user);
      refreshPushIdentity(r.user); // the push ID changes with the password
      setPw({ currentPassword: '', newPassword: '', confirmPassword: '' });
      toast('Password changed. Other devices were signed out.');
    } catch (err) {
      setErrors({ pw: err.message });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="max-w-2xl">
      <PageTitle title="Profile settings" />
      <form onSubmit={saveProfile} className="card mb-6 space-y-4 p-5 sm:p-6">
        <h2 className="font-semibold text-slate-900">Your details</h2>
        <ErrorBox error={errors.profile} />
        <Field label="Full name" htmlFor="fn"><input id="fn" className="input" value={profile.fullName} onChange={(e) => setProfile({ ...profile, fullName: e.target.value })} /></Field>
        <Field label="Email address" hint="Contact support to change your email address."><input className="input bg-slate-50" value={user.email} disabled /></Field>
        <Field label="WhatsApp number" htmlFor="wa"><input id="wa" className="input" value={profile.whatsapp} onChange={(e) => setProfile({ ...profile, whatsapp: e.target.value })} /></Field>
        <Toggle checked={profile.emailOptIn} onChange={(v) => setProfile({ ...profile, emailOptIn: v })} label="Send me email updates and reminders" />
        <div><button className="btn btn-green" disabled={busy === 'profile'}>{busy === 'profile' ? 'Saving…' : 'Save changes'}</button></div>
      </form>
      <form onSubmit={changePassword} className="card space-y-4 p-5 sm:p-6">
        <h2 className="font-semibold text-slate-900">Change password</h2>
        <ErrorBox error={errors.pw} />
        <Field label="Current password" htmlFor="cp"><input id="cp" type="password" className="input" value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} autoComplete="current-password" required /></Field>
        <Field label="New password" htmlFor="np" hint="At least 8 characters, with letters and numbers"><input id="np" type="password" className="input" value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} autoComplete="new-password" required /></Field>
        <Field label="Confirm new password" htmlFor="cnp"><input id="cnp" type="password" className="input" value={pw.confirmPassword} onChange={(e) => setPw({ ...pw, confirmPassword: e.target.value })} autoComplete="new-password" required /></Field>
        <div><button className="btn btn-blue" disabled={busy === 'pw'}>{busy === 'pw' ? 'Changing…' : 'Change password'}</button></div>
      </form>
      <div className="mt-6"><PushSettings /></div>
    </div>
  );
}
