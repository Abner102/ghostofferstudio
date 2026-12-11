// Live rooms: one for Everyone, Free, VIP and VVIP. Add the links, then open the room when you go live.
import { useState } from 'react';
import { Crown, ExternalLink, Gem, Radio, Save, Sparkles, Square, Users } from 'lucide-react';
import { api } from '../../lib/api';
import { fromLocalInput, toLocalInput } from '../../lib/format';
import { ErrorBox, Field, Modal, Notice, PageLoader, Spinner, Toggle, useApi, useToast } from '../../components/ui';
import { AdminTitle } from './adminKit';

const ROOMS = {
  everyone: { name: 'Everyone', who: 'Free, VIP and VVIP members can join', icon: Users, tone: 'from-slate-700 to-slate-900' },
  free: { name: 'Free', who: 'Free members only', icon: Sparkles, tone: 'from-sky-500 to-blue-700' },
  vip: { name: 'VIP', who: 'VIP and VVIP members. Free members see it locked', icon: Crown, tone: 'from-amber-400 to-amber-600' },
  vvip: { name: 'VVIP', who: 'VVIP members only', icon: Gem, tone: 'from-fuchsia-500 to-purple-700' },
};

function RoomCard({ room, onChange }) {
  const meta = ROOMS[room.room_key];
  const Icon = meta.icon;
  const [form, setForm] = useState(() => ({
    title: room.title, description: room.description || '', youtube_url: room.youtube_url || '', room_url: room.room_url || '',
    room_label: room.room_label || '', start_at: toLocalInput(room.start_at), show_chat: room.show_chat,
  }));
  const [busy, setBusy] = useState(null);
  const [opening, setOpening] = useState(null); // { notify, email }
  const toast = useToast();
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const run = async (name, fn) => {
    setBusy(name);
    try { await fn(); } catch (err) { toast(err.details ? Object.values(err.details)[0] || err.message : err.message, 'error'); } finally { setBusy(null); }
  };
  const put = async () => {
    const r = await api(`/admin/live-rooms/${room.room_key}`, { method: 'PUT', body: { ...form, start_at: fromLocalInput(form.start_at) } });
    onChange(r.item);
  };
  const save = (e) => { e.preventDefault(); run('save', async () => { await put(); toast(`${meta.name} room saved.`); }); };
  const open = () => run('open', async () => {
    await put(); // what is typed in the form is what opens
    const r = await api(`/admin/live-rooms/${room.room_key}/open`, { method: 'POST', body: opening });
    onChange(r.item);
    setOpening(null);
    toast(`${meta.name} room is open. Members can join now.`);
  });
  const close = () => {
    if (!window.confirm(`Close the ${meta.name} room? Members can no longer see the links.`)) return;
    run('close', async () => {
      const r = await api(`/admin/live-rooms/${room.room_key}/close`, { method: 'POST' });
      onChange(r.item);
      setForm((f) => ({ ...f, start_at: '' }));
      toast(`${meta.name} room closed.`);
    });
  };
  const hasLink = Boolean(form.youtube_url.trim() || form.room_url.trim());

  return (
    <form onSubmit={save} className={`card flex flex-col p-5 ${room.is_live ? 'ring-2 ring-red-500' : ''}`}>
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className={`inline-flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br text-white ${meta.tone}`}><Icon className="h-5 w-5" /></span>
          <div><h2 className="font-semibold text-slate-900">{meta.name}</h2><p className="text-xs text-slate-500">{meta.who}</p></div>
        </div>
        <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${room.is_live ? 'bg-red-600 text-white' : 'bg-slate-100 text-slate-600'}`}>{room.is_live ? 'LIVE' : 'Closed'}</span>
      </div>
      <div className="flex-1 space-y-4">
        <Field label="Title"><input className="input" required minLength={2} maxLength={150} value={form.title} onChange={set('title')} /></Field>
        <Field label="YouTube live link" hint="On YouTube press Share, then copy the link. Members watch it inside the website."><input type="url" className="input" placeholder="https://youtube.com/live/…" value={form.youtube_url} onChange={set('youtube_url')} /></Field>
        {form.youtube_url && <Toggle checked={form.show_chat} onChange={(v) => setForm((f) => ({ ...f, show_chat: v }))} label="Show the YouTube chat next to the video" />}
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="sm:col-span-2"><Field label="Room link (optional)" hint="Zoom, Google Meet, WhatsApp…"><input type="url" className="input" placeholder="https://" value={form.room_url} onChange={set('room_url')} /></Field></div>
          <Field label="Button text"><input className="input" maxLength={60} placeholder="Join the room" value={form.room_label} onChange={set('room_label')} /></Field>
        </div>
        <Field label="Message (optional)"><textarea className="input" rows={2} maxLength={2000} value={form.description} onChange={set('description')} /></Field>
        <Field label="Start time (optional)" hint="Members see when it starts. You still press Go live yourself."><input type="datetime-local" className="input" value={form.start_at} onChange={set('start_at')} /></Field>
      </div>
      <div className="mt-5 flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4">
        <button className="btn btn-outline" disabled={!!busy}>{busy === 'save' ? <Spinner className="h-4 w-4" /> : <Save className="h-4 w-4" />} Save</button>
        {room.is_live
          ? <button type="button" className="btn btn-danger" disabled={!!busy} onClick={close}>{busy === 'close' ? <Spinner className="h-4 w-4" /> : <Square className="h-4 w-4" />} Close room</button>
          : <button type="button" className="btn btn-green" disabled={!!busy || !hasLink} onClick={() => setOpening({ notify: true, email: false })}><Radio className="h-4 w-4" /> Go live</button>}
      </div>
      <Modal open={Boolean(opening)} onClose={() => setOpening(null)} title={`Open the ${meta.name} room?`}
        footer={<><button type="button" className="btn btn-outline" onClick={() => setOpening(null)}>Cancel</button><button type="button" className="btn btn-green" disabled={!!busy} onClick={open}>{busy === 'open' ? <Spinner className="h-4 w-4" /> : <Radio className="h-4 w-4" />} Go live</button></>}>
        {opening && (
          <div className="space-y-4">
            <p className="text-sm text-slate-600">{meta.who}.</p>
            <div><Toggle checked={opening.notify} onChange={(v) => setOpening((o) => ({ ...o, notify: v }))} label="Send a push notification" /></div>
            <div><Toggle checked={opening.email} onChange={(v) => setOpening((o) => ({ ...o, email: v }))} label="Also send an email" /></div>
            <p className="text-xs text-slate-500">With either one on, members also see it in their dashboard notifications.</p>
          </div>
        )}
      </Modal>
    </form>
  );
}

export default function AdminLive() {
  const { data, loading, error, reload, setData } = useApi(() => api('/admin/live-rooms'));
  if (loading) return <PageLoader />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const update = (item) => setData((d) => ({ items: d.items.map((r) => (r.room_key === item.room_key ? item : r)) }));
  return (
    <div>
      <AdminTitle title="Live rooms" subtitle="Add your YouTube live or a room link for each group, then press Go live."
        actions={<a href="/dashboard/live" target="_blank" rel="noopener noreferrer" className="btn btn-outline"><ExternalLink className="h-4 w-4" /> See the Live page</a>} />
      <div className="mb-6"><Notice>For Free, VIP and VVIP lives, set the YouTube video to <strong>Unlisted</strong>. The website hides it from other members, but anyone who gets the YouTube link itself can still watch.</Notice></div>
      <div className="grid gap-6 xl:grid-cols-2">{data.items.map((r) => <RoomCard key={r.room_key} room={r} onChange={update} />)}</div>
    </div>
  );
}
