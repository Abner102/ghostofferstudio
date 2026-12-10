// Announcements: messages on the member dashboard for chosen groups or members, optionally also emailed.
// Who sees each one is enforced by the server; this page only edits them.
import { useEffect, useState } from 'react';
import {
  CalendarClock, Edit3, Eye, EyeOff, Mail, Newspaper, Pin, PinOff, Plus, Search, Send, Trash2, Undo2, XCircle,
} from 'lucide-react';
import { api } from '../../lib/api';
import { formatDateTime, fromLocalInput, toLocalInput } from '../../lib/format';
import {
  EmptyState, ErrorBox, Field, Modal, Notice, PageLoader, RichText, Spinner, Toggle, useApi, useToast,
} from '../../components/ui';
import { AdminTitle, MediaField, RichTextEditor } from './adminKit';
import { RecipientChips, RecipientSourceButtons } from './emailTools';

const AUDIENCES = [['everyone', 'Everyone'], ['free', 'Free members'], ['vip', 'VIP members'], ['vvip', 'VVIP members']];
const PRIORITY = {
  normal: ['Normal', 'bg-slate-100 text-slate-700'],
  important: ['Important', 'bg-amber-100 text-amber-800'],
  urgent: ['Urgent', 'bg-red-100 text-red-700'],
};
const STATES = {
  published: ['Published', 'bg-green-100 text-green-800'], scheduled: ['Scheduled', 'bg-purple-100 text-purple-800'],
  draft: ['Draft', 'bg-slate-100 text-slate-700'], expired: ['Expired', 'bg-slate-200 text-slate-600'], disabled: ['Disabled', 'bg-red-50 text-red-700'],
};
const Badge = ({ map, value }) => {
  const [label, cls] = map[value] || [value, 'bg-slate-100 text-slate-700'];
  return <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${cls}`}>{label}</span>;
};
const audienceText = (a) => [
  ...(a.audiences || []).map((x) => AUDIENCES.find(([k]) => k === x)?.[1] || x),
  ...(a.member_count ? [`${a.member_count} selected member(s)`] : []),
].join(', ') || '—';

const BLANK = {
  title: '', bodyHtml: '', imageUrl: '', linkUrl: '', linkLabel: '', category: 'general', priority: 'normal',
  audiences: [], members: [], action: 'now', publishAt: '', expiresAt: '', isPinned: false, isEnabled: true, sendEmail: false, sendPush: false,
};
const fromAnnouncement = (a) => ({
  title: a.title, bodyHtml: a.body_html || '', imageUrl: a.image_url || '', linkUrl: a.link_url || '', linkLabel: a.link_label || '',
  category: a.category || 'general', priority: a.priority, audiences: a.audiences || [],
  members: (a.members || []).map((m) => ({ userId: m.id, email: m.email, name: m.full_name })),
  action: a.status === 'published' ? 'now' : a.status === 'scheduled' ? 'schedule' : 'draft',
  publishAt: a.publish_at ? toLocalInput(a.publish_at) : '', expiresAt: a.expires_at ? toLocalInput(a.expires_at) : '',
  isPinned: a.is_pinned, isEnabled: a.is_enabled, sendEmail: a.send_email, sendPush: a.send_push, pushed: Boolean(a.push_notification_id),
});

export default function AdminAnnouncements() {
  const [filters, setFilters] = useState({ status: '', priority: '', audience: '', search: '', page: 1 });
  const [search, setSearch] = useState('');
  const { data, loading, error, reload } = useApi(
    () => api(`/admin/announcements?status=${filters.status}&priority=${filters.priority}&audience=${filters.audience}&search=${encodeURIComponent(filters.search)}&page=${filters.page}&limit=20`),
    [filters],
  );
  const [editing, setEditing] = useState(null); // { id?, form }
  const [viewing, setViewing] = useState(null);
  const [busy, setBusy] = useState(null);
  const toast = useToast();
  useEffect(() => {
    const t = setTimeout(() => setFilters((f) => (f.search === search ? f : { ...f, search, page: 1 })), 350);
    return () => clearTimeout(t);
  }, [search]);

  const act = async (a, action, confirmText) => {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(`${a.id}-${action}`);
    try {
      if (action === 'delete') await api(`/admin/announcements/${a.id}`, { method: 'DELETE' });
      else await api(`/admin/announcements/${a.id}/${action}`, { method: 'POST' });
      toast('Done.');
      reload();
    } catch (err) { toast(err.message, 'error'); } finally { setBusy(null); }
  };
  const openEdit = async (a) => {
    try {
      const r = await api(`/admin/announcements/${a.id}`);
      setEditing({ id: a.id, form: fromAnnouncement(r.announcement), emailed: Boolean(r.announcement.email_campaign_id) });
    } catch (err) { toast(err.message, 'error'); }
  };
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get('new') !== '1') return;
    const to = q.get('to');
    setEditing({ form: { ...BLANK, audiences: AUDIENCES.some(([k]) => k === to) ? [to] : [] } });
    window.history.replaceState(null, '', window.location.pathname);
  }, []);
  const counts = data?.counts || {};
  const pages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;

  return (
    <div>
      <AdminTitle title="Announcements" subtitle="Messages on the member dashboard. Each one is shown only to the groups or members you choose, and can also be emailed."
        actions={<button className="btn btn-green" onClick={() => setEditing({ form: BLANK })}><Plus className="h-4 w-4" /> New announcement</button>} />
      <div className="mb-3 flex flex-wrap gap-2">
        {[['', 'All'], ['published', 'Published'], ['scheduled', 'Scheduled'], ['draft', 'Drafts'], ['expired', 'Expired'], ['disabled', 'Disabled']].map(([k, l]) => (
          <button key={k} className={`btn btn-sm ${filters.status === k ? 'btn-blue' : 'btn-outline'}`} onClick={() => setFilters({ ...filters, status: k, page: 1 })}>
            {l}{k && counts[k] ? <span className="ml-1 tabular-nums opacity-70">{counts[k]}</span> : null}
          </button>
        ))}
      </div>
      <div className="mb-4 flex flex-wrap gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
          <input className="input pl-9" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search title or category" />
        </div>
        <select className="input w-auto" value={filters.priority} onChange={(e) => setFilters({ ...filters, priority: e.target.value, page: 1 })} aria-label="Priority">
          <option value="">Any priority</option><option value="normal">Normal</option><option value="important">Important</option><option value="urgent">Urgent</option>
        </select>
        <select className="input w-auto" value={filters.audience} onChange={(e) => setFilters({ ...filters, audience: e.target.value, page: 1 })} aria-label="Audience">
          <option value="">Any audience</option>{AUDIENCES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}<option value="selected">Selected members</option>
        </select>
      </div>

      {loading ? <PageLoader /> : error ? <ErrorBox error={error} onRetry={reload} /> : data.items.length === 0 ? (
        <EmptyState icon={Newspaper} title="No announcements" text="Create one to show it on your members' dashboards." />
      ) : (
        <>
          <div className="card overflow-x-auto">
            <table className="w-full min-w-[960px] text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500"><tr>
                <th className="p-3">Announcement</th><th className="p-3">Audience</th><th className="p-3">Status</th><th className="p-3">Date</th>
                <th className="p-3 text-right">Reach</th><th className="p-3">Email</th><th className="p-3" />
              </tr></thead>
              <tbody className="divide-y divide-slate-100">
                {data.items.map((a) => (
                  <tr key={a.id} className="align-top">
                    <td className="p-3">
                      <button type="button" className="text-left font-medium text-slate-900 hover:underline" onClick={() => setViewing(a)}>
                        {a.is_pinned && <Pin className="mr-1 inline h-3.5 w-3.5 text-amber-600" />}{a.title}
                      </button>
                      <p className="mt-1 flex flex-wrap items-center gap-1 text-xs text-slate-500"><Badge map={PRIORITY} value={a.priority} /><span className="capitalize">{a.category}</span></p>
                    </td>
                    <td className="p-3 text-xs text-slate-600">{audienceText(a)}</td>
                    <td className="p-3"><Badge map={STATES} value={a.state} /></td>
                    <td className="p-3 text-xs text-slate-500">
                      {a.state === 'scheduled' ? <>Publishes {formatDateTime(a.publish_at)}</> : a.published_at ? formatDateTime(a.published_at) : formatDateTime(a.created_at)}
                      {a.expires_at && <p>Expires {formatDateTime(a.expires_at)}</p>}
                    </td>
                    <td className="p-3 text-right text-xs tabular-nums text-slate-600">
                      <p><strong className="text-slate-900">{a.targeted}</strong> can see</p>
                      <p>{a.read_count} read · {a.unread_count} unread</p>
                    </td>
                    <td className="p-3 text-xs text-slate-600">
                      {a.email_campaign_id ? <>{a.email_sent} sent{a.email_failed ? `, ${a.email_failed} failed` : ''}<p className="capitalize text-slate-400">{String(a.email_status || '').replace(/_/g, ' ')}</p></>
                        : a.send_email ? 'When published' : '—'}
                    </td>
                    <td className="p-3">
                      <div className="flex flex-wrap justify-end gap-1">
                        <IconBtn title="Edit" onClick={() => openEdit(a)} icon={Edit3} />
                        {a.state === 'scheduled' && <IconBtn title="Cancel schedule" busy={busy === `${a.id}-cancel-schedule`} onClick={() => act(a, 'cancel-schedule')} icon={XCircle} />}
                        {['draft', 'scheduled'].includes(a.status) && a.state !== 'published'
                          ? <IconBtn title={a.send_email ? 'Publish now (also emails)' : 'Publish now'} busy={busy === `${a.id}-publish`} onClick={() => act(a, 'publish', a.send_email ? `Publish "${a.title}" now and email it to its audience?` : null)} icon={Send} />
                          : <IconBtn title="Unpublish" busy={busy === `${a.id}-unpublish`} onClick={() => act(a, 'unpublish', `Unpublish "${a.title}"? Members will no longer see it.`)} icon={Undo2} />}
                        <IconBtn title={a.is_pinned ? 'Unpin' : 'Pin to top'} busy={busy === `${a.id}-pin`} onClick={() => act(a, a.is_pinned ? 'unpin' : 'pin')} icon={a.is_pinned ? PinOff : Pin} />
                        <IconBtn title={a.is_enabled ? 'Disable' : 'Enable'} busy={busy === `${a.id}-disable`} onClick={() => act(a, a.is_enabled ? 'disable' : 'enable')} icon={a.is_enabled ? EyeOff : Eye} />
                        <IconBtn title="Delete" danger onClick={() => act(a, 'delete', `Delete "${a.title}" permanently? This cannot be undone.`)} icon={Trash2} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-4 flex items-center justify-between text-sm text-slate-600">
            <span>{data.total} announcement(s)</span>
            {pages > 1 && <div className="flex gap-2">
              <button className="btn btn-outline btn-sm" disabled={filters.page <= 1} onClick={() => setFilters({ ...filters, page: filters.page - 1 })}>Previous</button>
              <button className="btn btn-outline btn-sm" disabled={filters.page >= pages} onClick={() => setFilters({ ...filters, page: filters.page + 1 })}>Next</button>
            </div>}
          </div>
        </>
      )}

      {editing && <Editor editing={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
      <Modal open={!!viewing} onClose={() => setViewing(null)} title={viewing?.title || ''} wide>
        {viewing && <AnnouncementPreview a={{ ...viewing, body_html: viewing.body_html }} />}
      </Modal>
    </div>
  );
}

function IconBtn({ title, onClick, icon: Icon, busy, danger }) {
  return (
    <button type="button" title={title} aria-label={title} onClick={onClick} disabled={busy}
      className={`rounded-lg p-1.5 ${danger ? 'text-red-600 hover:bg-red-50' : 'text-slate-600 hover:bg-slate-100'}`}>
      {busy ? <Spinner className="h-4 w-4" /> : <Icon className="h-4 w-4" />}
    </button>
  );
}

export function AnnouncementPreview({ a }) {
  return (
    <article className="space-y-3">
      <p className="flex flex-wrap items-center gap-2 text-xs text-slate-500"><Badge map={PRIORITY} value={a.priority} /><span className="capitalize">{a.category}</span></p>
      {a.image_url && <img src={a.image_url} alt="" className="max-h-72 w-full rounded-xl object-cover" />}
      <RichText html={a.body_html} />
      {a.link_url && <a href={a.link_url} target="_blank" rel="noreferrer" className="btn btn-green btn-sm">{a.link_label || 'Open link'}</a>}
    </article>
  );
}

function Editor({ editing, onClose, onSaved }) {
  const [form, setForm] = useState(editing.form);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(false);
  const toast = useToast();
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const toggleAudience = (k) => set('audiences', form.audiences.includes(k) ? form.audiences.filter((x) => x !== k) : [...form.audiences, k]);

  const save = async () => {
    if (form.action === 'now' && form.sendEmail && !editing.emailed
      && !window.confirm('Publish now and also email this announcement to its audience? The email cannot be unsent.')) return;
    setBusy(true);
    try {
      const body = {
        title: form.title, bodyHtml: form.bodyHtml, imageUrl: form.imageUrl, linkUrl: form.linkUrl, linkLabel: form.linkLabel,
        category: form.category, priority: form.priority, audiences: form.audiences, memberIds: form.members.map((m) => m.userId),
        action: form.action, publishAt: form.action === 'schedule' ? fromLocalInput(form.publishAt) : null,
        expiresAt: form.expiresAt ? fromLocalInput(form.expiresAt) : null, isPinned: form.isPinned, isEnabled: form.isEnabled, sendEmail: form.sendEmail, sendPush: form.sendPush,
      };
      if (editing.id) await api(`/admin/announcements/${editing.id}`, { method: 'PUT', body });
      else await api('/admin/announcements', { method: 'POST', body });
      toast(form.action === 'now' ? 'Announcement published.' : form.action === 'schedule' ? 'Announcement scheduled.' : 'Draft saved.');
      onSaved();
    } catch (err) { toast(err.message, 'error'); } finally { setBusy(false); }
  };

  return (
    <Modal open onClose={onClose} title={editing.id ? 'Edit announcement' : 'New announcement'} wide
      footer={<>
        <button className="btn btn-outline mr-auto" onClick={() => setPreview(!preview)}><Eye className="h-4 w-4" /> {preview ? 'Edit' : 'Preview'}</button>
        <button className="btn btn-outline" onClick={onClose}>Cancel</button>
        <button className="btn btn-green" disabled={busy} onClick={save}>
          {busy ? <Spinner className="h-4 w-4" /> : form.action === 'schedule' ? <CalendarClock className="h-4 w-4" /> : <Send className="h-4 w-4" />}
          {form.action === 'now' ? ' Publish' : form.action === 'schedule' ? ' Schedule' : ' Save draft'}
        </button>
      </>}>
      {preview ? <><h3 className="mb-3 text-lg font-semibold text-slate-900">{form.title || '(no title)'}</h3>
        <AnnouncementPreview a={{ priority: form.priority, category: form.category, image_url: form.imageUrl, body_html: form.bodyHtml, link_url: form.linkUrl, link_label: form.linkLabel }} /></> : (
        <div className="space-y-4">
          <Field label="Title"><input className="input" value={form.title} onChange={(e) => set('title', e.target.value)} placeholder="Live session moved to Friday" /></Field>
          <RichTextEditor label="Message" value={form.bodyHtml} onChange={(v) => set('bodyHtml', v)} minHeight={180} />
          <MediaField label="Image or banner (optional)" value={form.imageUrl} onChange={(v) => set('imageUrl', v)} kind="image" />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Link or attachment URL (optional)" hint="A page, a file from the media library, or any https link."><input className="input" value={form.linkUrl} onChange={(e) => set('linkUrl', e.target.value)} placeholder="https://" /></Field>
            <Field label="Button text"><input className="input" value={form.linkLabel} onChange={(e) => set('linkLabel', e.target.value)} placeholder="Open link" /></Field>
            <Field label="Category"><input className="input" value={form.category} onChange={(e) => set('category', e.target.value)} placeholder="general, training, update…" /></Field>
            <Field label="Priority">
              <select className="input" value={form.priority} onChange={(e) => set('priority', e.target.value)}>
                <option value="normal">Normal</option><option value="important">Important</option><option value="urgent">Urgent</option>
              </select>
            </Field>
          </div>

          <div className="rounded-xl border border-slate-200 p-4">
            <p className="label">Who can see it</p>
            <div className="grid gap-2 sm:grid-cols-4">
              {AUDIENCES.map(([k, l]) => (
                <label key={k} className={`flex cursor-pointer items-center gap-2 rounded-lg border p-2 text-sm ${form.audiences.includes(k) ? 'border-brand-green bg-green-50' : 'border-slate-200'}`}>
                  <input type="checkbox" checked={form.audiences.includes(k)} onChange={() => toggleAudience(k)} />{l}
                </label>
              ))}
            </div>
            <p className="mt-2 text-xs text-slate-500">Groups follow each member's current membership: Free members never see VIP or VVIP announcements, and VIP members never see VVIP ones.</p>
            <div className="mt-3 border-t border-slate-100 pt-3">
              <p className="mb-2 text-sm font-medium text-slate-700">Selected members (optional)</p>
              <RecipientSourceButtons list={form.members} onChange={(v) => set('members', v.filter((m) => m.userId))} allowExternal={false} />
              <RecipientChips list={form.members} onChange={(v) => set('members', v)} />
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 p-4">
            <p className="label">Publishing</p>
            <div className="flex flex-wrap gap-2">
              {[['now', 'Publish now'], ['schedule', 'Schedule'], ['draft', 'Save as draft']].map(([k, l]) => (
                <label key={k} className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm ${form.action === k ? 'border-brand-blue bg-blue-50' : 'border-slate-200'}`}>
                  <input type="radio" name="action" checked={form.action === k} onChange={() => set('action', k)} />{l}
                </label>
              ))}
            </div>
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              {form.action === 'schedule' && <Field label="Publish at"><input type="datetime-local" className="input" value={form.publishAt} onChange={(e) => set('publishAt', e.target.value)} /></Field>}
              <Field label="Expires (optional)" hint="Hidden from members after this time."><input type="datetime-local" className="input" value={form.expiresAt} onChange={(e) => set('expiresAt', e.target.value)} /></Field>
            </div>
            <div className="mt-3 flex flex-wrap gap-6">
              <Toggle checked={form.isPinned} onChange={(v) => set('isPinned', v)} label="Pin to top" />
              <Toggle checked={form.isEnabled} onChange={(v) => set('isEnabled', v)} label="Enabled" />
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 p-4">
            <Toggle checked={form.sendEmail} onChange={(v) => set('sendEmail', v)} label="Also send this announcement by email" disabled={editing.emailed} />
            <div className="mt-3"><Toggle checked={form.sendPush} onChange={(v) => set('sendPush', v)} label={form.pushed ? 'Push notification already sent' : 'Also send a push notification when it goes live'} disabled={form.pushed} /></div>
            <p className="mt-2 flex items-start gap-1 text-xs text-slate-500"><Mail className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              {editing.emailed ? 'Already emailed. It is never emailed twice.'
                : 'Sent once through Resend when it is published, only to members in its audience who accept email updates and have not unsubscribed. Each person gets their own email.'}
            </p>
            {form.sendEmail && !editing.emailed && <div className="mt-2"><Notice tone="gold">Group emails need <strong>Bulk email campaigns</strong> turned on in Feature controls.</Notice></div>}
          </div>
        </div>
      )}
    </Modal>
  );
}
