import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, CalendarRange, Pencil, Plus, Star, Trash2 } from 'lucide-react';
import { api } from '../../lib/api';
import { stillImage } from '../../components/VideoPlayer';
import { formatDate, formatDateTime, formatTime, timeAgo } from '../../lib/format';
import {
  EmptyState, ErrorBox, Field, Modal, PageLoader, Spinner, StatusPill, TierBadge, useApi, useToast,
} from '../../components/ui';
import {
  AdminTitle, CrudManager, FormField, MediaField, RichTextEditor, StringListEditor, cols, dayOptions, useProgramDays,
} from './adminKit';

/** When an item is attached to a day, also attach it to that day's program. */
const withProgram = (days) => (body) => {
  if (body.program_day_id) {
    const d = days.find((x) => x.id === body.program_day_id);
    if (d) body.program_id = d.program_id;
  }
  return body;
};

const dayField = (days) => ({ name: 'program_day_id', label: 'Program day', type: 'select', allowEmpty: true, emptyLabel: 'Not linked to a day', options: () => dayOptions(days), half: true });

// ---------------------------------------------------------------- Programs list

const PROGRAM_BLANK = { title: '', summary: '', description: '', image_url: '', start_at: null, end_at: null, status: 'draft', what_you_learn: [], tools: [], preparation: [], days: 4 };

export function Programs() {
  const { data, loading, error, reload } = useApi(() => api('/admin/programs'));
  const [form, setForm] = useState(null);
  const toast = useToast();
  const navigate = useNavigate();

  const create = async (e) => {
    e.preventDefault();
    try {
      const { item } = await api('/admin/programs', { method: 'POST', body: { ...form, days: Number(form.days) } });
      toast('Program created.');
      navigate(`/admin/programs/${item.id}`);
    } catch (err) {
      toast(err.message, 'error');
    }
  };
  const feature = async (p) => {
    await api(`/admin/programs/${p.id}/feature`, { method: 'POST' });
    toast(`"${p.title}" is now shown on the website and countdown.`);
    reload();
  };

  return (
    <div>
      <AdminTitle title="Programs & schedule" subtitle="Create training programs, set their dates and manage each day's sessions."
        actions={<button className="btn btn-green" onClick={() => setForm({ ...PROGRAM_BLANK })}><Plus className="h-4 w-4" /> New program</button>} />
      {loading ? <PageLoader /> : error ? <ErrorBox error={error} onRetry={reload} /> : data.items.length === 0 ? <EmptyState icon={CalendarRange} title="No programs yet" /> : (
        <div className="grid gap-4 md:grid-cols-2">
          {data.items.map((p) => (
            <div key={p.id} className={`card p-5 ${p.is_featured ? 'ring-2 ring-gold-400' : ''}`}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2"><StatusPill status={p.status} />{p.is_featured && <span className="inline-flex items-center gap-1 rounded-full bg-gold-100 px-2 py-0.5 text-xs font-semibold text-gold-700"><Star className="h-3 w-3" /> On website</span>}</div>
                  <h2 className="mt-2 text-lg font-semibold text-slate-900">{p.title}</h2>
                  <p className="text-sm text-slate-500">{p.start_at ? `${formatDateTime(p.start_at)} → ${formatDateTime(p.end_at)}` : 'Dates not set'}</p>
                  <p className="mt-1 text-xs text-slate-500">{p.day_count} days · {p.enrolled} enrolled</p>
                </div>
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                <Link to={`/admin/programs/${p.id}`} className="btn btn-blue btn-sm"><Pencil className="h-4 w-4" /> Manage</Link>
                {!p.is_featured && <button className="btn btn-outline btn-sm" onClick={() => feature(p)}><Star className="h-4 w-4" /> Show on website</button>}
              </div>
            </div>
          ))}
        </div>
      )}
      <Modal open={Boolean(form)} onClose={() => setForm(null)} title="New program"
        footer={<><button className="btn btn-outline" onClick={() => setForm(null)}>Cancel</button><button form="new-program" className="btn btn-green">Create</button></>}>
        {form && (
          <form id="new-program" onSubmit={create} className="space-y-4">
            <Field label="Title"><input className="input" required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
            <Field label="Number of days"><input type="number" min="1" max="30" className="input" value={form.days} onChange={(e) => setForm({ ...form, days: e.target.value })} /></Field>
            <p className="text-xs text-slate-500">You can set dates, descriptions, sessions and publish it on the next screen.</p>
          </form>
        )}
      </Modal>
    </div>
  );
}

// ---------------------------------------------------------------- Program editor

const SESSION_FIELDS = [
  { name: 'title', label: 'Session title' },
  { name: 'description', label: 'Description', type: 'textarea', rows: 3 },
  { name: 'session_type', label: 'Type', type: 'select', options: [['live', 'Live training'], ['demonstration', 'Practical demonstration'], ['workshop', 'Workshop'], ['qa', 'Questions & answers']], half: true },
  { name: 'min_tier', type: 'tier', label: 'Who can join', hint: 'Free members never receive VIP or VVIP links.', half: true },
  { name: 'start_at', label: 'Starts', type: 'datetime', half: true },
  { name: 'end_at', label: 'Ends', type: 'datetime', half: true },
  { name: 'meeting_link', label: 'Live meeting link (Zoom, Google Meet, YouTube Live…)', type: 'url', placeholder: 'https://' },
  { name: 'is_published', label: 'Visible to members', type: 'checkbox' },
];

export function ProgramEditor() {
  const { id } = useParams();
  const { data, loading, error, reload } = useApi(() => api(`/admin/programs/${id}`), [id]);
  const [p, setP] = useState(null);
  const [busy, setBusy] = useState(false);
  const [day, setDay] = useState(null);
  const [session, setSession] = useState(null);
  const toast = useToast();
  const navigate = useNavigate();

  if (loading) return <PageLoader />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const prog = p || data.item;

  const save = async (status) => {
    setBusy(true);
    try {
      const body = {
        title: prog.title, summary: prog.summary, description: prog.description, image_url: prog.image_url || null,
        start_at: prog.start_at, end_at: prog.end_at, status: status || prog.status,
        what_you_learn: prog.what_you_learn.filter(Boolean), tools: prog.tools.filter(Boolean), preparation: prog.preparation.filter(Boolean),
      };
      await api(`/admin/programs/${id}`, { method: 'PATCH', body });
      toast(status === 'published' ? 'Program published.' : status === 'draft' ? 'Program unpublished.' : 'Program saved.');
      setP(null);
      reload();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const saveDay = async (e) => {
    e.preventDefault();
    try {
      const body = { title: day.title, description: day.description || null, day_date: day.day_date || null, assignment_note: day.assignment_note || null, day_number: Number(day.day_number) };
      if (day.id) await api(`/admin/days/${day.id}`, { method: 'PATCH', body });
      else await api(`/admin/programs/${id}/days`, { method: 'POST', body });
      toast('Day saved.');
      setDay(null);
      reload();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const saveSession = async (e) => {
    e.preventDefault();
    try {
      const body = Object.fromEntries(SESSION_FIELDS.map((f) => [f.name, session[f.name] === '' ? null : session[f.name]]));
      body.program_day_id = session.program_day_id;
      if (session.id) await api(`/admin/sessions/${session.id}`, { method: 'PATCH', body });
      else await api('/admin/sessions', { method: 'POST', body });
      toast('Session saved. Member dashboards are updated.');
      setSession(null);
      reload();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const del = async (path, label) => {
    if (!window.confirm(`Delete ${label}? This cannot be undone.`)) return;
    try {
      await api(path, { method: 'DELETE' });
      toast('Deleted.');
      if (path.startsWith('/admin/programs/')) navigate('/admin/programs');
      else reload();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const set = (k, v) => setP({ ...prog, [k]: v });

  return (
    <div className="space-y-8">
      <Link to="/admin/programs" className="inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900"><ArrowLeft className="h-4 w-4" /> All programs</Link>
      <AdminTitle title={prog.title} subtitle={<span className="flex items-center gap-2"><StatusPill status={prog.status} />{data.item.is_featured && 'Shown on the website and countdown'}</span>}
        actions={<>
          <button className="btn btn-outline" disabled={busy} onClick={() => save()}>Save</button>
          {prog.status === 'published'
            ? <button className="btn btn-outline" disabled={busy} onClick={() => save('draft')}>Unpublish</button>
            : <button className="btn btn-green" disabled={busy} onClick={() => save('published')}>Save & publish</button>}
          <button className="btn btn-ghost text-red-600" onClick={() => del(`/admin/programs/${id}`, 'this program and all its days and sessions')}><Trash2 className="h-4 w-4" /></button>
        </>} />

      <section className="card grid gap-4 p-5 sm:grid-cols-2 sm:p-6">
        <div className="sm:col-span-2"><Field label="Title"><input className="input" value={prog.title} onChange={(e) => set('title', e.target.value)} /></Field></div>
        <div className="sm:col-span-2"><Field label="Short summary"><input className="input" value={prog.summary || ''} onChange={(e) => set('summary', e.target.value)} /></Field></div>
        <FormField f={{ name: 'start_at', label: 'Program starts (countdown target)', type: 'datetime' }} value={prog.start_at} onChange={set} />
        <FormField f={{ name: 'end_at', label: 'Program ends', type: 'datetime' }} value={prog.end_at} onChange={set} />
        <div className="sm:col-span-2"><RichTextEditor label="Program description" value={prog.description || ''} onChange={(v) => set('description', v)} /></div>
        <div className="sm:col-span-2"><MediaField label="Program image" kind="image" value={prog.image_url} onChange={(v) => set('image_url', v)} /></div>
        <StringListEditor label="What participants will learn" value={prog.what_you_learn} onChange={(v) => set('what_you_learn', v)} />
        <StringListEditor label="Tools to be demonstrated" value={prog.tools} onChange={(v) => set('tools', v)} />
        <div className="sm:col-span-2"><StringListEditor label="What to prepare before the program" value={prog.preparation} onChange={(v) => set('preparation', v)} /></div>
      </section>

      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-slate-900">Days and sessions</h2>
          <button className="btn btn-outline btn-sm" onClick={() => setDay({ day_number: data.days.length + 1, title: `Day ${data.days.length + 1}` })}><Plus className="h-4 w-4" /> Add day</button>
        </div>
        <div className="space-y-4">
          {data.days.map((d) => (
            <div key={d.id} className="card p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-bold uppercase text-brand-blue">Day {d.day_number} · {formatDate(d.day_date)}</p>
                  <h3 className="font-semibold text-slate-900">{d.title}</h3>
                  {d.description && <p className="mt-1 text-sm text-slate-600">{d.description}</p>}
                  {d.assignment_note && <p className="mt-1 text-xs text-slate-500">Practical activity: {d.assignment_note}</p>}
                </div>
                <div className="flex gap-1">
                  <button className="btn btn-outline btn-sm" onClick={() => setDay({ ...d, day_date: d.day_date ? String(d.day_date).slice(0, 10) : '' })}>Edit day</button>
                  <button className="btn btn-green btn-sm" onClick={() => setSession({ program_day_id: d.id, session_type: 'live', min_tier: 'free', is_published: true })}><Plus className="h-4 w-4" /> Session</button>
                  <button className="btn btn-ghost btn-sm text-red-600" onClick={() => del(`/admin/days/${d.id}`, `Day ${d.day_number}`)} aria-label="Delete day"><Trash2 className="h-4 w-4" /></button>
                </div>
              </div>
              {d.sessions.length > 0 && (
                <ul className="mt-4 divide-y divide-slate-100 border-t border-slate-100">
                  {d.sessions.map((s) => (
                    <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                      <div>
                        <p className="flex flex-wrap items-center gap-2 font-medium text-slate-900">{s.title} <TierBadge tier={s.min_tier} /> {!s.is_published && <StatusPill status="draft" />}</p>
                        <p className="text-xs text-slate-500">{s.start_at ? `${formatDateTime(s.start_at)}${s.end_at ? ` – ${formatTime(s.end_at)}` : ''}` : 'Time not set'} · {s.meeting_link ? 'Link set' : 'No link yet'}</p>
                      </div>
                      <div className="flex gap-1">
                        <button className="btn btn-ghost btn-sm" onClick={() => setSession({ ...s })} aria-label="Edit"><Pencil className="h-4 w-4" /></button>
                        <button className="btn btn-ghost btn-sm text-red-600" onClick={() => del(`/admin/sessions/${s.id}`, s.title)} aria-label="Delete"><Trash2 className="h-4 w-4" /></button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
        <p className="mt-3 text-xs text-slate-500">Training videos, recordings, resources and assignments for each day are added in their own sections and linked to the day.</p>
      </section>

      <Modal open={Boolean(day)} onClose={() => setDay(null)} title={day?.id ? `Edit day ${day.day_number}` : 'Add day'}
        footer={<><button className="btn btn-outline" onClick={() => setDay(null)}>Cancel</button><button form="day-form" className="btn btn-green">Save</button></>}>
        {day && (
          <form id="day-form" onSubmit={saveDay} className="grid gap-4 sm:grid-cols-2">
            <Field label="Day number"><input type="number" min="1" className="input" value={day.day_number} onChange={(e) => setDay({ ...day, day_number: e.target.value })} /></Field>
            <Field label="Date"><input type="date" className="input" value={day.day_date || ''} onChange={(e) => setDay({ ...day, day_date: e.target.value })} /></Field>
            <div className="sm:col-span-2"><Field label="Title"><input className="input" required value={day.title} onChange={(e) => setDay({ ...day, title: e.target.value })} /></Field></div>
            <div className="sm:col-span-2"><Field label="Description"><textarea rows={3} className="input" value={day.description || ''} onChange={(e) => setDay({ ...day, description: e.target.value })} /></Field></div>
            <div className="sm:col-span-2"><Field label="Practical activity note (optional)"><textarea rows={2} className="input" value={day.assignment_note || ''} onChange={(e) => setDay({ ...day, assignment_note: e.target.value })} /></Field></div>
          </form>
        )}
      </Modal>

      <Modal open={Boolean(session)} onClose={() => setSession(null)} title={session?.id ? 'Edit session' : 'Add session'} wide
        footer={<><button className="btn btn-outline" onClick={() => setSession(null)}>Cancel</button><button form="session-form" className="btn btn-green">Save</button></>}>
        {session && (
          <form id="session-form" onSubmit={saveSession} className="grid gap-4 sm:grid-cols-2">
            {SESSION_FIELDS.map((f) => (
              <div key={f.name} className={f.half ? '' : 'sm:col-span-2'}>
                <FormField f={f} value={session[f.name]} onChange={(k, v) => setSession((s) => ({ ...s, [k]: v }))} />
              </div>
            ))}
          </form>
        )}
      </Modal>
    </div>
  );
}

// ---------------------------------------------------------------- Video centre

const SLOT_LABELS = {
  intro_1: 'First welcome video (after registration)',
  intro_2: 'Second welcome video',
  program_intro: 'Final four-day program introduction',
  vip_welcome: 'VIP welcome video',
  vvip_welcome: 'VVIP welcome video',
};

const EXTRA_HINT = 'Shown under the video. Write anything and add as many links as you like: paste a full https:// address, or select words and press the link button.';

export function Videos() {
  const slots = useApi(() => api('/admin/videos/slots'));
  const days = useProgramDays();
  const [edit, setEdit] = useState(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  const saveSlot = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api(`/admin/videos/${edit.id}`, {
        method: 'PATCH',
        body: { title: edit.title, description: edit.description || null, video_url: edit.video_url || null, thumbnail_url: edit.thumbnail_url || null, link_url: edit.link_url || null, link_label: edit.link_label || null, extra_html: edit.extra_html || null, is_published: edit.is_published, media_asset_id: edit.media_asset_id || null },
      });
      toast('Video saved.');
      setEdit(null);
      slots.reload();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-10">
      <AdminTitle title="Video centre" subtitle="Onboarding videos, daily training videos, demonstrations and additional videos." />
      <section>
        <h2 className="mb-3 text-lg font-semibold text-slate-900">Onboarding and welcome videos</h2>
        {slots.loading ? <PageLoader /> : slots.error ? <ErrorBox error={slots.error} /> : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {slots.data.items.map((v) => (
              <div key={v.id} className="card overflow-hidden">
                <div className="aspect-video bg-slate-100">{v.thumbnail_url ? <img src={stillImage(v.thumbnail_url)} alt="" className="h-full w-full object-cover" /> : <div className="flex h-full items-center justify-center text-sm text-slate-400">{v.video_url ? 'Video set' : 'No video yet'}</div>}</div>
                <div className="p-4">
                  <p className="text-xs font-semibold uppercase text-brand-blue">{SLOT_LABELS[v.slot]}</p>
                  <p className="mt-1 font-medium text-slate-900">{v.title}</p>
                  <div className="mt-2 flex items-center justify-between">
                    <span className="flex gap-1"><StatusPill status={v.is_published ? 'published' : 'draft'} />{!v.video_url && <StatusPill status="pending" />}</span>
                    <button className="btn btn-outline btn-sm" onClick={() => setEdit({ ...v })}>Edit</button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section>
        <h2 className="mb-1 text-lg font-semibold text-slate-900">Training videos</h2>
        <p className="mb-3 text-sm text-slate-600">Day 1–4 training videos, practical demonstrations and additional training.</p>
        <CrudManager endpoint="/admin/videos" transform={withProgram(days)}
          defaults={{ min_tier: 'free', category: 'training', is_published: true, sort_order: 0 }}
          fields={[
            { name: 'title', label: 'Title' },
            { name: 'description', label: 'Description', type: 'textarea' },
            { name: 'video_url', label: 'Video', type: 'video', thumbnailField: 'thumbnail_url' },
            { name: 'thumbnail_url', label: 'Thumbnail', type: 'image', hint: 'Generated automatically for uploaded videos. Upload your own to replace it.' },
            { name: 'link_url', label: 'Link under the video (optional)', type: 'url', hint: 'Shows a button below the video. Leave empty for no button.' },
            { name: 'link_label', label: 'Button text', placeholder: 'Open link', half: true },
            { name: 'extra_html', label: 'Extra text and links (optional)', type: 'richtext', hint: EXTRA_HINT },
            { name: 'category', label: 'Category', type: 'select', options: [['training', 'Training'], ['demonstration', 'Practical demonstration'], ['additional', 'Additional training']], half: true },
            dayField(days),
            { name: 'min_tier', type: 'tier', half: true },
            { name: 'sort_order', label: 'Order within the day', type: 'number', half: true },
            { name: 'is_published', label: 'Published', type: 'checkbox' },
          ]}
          columns={[cols.title, ['Category', (r) => <span className="capitalize">{r.category}</span>], cols.day, cols.tier, cols.published, cols.created]} />
      </section>

      <Modal open={Boolean(edit)} onClose={() => setEdit(null)} title={edit ? SLOT_LABELS[edit.slot] : ''} wide
        footer={<><button className="btn btn-outline" onClick={() => setEdit(null)}>Cancel</button><button form="slot-form" className="btn btn-green" disabled={busy}>{busy ? <Spinner className="h-4 w-4" /> : 'Save'}</button></>}>
        {edit && (
          <form id="slot-form" onSubmit={saveSlot} className="space-y-4">
            <Field label="Title"><input className="input" required value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} /></Field>
            <Field label="Description"><textarea className="input" rows={3} value={edit.description || ''} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></Field>
            <MediaField label="Video" kind="video" value={edit.video_url} onChange={(v) => setEdit((s) => ({ ...s, video_url: v }))}
              onAsset={(a) => setEdit((s) => ({ ...s, media_asset_id: a.id, thumbnail_url: s.thumbnail_url || a.thumbnail_url }))} />
            <MediaField label="Thumbnail" kind="image" value={edit.thumbnail_url} onChange={(v) => setEdit((s) => ({ ...s, thumbnail_url: v }))} />
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="sm:col-span-2"><Field label="Link under the video (optional)" hint="Shows a button below the video, e.g. a form, product page or WhatsApp link. Leave empty for no button."><input type="url" className="input" placeholder="https://" value={edit.link_url || ''} onChange={(e) => setEdit({ ...edit, link_url: e.target.value })} /></Field></div>
              <Field label="Button text"><input className="input" maxLength={60} placeholder="Open link" value={edit.link_label || ''} onChange={(e) => setEdit({ ...edit, link_label: e.target.value })} /></Field>
            </div>
            <RichTextEditor label="Extra text and links (optional)" hint={EXTRA_HINT} value={edit.extra_html || ''} onChange={(v) => setEdit((s) => ({ ...s, extra_html: v }))} />
            <FormField f={{ name: 'is_published', label: 'Published', type: 'checkbox' }} value={edit.is_published} onChange={(k, v) => setEdit((s) => ({ ...s, [k]: v }))} />
            {(edit.slot === 'vip_welcome' || edit.slot === 'vvip_welcome') && <p className="text-xs text-slate-500">Only {edit.slot === 'vip_welcome' ? 'VIP and VVIP' : 'VVIP'} members receive this video. The server never sends it to Free members.</p>}
          </form>
        )}
      </Modal>
    </div>
  );
}

// ---------------------------------------------------------------- Recordings

export function Recordings() {
  const days = useProgramDays();
  return (
    <CrudManager endpoint="/admin/recordings" title="Recordings" transform={withProgram(days)}
      subtitle="Publish session recordings. Members at the chosen level are notified when a recording is published."
      defaults={{ min_tier: 'vip', is_published: false }}
      fields={[
        { name: 'title', label: 'Title' },
        { name: 'description', label: 'Description', type: 'textarea' },
        { name: 'video_url', label: 'Recording', type: 'video', thumbnailField: 'thumbnail_url' },
        { name: 'thumbnail_url', label: 'Thumbnail', type: 'image' },
        dayField(days),
        { name: 'category', label: 'Category', half: true, placeholder: 'e.g. Live session, Demonstration' },
        { name: 'min_tier', type: 'tier', half: true },
        { name: 'duration_minutes', label: 'Duration (minutes)', type: 'number', half: true },
        { name: 'is_published', label: 'Published (members are notified)', type: 'checkbox' },
      ]}
      columns={[cols.title, cols.day, cols.tier, cols.published, ['Published', (r) => <span className="text-xs text-slate-500">{r.published_at ? formatDateTime(r.published_at) : '—'}</span>]]} />
  );
}

// ---------------------------------------------------------------- Resources

export function Resources() {
  const days = useProgramDays();
  return (
    <CrudManager endpoint="/admin/resources" title="Downloadable resources" transform={withProgram(days)}
      subtitle="PDFs, presentations, Word and Excel files, images and other training materials."
      defaults={{ min_tier: 'vip', is_published: true }}
      fields={[
        { name: 'title', label: 'Title' },
        { name: 'description', label: 'Description', type: 'textarea', rows: 3 },
        { name: 'file_url', label: 'File', type: 'document', typeField: 'file_type', hint: 'Upload a file (PDF, PowerPoint, Word, Excel, CSV, ZIP) or paste a link.' },
        { name: 'file_type', label: 'File type', half: true, placeholder: 'pdf' },
        dayField(days),
        { name: 'min_tier', type: 'tier', half: true },
        { name: 'is_published', label: 'Published', type: 'checkbox' },
      ]}
      columns={[cols.title, ['Type', (r) => <span className="uppercase">{r.file_type || '—'}</span>], cols.day, cols.tier, cols.published]} />
  );
}

// ---------------------------------------------------------------- Assignments and submissions

export function Assignments() {
  const days = useProgramDays();
  const subs = useApi(() => api('/admin/submissions'));
  const [review, setReview] = useState(null);
  const toast = useToast();

  const sendFeedback = async (e) => {
    e.preventDefault();
    try {
      await api(`/admin/submissions/${review.id}`, { method: 'PATCH', body: { feedback: review.feedback } });
      toast('Feedback sent to the member.');
      setReview(null);
      subs.reload();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  return (
    <div className="space-y-10">
      <CrudManager endpoint="/admin/assignments" title="Practical assignments" transform={withProgram(days)}
        subtitle="Assignments members complete during the program."
        defaults={{ min_tier: 'vip', is_published: true }}
        fields={[
          { name: 'title', label: 'Title' },
          { name: 'instructions', label: 'Instructions', type: 'textarea', rows: 6 },
          dayField(days),
          { name: 'due_at', label: 'Due', type: 'datetime', half: true },
          { name: 'min_tier', type: 'tier', half: true },
          { name: 'is_published', label: 'Published', type: 'checkbox' },
        ]}
        columns={[cols.title, cols.day, cols.tier, ['Submissions', (r) => r.submissions], cols.published]} />

      <section>
        <h2 className="mb-3 text-lg font-semibold text-slate-900">Submissions</h2>
        {subs.loading ? <PageLoader /> : subs.error ? <ErrorBox error={subs.error} /> : subs.data.items.length === 0 ? <EmptyState title="No submissions yet" /> : (
          <ul className="space-y-3">
            {subs.data.items.map((s) => (
              <li key={s.id} className="card p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-medium text-slate-900">{s.full_name} <span className="text-sm font-normal text-slate-500">· {s.assignment_title}</span></p>
                    <p className="text-xs text-slate-400">{timeAgo(s.submitted_at)}</p>
                  </div>
                  <div className="flex items-center gap-2"><StatusPill status={s.status === 'reviewed' ? 'success' : 'pending'} /><button className="btn btn-outline btn-sm" onClick={() => setReview({ ...s, feedback: s.feedback || '' })}>{s.feedback ? 'Edit feedback' : 'Review'}</button></div>
                </div>
                {s.content && <p className="mt-2 whitespace-pre-line text-sm text-slate-700">{s.content}</p>}
                {s.link_url && <a href={s.link_url} target="_blank" rel="noopener noreferrer" className="mt-1 block text-sm text-brand-blue underline">{s.link_url}</a>}
              </li>
            ))}
          </ul>
        )}
      </section>
      <Modal open={Boolean(review)} onClose={() => setReview(null)} title="Feedback"
        footer={<><button className="btn btn-outline" onClick={() => setReview(null)}>Cancel</button><button form="fb" className="btn btn-green">Send feedback</button></>}>
        {review && <form id="fb" onSubmit={sendFeedback}><textarea className="input" rows={6} required value={review.feedback} onChange={(e) => setReview({ ...review, feedback: e.target.value })} /></form>}
      </Modal>
    </div>
  );
}

// ---------------------------------------------------------------- Questions

export function Questions() {
  const { data, loading, error, reload } = useApi(() => api('/admin/questions'));
  const [answering, setAnswering] = useState(null);
  const toast = useToast();
  const send = async (e) => {
    e.preventDefault();
    try {
      await api(`/admin/questions/${answering.id}`, { method: 'PATCH', body: { answer: answering.answer } });
      toast('Answer sent. The member was notified.');
      setAnswering(null);
      reload();
    } catch (err) {
      toast(err.message, 'error');
    }
  };
  return (
    <div>
      <AdminTitle title="Member questions" subtitle="Questions members sent to the team. Unanswered questions are listed first." />
      {loading ? <PageLoader /> : error ? <ErrorBox error={error} onRetry={reload} /> : data.items.length === 0 ? <EmptyState title="No questions yet" /> : (
        <ul className="space-y-3">
          {data.items.map((q) => (
            <li key={q.id} className={`card p-4 ${q.answer ? '' : 'border-gold-300'}`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <p className="text-sm text-slate-500">{q.full_name} <TierBadge tier={q.tier} /> · {timeAgo(q.created_at)}</p>
                <button className="btn btn-outline btn-sm" onClick={() => setAnswering({ ...q, answer: q.answer || '' })}>{q.answer ? 'Edit answer' : 'Answer'}</button>
              </div>
              <p className="mt-2 font-medium text-slate-900">{q.question}</p>
              {q.answer && <p className="mt-2 whitespace-pre-line rounded-lg bg-blue-50 p-3 text-sm">{q.answer}</p>}
            </li>
          ))}
        </ul>
      )}
      <Modal open={Boolean(answering)} onClose={() => setAnswering(null)} title="Answer question"
        footer={<><button className="btn btn-outline" onClick={() => setAnswering(null)}>Cancel</button><button form="ans" className="btn btn-green">Send answer</button></>}>
        {answering && (
          <form id="ans" onSubmit={send} className="space-y-3">
            <p className="rounded-lg bg-slate-50 p-3 text-sm">{answering.question}</p>
            <textarea className="input" rows={6} required value={answering.answer} onChange={(e) => setAnswering({ ...answering, answer: e.target.value })} />
          </form>
        )}
      </Modal>
    </div>
  );
}
