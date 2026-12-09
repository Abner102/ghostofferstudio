// Content & Video Management: videos, editor with exact scheduled release, series (drip) and analytics.
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle, ArrowDown, ArrowUp, BarChart3, CalendarClock, Copy, Eye, Film, Layers, Lock, Pause, Play, Plus, Save,
  Search, Send, ShieldCheck, Trash2, Unlock, UserPlus, X,
} from 'lucide-react';
import { api } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { ErrorBox, Field, Modal, Notice, PageLoader, Spinner, StatusPill, TierBadge, Toggle, useApi, useToast } from '../../components/ui';
import VideoPlayer from '../../components/VideoPlayer';
import { AdminTitle, MediaField, MediaPicker, UploadButton } from './adminKit';

const AUDIENCES = [['everyone', 'Public / Everyone'], ['free', 'Free members'], ['vip', 'VIP members'], ['vvip', 'VVIP members (activated only)']];
const audienceLabel = (a) => ({ everyone: 'Everyone', free: 'Free', vip: 'VIP', vvip: 'VVIP' })[a] || a;
const PHASE_LABEL = { draft: 'draft', scheduled: 'scheduled', available: 'published', paused: 'paused', locked: 'locked', expired: 'expired' };
const PHASE_TONE = { draft: 'draft', scheduled: 'scheduled', available: 'active', paused: 'paused', locked: 'suspended', expired: 'cancelled' };
const pad = (n) => String(n).padStart(2, '0');
const hourLabel = (h) => `${pad(h)}:00 (${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'})`;

function PhasePill({ phase }) {
  return <span className="inline-flex"><StatusPill status={PHASE_TONE[phase] || phase} /><span className="sr-only">{phase}</span></span>;
}
function PhaseBadge({ phase }) {
  const tone = { draft: 'bg-slate-100 text-slate-700', scheduled: 'bg-blue-100 text-blue-800', available: 'bg-green-100 text-green-800', paused: 'bg-amber-100 text-amber-800', locked: 'bg-red-100 text-red-800', expired: 'bg-slate-200 text-slate-700' }[phase];
  return <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold capitalize ${tone || 'bg-slate-100'}`}>{PHASE_LABEL[phase] || phase}</span>;
}

/** Date, hour and minute of an instant in a given time zone (for editing a saved release time). */
function partsInZone(iso, timeZone) {
  if (!iso) return { date: '', hour: 20, minute: 0 };
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), minute: Number(p.minute) };
}

function Tabs() {
  const { pathname } = useLocation();
  const tabs = [['/admin/content-videos', 'All videos'], ['/admin/content-videos/new', 'Add video'], ['/admin/content-videos/series', 'Series'], ['/admin/content-videos/analytics', 'Analytics']];
  return (
    <div className="-mx-1 mb-6 flex gap-1 overflow-x-auto pb-1">
      {tabs.map(([to, label]) => (
        <Link key={to} to={to} className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium ${pathname === to ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>{label}</Link>
      ))}
    </div>
  );
}

function WhenPicker({ value, onChange, timezones, label }) {
  const set = (k, v) => onChange({ ...value, [k]: v });
  return (
    <div className="grid gap-3 sm:grid-cols-4">
      <Field label={label || 'Date'}><input type="date" className="input" value={value.date} onChange={(e) => set('date', e.target.value)} /></Field>
      <Field label="Hour">
        <select className="input" value={value.hour} onChange={(e) => set('hour', Number(e.target.value))}>
          {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
        </select>
      </Field>
      <Field label="Minute">
        <select className="input" value={value.minute} onChange={(e) => set('minute', Number(e.target.value))}>
          {Array.from({ length: 60 }, (_, m) => <option key={m} value={m}>{pad(m)}</option>)}
        </select>
      </Field>
      <Field label="Time zone">
        <select className="input" value={value.timezone} onChange={(e) => set('timezone', e.target.value)}>
          {timezones.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
      </Field>
    </div>
  );
}

// ---------------------------------------------------------------- Video list

export function ContentVideos() {
  const [search, setSearch] = useState('');
  const [phase, setPhase] = useState('');
  const [audience, setAudience] = useState('');
  const { data, loading, error, reload } = useApi(
    () => api(`/admin/content-videos?search=${encodeURIComponent(search)}&phase=${phase}&audience=${audience}`), [search, phase, audience],
  );
  return (
    <div>
      <AdminTitle title="Content & Video Management" subtitle="Upload or link lesson videos, choose who sees them, and release them at an exact time."
        actions={<Link to="/admin/content-videos/new" className="btn btn-green"><Plus className="h-4 w-4" /> Add video</Link>} />
      <Tabs />
      <div className="mb-4 flex flex-wrap gap-2">
        <div className="relative"><Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" /><input className="input w-64 pl-9" placeholder="Search title, category, tag" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
        <select className="input w-44" value={phase} onChange={(e) => setPhase(e.target.value)}>
          <option value="">All statuses</option>{Object.entries(PHASE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <select className="input w-44" value={audience} onChange={(e) => setAudience(e.target.value)}>
          <option value="">All audiences</option>{AUDIENCES.map(([k]) => <option key={k} value={k}>{audienceLabel(k)}</option>)}
        </select>
      </div>
      {loading && !data ? <PageLoader /> : error ? <ErrorBox error={error} onRetry={reload} /> : !data.items.length ? (
        <div className="card p-10 text-center text-sm text-slate-500">No videos yet. <Link className="font-semibold text-brand-blue underline" to="/admin/content-videos/new">Add the first one</Link>.</div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500"><tr><th className="p-3">Video</th><th className="p-3">Audience</th><th className="p-3">Status</th><th className="p-3">Release</th><th className="p-3 text-right">Eligible</th><th className="p-3 text-right">Opened</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {data.items.map((v) => (
                <tr key={v.id} className="hover:bg-slate-50">
                  <td className="p-3">
                    <Link to={`/admin/content-videos/${v.id}`} className="flex items-center gap-3">
                      <div className="h-12 w-20 shrink-0 overflow-hidden rounded bg-slate-200">{v.thumbnail_url && <img src={v.thumbnail_url} alt="" className="h-full w-full object-cover" />}</div>
                      <div className="min-w-0"><p className="font-medium text-slate-900 hover:underline">{v.title}</p>
                        <p className="text-xs text-slate-500">{[v.series_title, v.lesson_number ? `Lesson ${v.lesson_number}` : null, v.source_type === 'external' ? `Link (${v.external_provider})` : 'Uploaded'].filter(Boolean).join(' · ')}</p></div>
                    </Link>
                  </td>
                  <td className="p-3 text-xs text-slate-600">{[...v.audiences.map(audienceLabel), ...(v.member_count ? [`${v.member_count} member(s)`] : [])].join(', ') || '—'}</td>
                  <td className="p-3"><PhaseBadge phase={v.phase} />{v.manual_lock && v.phase !== 'locked' ? <span className="ml-1 text-xs text-red-600">locked</span> : null}</td>
                  <td className="p-3 text-xs text-slate-600">{v.release_label || '—'}</td>
                  <td className="p-3 text-right tabular-nums">{v.eligible}</td>
                  <td className="p-3 text-right tabular-nums">{v.opened}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Editor

const DEFAULT_TZ = 'Africa/Lagos';
const blank = () => ({
  title: '', description: '', category: '', tags: '', lessonNumber: '', seriesId: '', sourceType: 'upload', mediaAssetId: null, mediaName: '',
  protectedUpload: true, externalUrl: '', thumbnailUrl: '', coverUrl: '', audiences: [], members: [],
  release: { date: '', hour: 20, minute: 0, timezone: DEFAULT_TZ },
  expiry: { mode: 'none', days: 30, at: { date: '', hour: 23, minute: 59, timezone: DEFAULT_TZ } },
  windowOn: false, windowHours: 72,
  notifications: { enabled: true, dashboard: true, email: true, push: true, atRelease: true, reminders: [1440, 60] },
});

function fromVideo(v) {
  const tz = v.release_timezone || DEFAULT_TZ;
  return {
    title: v.title, description: v.description || '', category: v.category || '', tags: (v.tags || []).join(', '),
    lessonNumber: v.lesson_number ?? '', seriesId: v.series_id || '', sourceType: v.source_type, mediaAssetId: v.media_asset_id,
    mediaName: v.media_filename || (v.media_asset_id ? 'Uploaded video' : ''), protectedUpload: v.protected, externalUrl: v.external_url || '',
    thumbnailUrl: v.thumbnail_url || '', coverUrl: v.cover_url || '', audiences: v.audiences || [], members: v.members || [],
    release: { ...partsInZone(v.release_at, tz), timezone: tz },
    expiry: {
      mode: v.expiry_mode, days: v.expire_after_days || 30,
      at: v.expiry_mode === 'at' ? { ...partsInZone(v.expires_at, tz), timezone: tz } : { date: '', hour: 23, minute: 59, timezone: tz },
    },
    windowOn: Boolean(v.access_window_hours), windowHours: v.access_window_hours || 72,
    notifications: { enabled: v.notify_enabled, dashboard: v.notify_dashboard, email: v.notify_email, push: v.notify_push ?? true, atRelease: v.notify_at_release, reminders: v.reminder_minutes || [] },
  };
}

function toPayload(f, action, mode) {
  const hasDate = Boolean(f.release.date);
  return {
    title: f.title, description: f.description || null, category: f.category || null,
    tags: f.tags.split(',').map((t) => t.trim()).filter(Boolean),
    lessonNumber: f.lessonNumber === '' ? null : Number(f.lessonNumber), seriesId: f.seriesId || null,
    sourceType: f.sourceType, mediaAssetId: f.sourceType === 'upload' ? f.mediaAssetId : null,
    externalUrl: f.sourceType === 'external' ? f.externalUrl || null : null,
    thumbnailUrl: f.thumbnailUrl || null, coverUrl: f.coverUrl || null,
    audiences: f.audiences, userIds: f.members.map((m) => m.id),
    release: { mode, ...(hasDate ? { date: f.release.date, hour: f.release.hour, minute: f.release.minute } : {}), timezone: f.release.timezone },
    expiry: f.expiry.mode === 'days' ? { mode: 'days', days: Number(f.expiry.days) }
      : f.expiry.mode === 'at' ? { mode: 'at', at: f.expiry.at } : { mode: 'none' },
    accessWindowHours: f.windowOn ? Number(f.windowHours) : null,
    notifications: f.notifications,
    action,
  };
}

const offsetLabel = (m) => (m % 1440 === 0 ? `${m / 1440} day${m === 1440 ? '' : 's'} before` : m % 60 === 0 ? `${m / 60} hour${m === 60 ? '' : 's'} before` : `${m} minutes before`);

export function VideoEditor() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const meta = useApi(() => api('/admin/content-videos/meta'));
  const seriesList = useApi(() => api('/admin/content-series'));
  const [video, setVideo] = useState(null);
  const [form, setForm] = useState(id ? null : blank());
  const [loadError, setLoadError] = useState(null);
  const [busy, setBusy] = useState(null);
  const [preview, setPreview] = useState(null);
  const [picker, setPicker] = useState(false);
  const [expiryModal, setExpiryModal] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const loadVideo = (vid) => api(`/admin/content-videos/${vid}`).then((r) => { setVideo(r.video); setForm(fromVideo(r.video)); }).catch(setLoadError);
  useEffect(() => { if (id) loadVideo(id); }, [id]);

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const setN = (k, v) => setForm((f) => ({ ...f, notifications: { ...f.notifications, [k]: v } }));

  const run = async (key, fn) => {
    setBusy(key);
    try { await fn(); } catch (err) { toast(err.message, 'error'); } finally { setBusy(null); }
  };

  const save = (action, mode, message) => run(action + mode, async () => {
    const body = toPayload(form, action, mode);
    const r = id ? await api(`/admin/content-videos/${id}`, { method: 'PUT', body }) : await api('/admin/content-videos', { method: 'POST', body });
    toast(message);
    setVideo(r.video);
    setForm(fromVideo(r.video));
    if (!id) navigate(`/admin/content-videos/${r.video.id}`, { replace: true });
  });

  const act = (action, label, body) => run(action, async () => {
    const r = await api(`/admin/content-videos/${id}/${action}`, { method: 'POST', body });
    if (action === 'duplicate') { toast('Copied as a draft.'); navigate(`/admin/content-videos/${r.video.id}`); return; }
    setVideo(r.video);
    setForm(fromVideo(r.video));
    toast(label);
  });

  const doPreview = () => run('preview', async () => {
    if (!id) {
      if (form.sourceType === 'external' && form.externalUrl) { setPreview({ playback: { url: form.externalUrl, kind: 'external' }, title: form.title }); return; }
      toast('Save the video as a draft first, then preview it.', 'error');
      return;
    }
    const r = await api(`/admin/content-videos/${id}/preview`);
    setPreview({ playback: r.playback, title: form.title });
  });

  const remove = () => run('delete', async () => {
    await api(`/admin/content-videos/${id}`, { method: 'DELETE', body: { confirm: true } });
    toast('Video deleted.');
    navigate('/admin/content-videos');
  });

  if (loadError) return <ErrorBox error={loadError} />;
  if (!form || meta.loading) return <PageLoader />;
  const timezones = meta.data?.timezones || [DEFAULT_TZ];
  const phase = video?.phase || 'draft';
  const isDraft = !video || video.status === 'draft';
  const released = video && ['available', 'expired', 'locked'].includes(phase) && video.release_at && new Date(video.release_at) <= new Date();

  return (
    <div>
      <AdminTitle title={id ? form.title || 'Edit video' : 'Add video'}
        subtitle={video ? <span className="inline-flex flex-wrap items-center gap-2"><PhaseBadge phase={phase} /> {video.release_label ? `Release: ${video.release_label}` : 'No release time yet'}{video.expires_label ? ` · Expires: ${video.expires_label}` : ''}</span> : 'Fill in the details, choose the audience and the release time.'}
        actions={<button className="btn btn-outline" onClick={doPreview} disabled={!!busy}>{busy === 'preview' ? <Spinner className="h-4 w-4" /> : <Eye className="h-4 w-4" />} Preview</button>} />
      <Tabs />

      {video && (
        <div className="card mb-6 flex flex-wrap items-center gap-2 p-4">
          <span className="mr-2 text-sm font-semibold text-slate-700">Controls</span>
          {video.status === 'published' && !released && <button className="btn btn-outline btn-sm" disabled={!!busy} onClick={() => act('pause', 'Release paused.')}><Pause className="h-4 w-4" /> Pause release</button>}
          {video.status === 'paused' && <button className="btn btn-green btn-sm" disabled={!!busy} onClick={() => act('resume', 'Release resumed.')}><Play className="h-4 w-4" /> Resume release</button>}
          {video.manual_lock
            ? <button className="btn btn-green btn-sm" disabled={!!busy} onClick={() => act('unlock', 'Content unlocked.')}><Unlock className="h-4 w-4" /> Unlock content</button>
            : <button className="btn btn-outline btn-sm" disabled={!!busy || isDraft} onClick={() => { if (window.confirm('Lock this content? Members will not be able to open it until you unlock it.')) act('lock', 'Content locked.'); }}><Lock className="h-4 w-4" /> Lock content</button>}
          <button className="btn btn-outline btn-sm" disabled={!!busy || isDraft} onClick={() => setExpiryModal(true)}><CalendarClock className="h-4 w-4" /> Extend expiration</button>
          {video.expiry_mode !== 'none' && <button className="btn btn-outline btn-sm" disabled={!!busy} onClick={() => act('expiry', 'Expiration turned off.', { mode: 'none' })}><X className="h-4 w-4" /> Disable expiration</button>}
          <button className="btn btn-outline btn-sm" disabled={!!busy} onClick={() => act('duplicate')}><Copy className="h-4 w-4" /> Duplicate</button>
          <button className="btn btn-ghost btn-sm text-red-600" disabled={!!busy} onClick={() => setConfirmDelete(true)}><Trash2 className="h-4 w-4" /> Delete</button>
          <span className="ml-auto text-xs text-slate-500">{video.eligible} eligible member(s) · opened by {video.opened}</span>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <section className="card space-y-4 p-5">
            <h2 className="font-semibold text-slate-900">Details</h2>
            <Field label="Title"><input className="input" value={form.title} onChange={(e) => set('title', e.target.value)} placeholder="Business Growth Lesson 1" /></Field>
            <Field label="Description"><textarea className="input" rows={4} value={form.description} onChange={(e) => set('description', e.target.value)} /></Field>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Category"><input className="input" value={form.category} onChange={(e) => set('category', e.target.value)} /></Field>
              <Field label="Tags" hint="Separate with commas"><input className="input" value={form.tags} onChange={(e) => set('tags', e.target.value)} /></Field>
              <Field label="Lesson number"><input type="number" min="0" className="input" value={form.lessonNumber} onChange={(e) => set('lessonNumber', e.target.value)} /></Field>
            </div>
            <Field label="Series (optional)">
              <select className="input" value={form.seriesId} onChange={(e) => set('seriesId', e.target.value)}>
                <option value="">Not part of a series</option>
                {(seriesList.data?.items || []).map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
              </select>
            </Field>
          </section>

          <section className="card space-y-4 p-5">
            <h2 className="font-semibold text-slate-900">Video</h2>
            <div className="flex gap-2">
              {[['upload', 'Upload to the website'], ['external', 'External link']].map(([k, l]) => (
                <button key={k} type="button" onClick={() => set('sourceType', k)} className={`rounded-lg border px-3 py-2 text-sm ${form.sourceType === k ? 'border-brand-green bg-green-50 font-semibold' : 'border-slate-200'}`}>{l}</button>
              ))}
            </div>
            {form.sourceType === 'upload' ? (
              <div className="space-y-3">
                <label className="flex items-start gap-2 text-sm text-slate-700">
                  <input type="checkbox" className="mt-1" checked={form.protectedUpload} onChange={(e) => set('protectedUpload', e.target.checked)} />
                  <span><strong>Protected file</strong>: stored privately in Cloudinary and played only through signed links the server gives to eligible members.</span>
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <UploadButton kind="video" label="Upload video" className="btn btn-green btn-sm" privateUpload={form.protectedUpload}
                    onUploaded={(item) => setForm((f) => ({ ...f, mediaAssetId: item.id, mediaName: item.original_filename || item.title, thumbnailUrl: f.thumbnailUrl || item.thumbnail_url || '' }))} />
                  <button type="button" className="btn btn-outline btn-sm" onClick={() => setPicker(true)}><Film className="h-4 w-4" /> Choose from media library</button>
                </div>
                {form.mediaAssetId ? <p className="text-sm text-slate-700">Selected: <strong>{form.mediaName}</strong> {video?.protected ? <span className="ml-1 inline-flex items-center gap-1 text-xs text-green-700"><ShieldCheck className="h-3.5 w-3.5" /> protected</span> : null}</p> : <p className="text-sm text-slate-500">No video selected yet.</p>}
                {video && video.source_type === 'upload' && !video.protected && form.mediaAssetId && <Notice tone="gold">This file was uploaded as a public file. Anyone with its direct link could open it. Upload it again with "Protected file" ticked for signed delivery.</Notice>}
                <MediaPicker open={picker} onClose={() => setPicker(false)} kind="video" onPick={(m) => setForm((f) => ({ ...f, mediaAssetId: m.id, mediaName: m.original_filename || m.title, thumbnailUrl: f.thumbnailUrl || m.thumbnail_url || '' }))} />
              </div>
            ) : (
              <div className="space-y-2">
                <Field label="Video link" hint="YouTube, Vimeo, Loom, Google Drive, or a direct https link to an .mp4, .webm or .m3u8 file.">
                  <input className="input" value={form.externalUrl} onChange={(e) => set('externalUrl', e.target.value)} placeholder="https://www.youtube.com/watch?v=…" />
                </Field>
                <Notice tone="gold"><AlertTriangle className="mr-1 inline h-4 w-4" />The website only gives this link to eligible members after release, but the link itself lives on the other platform. If it is public or unlisted there, anyone who gets the link can watch it outside the website. Use the platform's privacy settings (for example Vimeo "hide from Vimeo" with domain restriction) for stronger protection.</Notice>
              </div>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <MediaField label="Thumbnail" value={form.thumbnailUrl} onChange={(v) => set('thumbnailUrl', v)} />
              <MediaField label="Cover image (optional)" value={form.coverUrl} onChange={(v) => set('coverUrl', v)} />
            </div>
          </section>

          <section className="card space-y-4 p-5">
            <h2 className="font-semibold text-slate-900">Release</h2>
            <WhenPicker value={form.release} onChange={(v) => set('release', v)} timezones={timezones} label="Release date" />
            <p className="text-xs text-slate-500">The server unlocks the video at exactly this moment, even if nobody is logged in. Members see a countdown until then.</p>
            <div className="border-t border-slate-100 pt-4">
              <p className="label">Expiry</p>
              <div className="flex flex-wrap gap-2">
                {[['none', 'No expiry'], ['days', 'Days after release'], ['at', 'Exact date and time']].map(([k, l]) => (
                  <button key={k} type="button" onClick={() => set('expiry', { ...form.expiry, mode: k })} className={`rounded-lg border px-3 py-1.5 text-sm ${form.expiry.mode === k ? 'border-brand-green bg-green-50 font-semibold' : 'border-slate-200'}`}>{l}</button>
                ))}
              </div>
              {form.expiry.mode === 'days' && <div className="mt-3 max-w-xs"><Field label="Number of days"><input type="number" min="1" className="input" value={form.expiry.days} onChange={(e) => set('expiry', { ...form.expiry, days: e.target.value })} /></Field></div>}
              {form.expiry.mode === 'at' && <div className="mt-3"><WhenPicker value={form.expiry.at} onChange={(v) => set('expiry', { ...form.expiry, at: v })} timezones={timezones} label="Expiry date" /></div>}
              <label className="mt-4 flex flex-wrap items-center gap-2 text-sm text-slate-700">
                <input type="checkbox" checked={form.windowOn} onChange={(e) => set('windowOn', e.target.checked)} />
                Limit each member's access to
                <input type="number" min="1" className="input w-24" disabled={!form.windowOn} value={form.windowHours} onChange={(e) => set('windowHours', e.target.value)} />
                hours after they first open it
              </label>
            </div>
          </section>
        </div>

        <div className="space-y-6">
          <AudiencePicker form={form} set={set} />
          <section className="card space-y-3 p-5">
            <div className="flex items-center justify-between"><h2 className="font-semibold text-slate-900">Notifications</h2><Toggle checked={form.notifications.enabled} onChange={(v) => setN('enabled', v)} label={form.notifications.enabled ? 'On' : 'Off'} /></div>
            {form.notifications.enabled && (
              <>
                <p className="text-xs text-slate-500">Sent only to eligible members. Emails respect unsubscribe and email preferences.</p>
                <div className="flex flex-wrap gap-4 text-sm">
                  <label className="flex items-center gap-2"><input type="checkbox" checked={form.notifications.dashboard} onChange={(e) => setN('dashboard', e.target.checked)} /> Dashboard announcement</label>
                  <label className="flex items-center gap-2"><input type="checkbox" checked={form.notifications.email} onChange={(e) => setN('email', e.target.checked)} /> Email</label>
                  <label className="flex items-center gap-2"><input type="checkbox" checked={form.notifications.push} onChange={(e) => setN('push', e.target.checked)} /> Push</label>
                </div>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.notifications.atRelease} onChange={(e) => setN('atRelease', e.target.checked)} /> Notify at release</label>
                <ReminderEditor value={form.notifications.reminders} onChange={(v) => setN('reminders', v)} />
              </>
            )}
            {video?.jobs?.length > 0 && (
              <div className="border-t border-slate-100 pt-3">
                <p className="mb-1 text-xs font-semibold uppercase text-slate-500">Schedule</p>
                <ul className="space-y-1 text-xs text-slate-600">
                  {video.jobs.map((j, i) => (
                    <li key={i} className="flex justify-between gap-2"><span>{j.kind === 'release' ? 'Release' : `Reminder ${offsetLabel(j.offset_minutes)}`} · {formatDateTime(j.run_at)}</span><span className="capitalize">{j.status}{j.recipients != null ? ` (${j.recipients})` : ''}</span></li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          <section className="card space-y-2 p-5">
            <h2 className="mb-1 font-semibold text-slate-900">{isDraft ? 'Publish' : 'Save'}</h2>
            {isDraft ? (
              <>
                <button className="btn btn-outline w-full" disabled={!!busy} onClick={() => save('draft', 'schedule', 'Draft saved.')}>{busy === 'draftschedule' ? <Spinner className="h-4 w-4" /> : <Save className="h-4 w-4" />} Save draft</button>
                <button className="btn btn-blue w-full" disabled={!!busy} onClick={() => { if (window.confirm(`Schedule this video for ${form.release.date} ${pad(form.release.hour)}:${pad(form.release.minute)} (${form.release.timezone})?`)) save('publish', 'schedule', 'Release scheduled.'); }}>{busy === 'publishschedule' ? <Spinner className="h-4 w-4" /> : <CalendarClock className="h-4 w-4" />} Schedule release</button>
                <button className="btn btn-green w-full" disabled={!!busy} onClick={() => { if (window.confirm('Publish now? Eligible members can watch it immediately.')) save('publish', 'now', 'Published.'); }}>{busy === 'publishnow' ? <Spinner className="h-4 w-4" /> : <Send className="h-4 w-4" />} Publish now</button>
              </>
            ) : (
              <>
                <button className="btn btn-green w-full" disabled={!!busy} onClick={() => save('publish', 'schedule', 'Changes saved.')}>{busy === 'publishschedule' ? <Spinner className="h-4 w-4" /> : <Save className="h-4 w-4" />} Save changes</button>
                <p className="text-xs text-slate-500">To change the release time, edit the date above and save. A future time re-locks the video until then; reminders are rebuilt for the new time.</p>
                {phase === 'scheduled' && <button className="btn btn-outline w-full" disabled={!!busy} onClick={() => { if (window.confirm('Release this video now instead of at its scheduled time?')) act('publish-now', 'Published now.'); }}><Send className="h-4 w-4" /> Publish now</button>}
              </>
            )}
          </section>
        </div>
      </div>

      <Modal open={!!preview} onClose={() => setPreview(null)} title={`Preview: ${preview?.title || ''}`} wide>
        {preview && <VideoPlayer url={preview.playback.url} poster={form.thumbnailUrl} title={preview.title} />}
      </Modal>
      <ExpiryModal open={expiryModal} onClose={() => setExpiryModal(false)} video={video} timezones={timezones}
        onSave={(body) => act('expiry', 'Expiration updated.', body).then(() => setExpiryModal(false))} />
      <Modal open={confirmDelete} onClose={() => setConfirmDelete(false)} title="Delete this video?"
        footer={<><button className="btn btn-outline" onClick={() => setConfirmDelete(false)}>Keep it</button><button className="btn btn-danger" disabled={busy === 'delete'} onClick={remove}>{busy === 'delete' ? <Spinner className="h-4 w-4" /> : <Trash2 className="h-4 w-4" />} Delete permanently</button></>}>
        <p className="text-sm text-slate-700">"{form.title}" will be removed from every member dashboard, with its view history and pending notifications. The uploaded file stays in the media library. This cannot be undone.</p>
      </Modal>
    </div>
  );
}

function ExpiryModal({ open, onClose, video, timezones, onSave }) {
  const tz = video?.release_timezone || DEFAULT_TZ;
  const [mode, setMode] = useState('at');
  const [days, setDays] = useState(30);
  const [at, setAt] = useState({ date: '', hour: 23, minute: 59, timezone: tz });
  useEffect(() => {
    if (!open || !video) return;
    const base = video.expires_at ? new Date(new Date(video.expires_at).getTime() + 7 * 86_400_000).toISOString() : new Date(Date.now() + 30 * 86_400_000).toISOString();
    setAt({ ...partsInZone(base, tz), timezone: tz });
    setDays((video.expire_after_days || 30) + 7);
  }, [open, video, tz]);
  return (
    <Modal open={open} onClose={onClose} title="Extend expiration"
      footer={<><button className="btn btn-outline" onClick={onClose}>Cancel</button><button className="btn btn-green" onClick={() => onSave(mode === 'days' ? { mode: 'days', days: Number(days) } : { mode: 'at', at })}>Save</button></>}>
      <div className="space-y-4">
        {video?.expires_label && <p className="text-sm text-slate-600">Currently expires: <strong>{video.expires_label}</strong></p>}
        <div className="flex gap-2">
          {[['at', 'New date and time'], ['days', 'Days after release']].map(([k, l]) => <button key={k} type="button" onClick={() => setMode(k)} className={`rounded-lg border px-3 py-1.5 text-sm ${mode === k ? 'border-brand-green bg-green-50 font-semibold' : 'border-slate-200'}`}>{l}</button>)}
        </div>
        {mode === 'at' ? <WhenPicker value={at} onChange={setAt} timezones={timezones} label="Expires on" /> : <Field label="Days after release"><input type="number" min="1" className="input w-32" value={days} onChange={(e) => setDays(e.target.value)} /></Field>}
      </div>
    </Modal>
  );
}

function ReminderEditor({ value, onChange }) {
  const [amount, setAmount] = useState(3);
  const [unit, setUnit] = useState(1440);
  const add = (m) => { if (!value.includes(m)) onChange([...value, m].sort((a, b) => b - a)); };
  return (
    <div>
      <p className="label">Reminders before release</p>
      <div className="mb-2 flex flex-wrap gap-2">
        {value.map((m) => (
          <span key={m} className="inline-flex items-center gap-1 rounded-full bg-slate-100 py-1 pl-3 pr-1 text-xs">{offsetLabel(m)}
            <button type="button" className="rounded-full p-0.5 hover:bg-slate-200" onClick={() => onChange(value.filter((x) => x !== m))} aria-label="Remove"><X className="h-3.5 w-3.5" /></button></span>
        ))}
        {!value.length && <span className="text-xs text-slate-500">No reminders.</span>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn btn-outline btn-sm" onClick={() => add(1440)}>+ 24 hours</button>
        <button type="button" className="btn btn-outline btn-sm" onClick={() => add(60)}>+ 1 hour</button>
        <input type="number" min="1" className="input w-16" value={amount} onChange={(e) => setAmount(e.target.value)} />
        <select className="input w-28" value={unit} onChange={(e) => setUnit(Number(e.target.value))}><option value={1}>minutes</option><option value={60}>hours</option><option value={1440}>days</option></select>
        <button type="button" className="btn btn-outline btn-sm" onClick={() => { const m = Number(amount) * unit; if (m >= 5) add(m); }}>Add</button>
      </div>
    </div>
  );
}

function AudiencePicker({ form, set }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState([]);
  useEffect(() => {
    if (q.trim().length < 2) { setResults([]); return undefined; }
    const t = setTimeout(() => api(`/admin/campaigns/recipient-search?q=${encodeURIComponent(q.trim())}`).then((r) => setResults(r.items.filter((u) => u.role !== 'super_admin'))).catch(() => {}), 250);
    return () => clearTimeout(t);
  }, [q]);
  const toggle = (a) => set('audiences', form.audiences.includes(a) ? form.audiences.filter((x) => x !== a) : [...form.audiences, a]);
  return (
    <section className="card space-y-3 p-5">
      <h2 className="font-semibold text-slate-900">Audience</h2>
      <p className="text-xs text-slate-500">Tick every group that should see this video. Access is checked against each member's actual, active membership.</p>
      {AUDIENCES.map(([k, l]) => (
        <label key={k} className={`flex cursor-pointer items-center gap-3 rounded-lg border p-2.5 text-sm ${form.audiences.includes(k) ? 'border-brand-green bg-green-50' : 'border-slate-200'}`}>
          <input type="checkbox" checked={form.audiences.includes(k)} onChange={() => toggle(k)} /> {l}
        </label>
      ))}
      <div className="border-t border-slate-100 pt-3">
        <p className="label">Individual members</p>
        <div className="relative"><Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" /><input className="input pl-9" placeholder="Search name or email" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        {results.length > 0 && (
          <div className="mt-2 max-h-48 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">
            {results.map((u) => (
              <button key={u.id} type="button" className="flex w-full items-center justify-between gap-2 p-2 text-left text-sm hover:bg-slate-50"
                onClick={() => { if (!form.members.some((m) => m.id === u.id)) set('members', [...form.members, { id: u.id, full_name: u.full_name, email: u.email }]); setQ(''); }}>
                <span className="min-w-0"><span className="block truncate font-medium">{u.full_name}</span><span className="block truncate text-xs text-slate-500">{u.email}</span></span>
                <TierBadge tier={u.tier} />
              </button>
            ))}
          </div>
        )}
        {form.members.length > 0 && (
          <ul className="mt-2 flex flex-wrap gap-2">
            {form.members.map((m) => (
              <li key={m.id} className="inline-flex items-center gap-1 rounded-full bg-slate-100 py-1 pl-3 pr-1 text-xs"><UserPlus className="h-3 w-3" /> {m.full_name}
                <button type="button" className="rounded-full p-0.5 hover:bg-slate-200" onClick={() => set('members', form.members.filter((x) => x.id !== m.id))} aria-label={`Remove ${m.full_name}`}><X className="h-3.5 w-3.5" /></button></li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- Series

export function ContentSeries() {
  const list = useApi(() => api('/admin/content-series'));
  const meta = useApi(() => api('/admin/content-videos/meta'));
  const [selected, setSelected] = useState(null);
  const [title, setTitle] = useState('');
  const toast = useToast();
  const create = async (e) => {
    e.preventDefault();
    try {
      const r = await api('/admin/content-series', { method: 'POST', body: { title } });
      setTitle('');
      list.reload();
      setSelected(r.series.id);
    } catch (err) { toast(err.message, 'error'); }
  };
  return (
    <div>
      <AdminTitle title="Video series" subtitle="Group lessons into a course and release them one after another." />
      <Tabs />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-3">
          <form onSubmit={create} className="card flex gap-2 p-3">
            <input className="input" placeholder="New series title" value={title} onChange={(e) => setTitle(e.target.value)} required minLength={2} />
            <button className="btn btn-green"><Plus className="h-4 w-4" /></button>
          </form>
          {list.loading ? <PageLoader /> : list.error ? <ErrorBox error={list.error} /> : list.data.items.map((s) => (
            <button key={s.id} onClick={() => setSelected(s.id)} className={`card block w-full p-4 text-left ${selected === s.id ? 'ring-2 ring-brand-green' : ''}`}>
              <p className="flex items-center gap-2 font-semibold text-slate-900"><Layers className="h-4 w-4" /> {s.title} {s.status === 'paused' && <span className="text-xs font-normal text-amber-700">paused</span>}</p>
              <p className="text-xs text-slate-500">{s.lessons} lesson(s){s.first_release ? ` · ${formatDateTime(s.first_release)} to ${formatDateTime(s.last_release)}` : ''}</p>
            </button>
          ))}
        </div>
        <div className="lg:col-span-2">
          {selected ? <SeriesDetail key={selected} id={selected} timezones={meta.data?.timezones || [DEFAULT_TZ]} onChanged={list.reload} onDeleted={() => { setSelected(null); list.reload(); }} />
            : <div className="card p-10 text-center text-sm text-slate-500">Choose or create a series.</div>}
        </div>
      </div>
    </div>
  );
}

function SeriesDetail({ id, timezones, onChanged, onDeleted }) {
  const { data, loading, error, reload } = useApi(() => api(`/admin/content-series/${id}`), [id]);
  const [order, setOrder] = useState(null);
  const [drip, setDrip] = useState({ start: { date: '', hour: 20, minute: 0, timezone: DEFAULT_TZ }, interval: 'daily', everyDays: 2, everyHours: 0 });
  const [busy, setBusy] = useState(null);
  const toast = useToast();
  useEffect(() => { if (data) setOrder(data.lessons); }, [data]);
  if (loading || !order) return <PageLoader />;
  if (error) return <ErrorBox error={error} />;
  const s = data.series;
  const move = (i, d) => { const n = [...order]; [n[i], n[i + d]] = [n[i + d], n[i]]; setOrder(n); };
  const run = async (key, fn, msg) => {
    setBusy(key);
    try { await fn(); toast(msg); reload(); onChanged(); } catch (err) { toast(err.message, 'error'); } finally { setBusy(null); }
  };
  const changedOrder = order.some((l, i) => l.id !== data.lessons[i]?.id);
  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-center gap-2 p-4">
        <h2 className="mr-auto text-lg font-semibold text-slate-900">{s.title}</h2>
        {s.status === 'active'
          ? <button className="btn btn-outline btn-sm" disabled={!!busy} onClick={() => run('pause', () => api(`/admin/content-series/${id}/pause`, { method: 'POST' }), 'Series paused. Future lessons will wait.')}><Pause className="h-4 w-4" /> Pause series</button>
          : <button className="btn btn-green btn-sm" disabled={!!busy} onClick={() => run('resume', () => api(`/admin/content-series/${id}/resume`, { method: 'POST' }), 'Series resumed.')}><Play className="h-4 w-4" /> Resume series</button>}
        <Link className="btn btn-outline btn-sm" to="/admin/content-videos/new"><Plus className="h-4 w-4" /> Add lesson</Link>
        <button className="btn btn-ghost btn-sm text-red-600" onClick={() => { if (window.confirm('Delete this series? Its lessons are kept, just no longer grouped.')) api(`/admin/content-series/${id}`, { method: 'DELETE', body: { confirm: true } }).then(onDeleted).catch((e) => toast(e.message, 'error')); }}><Trash2 className="h-4 w-4" /></button>
      </div>
      {s.status === 'paused' && <Notice tone="gold">This series is paused. Lessons already released stay available; future lessons will not unlock until you resume.</Notice>}
      <div className="card divide-y divide-slate-100">
        {order.map((l, i) => (
          <div key={l.id} className="flex items-center gap-3 p-3 text-sm">
            <span className="w-8 text-center font-bold text-slate-400">{i + 1}</span>
            <div className="min-w-0 flex-1"><Link to={`/admin/content-videos/${l.id}`} className="font-medium text-slate-900 hover:underline">{l.title}</Link><p className="text-xs text-slate-500">{l.release_label || 'No release time'}</p></div>
            <PhaseBadge phase={l.phase} />
            <button className="btn btn-ghost btn-sm" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up"><ArrowUp className="h-4 w-4" /></button>
            <button className="btn btn-ghost btn-sm" disabled={i === order.length - 1} onClick={() => move(i, 1)} aria-label="Move down"><ArrowDown className="h-4 w-4" /></button>
          </div>
        ))}
        {!order.length && <p className="p-6 text-center text-sm text-slate-500">No lessons yet. Add a video and choose this series.</p>}
      </div>
      {changedOrder && <button className="btn btn-blue" disabled={!!busy} onClick={() => run('order', () => api(`/admin/content-series/${id}/order`, { method: 'POST', body: { videoIds: order.map((l) => l.id) } }), 'Order saved. Lessons renumbered.')}>Save order</button>}

      <section className="card space-y-4 p-5">
        <h3 className="font-semibold text-slate-900">Release schedule (drip)</h3>
        <p className="text-sm text-slate-600">Gives every unreleased lesson, in the order above, its own release time: the first at the start time, then one per interval. Each lesson needs a video and an audience.</p>
        <WhenPicker value={drip.start} onChange={(v) => setDrip({ ...drip, start: v })} timezones={timezones} label="First lesson on" />
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Then release one">
            <select className="input w-48" value={drip.interval} onChange={(e) => setDrip({ ...drip, interval: e.target.value })}>
              <option value="daily">every day</option><option value="weekly">every week</option><option value="custom">at a custom interval</option>
            </select>
          </Field>
          {drip.interval === 'custom' && <>
            <Field label="Days"><input type="number" min="0" className="input w-20" value={drip.everyDays} onChange={(e) => setDrip({ ...drip, everyDays: Number(e.target.value) })} /></Field>
            <Field label="Hours"><input type="number" min="0" max="23" className="input w-20" value={drip.everyHours} onChange={(e) => setDrip({ ...drip, everyHours: Number(e.target.value) })} /></Field>
          </>}
        </div>
        <button className="btn btn-green" disabled={!!busy || !drip.start.date || changedOrder}
          onClick={() => { if (window.confirm('Schedule every unreleased lesson in this series?')) run('drip', () => api(`/admin/content-series/${id}/drip`, { method: 'POST', body: drip }), 'Lessons scheduled.'); }}>
          <CalendarClock className="h-4 w-4" /> Schedule lessons
        </button>
        {changedOrder && <p className="text-xs text-amber-700">Save the new order first.</p>}
      </section>
    </div>
  );
}

// ---------------------------------------------------------------- Analytics

export function VideoAnalytics() {
  const [f, setF] = useState({ videoId: '', audience: '', from: '', to: '' });
  const { data, loading, error, reload } = useApi(
    () => api(`/admin/content-analytics?videoId=${f.videoId}&audience=${f.audience}&from=${f.from}&to=${f.to}`), [f.videoId, f.audience, f.from, f.to],
  );
  const all = useApi(() => api('/admin/content-videos'));
  const t = data?.totals;
  const card = (label, value, tone = 'text-slate-900') => <div className="card p-4"><p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p><p className={`mt-1 text-2xl font-bold tabular-nums ${tone}`}>{value}</p></div>;
  return (
    <div>
      <AdminTitle title="Video analytics" subtitle="Real numbers only. An open is counted when a member starts a video from the website." />
      <Tabs />
      <div className="mb-4 flex flex-wrap gap-2">
        <select className="input w-64" value={f.videoId} onChange={(e) => setF({ ...f, videoId: e.target.value })}>
          <option value="">All videos</option>{(all.data?.items || []).map((v) => <option key={v.id} value={v.id}>{v.title}</option>)}
        </select>
        <select className="input w-44" value={f.audience} onChange={(e) => setF({ ...f, audience: e.target.value })}>
          <option value="">All audiences</option>{AUDIENCES.map(([k]) => <option key={k} value={k}>{audienceLabel(k)}</option>)}
        </select>
        <input type="date" className="input w-40" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} aria-label="Opened from" />
        <input type="date" className="input w-40" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} aria-label="Opened until" />
      </div>
      {loading && !data ? <PageLoader /> : error ? <ErrorBox error={error} onRetry={reload} /> : (
        <>
          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {card('Videos', t.total)}{card('Scheduled', t.scheduled)}{card('Published', t.published, 'text-green-700')}
            {card('Locked / paused', t.locked)}{card('Expired', t.expired)}{card('Eligible members', t.eligibleMembers)}
          </div>
          <p className="mt-2 text-xs text-slate-500">{t.uploaded} uploaded, {t.external} external link(s), {t.drafts} draft(s). Members: {data.membersByTier.free || 0} Free, {data.membersByTier.vip || 0} VIP, {data.membersByTier.vvip || 0} VVIP.</p>
          <Notice tone="blue"><span className="text-xs">"Watched %" and "Completed" come from the website's own player (uploaded videos). For YouTube, Vimeo and other external links we can only count that a member opened the video, not how much they watched.</span></Notice>
          <div className="card mt-4 overflow-x-auto">
            <table className="w-full min-w-[900px] text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500"><tr><th className="p-3">Video</th><th className="p-3">Status</th><th className="p-3 text-right">Eligible</th><th className="p-3 text-right">Opened by</th><th className="p-3 text-right">Free / VIP / VVIP</th><th className="p-3 text-right">Watched % (player)</th><th className="p-3 text-right">Completed</th><th className="p-3 text-right">External opens</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {data.videos.map((v) => (
                  <tr key={v.id}>
                    <td className="p-3"><Link className="font-medium text-slate-900 hover:underline" to={`/admin/content-videos/${v.id}`}>{v.title}</Link><p className="text-xs text-slate-500">{v.audiences.map(audienceLabel).join(', ')}</p></td>
                    <td className="p-3"><PhaseBadge phase={v.phase} /></td>
                    <td className="p-3 text-right tabular-nums">{v.eligible}</td>
                    <td className="p-3 text-right tabular-nums">{v.opened}{v.eligible ? <span className="text-xs text-slate-500"> ({Math.round((v.opened / v.eligible) * 100)}%)</span> : null}</td>
                    <td className="p-3 text-right tabular-nums text-xs">{v.opened_free} / {v.opened_vip} / {v.opened_vvip}</td>
                    <td className="p-3 text-right tabular-nums">{v.source_type === 'upload' ? (v.avg_progress ?? '—') + (v.avg_progress != null ? '%' : '') : <span className="text-xs text-slate-400">not available</span>}</td>
                    <td className="p-3 text-right tabular-nums">{v.source_type === 'upload' ? v.completed : <span className="text-xs text-slate-400">—</span>}</td>
                    <td className="p-3 text-right tabular-nums">{v.source_type === 'external' ? v.external_clicks : '—'}</td>
                  </tr>
                ))}
                {!data.videos.length && <tr><td colSpan={8} className="p-6 text-center text-slate-500">No videos match.</td></tr>}
              </tbody>
            </table>
          </div>
          <div className="mt-6 grid gap-4 lg:grid-cols-2">
            {[['Most viewed', data.mostViewed], ['Least viewed (released)', data.leastViewed]].map(([title, items]) => (
              <div key={title} className="card p-4">
                <h3 className="mb-2 flex items-center gap-2 font-semibold text-slate-900"><BarChart3 className="h-4 w-4" /> {title}</h3>
                {items.length ? <ol className="space-y-1 text-sm">{items.map((v) => <li key={v.id} className="flex justify-between gap-2"><span className="truncate">{v.title}</span><span className="tabular-nums text-slate-600">{v.opened} of {v.eligible}</span></li>)}</ol> : <p className="text-sm text-slate-500">No data yet.</p>}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

export { PhasePill };
