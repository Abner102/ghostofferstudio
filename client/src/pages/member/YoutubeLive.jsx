import { useEffect, useRef, useState } from 'react';
import { CalendarDays, Youtube } from 'lucide-react';
import { api, API_URL, getToken } from '../../lib/api';

function Thumbnail({ item }) {
  const [src, set] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    let url;
    set('');
    fetch(API_URL + '/api/member/youtube-live/' + item.id + '/thumbnail', {
      headers: { Authorization: 'Bearer ' + getToken() },
      signal: controller.signal,
    })
      .then((r) => (r.ok ? r.blob() : null))
      .then((blob) => {
        if (blob && !controller.signal.aborted) {
          url = URL.createObjectURL(blob);
          set(url);
        }
      })
      .catch(() => {});
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [item.id, item.start_at, item.updated_at]);
  return (
    <div className="relative grid aspect-video w-full place-items-center overflow-hidden rounded-2xl bg-blue-950">
      <Youtube className="text-red-500" size={48} />
      {src && <img className="absolute inset-0 h-full w-full object-cover" alt="" src={src} />}
    </div>
  );
}

// Keep the standard embed usable even when a browser blocks the optional player script.
let playerReady;
function loadPlayer() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (!playerReady) {
    playerReady = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      const timeout = setTimeout(reject, 10000);
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = () => {
        clearTimeout(timeout);
        reject();
      };
      script.onload = () => {
        window.YT?.ready?.(() => {
          clearTimeout(timeout);
          resolve(window.YT);
        });
      };
      document.head.appendChild(script);
    }).catch(() => {
      playerReady = null;
      return null;
    });
  }
  return playerReady;
}

function SessionPlayer({ videoId, title }) {
  const container = useRef(null);
  const [live, setLive] = useState(false);
  useEffect(() => {
    const node = container.current;
    const frame = document.createElement('iframe');
    frame.src =
      'https://www.youtube-nocookie.com/embed/' +
      videoId +
      '?enablejsapi=1&origin=' +
      encodeURIComponent(window.location.origin);
    frame.title = title;
    frame.className = 'aspect-video w-full rounded-xl border-0';
    frame.allow = 'encrypted-media; picture-in-picture; fullscreen';
    frame.allowFullscreen = true;
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    node.appendChild(frame);

    let stopped = false,
      player,
      poll;
    function refresh() {
      if (stopped) return;
      try {
        // An optional player signal. A playing recording, expired stream, or
        // scheduled premiere alone is never enough evidence for the badge.
        const data = player?.getVideoData?.();
        setLive(data?.video_id === videoId && data.isLive === true && player.getPlayerState() === 1);
      } catch {
        setLive(false);
      }
    }
    function clear() {
      if (!stopped) setLive(false);
    }
    loadPlayer()
      .then((YT) => {
        if (stopped || !YT) return;
        player = new YT.Player(frame, {
          events: {
            onReady: () => {
              if (!stopped) {
                refresh();
                clearInterval(poll);
                poll = setInterval(refresh, 2000);
              }
            },
            onStateChange: ({ data }) => (data === 1 ? refresh() : clear()),
            onError: clear,
          },
        });
      })
      .catch(clear);
    return () => {
      stopped = true;
      clearInterval(poll);
      player?.destroy?.();
      node.replaceChildren();
    };
  }, [videoId, title]);
  return (
    <>
      <span
        role="status"
        className={`absolute right-5 top-5 sm:right-7 sm:top-7 rounded-full px-3 py-1 text-xs font-bold ${live ? 'bg-red-600' : 'bg-white/15'}`}
      >
        {live ? 'LIVE NOW' : 'Available'}
      </span>
      <div ref={container} />
    </>
  );
}

export default function YoutubeLive() {
  const [items, set] = useState([]),
    [now, time] = useState(0);
  useEffect(() => {
    let offset = 0,
      timer,
      stopped = false,
      current;
    const clock = () => performance.now() + offset;
    async function load() {
      clearTimeout(timer);
      current?.abort();
      const controller = new AbortController();
      current = controller;
      const timeout = setTimeout(() => controller.abort(), 8000);
      let delay = 15000;
      const started = performance.now();
      try {
        const data = await api('/member/youtube-live', { signal: controller.signal });
        if (current !== controller || stopped) return;
        offset = Date.parse(data.server_time) - (started + performance.now()) / 2;
        set(data.items);
        time(clock());
        for (const item of data.items) {
          const transition = Date.parse(item.youtube_id ? item.end_at : item.start_at) - clock();
          if (transition > 0) delay = Math.min(delay, transition + 60);
          else if (!item.youtube_id) delay = 500;
        }
      } catch {
        if (current === controller && !stopped) {
          set([]);
          delay = 5000;
        }
      } finally {
        clearTimeout(timeout);
        if (!stopped && current === controller) timer = setTimeout(load, delay);
      }
    }
    load();
    const tick = setInterval(() => time(clock()), 500);
    document.addEventListener('visibilitychange', load);
    window.addEventListener('online', load);
    return () => {
      stopped = true;
      clearTimeout(timer);
      clearInterval(tick);
      current?.abort();
      document.removeEventListener('visibilitychange', load);
      window.removeEventListener('online', load);
    };
  }, []);
  const visible = items.filter((x) => Date.parse(x.end_at) > now);
  if (!visible.length) return null;
  return (
    <section aria-label="YouTube Live" className="space-y-4">
      {visible.map((item) => {
        const seconds = Math.max(0, Math.ceil((Date.parse(item.start_at) - now) / 1000));
        const units = [
          Math.floor(seconds / 86400),
          Math.floor(seconds / 3600) % 24,
          Math.floor(seconds / 60) % 60,
          seconds % 60,
        ];
        return (
          <article
            key={item.id}
            className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-slate-950 via-blue-950 to-slate-900 p-5 text-white shadow-lg sm:p-7"
          >
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 font-semibold">
                <Youtube className="text-red-400" />
                {item.youtube_id ? 'YouTube Live' : 'Upcoming YouTube Live'}
              </h2>
            </div>
            <div className={item.youtube_id ? 'space-y-5' : 'grid items-center gap-5 md:grid-cols-[2fr_3fr]'}>
              {!item.youtube_id && <Thumbnail item={item} />}
              <div className="min-w-0 space-y-3 break-words">
                <h3 className="text-2xl font-bold">{item.title}</h3>
                <p className="whitespace-pre-wrap text-sm text-blue-100">{item.description}</p>
                <p className="text-sm text-blue-100">
                  <CalendarDays size={16} className="mr-1 inline" />
                  {new Date(item.start_at).toLocaleString(undefined, { dateStyle: 'full', timeStyle: 'long' })}
                </p>
                {!item.youtube_id &&
                  (seconds ? (
                    <div>
                      <p className="mb-2 text-xs font-bold uppercase tracking-widest text-blue-200">
                        Your next live session
                      </p>
                      <div className="grid grid-cols-4 gap-2">
                        {units.map((v, i) => (
                          <div key={i} className="rounded-xl border border-white/10 bg-white/10 py-3 text-center">
                            <strong className="block text-2xl tabular-nums sm:text-3xl">
                              {String(v).padStart(2, '0')}
                            </strong>
                            <span className="text-[11px] text-blue-100">
                              {['Days', 'Hours', 'Minutes', 'Seconds'][i]}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <p>Checking availability…</p>
                  ))}
              </div>
              {item.youtube_id && <SessionPlayer key={item.youtube_id} videoId={item.youtube_id} title={item.title} />}
            </div>
          </article>
        );
      })}
    </section>
  );
}
