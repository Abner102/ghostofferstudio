// Member "Video lessons": scheduled content with live countdowns. The server decides what is
// available; this page only shows it and asks the server again the moment a countdown ends.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarClock, CheckCircle2, Clock, Layers, Lock, PlayCircle, TimerOff } from 'lucide-react';
import { api } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { ErrorBox, Modal, PageLoader, Spinner, useToast } from '../../components/ui';
import VideoPlayer from '../../components/VideoPlayer';

const pad = (n) => String(n).padStart(2, '0');

/** DAYS : HOURS : MINUTES : SECONDS until `target`, using the server clock. Calls onDone once at zero. */
export function ReleaseCountdown({ target, offset, onDone, dark = false }) {
  const [now, setNow] = useState(() => Date.now() + offset);
  const fired = useRef(false);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() + offset), 1000);
    return () => clearInterval(t);
  }, [offset]);
  const diff = Math.max(0, new Date(target).getTime() - now);
  useEffect(() => {
    if (diff === 0 && !fired.current) {
      fired.current = true;
      onDone?.();
    }
  }, [diff, onDone]);
  const parts = [
    ['DAYS', Math.floor(diff / 86_400_000)], ['HOURS', Math.floor((diff / 3_600_000) % 24)],
    ['MINUTES', Math.floor((diff / 60_000) % 60)], ['SECONDS', Math.floor((diff / 1000) % 60)],
  ];
  if (diff === 0) return <p className="flex items-center gap-2 text-sm font-semibold text-brand-green"><Spinner className="h-4 w-4" /> Unlocking…</p>;
  return (
    <div className="flex items-center gap-1 tabular-nums" role="timer" aria-label="Time until release">
      {parts.map(([label, value], i) => (
        <div key={label} className="flex items-center gap-1">
          {i > 0 && <span className={dark ? 'text-slate-500' : 'text-slate-300'}>:</span>}
          <div className={`min-w-12 rounded-lg px-2 py-1 text-center ${dark ? 'bg-white/10 text-white' : 'bg-slate-900 text-white'}`}>
            <div className="text-lg font-bold leading-tight">{pad(value)}</div>
            <div className="text-[9px] font-semibold tracking-widest text-gold-300">{label}</div>
          </div>
        </div>
      ))}
    </div>
  );
}

/** Loads /member/content, keeps the server clock offset, and refreshes every minute. */
export function useMemberContent() {
  const [state, setState] = useState({ data: null, loading: true, error: null });
  const load = useCallback(async () => {
    try {
      const data = await api('/member/content');
      setState({ data: { ...data, offset: new Date(data.serverTime).getTime() - Date.now() }, loading: false, error: null });
    } catch (error) {
      setState((s) => ({ ...s, loading: false, error }));
    }
  }, []);
  useEffect(() => {
    load();
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, [load]);
  // When a countdown hits zero, ask the server; retry briefly in case the clocks differ by a second.
  const reloadSoon = useCallback(() => {
    load();
    setTimeout(load, 2500);
  }, [load]);
  return { ...state, reload: load, reloadSoon };
}

function Thumb({ item, children }) {
  return (
    <div className="relative aspect-video overflow-hidden rounded-xl bg-gradient-to-br from-slate-800 to-slate-900">
      {(item.thumbnail_url || item.cover_url) && <img src={item.thumbnail_url || item.cover_url} alt="" className="h-full w-full object-cover" loading="lazy" />}
      {children}
    </div>
  );
}

function Meta({ item }) {
  return (
    <p className="text-xs font-medium text-slate-500">
      {item.series_title ? `${item.series_title}${item.lesson_number ? ` · Lesson ${item.lesson_number}` : ''}` : item.lesson_number ? `Lesson ${item.lesson_number}` : item.category || 'Video lesson'}
    </p>
  );
}

const SECTIONS = [
  ['available', 'Available now', PlayCircle],
  ['scheduled', 'Coming soon', CalendarClock],
  ['locked', 'Locked content', Lock],
  ['expired', 'Expired content', TimerOff],
];

export default function VideoLessons() {
  const { data, loading, error, reload, reloadSoon } = useMemberContent();
  const [open, setOpen] = useState(null);
  const [series, setSeries] = useState('');
  if (loading) return <PageLoader />;
  if (error && !data) return <ErrorBox error={error} onRetry={reload} />;

  const items = series ? data.items.filter((i) => i.series_id === series) : data.items;
  const by = (phase) => items.filter((i) => (phase === 'locked' ? ['locked', 'paused'].includes(i.phase) : i.phase === phase));
  const scheduled = by('scheduled').sort((a, b) => new Date(a.release_at) - new Date(b.release_at));
  const progressItems = data.items.filter((i) => i.progress);

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-slate-900">Video lessons</h1>
        <p className="mt-1 text-sm text-slate-600">New lessons unlock automatically at their release time. Times are shown in the lesson's time zone.</p>
      </div>

      {data.series.length > 0 && (
        <section className="mb-8">
          <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold text-slate-900"><Layers className="h-5 w-5" /> Video series</h2>
          <div className="flex gap-3 overflow-x-auto pb-2">
            <button onClick={() => setSeries('')} className={`shrink-0 rounded-xl border px-4 py-3 text-left text-sm ${!series ? 'border-brand-green bg-green-50' : 'border-slate-200 bg-white'}`}>
              <p className="font-semibold text-slate-900">All lessons</p><p className="text-xs text-slate-500">{data.items.length} videos</p>
            </button>
            {data.series.map((s) => (
              <button key={s.id} onClick={() => setSeries(s.id)} className={`shrink-0 rounded-xl border px-4 py-3 text-left text-sm ${series === s.id ? 'border-brand-green bg-green-50' : 'border-slate-200 bg-white'}`}>
                <p className="font-semibold text-slate-900">{s.title}</p>
                <p className="text-xs text-slate-500">{s.available} of {s.lessons} available{s.completed ? ` · ${s.completed} completed` : ''}{s.paused ? ' · paused' : ''}</p>
                <div className="mt-2 h-1.5 w-40 overflow-hidden rounded-full bg-slate-100"><div className="h-full bg-brand-green" style={{ width: `${Math.round((s.completed / s.lessons) * 100)}%` }} /></div>
              </button>
            ))}
          </div>
        </section>
      )}

      {!items.length && <div className="card p-10 text-center text-sm text-slate-500">No video lessons have been shared with you yet.</div>}

      {SECTIONS.map(([phase, title, Icon]) => {
        const list = phase === 'scheduled' ? scheduled : by(phase);
        if (!list.length) return null;
        return (
          <section key={phase} className="mb-10">
            <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold text-slate-900"><Icon className="h-5 w-5" /> {title} <span className="text-sm font-normal text-slate-500">({list.length})</span></h2>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {list.map((item) => <LessonCard key={item.id} item={item} offset={data.offset} onOpen={() => setOpen(item)} onReleased={reloadSoon} />)}
            </div>
          </section>
        );
      })}

      {progressItems.length > 0 && (
        <section className="mb-10">
          <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold text-slate-900"><CheckCircle2 className="h-5 w-5" /> My learning progress</h2>
          <div className="card divide-y divide-slate-100">
            {progressItems.map((i) => (
              <div key={i.id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
                <div className="min-w-0"><p className="font-medium text-slate-900">{i.title}</p><Meta item={i} /></div>
                {i.progress.source === 'player' ? (
                  <div className="flex items-center gap-3">
                    <div className="h-2 w-32 overflow-hidden rounded-full bg-slate-100"><div className="h-full bg-brand-green" style={{ width: `${i.progress.progress_pct || 0}%` }} /></div>
                    <span className="w-24 text-xs text-slate-600">{i.progress.completed_at ? 'Completed' : `${i.progress.progress_pct || 0}% watched`}</span>
                  </div>
                ) : <span className="text-xs text-slate-500">Opened {formatDateTime(i.progress.opened_at)}</span>}
              </div>
            ))}
          </div>
        </section>
      )}

      <PlayerModal item={open} onClose={() => setOpen(null)} onChanged={reload} />
    </div>
  );
}

function LessonCard({ item, offset, onOpen, onReleased }) {
  const p = item.phase;
  return (
    <div className={`card flex flex-col overflow-hidden ${p === 'expired' ? 'opacity-75' : ''}`}>
      <Thumb item={item}>
        <div className="absolute inset-0 flex items-center justify-center bg-slate-900/30">
          {p === 'available' && <button onClick={onOpen} className="rounded-full bg-white/90 p-3 text-slate-900 shadow-lg hover:bg-white" aria-label={`Play ${item.title}`}><PlayCircle className="h-8 w-8" /></button>}
          {p === 'scheduled' && <span className="inline-flex items-center gap-1 rounded-full bg-slate-900/80 px-3 py-1 text-xs font-bold tracking-wider text-gold-300"><Lock className="h-3.5 w-3.5" /> LOCKED</span>}
          {(p === 'locked' || p === 'paused') && <span className="inline-flex items-center gap-1 rounded-full bg-slate-900/80 px-3 py-1 text-xs font-bold tracking-wider text-white"><Lock className="h-3.5 w-3.5" /> LOCKED</span>}
          {p === 'expired' && <span className="rounded-full bg-slate-900/80 px-3 py-1 text-xs font-bold tracking-wider text-white">EXPIRED</span>}
        </div>
        {p === 'available' && <span className="absolute left-2 top-2 rounded-full bg-brand-green px-2 py-0.5 text-[10px] font-bold tracking-wider text-white">AVAILABLE</span>}
      </Thumb>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <Meta item={item} />
        <h3 className="font-semibold text-slate-900">{item.title}</h3>
        {item.description && <p className="line-clamp-3 text-sm text-slate-600">{item.description}</p>}
        <div className="mt-auto pt-2">
          {p === 'scheduled' && (
            <>
              <p className="mb-2 flex items-center gap-1 text-xs text-slate-600"><CalendarClock className="h-3.5 w-3.5" /> Releases {item.release_label}</p>
              <ReleaseCountdown target={item.release_at} offset={offset} onDone={onReleased} />
            </>
          )}
          {p === 'available' && (
            <div className="flex items-center justify-between gap-2">
              <button className="btn btn-green btn-sm" onClick={onOpen}><PlayCircle className="h-4 w-4" /> Watch</button>
              {item.expires_at && <span className="flex items-center gap-1 text-xs text-amber-700"><Clock className="h-3.5 w-3.5" /> Until {formatDateTime(item.expires_at)}</span>}
            </div>
          )}
          {p === 'paused' && <p className="text-xs text-slate-500">The release date will be announced soon.</p>}
          {p === 'locked' && <p className="text-xs text-slate-500">This lesson is temporarily locked.</p>}
          {p === 'expired' && <p className="text-xs font-semibold text-slate-600">THIS CONTENT IS NO LONGER AVAILABLE.</p>}
          {item.progress?.completed_at && <p className="mt-2 flex items-center gap-1 text-xs text-green-700"><CheckCircle2 className="h-3.5 w-3.5" /> Completed</p>}
        </div>
      </div>
    </div>
  );
}

function PlayerModal({ item, onClose, onChanged }) {
  const [state, setState] = useState({ loading: false, error: null, playback: null });
  const toast = useToast();
  useEffect(() => {
    if (!item) return;
    setState({ loading: true, error: null, playback: null });
    api(`/member/content/${item.id}/play`)
      .then((r) => setState({ loading: false, error: null, playback: r.playback }))
      .catch((error) => { setState({ loading: false, error, playback: null }); onChanged(); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item?.id]);
  const onProgress = useMemo(() => (item ? (pct) => {
    api(`/member/content/${item.id}/progress`, { method: 'POST', body: { progressPct: pct } })
      .then(() => { if (pct >= 90) { toast('Lesson completed.'); onChanged(); } })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  } : null), [item?.id]);

  return (
    <Modal open={!!item} onClose={() => { onClose(); onChanged(); }} title={item?.title || ''} wide>
      {state.loading && <PageLoader label="Opening lesson…" />}
      {state.error && <ErrorBox error={state.error} />}
      {state.playback && (
        <>
          <VideoPlayer url={state.playback.url} poster={item.thumbnail_url} title={item.title}
            onProgress={state.playback.kind === 'upload' ? onProgress : undefined} />
          {item.description && <p className="mt-4 whitespace-pre-line text-sm text-slate-700">{item.description}</p>}
          {state.playback.kind === 'external' && <p className="mt-3 text-xs text-slate-500">This video is hosted on {state.playback.provider === 'google_drive' ? 'Google Drive' : state.playback.provider}.</p>}
        </>
      )}
    </Modal>
  );
}

/** Small dashboard block: the next lessons coming up, with countdowns. */
export function UpcomingLessons() {
  const { data, reloadSoon } = useMemberContent();
  if (!data) return null;
  const next = data.items.filter((i) => i.phase === 'scheduled').sort((a, b) => new Date(a.release_at) - new Date(b.release_at)).slice(0, 2);
  const fresh = data.items.filter((i) => i.phase === 'available' && !i.progress).slice(0, 2);
  if (!next.length && !fresh.length) return null;
  return (
    <section className="card p-5">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-lg font-semibold text-slate-900">Video lessons</h2>
        <Link to="/dashboard/lessons" className="text-sm font-semibold text-brand-blue">See all</Link>
      </div>
      <div className="space-y-4">
        {fresh.map((i) => (
          <Link key={i.id} to="/dashboard/lessons" className="flex items-center gap-3 rounded-xl bg-green-50 p-3">
            <PlayCircle className="h-8 w-8 shrink-0 text-brand-green" />
            <div className="min-w-0"><p className="text-xs font-bold tracking-wider text-green-700">AVAILABLE NOW</p><p className="truncate font-medium text-slate-900">{i.title}</p></div>
          </Link>
        ))}
        {next.map((i) => (
          <div key={i.id} className="rounded-xl border border-slate-200 p-3">
            <p className="text-xs font-bold tracking-wider text-slate-500">COMING SOON · {i.release_label}</p>
            <p className="mb-2 font-medium text-slate-900">{i.title}</p>
            <ReleaseCountdown target={i.release_at} offset={data.offset} onDone={reloadSoon} />
          </div>
        ))}
      </div>
    </section>
  );
}
