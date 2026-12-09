// Member announcements. The server returns only announcements for this member's current membership
// (or that name them), so nothing restricted ever reaches the browser.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCheck, ExternalLink, Megaphone, Pin } from 'lucide-react';
import { api } from '../../lib/api';
import { formatDateTime, timeAgo } from '../../lib/format';
import { EmptyState, ErrorBox, PageLoader, RichText, Spinner, useApi, useToast } from '../../components/ui';

const PRIORITY = {
  important: ['Important', 'bg-amber-100 text-amber-800'],
  urgent: ['Urgent', 'bg-red-100 text-red-700'],
};

export const announcementsChanged = () => window.dispatchEvent(new Event('announcements:read'));

function PriorityBadge({ priority }) {
  const p = PRIORITY[priority];
  return p ? <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${p[1]}`}>{p[0]}</span> : null;
}

/** One announcement card. Opening it marks it as read. */
export function AnnouncementCard({ a, onRead, compact = false }) {
  const [open, setOpen] = useState(false);
  const toggle = async () => {
    const next = !open;
    setOpen(next);
    if (next && !a.is_read) {
      try {
        await api(`/member/announcements/${a.id}/read`, { method: 'POST' });
        onRead?.(a.id);
        announcementsChanged();
      } catch { /* shown again as unread next time */ }
    }
  };
  return (
    <li className={`rounded-xl border p-4 ${a.is_read ? 'border-slate-200 bg-white' : 'border-blue-200 bg-blue-50'} ${a.priority === 'urgent' ? 'border-l-4 border-l-red-500' : a.priority === 'important' ? 'border-l-4 border-l-amber-400' : ''}`}>
      <button type="button" onClick={toggle} className="w-full text-left" aria-expanded={open}>
        <div className="flex flex-wrap items-center gap-2">
          {a.is_pinned && <Pin className="h-3.5 w-3.5 text-amber-600" aria-label="Pinned" />}
          {!a.is_read && <span className="h-2 w-2 rounded-full bg-brand-blue" aria-label="Unread" />}
          <span className={`text-sm ${a.is_read ? 'font-medium text-slate-800' : 'font-semibold text-slate-900'}`}>{a.title}</span>
          <PriorityBadge priority={a.priority} />
        </div>
        <p className="mt-1 text-[11px] text-slate-500" title={formatDateTime(a.date)}>{timeAgo(a.date)}{a.category && a.category !== 'general' ? ` · ${a.category}` : ''}</p>
      </button>
      {open && (
        <div className="mt-3 space-y-3">
          {a.image_url && <img src={a.image_url} alt="" className={`w-full rounded-lg object-cover ${compact ? 'max-h-40' : 'max-h-80'}`} />}
          <RichText html={a.body_html} className="text-sm" />
          {a.link_url && (
            <a href={a.link_url} target="_blank" rel="noreferrer" className="btn btn-green btn-sm"><ExternalLink className="h-4 w-4" /> {a.link_label || 'Open link'}</a>
          )}
        </div>
      )}
    </li>
  );
}

/** Dashboard block: latest announcements with unread count. */
export function AnnouncementsPanel({ limit = 4 }) {
  const { data, loading, error, reload, setData } = useApi(() => api(`/member/announcements?limit=${limit}`));
  const markLocal = (id) => setData((d) => ({ ...d, unread: Math.max(0, d.unread - 1), items: d.items.map((x) => (x.id === id ? { ...x, is_read: true } : x)) }));
  return (
    <section className="card p-5 sm:p-6">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-900">
          Announcements {data?.unread > 0 && <span className="rounded-full bg-red-500 px-2 py-0.5 text-xs font-bold text-white">{data.unread} new</span>}
        </h2>
        <Link to="/dashboard/announcements" className="text-sm font-semibold text-brand-blue">All</Link>
      </div>
      {loading ? <Spinner /> : error ? <ErrorBox error={error} onRetry={reload} /> : data.items.length ? (
        <ul className="space-y-3">{data.items.map((a) => <AnnouncementCard key={a.id} a={a} onRead={markLocal} compact />)}</ul>
      ) : <p className="text-sm text-slate-500">No announcements yet.</p>}
    </section>
  );
}

export default function AnnouncementsPage() {
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [page, setPage] = useState(1);
  const { data, loading, error, reload, setData } = useApi(() => api(`/member/announcements?page=${page}&limit=20${unreadOnly ? '&unread=true' : ''}`), [page, unreadOnly]);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const markLocal = (id) => setData((d) => ({ ...d, unread: Math.max(0, d.unread - 1), items: d.items.map((x) => (x.id === id ? { ...x, is_read: true } : x)) }));
  const readAll = async () => {
    setBusy(true);
    try {
      await api('/member/announcements/read-all', { method: 'POST' });
      announcementsChanged();
      reload();
    } catch (err) { toast(err.message, 'error'); } finally { setBusy(false); }
  };
  const pages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Announcements</h1>
          <p className="text-sm text-slate-600">News and updates from the Ghost Offers Partner team.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className={`btn btn-sm ${unreadOnly ? 'btn-blue' : 'btn-outline'}`} onClick={() => { setUnreadOnly(!unreadOnly); setPage(1); }}>
            Unread only{data?.unread ? ` (${data.unread})` : ''}
          </button>
          <button className="btn btn-outline btn-sm" disabled={busy || !data?.unread} onClick={readAll}>{busy ? <Spinner className="h-4 w-4" /> : <CheckCheck className="h-4 w-4" />} Mark all as read</button>
        </div>
      </div>
      {loading ? <PageLoader /> : error ? <ErrorBox error={error} onRetry={reload} /> : data.items.length === 0 ? (
        <EmptyState icon={Megaphone} title={unreadOnly ? 'All caught up' : 'No announcements yet'} text={unreadOnly ? 'You have read every announcement.' : 'Updates from the team will appear here.'} />
      ) : (
        <>
          <ul className="space-y-3">{data.items.map((a) => <AnnouncementCard key={a.id} a={a} onRead={markLocal} />)}</ul>
          {pages > 1 && (
            <div className="flex items-center justify-between text-sm text-slate-600">
              <span>Page {page} of {pages}</span>
              <span className="flex gap-2">
                <button className="btn btn-outline btn-sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
                <button className="btn btn-outline btn-sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
              </span>
            </div>
          )}
        </>
      )}
    </div>
  );
}
