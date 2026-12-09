import { useEffect, useState } from 'react';
import { BarChart3, BellRing, CheckCircle2, Copy, Mail, Play, Plus, RotateCcw, Search, Send, XCircle } from 'lucide-react';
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
        {!data.configured && <div className="mt-3"><Notice tone="gold">Missing on the server: <strong>{data.missing.join(', ')}</strong>. Add them in Render → Environment, and <strong>VITE_ONESIGNAL_APP_ID</strong> in Vercel, then redeploy.</Notice></div>}
        <p className="mt-3 text-xs text-slate-500">Last 30 days: {data.last30.total} push notification(s), {data.last30.sent} sent, {data.last30.failed} failed.</p>
        <button className="btn btn-outline btn-sm mt-3" onClick={test} disabled={busy || !data.configured}>{busy ? <Spinner className="h-4 w-4" /> : <Send className="h-4 w-4" />} Send a test push to my devices</button>
      </div>
      <PushSettings showCategories={false} />
    </section>
  );
}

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
      <AdminTitle title="Notifications" subtitle="Website notifications, push notifications and emails. Announcements can be sent now or scheduled."
        actions={<>
          <button className="btn btn-outline" disabled={busy === 'run'} onClick={runNow}>{busy === 'run' ? <Spinner className="h-4 w-4" /> : <Play className="h-4 w-4" />} Run reminders now</button>
          <button className="btn btn-green" onClick={() => setForm({ title: '', body: '', audience: 'all', category: 'announcement', send_email: true, scheduled_for: null, link_url: '/dashboard', program_id: '', send_push: true, push_category: '', image_url: '', push_include_visitors: false })}><Plus className="h-4 w-4" /> New announcement</button>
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

/** Resend connection status with a check and a test email. Never shows the API key. */
function ResendStatus({ onSent }) {
  const { data, loading, error, reload } = useApi(() => api('/admin/email/status'));
  const [busy, setBusy] = useState(null);
  const [to, setTo] = useState('');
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
      toast(r.status === 'sent' ? 'Resend accepted the test email. Check the inbox (and spam folder) to confirm it arrived.' : `Test email ${r.status}: ${r.log?.error || ''}`, r.status === 'sent' ? 'success' : 'error');
      reload();
      onSent?.();
    } catch (err) { toast(err.message, 'error'); } finally { setBusy(null); }
  };
  if (loading) return <div className="card mb-6 p-5"><Spinner /></div>;
  if (error) return <div className="mb-6"><ErrorBox error={error} onRetry={reload} /></div>;
  const q = data.quota || {};
  return (
    <section className="card mb-6 space-y-3 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold text-slate-900">Resend status</h2>
        <StatusPill status={data.configured ? 'active' : 'failed'} />
      </div>
      {data.testMode && <Notice tone="gold">Test mode (EMAIL_TRANSPORT=json): emails are recorded, not sent.</Notice>}
      <div className="grid gap-2 text-sm sm:grid-cols-2">
        <StatusLine ok={data.apiKeySet} label={data.apiKeySet ? 'API key is set on the server' : 'RESEND_API_KEY is missing'} />
        <StatusLine ok={Boolean(data.from)} label={data.from ? `Sender: ${data.from}` : 'EMAIL_FROM is missing'} />
        <StatusLine ok={data.webhookConfigured} label={data.webhookConfigured ? 'Delivery tracking (webhook) is on' : 'Delivery tracking is off: RESEND_WEBHOOK_SECRET not set'} />
        <p className="text-sm text-slate-600">Last 24 h: {data.last24h?.sent ?? 0} accepted, {data.last24h?.failed ?? 0} failed account emails.
          {q.dailyLimit ? ` Today ${q.usedToday} of ${q.dailyLimit}.` : ''}</p>
      </div>
      {!data.webhookConfigured && <CopyRow label="Webhook endpoint (Resend → Webhooks → Add endpoint)" value={data.webhookUrl} />}
      {data.lastEmail?.status === 'failed' && <p className="text-xs text-red-600">Last email failed: {data.lastEmail.error}</p>}
      <div className="flex flex-wrap items-end gap-2 border-t border-slate-100 pt-3">
        <button className="btn btn-outline" disabled={!!busy} onClick={check}>{busy === 'check' ? <Spinner className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />} Check Resend connection</button>
        <input type="email" className="input w-64" value={to} onChange={(e) => setTo(e.target.value)} placeholder="Test address (empty = me)" aria-label="Test address" />
        <button className="btn btn-outline" disabled={!!busy} onClick={test}>{busy === 'test' ? <Spinner className="h-4 w-4" /> : <Mail className="h-4 w-4" />} Send test email</button>
      </div>
      <p className="text-xs text-slate-500">"Accepted" means Resend took the email. It counts as delivered only when Resend's webhook reports delivery.</p>
    </section>
  );
}

export function EmailLogs() {
  const [filters, setFilters] = useState({ status: '', source: '', search: '', page: 1 });
  const [search, setSearch] = useState('');
  const { data, loading, error, reload } = useApi(
    () => api(`/admin/email-logs?status=${filters.status}&source=${filters.source}&search=${encodeURIComponent(filters.search)}&page=${filters.page}&limit=50`),
    [filters],
  );
  const [busy, setBusy] = useState(null);
  const toast = useToast();
  useEffect(() => {
    const t = setTimeout(() => setFilters((f) => (f.search === search ? f : { ...f, search, page: 1 })), 350);
    return () => clearTimeout(t);
  }, [search]);

  const retry = async (e) => {
    setBusy(e.id);
    try {
      const r = await api(`/admin/email-logs/${e.source}/${e.id}/retry`, { method: 'POST' });
      toast(r.message);
      reload();
    } catch (err) { toast(err.message, 'error'); } finally { setBusy(null); }
  };
  const retryAll = async () => {
    if (!window.confirm('Retry every failed email that Resend never accepted? Emails already accepted are never sent again.')) return;
    setBusy('all');
    try {
      const r = await api('/admin/email-logs/retry-failed', { method: 'POST' });
      toast(`Account emails: ${r.systemResent} of ${r.systemTried} sent. Campaign emails queued again: ${r.campaignQueued}.`);
      reload();
    } catch (err) { toast(err.message, 'error'); } finally { setBusy(null); }
  };

  return (
    <div>
      <AdminTitle title="Email delivery log" subtitle="Every email the platform sends: account emails, campaigns and announcements, with their result."
        actions={<button className="btn btn-outline" disabled={!!busy} onClick={retryAll}>{busy === 'all' ? <Spinner className="h-4 w-4" /> : <RotateCcw className="h-4 w-4" />} Retry failed</button>} />
      <ResendStatus onSent={reload} />
      <div className="mb-3 flex flex-wrap gap-2">
        {LOG_FILTERS.map(([k, l]) => (
          <button key={k} className={`btn btn-sm ${filters.status === k ? 'btn-blue' : 'btn-outline'}`} onClick={() => setFilters({ ...filters, status: k, page: 1 })}>
            {l}{data?.counts && k && data.counts[k] ? <span className="ml-1 tabular-nums opacity-70">{data.counts[k]}</span> : null}
          </button>
        ))}
      </div>
      <div className="mb-4 flex flex-wrap gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
          <input className="input pl-9" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search email, name, subject or campaign" />
        </div>
        <select className="input w-auto" value={filters.source} onChange={(e) => setFilters({ ...filters, source: e.target.value, page: 1 })} aria-label="Type">
          <option value="">All types</option><option value="log">Account / system</option><option value="campaign">Campaigns</option><option value="announcement">Announcements</option>
        </select>
      </div>
      {loading ? <PageLoader /> : error ? <ErrorBox error={error} onRetry={reload} /> : data.items.length === 0 ? <EmptyState icon={Mail} title="No emails match" /> : (
        <>
          <div className="card overflow-x-auto">
            <table className="w-full min-w-[980px] text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500"><tr>
                <th className="p-3">Date</th><th className="p-3">Recipient</th><th className="p-3">Group</th><th className="p-3">Subject / campaign</th>
                <th className="p-3">Status</th><th className="p-3">Sent by</th><th className="p-3" />
              </tr></thead>
              <tbody className="divide-y divide-slate-100">
                {data.items.map((e) => (
                  <tr key={`${e.source}-${e.id}`} className="align-top">
                    <td className="whitespace-nowrap p-3 text-xs text-slate-500">{e.date ? formatDateTime(e.date) : '—'}</td>
                    <td className="p-3"><p className="font-medium text-slate-900">{e.name || '—'}</p><p className="text-xs text-slate-500">{e.email}</p></td>
                    <td className="p-3 text-xs capitalize text-slate-600">{e.membership ? e.membership.replace(/_/g, ' ') : '—'}</td>
                    <td className="p-3"><p>{e.subject}</p><p className="text-[11px] text-slate-400">{SOURCE_LABELS[e.source]}{e.campaign ? ` · ${e.campaign}` : e.template ? ` · ${e.template.replace(/_/g, ' ')}` : ''}</p></td>
                    <td className="p-3">
                      <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium capitalize ${LOG_TONES[e.status] || 'bg-slate-100 text-slate-600'}`}>{e.status}</span>
                      {e.status === 'sent' && <p className="mt-1 text-[11px] text-slate-500">Accepted by Resend{e.delivery_status && e.delivery_status !== 'accepted' ? ` · ${e.delivery_status.replace(/_/g, ' ')}` : ', delivery not confirmed yet'}</p>}
                      {e.error && <p className="mt-1 max-w-xs text-xs text-red-600">{e.error}</p>}
                    </td>
                    <td className="p-3 text-xs text-slate-600">{e.sent_by || (e.source === 'log' ? 'System' : '—')}</td>
                    <td className="p-3 text-right">
                      {e.retryable && <button className="btn btn-outline btn-sm" disabled={!!busy} onClick={() => retry(e)}>{busy === e.id ? <Spinner className="h-4 w-4" /> : <RotateCcw className="h-4 w-4" />} Retry</button>}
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
    </div>
  );
}

// ---------------------------------------------------------------- Features

export function Features() {
  const { data, loading, error, reload, setData } = useApi(() => api('/admin/features'));
  const toast = useToast();
  const set = async (f, enabled) => {
    if (f.feature_key === 'vvip_purchase' && !window.confirm(enabled ? 'Activate VVIP sales (₦300,000)?' : 'Stop VVIP sales? Existing VVIP members keep access.')) return;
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
