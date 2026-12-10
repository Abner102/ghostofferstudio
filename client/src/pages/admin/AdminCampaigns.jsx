// Email Campaign Manager: overview, composer, audience management, history, campaign detail and reports.
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle, CalendarClock, CheckCircle2, Copy, Eye, Film, Mail, Pause, Play, Plus, RotateCcw, Search, Send, ShieldOff,
  Trash2, UserPlus, X, XCircle,
} from 'lucide-react';
import { api } from '../../lib/api';
import { formatDateTime, fromLocalInput, toLocalInput } from '../../lib/format';
import { ErrorBox, Field, Modal, Notice, PageLoader, Spinner, StatusPill, TierBadge, useApi, useToast } from '../../components/ui';
import { AdminTitle, RichTextEditor, UploadButton } from './adminKit';
import { AttachmentsField, PlaceholderHelp, RecipientChips, RecipientSourceButtons } from './emailTools';

const AUDIENCE_OPTIONS = [
  ['everyone', 'Public / Everyone', 'Every registered user who can receive email'],
  ['free', 'Free members', 'Active Free members'],
  ['vip', 'VIP members', 'Active VIP memberships'],
  ['vvip', 'VVIP members', 'Activated VVIP memberships only'],
  ['active', 'Active members', 'Members whose membership is active (any tier)'],
  ['incomplete', 'Registration not completed', 'Members who have not finished registration'],
];
const audienceLabel = (a) => AUDIENCE_OPTIONS.find(([k]) => k === a)?.[1] || a;
const num = (n) => Number(n || 0).toLocaleString();

function Stat({ label, value, tone = 'text-slate-900', hint }) {
  return (
    <div className="card p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
      <p className={`mt-1 text-2xl font-bold tabular-nums ${tone}`}>{value}</p>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

function Tabs() {
  const { pathname } = useLocation();
  const tabs = [['/admin/campaigns', 'Overview'], ['/admin/campaigns/new', 'Create campaign'], ['/admin/campaigns/audience', 'Audience'],
    ['/admin/campaigns/history', 'History'], ['/admin/campaigns/reports', 'Delivery reports']];
  return (
    <div className="-mx-1 mb-6 flex gap-1 overflow-x-auto pb-1">
      {tabs.map(([to, label]) => (
        <Link key={to} to={to} className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium ${pathname === to ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>{label}</Link>
      ))}
    </div>
  );
}

function QuotaCard({ quota }) {
  if (!quota) return null;
  const pct = quota.dailyLimit ? Math.min(100, Math.round((quota.usedToday / quota.dailyLimit) * 100)) : null;
  return (
    <div className="card p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Today's sending</p>
      <p className="mt-1 text-sm text-slate-700">
        <span className="text-2xl font-bold tabular-nums text-slate-900">{num(quota.usedToday)}</span>
        {quota.dailyLimit ? <> of {num(quota.dailyLimit)} emails</> : ' emails (no daily limit set)'}
      </p>
      {pct !== null && <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100"><div className={`h-full ${pct > 90 ? 'bg-red-500' : 'bg-brand-green'}`} style={{ width: `${pct}%` }} /></div>}
      <p className="mt-2 text-xs text-slate-500">
        {quota.remaining === null ? 'No campaign limit.' : `${num(quota.remaining)} more campaign emails can go out today`}
        {quota.transactionalReserve ? ` (${quota.transactionalReserve} kept for account emails)` : ''}.
        {' '}Resets {formatDateTime(quota.resetsAt)}.
        {quota.monthlyLimit ? ` This month: ${num(quota.usedThisMonth)} of ${num(quota.monthlyLimit)}.` : ''}
        {quota.providerPausedUntil ? ` Resend refused more emails; trying again ${formatDateTime(quota.providerPausedUntil)}.` : ''}
      </p>
    </div>
  );
}

// ---------------------------------------------------------------- Overview

export function CampaignOverview() {
  const { data, loading, error, reload } = useApi(() => api('/admin/campaigns/overview'));
  if (loading) return <PageLoader />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const t = data.totals;
  return (
    <div>
      <AdminTitle title="Email Campaign Manager" subtitle="Marketing emails to your members through Resend. Account emails (registration, payments, reminders) are sent separately."
        actions={<Link to="/admin/campaigns/new" className="btn btn-green"><Plus className="h-4 w-4" /> Create campaign</Link>} />
      <Tabs />
      {data.setupProblems.length > 0 && (
        <div className="mb-4"><Notice tone="gold">Email is not configured on the server. Missing: <strong>{data.setupProblems.join(', ')}</strong>. Add these on Render (or in server/.env) and restart the server.</Notice></div>
      )}
      {!data.bulkEnabled && (
        <div className="mb-4"><Notice tone="gold">Bulk sending is off, so campaigns can only go to people you pick one by one. Send a test campaign to a few people first, then turn on <strong>Bulk email campaigns</strong> in <Link className="underline" to="/admin/features">Feature controls</Link>.</Notice></div>
      )}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Campaigns" value={num(t.campaigns)} hint={`${t.active} sending, ${t.scheduled} scheduled`} />
        <Stat label="Sent (30 days)" value={num(t.sent30)} tone="text-green-700" />
        <Stat label="Failed (30 days)" value={num(t.failed30)} tone={t.failed30 ? 'text-red-600' : 'text-slate-900'} />
        <Stat label="Waiting in queue" value={num(t.pending)} />
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <QuotaCard quota={data.quota} />
        <div className="card p-4 text-sm text-slate-700">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Sending through</p>
          <p className="mt-1 font-semibold text-slate-900">Resend (API)</p>
          <p className="mt-2 text-xs text-slate-500">Delivery tracking: {data.webhook.configured ? 'on' : 'off'}.
            {!data.webhook.configured && ' In Resend → Webhooks, add this endpoint with the email.delivered, email.bounced, email.complained, email.failed and email.delivery_delayed events, then put its signing secret in RESEND_WEBHOOK_SECRET on the server:'}
          </p>
          {!data.webhook.configured && <code className="mt-1 block break-all rounded bg-slate-100 p-2 text-xs">{data.webhook.url}</code>}
        </div>
      </div>
      <h2 className="mb-3 mt-8 text-lg font-semibold text-slate-900">Recent campaigns</h2>
      <CampaignTable items={data.recent} />
    </div>
  );
}

function CampaignTable({ items }) {
  if (!items.length) return <div className="card p-8 text-center text-sm text-slate-500">No campaigns yet.</div>;
  return (
    <div className="card overflow-x-auto">
      <table className="w-full min-w-[760px] text-sm">
        <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
          <tr><th className="p-3">Campaign</th><th className="p-3">Audience</th><th className="p-3 text-right">Recipients</th><th className="p-3 text-right">Sent</th><th className="p-3 text-right">Failed</th><th className="p-3 text-right">Pending</th><th className="p-3">Date</th><th className="p-3">Status</th></tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {items.map((c) => (
            <tr key={c.id} className="hover:bg-slate-50">
              <td className="p-3"><Link to={`/admin/campaigns/${c.id}`} className="font-medium text-slate-900 hover:underline">{c.name}</Link><p className="truncate text-xs text-slate-500">{c.subject}</p></td>
              <td className="p-3 text-xs text-slate-600">{[...(c.audiences || []).map(audienceLabel), ...(c.individual_count ? [`${c.individual_count} individual`] : [])].join(', ') || '—'}</td>
              <td className="p-3 text-right tabular-nums">{c.started_at ? num(c.total_recipients) : '—'}</td>
              <td className="p-3 text-right tabular-nums text-green-700">{num(c.sent)}</td>
              <td className="p-3 text-right tabular-nums text-red-600">{num(c.failed)}</td>
              <td className="p-3 text-right tabular-nums">{num(c.pending)}</td>
              <td className="p-3 text-xs text-slate-600">{formatDateTime(c.started_at || c.scheduled_for || c.created_at)}</td>
              <td className="p-3"><StatusPill status={c.status} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---------------------------------------------------------------- Composer

const BLANK = { name: '', subject: '', preheader: '', heading: '', bodyHtml: '', ctaLabel: '', ctaUrl: '', audiences: [], individuals: [], attachments: [] };

const fromCampaign = (c) => ({
  name: c.name, subject: c.subject, preheader: c.preheader || '', heading: c.heading || '', bodyHtml: c.body_html || '',
  ctaLabel: c.cta_label || '', ctaUrl: c.cta_url || '', audiences: c.audiences || [], individuals: c.individuals || [],
  attachments: c.attachments || [],
});

function youtubeId(url) {
  const m = url.match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{11})/);
  return m ? m[1] : null;
}
const escapeAttr = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

export function CampaignComposer() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [form, setForm] = useState(() => {
    if (id) return null;
    const to = new URLSearchParams(window.location.search).get('to');
    return AUDIENCE_OPTIONS.some(([k]) => k === to) ? { ...BLANK, audiences: [to] } : BLANK;
  });
  const [campaignId, setCampaignId] = useState(id || null);
  const [status, setStatus] = useState('draft');
  const [loadError, setLoadError] = useState(null);
  const [busy, setBusy] = useState(null);
  const [errors, setErrors] = useState({});
  const [stats, setStats] = useState(null);
  const [preview, setPreview] = useState(null);
  const [testOpen, setTestOpen] = useState(false);
  const [testTo, setTestTo] = useState('');
  const [confirm, setConfirm] = useState(null);
  const [scheduleAt, setScheduleAt] = useState('');

  useEffect(() => {
    if (!id) return;
    api(`/admin/campaigns/${id}`).then((r) => {
      setForm(fromCampaign(r.campaign));
      setStatus(r.campaign.status);
      if (r.campaign.scheduled_for) setScheduleAt(toLocalInput(r.campaign.scheduled_for));
    }).catch(setLoadError);
  }, [id]);

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const editable = ['draft', 'scheduled'].includes(status) || status === 'paused';

  // Recipient numbers update as the audience changes.
  const audKey = form ? JSON.stringify([form.audiences, form.individuals]) : '';
  useEffect(() => {
    if (!form) return undefined;
    const t = setTimeout(() => {
      api('/admin/campaigns/estimate', { method: 'POST', body: { audiences: form.audiences, individuals: form.individuals } })
        .then(setStats).catch(() => {});
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audKey]);

  const save = async ({ quiet = false } = {}) => {
    setErrors({});
    try {
      const r = campaignId
        ? await api(`/admin/campaigns/${campaignId}`, { method: 'PUT', body: form })
        : await api('/admin/campaigns', { method: 'POST', body: form });
      if (!campaignId) {
        setCampaignId(r.campaign.id);
        window.history.replaceState(null, '', `/admin/campaigns/${r.campaign.id}/edit`);
      }
      setStatus(r.campaign.status);
      if (!quiet) toast('Draft saved.');
      return r.campaign;
    } catch (err) {
      setErrors(err.details || {});
      toast(err.message, 'error');
      return null;
    }
  };

  const run = async (key, fn) => {
    setBusy(key);
    try { await fn(); } finally { setBusy(null); }
  };

  const doPreview = () => run('preview', async () => {
    try {
      setPreview(await api('/admin/campaigns/preview', { method: 'POST', body: form }));
    } catch (err) { toast(err.message, 'error'); }
  });

  const doTest = () => run('test', async () => {
    try {
      const r = await api('/admin/campaigns/test', { method: 'POST', body: { ...form, to: testTo || undefined } });
      toast(r.message);
      setTestOpen(false);
    } catch (err) { toast(err.message, 'error'); }
  });

  const askSend = (mode) => run('prepare', async () => {
    if (mode === 'schedule' && !scheduleAt) { toast('Choose a date and time first.', 'error'); return; }
    const c = await save({ quiet: true });
    if (!c) return;
    const s = await api('/admin/campaigns/estimate', { method: 'POST', body: { audiences: form.audiences, individuals: form.individuals } });
    setStats(s);
    if (!s.selected) { toast('No one would receive this campaign. Choose an audience or person.', 'error'); return; }
    setConfirm({ mode, id: c.id, count: s.selected, checked: false });
  });

  const doSend = () => run('send', async () => {
    try {
      if (confirm.mode === 'now') {
        await api(`/admin/campaigns/${confirm.id}/send`, { method: 'POST', body: { confirm: true, expectedRecipients: confirm.count } });
        toast(`Sending to ${num(confirm.count)} recipient(s).`);
      } else {
        await api(`/admin/campaigns/${confirm.id}/schedule`, { method: 'POST', body: { confirm: true, scheduledFor: fromLocalInput(scheduleAt) } });
        toast('Campaign scheduled.');
      }
      navigate(`/admin/campaigns/${confirm.id}`);
    } catch (err) {
      toast(err.message, 'error');
      setConfirm(null);
    }
  });

  const editorTools = (exec) => (
    <>
      <UploadButton kind="image" label="Image" className="rounded px-2 py-1 text-xs text-slate-600 hover:bg-white inline-flex items-center gap-1"
        onUploaded={(item) => exec('insertHTML', `<img src="${escapeAttr(item.url)}" alt="${escapeAttr(item.title || '')}"><p><br></p>`)} />
      <button type="button" className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-slate-600 hover:bg-white" onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          const url = window.prompt('Video link (YouTube, Vimeo, Loom…). Email apps cannot play video, so this adds a picture or link that opens it.');
          if (!url) return;
          if (!/^https:\/\//i.test(url)) { toast('Use a full link starting with https://', 'error'); return; }
          const yt = youtubeId(url);
          const safe = escapeAttr(url);
          exec('insertHTML', yt
            ? `<a href="${safe}"><img src="https://img.youtube.com/vi/${yt}/hqdefault.jpg" alt="Watch the video"></a><p><a href="${safe}">▶ Watch the video</a></p>`
            : `<p><a href="${safe}">▶ Watch the video</a></p>`);
        }}>
        <Film className="h-4 w-4" /> Video
      </button>
    </>
  );

  if (loadError) return <ErrorBox error={loadError} />;
  if (!form) return <PageLoader />;

  return (
    <div>
      <AdminTitle title={campaignId ? 'Edit campaign' : 'Create campaign'} subtitle="Write your email, choose who receives it, preview, send a test, then send or schedule."
        actions={<>
          <button className="btn btn-outline" onClick={doPreview} disabled={!!busy}>{busy === 'preview' ? <Spinner className="h-4 w-4" /> : <Eye className="h-4 w-4" />} Preview</button>
          <button className="btn btn-outline" onClick={() => setTestOpen(true)} disabled={!!busy}><Mail className="h-4 w-4" /> Send test</button>
          {editable && <button className="btn btn-blue" onClick={() => run('save', () => save())} disabled={!!busy}>{busy === 'save' ? <Spinner className="h-4 w-4" /> : null} Save draft</button>}
        </>} />
      <Tabs />
      {!editable && <div className="mb-4"><Notice tone="gold">This campaign has already started, so it can no longer be changed. <Link className="underline" to={`/admin/campaigns/${campaignId}`}>View results</Link>.</Notice></div>}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <div className="card space-y-4 p-5">
            <Field label="Campaign name" hint="Only you see this." error={errors.name}><input className="input" value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="January program launch" /></Field>
            <Field label="Email subject" hint="Tip: {{name}} becomes the person's first name." error={errors.subject}><input className="input" value={form.subject} onChange={(e) => set('subject', e.target.value)} placeholder="{{name}}, your training starts Monday" /></Field>
            <Field label="Preview text (optional)" hint="Shown after the subject in most inboxes." error={errors.preheader}><input className="input" value={form.preheader} onChange={(e) => set('preheader', e.target.value)} /></Field>
            <Field label="Email heading" error={errors.heading}><input className="input" value={form.heading} onChange={(e) => set('heading', e.target.value)} placeholder="Big news for you, {{name}}" /></Field>
            <RichTextEditor label="Message" value={form.bodyHtml} onChange={(v) => set('bodyHtml', v)} minHeight={260} extra={editorTools} />
            <PlaceholderHelp />
            <AttachmentsField value={form.attachments} onChange={(v) => set('attachments', v)} disabled={!editable} />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Button text (optional)" error={errors.ctaLabel}><input className="input" value={form.ctaLabel} onChange={(e) => set('ctaLabel', e.target.value)} placeholder="Open my dashboard" /></Field>
              <Field label="Button link" error={errors.ctaUrl}><input className="input" value={form.ctaUrl} onChange={(e) => set('ctaUrl', e.target.value)} placeholder="https://…" /></Field>
            </div>
          </div>
        </div>

        <div className="space-y-4">
          <RecipientPicker form={form} set={set} stats={stats} />
          <RecipientSummary stats={stats} />
          {editable && (
            <div className="card space-y-3 p-5">
              <h3 className="font-semibold text-slate-900">Send</h3>
              <button className="btn btn-green w-full" onClick={() => askSend('now')} disabled={!!busy}>{busy === 'prepare' ? <Spinner className="h-4 w-4" /> : <Send className="h-4 w-4" />} Send now</button>
              <div className="border-t border-slate-100 pt-3">
                <Field label="Or schedule for later"><input type="datetime-local" className="input" value={scheduleAt} onChange={(e) => setScheduleAt(e.target.value)} /></Field>
                <button className="btn btn-outline mt-2 w-full" onClick={() => askSend('schedule')} disabled={!!busy}><CalendarClock className="h-4 w-4" /> {status === 'scheduled' ? 'Update schedule' : 'Schedule'}</button>
              </div>
              {stats?.quota && stats.quota.remaining !== null && stats.selected > stats.quota.remaining && (
                <p className="text-xs text-amber-700">Only {num(stats.quota.remaining)} more emails can go out today. The rest will be sent automatically after the daily limit resets.</p>
              )}
            </div>
          )}
        </div>
      </div>

      <Modal open={!!preview} onClose={() => setPreview(null)} title={`Preview: ${preview?.subject || ''}`} wide>
        {preview && (
          <iframe title="Email preview" sandbox="" srcDoc={preview.html} className="h-[70vh] w-full rounded-lg border border-slate-200 bg-white" />
        )}
      </Modal>

      <Modal open={testOpen} onClose={() => setTestOpen(false)} title="Send a test email"
        footer={<>
          <button className="btn btn-outline" onClick={() => setTestOpen(false)}>Cancel</button>
          <button className="btn btn-green" onClick={doTest} disabled={busy === 'test'}>{busy === 'test' ? <Spinner className="h-4 w-4" /> : <Send className="h-4 w-4" />} Send test</button>
        </>}>
        <p className="mb-3 text-sm text-slate-600">The test goes only to this address, with [TEST] in front of the subject. It does not count as sending the campaign.</p>
        <Field label="Send to" hint="Leave empty to send it to your own admin email."><input type="email" className="input" value={testTo} onChange={(e) => setTestTo(e.target.value)} placeholder="you@example.com" /></Field>
      </Modal>

      <Modal open={!!confirm} onClose={() => setConfirm(null)} title={confirm?.mode === 'now' ? 'Send this campaign now?' : 'Schedule this campaign?'}
        footer={<>
          <button className="btn btn-outline" onClick={() => setConfirm(null)}>Go back</button>
          <button className="btn btn-green" disabled={!confirm?.checked || busy === 'send'} onClick={doSend}>
            {busy === 'send' ? <Spinner className="h-4 w-4" /> : <Send className="h-4 w-4" />} {confirm?.mode === 'now' ? `Send to ${num(confirm?.count)}` : 'Schedule'}
          </button>
        </>}>
        {confirm && (
          <div className="space-y-3 text-sm text-slate-700">
            <p><strong>{form.subject}</strong></p>
            <p>{confirm.mode === 'now' ? 'It will start sending immediately' : `It will be sent on ${formatDateTime(fromLocalInput(scheduleAt))}`} to <strong>{num(confirm.count)}</strong> recipient(s)
              {form.audiences.length ? <> in: {form.audiences.map(audienceLabel).join(', ')}</> : null}
              {form.individuals.length ? <> plus {form.individuals.length} chosen individually</> : null}.</p>
            {confirm.mode === 'schedule' && <p className="text-xs text-slate-500">The recipient list is fixed when sending starts, so people who join before then are included.</p>}
            <label className="flex items-start gap-2 rounded-lg bg-slate-50 p-3">
              <input type="checkbox" className="mt-0.5" checked={confirm.checked} onChange={(e) => setConfirm({ ...confirm, checked: e.target.checked })} />
              <span>I have checked the preview and test email, and I want to send this to {num(confirm.count)} people. This cannot be undone.</span>
            </label>
          </div>
        )}
      </Modal>
    </div>
  );
}

function RecipientPicker({ form, set, stats }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState([]);
  const [external, setExternal] = useState('');
  const [consent, setConsent] = useState(false);
  const toast = useToast();
  const ov = stats?.overview;

  useEffect(() => {
    if (q.trim().length < 2) { setResults([]); return undefined; }
    const t = setTimeout(() => api(`/admin/campaigns/recipient-search?q=${encodeURIComponent(q.trim())}`).then((r) => setResults(r.items)).catch(() => {}), 250);
    return () => clearTimeout(t);
  }, [q]);

  const toggle = (a) => set('audiences', form.audiences.includes(a) ? form.audiences.filter((x) => x !== a) : [...form.audiences, a]);
  const addPerson = (p) => {
    if (form.individuals.some((i) => i.email.toLowerCase() === p.email.toLowerCase())) { toast('Already added.'); return; }
    set('individuals', [...form.individuals, p]);
  };
  const addExternal = () => {
    const email = external.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email)) { toast('Enter a valid email address.', 'error'); return; }
    if (!consent) { toast('Confirm that this person agreed to receive emails from you.', 'error'); return; }
    addPerson({ email, consent: true });
    setExternal('');
    setConsent(false);
  };
  const counts = { everyone: ov?.everyoneEligible, free: ov?.free, vip: ov?.vip, vvip: ov?.vvip, active: ov?.active, incomplete: ov?.incomplete };

  return (
    <div className="card space-y-4 p-5">
      <h3 className="font-semibold text-slate-900">Recipients</h3>
      <div className="space-y-2">
        {AUDIENCE_OPTIONS.map(([key, label, hint]) => (
          <label key={key} className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 ${form.audiences.includes(key) ? 'border-brand-green bg-green-50' : 'border-slate-200'}`}>
            <input type="checkbox" className="mt-1" checked={form.audiences.includes(key)} onChange={() => toggle(key)} />
            <span className="flex-1">
              <span className="flex items-center justify-between gap-2 text-sm font-medium text-slate-900">{label}<span className="tabular-nums text-xs text-slate-500">{counts[key] ?? ''}</span></span>
              <span className="block text-xs text-slate-500">{hint}</span>
            </span>
          </label>
        ))}
      </div>

      <div className="border-t border-slate-100 pt-4">
        <p className="label">Individual people</p>
        <div className="mb-3"><RecipientSourceButtons list={form.individuals} onChange={(v) => set('individuals', v)} /></div>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
          <input className="input pl-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search members by name or email" />
        </div>
        {results.length > 0 && (
          <div className="mt-2 max-h-56 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">
            {results.map((u) => (
              <button key={u.id} type="button" disabled={!!u.blocked} onClick={() => { addPerson({ userId: u.id, email: u.email, name: u.full_name }); setQ(''); }}
                className="flex w-full items-center justify-between gap-2 p-2 text-left text-sm hover:bg-slate-50 disabled:opacity-50">
                <span className="min-w-0"><span className="block truncate font-medium text-slate-900">{u.full_name}</span><span className="block truncate text-xs text-slate-500">{u.email}{u.blocked ? ` · ${u.blocked}` : ''}</span></span>
                {u.role === 'super_admin' ? <span className="text-xs text-slate-500">Admin</span> : <TierBadge tier={u.tier} />}
              </button>
            ))}
          </div>
        )}
        <div className="mt-3 space-y-2 rounded-lg bg-slate-50 p-3">
          <p className="text-xs font-medium text-slate-700">Someone who is not registered</p>
          <input type="email" className="input" value={external} onChange={(e) => setExternal(e.target.value)} placeholder="name@example.com" />
          <label className="flex items-start gap-2 text-xs text-slate-600">
            <input type="checkbox" className="mt-0.5" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            This person agreed to receive emails from Ghost Offers Partner.
          </label>
          <button type="button" className="btn btn-outline btn-sm" onClick={addExternal}><UserPlus className="h-4 w-4" /> Add</button>
        </div>
        <RecipientChips list={form.individuals} onChange={(v) => set('individuals', v)} />
      </div>
    </div>
  );
}

function RecipientSummary({ stats }) {
  if (!stats) return <div className="card p-5"><Spinner /></div>;
  const ov = stats.overview;
  const row = (label, value, tone = '') => (
    <div className="flex items-center justify-between py-1.5 text-sm"><span className="text-slate-600">{label}</span><span className={`font-semibold tabular-nums ${tone}`}>{value}</span></div>
  );
  return (
    <div className="card p-5">
      <h3 className="mb-2 font-semibold text-slate-900">Recipient summary</h3>
      <div className="divide-y divide-slate-100">
        {row('Total registered users', num(ov.totalRegistered))}
        {row('Free members', num(ov.free))}
        {row('VIP members', num(ov.vip))}
        {row('VVIP members', num(ov.vvip))}
        {row('Eligible public recipients', num(ov.everyoneEligible))}
        {row('Duplicates removed', num(stats.duplicatesRemoved))}
        {row('Unsubscribed, blocked or invalid left out', num(stats.excludedTotal), stats.excludedTotal ? 'text-amber-700' : '')}
      </div>
      {stats.excludedTotal > 0 && (
        <ul className="mt-2 space-y-0.5 text-xs text-slate-500">
          {Object.entries(stats.excluded).map(([k, n]) => <li key={k}>{stats.labels[k] || k}: {n}</li>)}
        </ul>
      )}
      <div className="mt-3 rounded-xl bg-slate-900 p-4 text-white">
        <p className="text-xs uppercase tracking-wide text-slate-300">Emails that will be sent</p>
        <p className="text-3xl font-bold tabular-nums">{num(stats.selected)}</p>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- History and detail

export function CampaignHistory() {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const { data, loading, error, reload } = useApi(
    () => api(`/admin/campaigns?page=${page}&limit=25&search=${encodeURIComponent(search)}&status=${status}`), [page, search, status],
  );
  return (
    <div>
      <AdminTitle title="Campaign history" actions={<Link to="/admin/campaigns/new" className="btn btn-green"><Plus className="h-4 w-4" /> Create campaign</Link>} />
      <Tabs />
      <div className="mb-4 flex flex-wrap gap-2">
        <input className="input max-w-xs" placeholder="Search name or subject" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
        <select className="input max-w-[200px]" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="">All statuses</option>
          {['draft', 'scheduled', 'sending', 'quota_wait', 'paused', 'completed', 'cancelled'].map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
        </select>
      </div>
      {loading ? <PageLoader /> : error ? <ErrorBox error={error} onRetry={reload} /> : (
        <>
          <CampaignTable items={data.items} />
          <Pager page={page} total={data.total} limit={data.limit} onPage={setPage} />
        </>
      )}
    </div>
  );
}

function Pager({ page, total, limit, onPage }) {
  const pages = Math.max(1, Math.ceil(total / limit));
  if (pages <= 1) return null;
  return (
    <div className="mt-3 flex items-center justify-end gap-2 text-sm">
      <button className="btn btn-outline btn-sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
      <span className="text-slate-600">Page {page} of {pages}</span>
      <button className="btn btn-outline btn-sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</button>
    </div>
  );
}

export function CampaignDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { data, loading, error, reload } = useApi(() => api(`/admin/campaigns/${id}`), [id]);
  const [filter, setFilter] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const recipients = useApi(
    () => api(`/admin/campaigns/${id}/recipients?page=${page}&limit=50&status=${filter}&search=${encodeURIComponent(search)}`), [id, page, filter, search],
  );
  const [busy, setBusy] = useState(null);
  const c = data?.campaign;
  const live = c && ['sending', 'quota_wait', 'scheduled'].includes(c.status);

  // While sending, refresh every 10 seconds.
  const reloadRef = useRef();
  reloadRef.current = () => { reload(); recipients.reload(); };
  useEffect(() => {
    if (!live) return undefined;
    const t = setInterval(() => reloadRef.current(), 10_000);
    return () => clearInterval(t);
  }, [live]);

  const act = async (action, confirmText) => {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(action);
    try {
      const r = await api(`/admin/campaigns/${id}/${action}`, { method: action === 'delete' ? 'DELETE' : 'POST' });
      if (action === 'duplicate') { navigate(`/admin/campaigns/${r.campaign.id}/edit`); return; }
      if (action === 'retry-failed') toast(r.retried ? `Retrying ${r.retried} email(s).` : 'Nothing to retry. Emails Resend already accepted are never sent twice.');
      else toast('Done.');
      reloadRef.current();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(null);
    }
  };
  const remove = async () => {
    if (!window.confirm('Delete this draft?')) return;
    try { await api(`/admin/campaigns/${id}`, { method: 'DELETE' }); navigate('/admin/campaigns/history'); } catch (err) { toast(err.message, 'error'); }
  };

  if (loading && !c) return <PageLoader />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const btn = (action, label, Icon, cls = 'btn-outline', confirmText) => (
    <button className={`btn ${cls}`} disabled={!!busy} onClick={() => act(action, confirmText)}>{busy === action ? <Spinner className="h-4 w-4" /> : <Icon className="h-4 w-4" />} {label}</button>
  );
  const editable = ['draft', 'scheduled'].includes(c.status) || (c.status === 'paused' && !c.started_at);

  return (
    <div>
      <AdminTitle title={c.name} subtitle={c.subject}
        actions={<>
          {editable && <Link to={`/admin/campaigns/${id}/edit`} className="btn btn-blue">Edit</Link>}
          {['sending', 'quota_wait'].includes(c.status) && btn('pause', 'Pause', Pause)}
          {c.status === 'paused' && btn('resume', 'Resume', Play, 'btn-green')}
          {c.status === 'scheduled' && btn('unschedule', 'Unschedule', X)}
          {c.failed > 0 && btn('retry-failed', 'Retry failed', RotateCcw)}
          {btn('duplicate', 'Duplicate', Copy)}
          {['draft', 'scheduled', 'sending', 'quota_wait', 'paused'].includes(c.status) && btn('cancel', 'Cancel', XCircle, 'btn-outline', 'Cancel this campaign? Emails that have not gone out yet will not be sent.')}
          {c.status === 'draft' && !c.started_at && <button className="btn btn-ghost text-red-600" onClick={remove}><Trash2 className="h-4 w-4" /> Delete</button>}
        </>} />
      <Tabs />
      <div className="mb-4 flex flex-wrap items-center gap-3 text-sm text-slate-600">
        <StatusPill status={c.status} />
        {c.scheduled_for && c.status === 'scheduled' && <span>Scheduled for {formatDateTime(c.scheduled_for)}</span>}
        {c.started_at && <span>Started {formatDateTime(c.started_at)}{c.sent_by_name ? ` by ${c.sent_by_name}` : ''}</span>}
        {c.completed_at && <span>Finished {formatDateTime(c.completed_at)}</span>}
        <span>Audience: {[...c.audiences.map(audienceLabel), ...(c.individuals.length ? [`${c.individuals.length} individual`] : [])].join(', ') || '—'}</span>
      </div>
      {c.pause_reason && <div className="mb-4"><Notice tone="gold"><AlertTriangle className="mr-1 inline h-4 w-4" />{c.pause_reason}</Notice></div>}
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="Recipients" value={num(c.total_recipients)} />
        <Stat label="Sent" value={num(c.sent)} tone="text-green-700" />
        <Stat label="Failed" value={num(c.failed)} tone={c.failed ? 'text-red-600' : 'text-slate-900'} />
        <Stat label="Pending" value={num(c.pending)} />
        <Stat label="Delivered" value={num(c.delivered)} hint="Reported by Resend" />
        <Stat label="Bounced / blocked" value={num(c.bounced)} tone={c.bounced ? 'text-red-600' : 'text-slate-900'} />
      </div>
      {c.audience_stats && (
        <p className="mt-2 text-xs text-slate-500">When sending started: {num(c.audience_stats.duplicatesRemoved)} duplicate(s) removed, {num(c.audience_stats.excludedTotal)} unsubscribed, blocked or invalid address(es) left out.</p>
      )}

      <h2 className="mb-3 mt-8 text-lg font-semibold text-slate-900">Recipient results</h2>
      <div className="mb-3 flex flex-wrap gap-2">
        <input className="input max-w-xs" placeholder="Search email or name" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
        <select className="input max-w-[180px]" value={filter} onChange={(e) => { setFilter(e.target.value); setPage(1); }}>
          <option value="">All</option>{['sent', 'failed', 'pending', 'skipped'].map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      </div>
      {recipients.loading && !recipients.data ? <PageLoader /> : recipients.error ? <ErrorBox error={recipients.error} /> : (
        <>
          <div className="card overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500"><tr><th className="p-3">Recipient</th><th className="p-3">From</th><th className="p-3">Status</th><th className="p-3">Delivery</th><th className="p-3">Sent</th><th className="p-3">Details</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {recipients.data.items.map((r) => (
                  <tr key={r.id}>
                    <td className="p-3"><p className="font-medium text-slate-900">{r.full_name || '—'}</p><p className="text-xs text-slate-500">{r.email}</p></td>
                    <td className="p-3 text-xs text-slate-600">{r.source === 'external' ? 'External' : r.source === 'individual' ? 'Individual' : audienceLabel(r.source)}</td>
                    <td className="p-3"><StatusPill status={r.status} /></td>
                    <td className="p-3 text-xs capitalize text-slate-600">{(r.delivery_status || '—').replace('_', ' ')}</td>
                    <td className="p-3 text-xs text-slate-600">{r.sent_at ? formatDateTime(r.sent_at) : r.status === 'pending' && r.attempts ? `Retry ${formatDateTime(r.next_attempt_at)}` : '—'}</td>
                    <td className="max-w-xs p-3 text-xs text-slate-500"><span className="line-clamp-2 break-words">{r.error || (r.provider_message_id ? `ID ${r.provider_message_id}` : '')}</span></td>
                  </tr>
                ))}
                {!recipients.data.items.length && <tr><td colSpan={6} className="p-6 text-center text-slate-500">{c.started_at ? 'No recipients match.' : 'Recipients are listed once sending starts.'}</td></tr>}
              </tbody>
            </table>
          </div>
          <Pager page={page} total={recipients.data.total} limit={recipients.data.limit} onPage={setPage} />
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Audience management

export function CampaignAudience() {
  const aud = useApi(() => api('/admin/campaigns/audience'));
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const list = useApi(() => api(`/admin/campaigns/suppressions?page=${page}&limit=25&search=${encodeURIComponent(search)}`), [page, search]);
  const [email, setEmail] = useState('');
  const [note, setNote] = useState('');
  const toast = useToast();
  const LABELS = { unsubscribed: 'Unsubscribed', hard_bounce: 'Bounced', blocked: 'Blocked by provider', spam: 'Spam complaint', invalid: 'Invalid', manual: 'Blocked by admin' };

  const add = async (e) => {
    e.preventDefault();
    try {
      await api('/admin/campaigns/suppressions', { method: 'POST', body: { email, note } });
      toast('Address blocked from campaigns.');
      setEmail(''); setNote('');
      list.reload(); aud.reload();
    } catch (err) { toast(err.message, 'error'); }
  };
  const remove = async (s) => {
    const warn = s.reason === 'manual' ? 'Allow campaigns to this address again?'
      : `This address was added because: ${LABELS[s.reason] || s.reason}. Only remove it if the person asked to receive emails again. Continue?`;
    if (!window.confirm(warn)) return;
    try {
      await api('/admin/campaigns/suppressions/remove', { method: 'POST', body: { email: s.email } });
      toast('Removed.');
      list.reload(); aud.reload();
    } catch (err) { toast(err.message, 'error'); }
  };

  return (
    <div>
      <AdminTitle title="Audience management" subtitle="Who can receive campaigns, and the addresses that never will." />
      <Tabs />
      {aud.loading ? <PageLoader /> : aud.error ? <ErrorBox error={aud.error} /> : (
        <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-6">
          <Stat label="Registered users" value={num(aud.data.totalRegistered)} />
          <Stat label="Free" value={num(aud.data.free)} />
          <Stat label="VIP" value={num(aud.data.vip)} />
          <Stat label="VVIP" value={num(aud.data.vvip)} />
          <Stat label="Can receive email" value={num(aud.data.everyoneEligible)} tone="text-green-700" />
          <Stat label="Opted out in profile" value={num(aud.data.optedOut)} />
        </div>
      )}
      <p className="mt-2 text-xs text-slate-500">Members count only active memberships. A suspended membership counts as Free. VVIP counts only memberships you have activated.</p>

      <h2 className="mb-3 mt-8 flex items-center gap-2 text-lg font-semibold text-slate-900"><ShieldOff className="h-5 w-5" /> Do-not-email list</h2>
      <p className="mb-3 text-sm text-slate-600">Addresses here never receive campaigns. People are added automatically when they unsubscribe, or when Resend reports a hard bounce or spam complaint. Account emails (registration, payments) are not affected.</p>
      <form onSubmit={add} className="card mb-4 flex flex-wrap items-end gap-3 p-4">
        <Field label="Email address"><input type="email" required className="input" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field label="Note (optional)"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <button className="btn btn-outline"><Plus className="h-4 w-4" /> Block address</button>
      </form>
      <input className="input mb-3 max-w-xs" placeholder="Search" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
      {list.loading && !list.data ? <PageLoader /> : list.error ? <ErrorBox error={list.error} /> : (
        <>
          <div className="card overflow-x-auto">
            <table className="w-full min-w-[600px] text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500"><tr><th className="p-3">Email</th><th className="p-3">Reason</th><th className="p-3">Added</th><th className="p-3">Note</th><th className="p-3" /></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {list.data.items.map((s) => (
                  <tr key={s.email}>
                    <td className="p-3 font-medium text-slate-900">{s.email}</td>
                    <td className="p-3 text-slate-600">{LABELS[s.reason] || s.reason}</td>
                    <td className="p-3 text-xs text-slate-600">{formatDateTime(s.created_at)}</td>
                    <td className="p-3 text-xs text-slate-500">{s.note || ''}</td>
                    <td className="p-3 text-right"><button className="btn btn-ghost btn-sm" onClick={() => remove(s)}>Remove</button></td>
                  </tr>
                ))}
                {!list.data.items.length && <tr><td colSpan={5} className="p-6 text-center text-slate-500">No blocked addresses.</td></tr>}
              </tbody>
            </table>
          </div>
          <Pager page={page} total={list.data.total} limit={list.data.limit} onPage={setPage} />
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Delivery reports

export function CampaignReports() {
  const { data, loading, error, reload } = useApi(() => api('/admin/campaigns/reports'));
  if (loading) return <PageLoader />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const s = data.byStatus;
  const d = data.byDelivery;
  const sum = (...k) => k.reduce((a, x) => a + (d[x] || 0), 0);
  return (
    <div>
      <AdminTitle title="Email delivery reports" subtitle="Campaign emails from the last 90 days." />
      <Tabs />
      {!data.webhookConfigured && <div className="mb-4"><Notice tone="blue">Delivered, opened and bounced numbers need the Resend webhook. Add it in Resend → Webhooks and set RESEND_WEBHOOK_SECRET on the server (see Overview). Until then, "Sent" only means Resend accepted the email, not that it reached the inbox.</Notice></div>}
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="Accepted by Resend" value={num(s.sent)} tone="text-green-700" />
        <Stat label="Failed" value={num(s.failed)} tone={s.failed ? 'text-red-600' : 'text-slate-900'} />
        <Stat label="Skipped" value={num(s.skipped)} hint="Unsubscribed or cancelled" />
        <Stat label="Delivered" value={num(sum('delivered', 'opened', 'clicked'))} />
        <Stat label="Opened" value={num(sum('opened', 'clicked'))} />
        <Stat label="Bounced / blocked / spam" value={num(sum('hard_bounce', 'soft_bounce', 'blocked', 'spam', 'invalid', 'error'))} tone="text-red-600" />
      </div>

      <h2 className="mb-3 mt-8 text-lg font-semibold text-slate-900">By campaign</h2>
      {data.campaigns.length ? (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[700px] text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500"><tr><th className="p-3">Campaign</th><th className="p-3 text-right">Recipients</th><th className="p-3 text-right">Sent</th><th className="p-3 text-right">Delivered</th><th className="p-3 text-right">Opened</th><th className="p-3 text-right">Bounced</th><th className="p-3 text-right">Failed</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {data.campaigns.map((c) => (
                <tr key={c.id}>
                  <td className="p-3"><Link className="font-medium text-slate-900 hover:underline" to={`/admin/campaigns/${c.id}`}>{c.name}</Link><p className="text-xs text-slate-500">{formatDateTime(c.started_at)}</p></td>
                  <td className="p-3 text-right tabular-nums">{num(c.total_recipients)}</td>
                  <td className="p-3 text-right tabular-nums">{num(c.sent)}</td>
                  <td className="p-3 text-right tabular-nums">{num(c.delivered)}</td>
                  <td className="p-3 text-right tabular-nums">{num(c.opened)}</td>
                  <td className="p-3 text-right tabular-nums text-red-600">{num(c.bounced)}</td>
                  <td className="p-3 text-right tabular-nums text-red-600">{num(c.failed)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <div className="card p-8 text-center text-sm text-slate-500">No campaigns have been sent yet.</div>}

      <h2 className="mb-3 mt-8 text-lg font-semibold text-slate-900">Recent problems</h2>
      {data.problems.length ? (
        <div className="card divide-y divide-slate-100">
          {data.problems.map((p, i) => (
            <div key={i} className="flex flex-wrap items-start justify-between gap-2 p-3 text-sm">
              <div className="min-w-0">
                <p className="font-medium text-slate-900">{p.email}</p>
                <p className="text-xs text-slate-500"><Link className="underline" to={`/admin/campaigns/${p.campaign_id}`}>{p.campaign}</Link> · {p.error || p.delivery_status}</p>
              </div>
              <span className="text-xs capitalize text-red-600">{(p.delivery_status && p.delivery_status !== 'accepted' ? p.delivery_status : p.status).replace('_', ' ')}</span>
            </div>
          ))}
        </div>
      ) : <div className="card flex items-center gap-2 p-6 text-sm text-slate-600"><CheckCircle2 className="h-5 w-5 text-green-600" /> No delivery problems.</div>}
    </div>
  );
}
