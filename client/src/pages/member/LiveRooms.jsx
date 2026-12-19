// Live rooms: YouTube live inside the dashboard and/or a button to a meeting room.
// The server decides which rooms a member sees and only sends links while a room is open.
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import YoutubeLive from './YoutubeLive';
import { ArrowRight, CalendarClock, ExternalLink, Lock, Radio, Users } from 'lucide-react';
import { api } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { EmptyState, ErrorBox, PageLoader } from '../../components/ui';

const GROUP = { everyone: 'Everyone', free: 'Free members', vip: 'VIP', vvip: 'VVIP' };

export const LiveBadge = () => (
  <span className="inline-flex items-center gap-1 rounded-full bg-red-600 px-2 py-0.5 text-xs font-bold text-white"><Radio className="h-3 w-3 animate-pulse" /> LIVE</span>
);

/** Loads the rooms and checks again every 20 seconds, without reloading a video that is playing. */
export function useLiveRooms(every = 20_000) {
  const [rooms, setRooms] = useState(null);
  const [error, setError] = useState(null);
  const load = useCallback(() => api('/member/live').then((r) => { setRooms(r.rooms); setError(null); }).catch(setError), []);
  useEffect(() => {
    load();
    const t = setInterval(() => { if (!document.hidden) load(); }, every);
    return () => clearInterval(t);
  }, [load, every]);
  return { rooms, error, reload: load };
}

function YouTubeLive({ id, title, chat }) {
  const host = window.location.hostname;
  return (
    <div className={chat ? 'grid gap-4 lg:grid-cols-3' : ''}>
      <div className={chat ? 'lg:col-span-2' : ''}>
        <div className="aspect-video w-full overflow-hidden rounded-2xl bg-black shadow-lg">
          <iframe src={`https://www.youtube-nocookie.com/embed/${id}?rel=0&playsinline=1`} title={title} className="h-full w-full"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
        </div>
        {/* YouTube does not offer its chat box inside websites on phones, so phones get a link. */}
        {chat && <div className="mt-3 lg:hidden"><a href={`https://www.youtube.com/watch?v=${id}`} target="_blank" rel="noopener noreferrer" className="btn btn-outline btn-sm">Chat on YouTube <ExternalLink className="h-3.5 w-3.5" /></a></div>}
      </div>
      {chat && (
        <div className="hidden min-h-[420px] overflow-hidden rounded-2xl border border-slate-200 bg-white lg:block">
          <iframe src={`https://www.youtube.com/live_chat?v=${id}&embed_domain=${host}`} title={`${title} chat`} className="h-full w-full" referrerPolicy="strict-origin-when-cross-origin" />
        </div>
      )}
    </div>
  );
}

function Room({ room }) {
  return (
    <section className={`card p-5 sm:p-6 ${room.is_live && !room.locked ? 'ring-2 ring-red-500/60' : ''}`}>
      <div className="mb-4">
        <p className="flex flex-wrap items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
          {room.is_live && <LiveBadge />} <span className="inline-flex items-center gap-1"><Users className="h-3.5 w-3.5" /> {GROUP[room.key]}</span>
        </p>
        <h2 className="mt-2 text-xl font-bold text-slate-900">{room.title}</h2>
        {room.description && <p className="mt-1 whitespace-pre-line text-sm text-slate-600">{room.description}</p>}
      </div>
      {room.locked ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 p-4">
          <p className="flex items-center gap-2 text-sm text-slate-700"><Lock className="h-4 w-4 text-gold-500" /> This room is for {GROUP[room.key]} members{room.start_at && !room.is_live ? `. Starts ${formatDateTime(room.start_at)}` : ''}.</p>
          <Link to="/dashboard/upgrade" className="btn btn-gold btn-sm">Upgrade to join</Link>
        </div>
      ) : room.is_live ? (
        <div className="space-y-4">
          {room.youtube_id && <YouTubeLive key={room.youtube_id} id={room.youtube_id} title={room.title} chat={room.show_chat} />}
          {room.room_url && <a href={room.room_url} target="_blank" rel="noopener noreferrer" className="btn btn-green">{room.room_label || 'Join the room'} <ExternalLink className="h-4 w-4" /></a>}
        </div>
      ) : (
        <p className="flex items-center gap-2 rounded-xl bg-blue-50 p-4 text-sm text-slate-700"><CalendarClock className="h-4 w-4 text-brand-blue" />
          {new Date(room.start_at) > new Date() ? `Starts ${formatDateTime(room.start_at)}.` : 'Starting soon.'} This page opens the live by itself.</p>
      )}
    </section>
  );
}

export default function LiveRooms() {
  const { rooms, error, reload } = useLiveRooms();
  if (!rooms) return error ? <ErrorBox error={error} onRetry={reload} /> : <PageLoader />;
  return (
    <div>
      <div className="mb-6">
        <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900"><Radio className="h-6 w-6 text-red-600" /> Live</h1>
        <p className="mt-1 text-sm text-slate-600">Join our live sessions here.</p>
      </div>
      <YoutubeLive />
      {rooms.length === 0 ? <EmptyState icon={Radio} title="No other live rooms" text="Additional meeting rooms will appear here when scheduled." />
        : <div className="space-y-6">{rooms.map((r) => <Room key={r.key} room={r} />)}</div>}
    </div>
  );
}

/** On the dashboard: a banner while a room this member can enter is open. */
export function LiveBanner() {
  const { rooms } = useLiveRooms(60_000);
  const live = (rooms || []).filter((r) => r.is_live && !r.locked);
  if (!live.length) return null;
  return (
    <Link to="/dashboard/live" className="flex items-center justify-between gap-4 rounded-2xl bg-gradient-to-r from-red-600 to-rose-700 p-4 text-white shadow-lg sm:p-5">
      <span className="flex min-w-0 items-center gap-3"><Radio className="h-6 w-6 shrink-0 animate-pulse" /><span className="min-w-0"><span className="block text-xs font-bold uppercase tracking-widest text-white/80">Live now</span><span className="block truncate font-semibold">{live.map((r) => r.title).join(' · ')}</span></span></span>
      <span className="flex shrink-0 items-center gap-1 text-sm font-semibold">Join <ArrowRight className="h-4 w-4" /></span>
    </Link>
  );
}
