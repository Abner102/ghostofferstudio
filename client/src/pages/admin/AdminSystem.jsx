import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BarChart3, BellRing, CheckCircle2, Copy, Mail, Play, Plus, RotateCcw, Search, Send, Trash2, XCircle } from 'lucide-react';
import PushSettings from '../../components/PushSettings';
import { api } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import {
  EmptyState, ErrorBox, Field, Modal, Notice, PageLoader, Spinner, StatusPill, Toggle, useApi, useToast,
} from '../../components/ui';
import { AdminTitle, FormField, MediaField } from './adminKit';

const PUSH_CATEGORY_FOR_TYPE = { announcement: 'announcements', program: 'offers', session: 'offers', recording: 'offers', reminder: 'offers' };
const PUSH_STATUS = {
  sent: ['bg-green-50 text-green-700', 'Push sent'],
  sending: ['bg-amber-50 text-amber-700', 'Push sending'],
  failed: ['bg-red-50 text-red-700', 'Push failed'],
  skipped: ['bg-slate-100 text-slate-600', 'Push not sent'],
};

/** OneSignal setup status, this admin's own device, and a test push. Never shows the REST API key. */
function PushStatus() {
  const { data, loading, error, reload } = useApi(() => api('/admin/push/status'));
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const test = async () => {
    setBusy(true);
    try {
      const r = await api('/admin/push/test', { method: 'POST' });
      toast(r.sent ? 'Test push sent. It should appear on your subscribed devices within seconds.' : 'OneSignal accepted the request, but none of your devices is subscribed yet. Enable notifications on this device first.', r.sent ? 'success' : 'error');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
      reload();
    }
  };
  if (loading) return null;
  if (error) return <ErrorBox error={error} />;
  return (
    <section className="grid gap-4 lg:grid-cols-2">
      <div className="card p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 font-semibold text-slate-900"><BellRing className="h-5 w-5 text-gold-500" /> Push notifications (OneSignal)</h2>
            <p className="mt-1 text-sm text-slate-600">{data.configured ? 'Connected. Pushes are sent from the server; the REST API key never reaches the browser.' : 'Not connected yet. Notifications still go to the dashboard and by email.'}</p>
          </div>
          <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${data.configured ? 'bg-green-50 text-green-700' : 'bg-amber-50 text-amber-700'}`}>{data.configured ? 'Ready' : 'Off'}</span>
        </div>
        {!data.configured && <div className="mt-3"><Notice tone="gold">Missing on the server: <strong>{data.missing.join(', ')}</strong>. Add them in Render → Environment, together with <strong>VITE_ONESIGNAL_APP_ID</strong> (same value as ONESIGNAL_APP_ID), then redeploy.</Notice></div>}
        <p className="mt-3 text-xs text-slate-500">Last 30 days: {data.last30.total} push notification(s), {data.last30.sent} sent, {data.last30.failed} failed.</p>
        <button className="btn btn-outline btn-sm mt-3" onClick={test} disabled={busy || !data.configured}>{busy ? <Spinner className="h-4 w-4" /> : <Send className="h-4 w-4" />} Send a test push to my devices</button>
      </div>
      <PushSettings showCategories={false} />
    </section>
  );
}

const newNotification = (to) => ({
  title: '', body: '', audience: AUDIENCES.some(([k]) => k === to) ? to : 'all', category: 'announcement', send_email: false, scheduled_for: null,
  link_url: '/dashboard', program_id: '', send_push: true, push_category: '', image_url: '', push_include_visitors: false,
});
const AUDIENCES = [['all', 'All members'], ['free', 'Free members'], ['vip', 'VIP members only'], ['vip_and_above', 'VIP and VVIP'], ['vvip', 'VVIP only']];

// ---------------------------------------------------------------- Notifications

export function Notifications() {
  const list = useApi(() => api('/admin/notifications'));
  const rules = useApi(() => api('/admin/notification-rules'));
  const programs = useApi(() => api('/admin/programs'));
  const [form, setForm] = useState(null);
  const [rule, setRule] = useState(null);
  const [busy, setBusy] = useState(null);
  const toast = useToast();

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get('new') !== '1') return;
    setForm(newNotification(q.get('to')));
    window.history.replaceState(null, '', window.location.pathname);
  }, []);

  const [stats, setStats] = useState({});
  const send = async (e) => {
    e.preventDefault();
    setBusy('send');
    try {
      const body = {
        ...form, link_url: form.link_url || null, program_id: form.program_id || null,
        image_url: form.send_push ? form.image_url || null : null,
        push_category: form.send_push ? form.push_category || PUSH_CATEGORY_FOR_TYPE[form.category] : null,
        push_include_visitors: form.send_push && form.audience === 'all' && !form.program_id && form.push_include_visitors,
      };
      const r = await api('/admin/notifications', { method: 'POST', body });
      const pushNote = r.item.push_status === 'failed' ? ' The push failed: see History.' : r.item.push_status === 'skipped' ? ` Push not sent: ${r.item.push_error}` : '';
      toast((r.item.status === 'sent' ? `Sent to ${r.item.recipients} member(s).` : 'Notification scheduled.') + pushNote, r.item.push_status === 'failed' ? 'error' : 'success');
      setForm(null);
      list.reload();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(null);
    }
  };
  const act = async (n, action) => {
    setBusy(n.id);
    try {
      await api(`/admin/notifications/${n.id}/${action}`, { method: 'POST' });
      toast(action === 'cancel' ? 'Cancelled.' : 'Sent.');
      list.reload();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(null);
    }
  };
  const retryPush = async (n) => {
    setBusy(n.id);
    try {
      const r = await api(`/admin/notifications/${n.id}/retry-push`, { method: 'POST' });
      toast(r.item.push_status === 'sent' ? 'Push sent.' : `Push not sent: ${r.item.push_error || r.item.push_status}`, r.item.push_status === 'sent' ? 'success' : 'error');
      list.reload();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(null);
    }
  };
  const loadStats = async (n) => {
    setStats((s) => ({ ...s, [n.id]: 'loading' }));
    try {
      const r = await api(`/admin/notifications/${n.id}/push-stats`);
      setStats((s) => ({ ...s, [n.id]: r.stats || 'none' }));
    } catch (err) {
      setStats((s) => ({ ...s, [n.id]: undefined }));
      toast(err.message, 'error');
    }
  };
  const saveRule = async (patch, r = rule) => {
    try {
      await api(`/admin/notification-rules/${r.rule_key}`, { method: 'PATCH', body: patch });
      toast('Rule saved.');
      setRule(null);
      rules.reload();
    } catch (err) {
      toast(err.message, 'error');
    }
  };
  const runNow = async () => {
    setBusy('run');
    try {
      const r = await api('/admin/scheduler/run', { method: 'POST' });
      toast(`Checked reminders: ${r.reminders} created, ${r.processed} delivered.`);
      list.reload();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-10">
      <AdminTitle title="Push notifications" subtitle="Short messages that pop up on members' phones and computers, and in their dashboard bell. Send now or schedule."
        actions={<>
          <button className="btn btn-outline" disabled={busy === 'run'} onClick={runNow}>{busy === 'run' ? <Spinner className="h-4 w-4" /> : <Play className="h-4 w-4" />} Run reminders now</button>
          <button className="btn btn-green" onClick={() => setForm(newNotification())}><Plus className="h-4 w-4" /> New notification</button>
        </>} />

      <PushStatus />

      <section>
        <h2 className="mb-1 text-lg font-semibold text-slate-900">Automatic notifications</h2>
        <p className="mb-3 text-sm text-slate-600">Sent automatically from the program and session dates. Each reminder is sent once per date. Placeholders: {'{{name}} {{program}} {{session}} {{start}} {{title}}'}</p>
        {rules.loading ? <PageLoader /> : rules.error ? <ErrorBox error={rules.error} /> : (
          <div className="card divide-y divide-slate-100">
            {rules.data.items.map((r) => (
              <div key={r.rule_key} className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-slate-900">{r.label}</p>
                  <p className="truncate text-sm text-slate-500">{r.title_template}</p>
                </div>
                <div className="flex flex-wrap items-center gap-4">
                  <Toggle checked={r.send_email} onChange={(v) => saveRule({ send_email: v }, r)} label="Email" />
                  <Toggle checked={r.send_push} onChange={(v) => saveRule({ send_push: v }, r)} label="Push" />
                  <Toggle checked={r.enabled} onChange={(v) => saveRule({ enabled: v }, r)} label={r.enabled ? 'On' : 'Off'} />
                  <button className="btn btn-outline btn-sm" onClick={() => setRule({ ...r })}>Edit text</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section>
        <h2 className="mb-3 text-lg font-semibold text-slate-900">History</h2>
        {list.loading ? <PageLoader /> : list.error ? <ErrorBox error={list.error} /> : list.data.items.length === 0 ? <EmptyState title="No notifications yet" /> : (
          <div className="card overflow-x-auto">
            <table className="w-full min-w-[820px] text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500"><tr><th className="p-3">Notification</th><th className="p-3">Audience</th><th className="p-3">When</th><th className="p-3">Status</th><th className="p-3">Delivery</th><th className="p-3" /></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {list.data.items.map((n) => (
                  <tr key={n.id} className="align-top">
                    <td className="max-w-sm p-3"><p className="font-medium text-slate-900">{n.title}</p><p className="line-clamp-2 text-xs text-slate-500">{n.body}</p><p className="text-[11px] capitalize text-slate-400">{n.category.replace(/_/g, ' ')}</p></td>
                    <td className="p-3 text-xs">{AUDIENCES.find(([v]) => v === n.audience)?.[1] || (n.audience === 'user' ? 'One member' : n.audience)}</td>
                    <td className="p-3 text-xs text-slate-500">{formatDateTime(n.sent_at || n.scheduled_for)}</td>
                    <td className="p-3"><StatusPill status={n.status} /></td>
                    <td className="p-3 text-xs text-slate-600">
                      {n.recipients} recipient(s){n.inbox !== false && <> · {n.read_count} read</>}
                      {n.send_email && <><br />{n.emails_sent} emailed{n.emails_failed > 0 && <span className="text-red-600"> · {n.emails_failed} failed</span>}</>}
                      {n.send_push && n.push_status && (
                        <span className="mt-1 block">
                          <span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${PUSH_STATUS[n.push_status]?.[0] || ''}`} title={n.push_error || ''}>{PUSH_STATUS[n.push_status]?.[1] || n.push_status}</span>
                          {n.push_include_visitors && <span className="ml-1 text-[11px] text-slate-500">incl. visitors</span>}
                          {n.push_error && <span className="mt-0.5 block text-[11px] text-slate-500">{n.push_error}</span>}
                          {stats[n.id] && stats[n.id] !== 'loading' && stats[n.id] !== 'none' && (
                            <span className="mt-0.5 block text-[11px] text-slate-600">{stats[n.id].successful} delivered · {stats[n.id].converted} clicked{stats[n.id].failed + stats[n.id].errored > 0 && <> · {stats[n.id].failed + stats[n.id].errored} failed</>}</span>
                          )}
                          {stats[n.id] === 'none' && <span className="mt-0.5 block text-[11px] text-slate-500">No figures yet.</span>}
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap p-3 text-right">
                      {n.push_status === 'sent' && <button className="btn btn-ghost btn-sm" disabled={stats[n.id] === 'loading'} onClick={() => loadStats(n)}><BarChart3 className="h-4 w-4" /> {stats[n.id] === 'loading' ? 'Loading…' : 'Push stats'}</button>}
                      {n.push_status === 'failed' && n.status === 'sent' && n.audience !== 'custom' && <button className="btn btn-ghost btn-sm" disabled={busy === n.id} onClick={() => retryPush(n)}><RotateCcw className="h-4 w-4" /> Retry push</button>}
                      {n.status === 'scheduled' && <>
                        <button className="btn btn-ghost btn-sm" disabled={busy === n.id} onClick={() => act(n, 'send-now')}>Send now</button>
                        <button className="btn btn-ghost btn-sm text-red-600" disabled={busy === n.id} onClick={() => act(n, 'cancel')}>Cancel</button>
                      </>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Modal open={Boolean(form)} onClose={() => setForm(null)} title="New announcement" wide
        footer={<><button className="btn btn-outline" onClick={() => setForm(null)}>Cancel</button><button form="notif" className="btn btn-green" disabled={busy === 'send'}>{busy === 'send' ? <Spinner className="h-4 w-4" /> : <><Send className="h-4 w-4" /> {form?.scheduled_for ? 'Schedule' : 'Send now'}</>}</button></>}>
        {form && (
          <form id="notif" onSubmit={send} className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2"><Field label="Title"><input className="input" required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field></div>
            <div className="sm:col-span-2"><Field label="Message" hint="Use {{name}} to greet each member by first name."><textarea className="input" rows={5} required value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} /></Field></div>
            <Field label="Send to"><select className="input" value={form.audience} onChange={(e) => setForm({ ...form, audience: e.target.value })}>{AUDIENCES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
            <Field label="Type"><select className="input" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{[['announcement', 'Announcement'], ['program', 'Program update'], ['session', 'Session update'], ['recording', 'New recording'], ['reminder', 'Reminder']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
            <Field label="Only members enrolled in" hint="Optional"><select className="input" value={form.program_id} onChange={(e) => setForm({ ...form, program_id: e.target.value })}><option value="">Any program</option>{programs.data?.items.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}</select></Field>
            <Field label="Link" hint="A dashboard page such as /dashboard/program, or a full https:// link"><input className="input" value={form.link_url || ''} onChange={(e) => setForm({ ...form, link_url: e.target.value })} /></Field>
            <FormField f={{ name: 'scheduled_for', label: 'Schedule for (leave empty to send now)', type: 'datetime' }} value={form.scheduled_for} onChange={(k, v) => setForm({ ...form, [k]: v })} />
            <div className="flex items-end pb-2"><Toggle checked={form.send_email} onChange={(v) => setForm({ ...form, send_email: v })} label="Also send by email" /></div>
            <div className="rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-200 sm:col-span-2">
              <Toggle checked={form.send_push} onChange={(v) => setForm({ ...form, send_push: v })} label="Also send as a push notification" />
              {form.send_push && (
                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  <Field label="Push category" hint="Members only get the categories they chose.">
                    <select className="input" value={form.push_category || PUSH_CATEGORY_FOR_TYPE[form.category]} onChange={(e) => setForm({ ...form, push_category: e.target.value })}>
                      {[['offers', 'New offers'], ['payments', 'Payment updates'], ['account', 'Account security'], ['rewards', 'Rewards and bonuses'], ['announcements', 'Important announcements'], ['promotional', 'Promotional']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  </Field>
                  <MediaField label="Image (optional)" hint="Shown large in Chrome and Edge on Android and Windows." value={form.image_url} onChange={(v) => setForm({ ...form, image_url: v })} />
                  {form.audience === 'all' && !form.program_id && (
                    <div className="sm:col-span-2"><Toggle checked={form.push_include_visitors} onChange={(v) => setForm({ ...form, push_include_visitors: v })} label="Also send to visitors who subscribed without an account" /></div>
                  )}
                  <p className="text-xs text-slate-500 sm:col-span-2">A click opens the Link above. The title is cut to 100 characters and the message to 300 on the device; {'{{name}}'} becomes the first name for one person and "there" for groups.</p>
                </div>
              )}
            </div>
          </form>
        )}
      </Modal>

      <Modal open={Boolean(rule)} onClose={() => setRule(null)} title={rule?.label}
        footer={<><button className="btn btn-outline" onClick={() => setRule(null)}>Cancel</button><button className="btn btn-green" onClick={() => saveRule({ title_template: rule.title_template, body_template: rule.body_template })}>Save</button></>}>
        {rule && (
          <div className="space-y-4">
            <Field label="Title"><input className="input" value={rule.title_template} onChange={(e) => setRule({ ...rule, title_template: e.target.value })} /></Field>
            <Field label="Message"><textarea className="input" rows={5} value={rule.body_template} onChange={(e) => setRule({ ...rule, body_template: e.target.value })} /></Field>
          </div>
        )}
      </Modal>
    </div>
  );
}

// ---------------------------------------------------------------- Email log

const LOG_FILTERS = [['', 'All'], ['sent', 'Sent'], ['delivered', 'Delivered'], ['failed', 'Failed'], ['bounced', 'Bounced'], ['pending', 'Pending'], ['scheduled', 'Scheduled'], ['skipped', 'Skipped']];
const LOG_TONES = {
  sent: 'bg-blue-50 text-blue-700', delivered: 'bg-green-50 text-green-700', failed: 'bg-red-50 text-red-700', bounced: 'bg-red-50 text-red-700',
  pending: 'bg-amber-50 text-amber-700', scheduled: 'bg-purple-50 text-purple-700', skipped: 'bg-slate-100 text-slate-600',
};
const SOURCE_LABELS = { log: 'Account / system', campaign: 'Campaign', announcement: 'Announcement', scheduled: 'Scheduled campaign' };

/** Email setup: Resend connection status, a connection check and a test email. Folded away once everything works. */
function ResendStatus({ onSent }) {
  const { data, loading, error, reload } = useApi(() => api('/admin/email/status'));
  const [busy, setBusy] = useState(null);
  const [to, setTo] = useState('');
  const [open, setOpen] = useState(null);
  const toast = useToast();
  const check = async () => {
    setBusy('check');
    try {
      const r = await api('/admin/email/verify', { method: 'POST' });
      toast(r.ok ? r.message : `Check failed: ${r.message}`, r.ok ? 'success' : 'error');
    } catch (err) { toast(err.message, 'error'); } finally { setBusy(null); }
  };
  const test = async () => {
    setBusy('test');
    try {
      const r = await api('/admin/email/test', { method: 'POST', body: to.trim() ? { to: to.trim() } : {} });
      toast(r.status === 'sent' ? 'Test email sent. Check the inbox (and the spam folder).' : (r.log?.error || `Test email ${r.status}.`), r.status === 'sent' ? 'success' : 'error');
      reload();
      onSent?.();
    } catch (err) { toast(err.message, 'error'); } finally { setBusy(null); }
  };
  if (loading) return <div className="card mb-6 p-4"><Spinner /></div>;
  if (error) return <div className="mb-6"><ErrorBox error={error} onRetry={reload} /></div>;
  const q = data.quota || {};
  const healthy = data.configured && data.lastEmail?.status !== 'failed';
  const expanded = open ?? !healthy;
  return (
    <section className="card mb-6 overflow-hidden">
      <button type="button" className="flex w-full items-center justify-between gap-3 p-4 text-left" onClick={() => setOpen(!expanded)} aria-expanded={expanded}>
        <span className="flex items-center gap-3">
          <span className={`inline-flex h-9 w-9 items-center justify-center rounded-full ${healthy ? 'bg-green-50 text-green-600' : 'bg-red-50 text-red-600'}`}>
            {healthy ? <CheckCircle2 className="h-5 w-5" /> : <XCircle className="h-5 w-5" />}
          </span>
          <span>
            <span className="block font-semibold text-slate-900">{healthy ? 'Email is working' : data.configured ? 'The last email failed' : 'Email is not set up'}</span>
            <span className="block text-xs text-slate-500">
              {data.from ? `Sending as ${data.from}` : 'No sender address set'}{q.dailyLimit ? ` · ${q.usedToday} of ${q.dailyLimit} used today` : ''}
            </span>
          </span>
        </span>
        <span className="text-xs font-medium text-slate-500">{expanded ? 'Hide' : 'Settings & test'}</span>
      </button>
      {expanded && (
        <div className="space-y-3 border-t border-slate-100 p-4">
          {data.testMode && <Notice tone="gold">Test mode (EMAIL_TRANSPORT=json): emails are recorded, not sent.</Notice>}
          {data.lastEmail?.status === 'failed' && <Notice tone="gold">{data.lastEmail.error}</Notice>}
          <div className="grid gap-2 text-sm sm:grid-cols-2">
            <StatusLine ok={data.apiKeySet} label={data.apiKeySet ? 'API key is set' : 'RESEND_API_KEY is missing in Render'} />
            <StatusLine ok={Boolean(data.from)} label={data.from ? `Sender: ${data.from}` : 'EMAIL_FROM is missing in Render'} />
            <StatusLine ok={data.webhookConfigured} label={data.webhookConfigured ? 'Delivery tracking is on' : 'Delivery tracking is off (optional)'} />
            <p className="text-sm text-slate-600">Last 24 h: {data.last24h?.sent ?? 0} sent, {data.last24h?.failed ?? 0} failed.</p>
          </div>
          {!data.webhookConfigured && <CopyRow label="To track delivery: Resend → Webhooks → Add endpoint, then set RESEND_WEBHOOK_SECRET" value={data.webhookUrl} />}
          <div className="flex flex-wrap items-end gap-2 border-t border-slate-100 pt-3">
            <button className="btn btn-outline btn-sm" disabled={!!busy} onClick={check}>{busy === 'check' ? <Spinner className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />} Check connection</button>
            <input type="email" className="input w-64" value={to} onChange={(e) => setTo(e.target.value)} placeholder="Test address (empty = me)" aria-label="Test address" />
            <button className="btn btn-outline btn-sm" disabled={!!busy} onClick={test}>{busy === 'test' ? <Spinner className="h-4 w-4" /> : <Mail className="h-4 w-4" />} Send test email</button>
          </div>
        </div>
      )}
    </section>
  );
}

const STATUS_TEXT = {
  sent: 'Sent', delivered: 'Delivered', failed: 'Failed', bounced: 'Bounced', pending: 'Sending', scheduled: 'Scheduled', skipped: 'Not sent',
};
const CLEAR_OPTIONS = [['failed', 'Clear failed'], ['skipped', 'Clear not sent'], ['bounced', 'Clear bounced'], ['all', 'Clear entire log']];
const deletable = (e) => e.source !== 'scheduled' && e.status !== 'pending';
const keyOf = (e) => `${e.source}:${e.id}`;

export function EmailLogs() {
  const [filters, setFilters] = useState({ status: '', source: '', search: '', page: 1 });
  const [search, setSearch] = useState('');
  const { data, loading, error, reload } = useApi(
    () => api(`/admin/email-logs?status=${filters.status}&source=${filters.source}&search=${encodeURIComponent(filters.search)}&page=${filters.page}&limit=50`),
    [filters],
  );
  const [busy, setBusy] = useState(null);
  const [selected, setSelected] = useState(() => new Set());
  const [details, setDetails] = useState(null);
  const toast = useToast();
  useEffect(() => {
    const t = setTimeout(() => setFilters((f) => (f.search === search ? f : { ...f, search, page: 1 })), 350);
    return () => clearTimeout(t);
  }, [search]);
  useEffect(() => setSelected(new Set()), [data]);

  const retry = async (e) => {
    setBusy(keyOf(e));
    try {
      const r = await api(`/admin/email-logs/${e.source}/${e.id}/retry`, { method: 'POST' });
      toast(r.message);
      reload();
    } catch (err) { toast(err.message, 'error'); } finally { setBusy(null); }
  };
  const retryAll = async () => {
    if (!window.confirm('Send every failed email again? Emails that already went out are never sent twice.')) return;
    setBusy('all');
    try {
      const r = await api('/admin/email-logs/retry-failed', { method: 'POST' });
      toast(`${r.systemResent} of ${r.systemTried} account email(s) sent again, ${r.campaignQueued} campaign email(s) queued.`);
      reload();
    } catch (err) { toast(err.message, 'error'); } finally { setBusy(null); }
  };
  const remove = async (items) => {
    if (!items.length) return;
    if (!window.confirm(items.length === 1 ? 'Delete this entry from the log?' : `Delete ${items.length} entries from the log?`)) return;
    setBusy('delete');
    try {
      const r = await api('/admin/email-logs/delete', { method: 'POST', body: { items: items.map(({ source, id }) => ({ source, id })) } });
      toast(`${r.deleted} entr${r.deleted === 1 ? 'y' : 'ies'} deleted.${r.skipped ? ` ${r.skipped} still sending, kept.` : ''}`);
      reload();
    } catch (err) { toast(err.message, 'error'); } finally { setBusy(null); }
  };
  const clear = async (status) => {
    if (!status) return;
    const label = status === 'all' ? 'EVERY entry in the email log' : `every "${STATUS_TEXT[status]}" entry`;
    if (!window.confirm(`Delete ${label}? This cannot be undone. Scheduled emails and emails still sending are kept.`)) return;
    setBusy('clear');
    try {
      const r = await api('/admin/email-logs/clear', { method: 'POST', body: { status } });
      toast(`${r.deleted} entr${r.deleted === 1 ? 'y' : 'ies'} deleted.`);
      reload();
    } catch (err) { toast(err.message, 'error'); } finally { setBusy(null); }
  };

  const items = data?.items || [];
  const selectable = items.filter(deletable);
  const allChosen = selectable.length > 0 && selectable.every((e) => selected.has(keyOf(e)));
  const toggle = (e) => setSelected((s) => { const n = new Set(s); n.has(keyOf(e)) ? n.delete(keyOf(e)) : n.add(keyOf(e)); return n; });
  const toggleAll = () => setSelected(allChosen ? new Set() : new Set(selectable.map(keyOf)));
  const chosen = items.filter((e) => selected.has(keyOf(e)));

  return (
    <div>
      <AdminTitle title="Email log" subtitle="Every email the platform has sent and what happened to it."
        actions={<>
          <Link to="/admin/messages" className="btn btn-green"><Send className="h-4 w-4" /> Send a message</Link>
          <button className="btn btn-outline" disabled={!!busy || !data?.counts?.failed} onClick={retryAll}>{busy === 'all' ? <Spinner className="h-4 w-4" /> : <RotateCcw className="h-4 w-4" />} Retry failed</button>
          <select className="input w-auto" value="" disabled={!!busy} onChange={(e) => clear(e.target.value)} aria-label="Clear log">
            <option value="">Clear log…</option>
            {CLEAR_OPTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </>} />
      <ResendStatus onSent={reload} />
      <div className="mb-3 flex flex-wrap gap-2">
        {LOG_FILTERS.map(([k, l]) => (
          <button key={k} className={`btn btn-sm rounded-full ${filters.status === k ? 'btn-blue' : 'btn-outline'}`} onClick={() => setFilters({ ...filters, status: k, page: 1 })}>
            {k ? STATUS_TEXT[k] : l}{data?.counts && k && data.counts[k] ? <span className="ml-1 tabular-nums opacity-70">{data.counts[k]}</span> : null}
          </button>
        ))}
      </div>
      <div className="mb-4 flex flex-wrap gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
          <input className="input pl-9" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search email, name or subject" />
        </div>
        <select className="input w-auto" value={filters.source} onChange={(e) => setFilters({ ...filters, source: e.target.value, page: 1 })} aria-label="Type">
          <option value="">All types</option><option value="log">Account emails</option><option value="campaign">Campaigns</option><option value="announcement">Announcements</option>
        </select>
      </div>

      {chosen.length > 0 && (
        <div className="sticky top-2 z-10 mb-3 flex items-center justify-between gap-3 rounded-xl bg-slate-900 px-4 py-2.5 text-sm text-white shadow-lg">
          <span>{chosen.length} selected</span>
          <div className="flex gap-2">
            <button className="rounded-lg px-3 py-1.5 text-slate-300 hover:bg-white/10" onClick={() => setSelected(new Set())}>Cancel</button>
            <button className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 font-medium hover:bg-red-500" disabled={busy === 'delete'} onClick={() => remove(chosen)}>
              {busy === 'delete' ? <Spinner className="h-4 w-4" /> : <Trash2 className="h-4 w-4" />} Delete
            </button>
          </div>
        </div>
      )}

      {loading ? <PageLoader /> : error ? <ErrorBox error={error} onRetry={reload} /> : items.length === 0 ? (
        <EmptyState icon={Mail} title="No emails here" text={filters.status || filters.search ? 'Nothing matches these filters.' : 'Emails you send will appear here.'} />
      ) : (
        <>
          <div className="card overflow-x-auto">
            <table className="w-full min-w-[900px] text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500"><tr>
                <th className="w-10 p-3"><input type="checkbox" checked={allChosen} onChange={toggleAll} disabled={!selectable.length} aria-label="Select all" /></th>
                <th className="p-3">Recipient</th><th className="p-3">Email</th><th className="p-3">Status</th><th className="p-3">Date</th><th className="p-3" />
              </tr></thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((e) => (
                  <tr key={keyOf(e)} className={`align-top transition ${selected.has(keyOf(e)) ? 'bg-blue-50/60' : 'hover:bg-slate-50/70'}`}>
                    <td className="p-3">{deletable(e) && <input type="checkbox" checked={selected.has(keyOf(e))} onChange={() => toggle(e)} aria-label="Select" />}</td>
                    <td className="p-3">
                      <p className="font-medium text-slate-900">{e.name || e.email}</p>
                      {e.name && <p className="text-xs text-slate-500">{e.email}</p>}
                      {e.membership && <p className="mt-0.5 text-[11px] font-medium uppercase tracking-wide text-slate-400">{e.membership.replace(/_/g, ' ')}</p>}
                    </td>
                    <td className="p-3">
                      <p className="text-slate-800">{e.subject}</p>
                      <p className="text-[11px] text-slate-400">{SOURCE_LABELS[e.source]}{e.campaign ? ` · ${e.campaign}` : ''}{e.sent_by ? ` · by ${e.sent_by}` : ''}</p>
                    </td>
                    <td className="max-w-xs p-3">
                      <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${LOG_TONES[e.status] || 'bg-slate-100 text-slate-600'}`}>{STATUS_TEXT[e.status] || e.status}</span>
                      {e.status === 'sent' && <p className="mt-1 text-[11px] text-slate-500">Accepted by Resend{e.delivery_status && e.delivery_status !== 'accepted' ? ` · ${e.delivery_status.replace(/_/g, ' ')}` : ''}</p>}
                      {e.error && (
                        <p className="mt-1.5 text-xs leading-snug text-red-600">
                          {e.error}
                          {e.error_detail && e.error_detail !== e.error && (
                            <button className="ml-1 text-slate-400 underline hover:text-slate-600" onClick={() => setDetails(e)}>details</button>
                          )}
                        </p>
                      )}
                    </td>
                    <td className="whitespace-nowrap p-3 text-xs text-slate-500">{e.date ? formatDateTime(e.date) : '—'}</td>
                    <td className="whitespace-nowrap p-3 text-right">
                      <div className="inline-flex gap-1">
                        {e.retryable && <button className="btn btn-outline btn-sm" disabled={!!busy} onClick={() => retry(e)}>{busy === keyOf(e) ? <Spinner className="h-4 w-4" /> : <RotateCcw className="h-4 w-4" />} Retry</button>}
                        {deletable(e) && <button className="rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600" disabled={!!busy} onClick={() => remove([e])} aria-label="Delete" title="Delete"><Trash2 className="h-4 w-4" /></button>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-4 flex items-center justify-between text-sm text-slate-600">
            <span>{data.total} email(s)</span>
            <div className="flex gap-2">
              <button className="btn btn-outline btn-sm" disabled={filters.page <= 1} onClick={() => setFilters({ ...filters, page: filters.page - 1 })}>Previous</button>
              <button className="btn btn-outline btn-sm" disabled={filters.page * data.limit >= data.total} onClick={() => setFilters({ ...filters, page: filters.page + 1 })}>Next</button>
            </div>
          </div>
        </>
      )}
      <Modal open={!!details} onClose={() => setDetails(null)} title="Technical details">
        {details && <>
          <p className="text-sm text-slate-700">{details.error}</p>
          <pre className="mt-3 whitespace-pre-wrap break-words rounded-lg bg-slate-50 p-3 text-xs text-slate-600">{details.error_detail}</pre>
        </>}
      </Modal>
    </div>
  );
}

// ---------------------------------------------------------------- Features

export function Features() {
  const { data, loading, error, reload, setData } = useApi(() => api('/admin/features'));
  const toast = useToast();
  const set = async (f, enabled) => {
    if (f.feature_key === 'vvip_purchase' && !window.confirm(enabled ? 'Activate VVIP sales (₦325,000)?' : 'Stop VVIP sales? Existing VVIP members keep access.')) return;
    try {
      if (f.feature_key === 'vvip_purchase') await api(`/admin/vvip/${enabled ? 'activate' : 'deactivate'}`, { method: 'POST' });
      else await api(`/admin/features/${f.feature_key}`, { method: 'PATCH', body: { enabled } });
      setData((d) => ({ items: d.items.map((x) => (x.feature_key === f.feature_key ? { ...x, enabled } : x)) }));
      toast(`${f.label} ${enabled ? 'enabled' : 'disabled'}.`);
    } catch (err) {
      toast(err.message, 'error');
    }
  };
  if (loading) return <PageLoader />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  return (
    <div>
      <AdminTitle title="Feature controls" subtitle="Switch platform features on or off. Changes apply across the website immediately." />
      <div className="card divide-y divide-slate-100">
        {data.items.map((f) => (
          <div key={f.feature_key} className="flex flex-wrap items-center justify-between gap-4 p-5">
            <div className="max-w-2xl"><p className="font-semibold text-slate-900">{f.label}</p><p className="text-sm text-slate-600">{f.description}</p><p className="mt-1 text-xs text-slate-400">Updated {formatDateTime(f.updated_at)}</p></div>
            <Toggle checked={f.enabled} onChange={(v) => set(f, v)} label={f.enabled ? 'On' : 'Off'} />
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Integrations

function StatusLine({ ok, label }) {
  return <p className="flex items-center gap-2 text-sm">{ok ? <CheckCircle2 className="h-4 w-4 text-brand-green" /> : <XCircle className="h-4 w-4 text-red-500" />}{label}</p>;
}

function CopyRow({ label, value }) {
  const toast = useToast();
  return (
    <Field label={label}>
      <div className="flex gap-2"><input className="input font-mono text-xs" readOnly value={value} /><button type="button" className="btn btn-outline btn-sm" onClick={() => { navigator.clipboard.writeText(value); toast('Copied.'); }}><Copy className="h-4 w-4" /></button></div>
    </Field>
  );
}

export function Integrations() {
  const { data, loading, error, reload } = useApi(() => api('/admin/integrations'));
  if (loading) return <PageLoader />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const { paystack, email, cloudinary, scheduler } = data;
  return (
    <div className="space-y-6">
      <AdminTitle title="Paystack & integrations" subtitle="Secret keys are kept in the server's environment settings on Render and are never shown here." />
      <section className="card space-y-4 p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-slate-900">Paystack</h2>
          <StatusPill status={paystack.configured ? (paystack.mode === 'live' ? 'active' : 'pending') : 'failed'} />
        </div>
        <StatusLine ok={paystack.configured} label={paystack.configured ? `Connected in ${paystack.mode.toUpperCase()} mode` : 'Not configured: add PAYSTACK_SECRET_KEY on the server'} />
        {paystack.mode === 'test' && <Notice tone="gold">Test mode: no real money is charged. Switch to your live secret key on Render before launch.</Notice>}
        {paystack.publicKey && <p className="text-sm text-slate-600">Public key: <code>{paystack.publicKey}</code></p>}
        <CopyRow label="Webhook URL (paste into Paystack → Settings → API Keys & Webhooks)" value={paystack.webhookUrl} />
        <CopyRow label="Callback URL" value={paystack.callbackUrl} />
        <p className="text-sm text-slate-600">Prices charged: {paystack.plans.map((p) => `${p.tier.toUpperCase()} ₦${p.price_naira.toLocaleString()}`).join(' · ')}. Edit them in Memberships.</p>
      </section>
      <div className="grid gap-6 md:grid-cols-3">
        <section className="card space-y-2 p-6"><h2 className="font-semibold text-slate-900">Email (Resend)</h2><StatusLine ok={email.configured} label={email.configured ? `Sending from ${email.from}` : `Not configured. Missing: ${email.missing.join(', ')}`} /><StatusLine ok={email.webhookConfigured} label={email.webhookConfigured ? 'Delivery tracking on' : 'Delivery tracking off (RESEND_WEBHOOK_SECRET)'} /><p className="text-xs text-slate-500">Check the connection and send a test on the Email delivery log page.</p></section>
        <section className="card space-y-2 p-6"><h2 className="font-semibold text-slate-900">Cloudinary media</h2><StatusLine ok={cloudinary.configured} label={cloudinary.configured ? `Cloud: ${cloudinary.cloudName}` : 'Not configured: uploads are disabled'} /></section>
        <section className="card space-y-2 p-6"><h2 className="font-semibold text-slate-900">Reminder scheduler</h2><StatusLine ok={scheduler.enabled} label={scheduler.enabled ? `Runs every ${scheduler.intervalSeconds} seconds` : 'Disabled'} /></section>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Audit logs

export function AuditLogs() {
  const [filters, setFilters] = useState({ search: '', page: 1 });
  const { data, loading, error, reload } = useApi(() => api(`/admin/audit-logs?search=${encodeURIComponent(filters.search)}&page=${filters.page}`), [filters]);
  return (
    <div>
      <AdminTitle title="Audit logs" subtitle="A permanent record of important actions on the platform." />
      <input className="input mb-4 max-w-sm" placeholder="Search action, person or item (press Enter)" onKeyDown={(e) => e.key === 'Enter' && setFilters({ search: e.target.value, page: 1 })} />
      {loading ? <PageLoader /> : error ? <ErrorBox error={error} onRetry={reload} /> : (
        <>
          <div className="card overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500"><tr><th className="p-3">When</th><th className="p-3">Who</th><th className="p-3">Action</th><th className="p-3">Item</th><th className="p-3">Details</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {data.items.map((l) => (
                  <tr key={l.id} className="align-top">
                    <td className="whitespace-nowrap p-3 text-xs text-slate-500">{formatDateTime(l.created_at)}</td>
                    <td className="p-3 text-xs">{l.actor_email || 'member / system'}<p className="text-slate-400">{l.ip_address}</p></td>
                    <td className="p-3 font-mono text-xs">{l.action}</td>
                    <td className="p-3 text-xs">{l.entity_type}<p className="max-w-40 truncate text-slate-400">{l.entity_id}</p></td>
                    <td className="max-w-xs p-3"><code className="block truncate text-[11px] text-slate-500" title={JSON.stringify(l.details)}>{l.details ? JSON.stringify(l.details) : ''}</code></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-4 flex items-center justify-between text-sm text-slate-600">
            <span>{data.total} entries</span>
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
