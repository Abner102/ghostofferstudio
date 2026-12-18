import { useState, useEffect } from 'react';
import { ChevronLeft, ChevronRight, CalendarPlus, Clock3, Radio } from 'lucide-react';
import { api } from '../../lib/api';
import { AdminTitle } from './adminKit';
import { useToast, ErrorBox, PageLoader } from '../../components/ui';

const path = '/admin/youtube-live';
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const zones = [...new Set([zone, 'UTC', 'Africa/Lagos', ...(Intl.supportedValuesOf?.('timeZone') || [])])];
const pad = (n) => String(n).padStart(2, '0');
const dayKey = (d) => [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join('-');
const localTime = (d) => dayKey(d) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
function blank(day) {
  const start = new Date(day + 'T18:00');
  if (day === dayKey(new Date()) && start.getTime() < Date.now()) {
    start.setHours(new Date().getHours() + 1, 0, 0, 0);
  }
  const end = new Date(start);
  end.setHours(end.getHours() + 1);
  return {
    title: '',
    description: '',
    youtube_url: '',
    audience: 'everyone',
    emails: '',
    start: localTime(start),
    end: localTime(end),
    time_zone: zone,
  };
}
const button = 'btn btn-sm btn-outline';
const labels = {
  everyone: 'All eligible members',
  free: 'Free members only',
  vip: 'VIP and VVIP',
  vvip: 'VVIP only',
  selected: 'Selected members',
};
function ScheduleCalendar({ items, day, pick }) {
  const [month, move] = useState(new Date());
  const year = month.getFullYear(),
    m = month.getMonth(),
    offset = new Date(year, m, 1).getDay();
  const counts = {};
  items
    .filter((r) => !['completed', 'cancelled'].includes(r.status))
    .forEach((r) => {
      const key = r.start.slice(0, 10);
      counts[key] = (counts[key] || 0) + 1;
    });
  return (
    <div className="card p-4">
      <div className="mb-3 flex items-center justify-between">
        <button aria-label="Previous month" className={button} onClick={() => move(new Date(year, m - 1, 1))}>
          <ChevronLeft size={15} />
        </button>
        <strong>{month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</strong>
        <button aria-label="Next month" className={button} onClick={() => move(new Date(year, m + 1, 1))}>
          <ChevronRight size={15} />
        </button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-xs">
        {'SMTWTFS'.split('').map((d, i) => (
          <span key={i} className="py-2 text-slate-500">
            {d}
          </span>
        ))}
        {Array.from({ length: offset + new Date(year, m + 1, 0).getDate() }, (_, i) => {
          if (i < offset) return <div key={i} />;
          const d = i - offset + 1,
            key = dayKey(new Date(year, m, d));
          return (
            <button
              key={i}
              onClick={() => pick(key)}
              aria-label={key}
              className={`relative rounded-lg py-3 font-semibold hover:ring-1 ${day === key ? 'bg-brand-blue text-white' : counts[key] ? 'bg-green-50 text-green-800' : 'bg-slate-50'}`}
            >
              {d}
              {counts[key] && <span className="absolute bottom-0.5 left-1/2 h-1 w-1 rounded-full bg-emerald-500" />}
            </button>
          );
        })}
      </div>
      <p className="mt-3 text-xs text-slate-500">
        Dots mark upcoming and active sessions in the time zone chosen for each event.
      </p>
    </div>
  );
}

export default function YoutubeScheduler() {
  const toast = useToast();
  const [data, setData] = useState(null),
    [error, fail] = useState(''),
    [day, pick] = useState(''),
    [filter, select] = useState('all');
  const [form, edit] = useState(null),
    [saving, lock] = useState(false);
  async function load() {
    try {
      setData(await api(path));
      fail('');
    } catch (e) {
      fail(e.message);
    }
  }
  useEffect(() => {
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, []);
  async function change(url, body, method) {
    lock(true);
    try {
      await api(path + url, { method, body });
      toast('Schedule updated.');
      edit(null);
      pick('');
      select('all');
      await load();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      lock(false);
    }
  }
  const startEdit = (r) => {
    edit(r ? { ...r, emails: r.emails.join(', ') } : blank(day || dayKey(new Date())));
    window.scrollTo(0, 0);
  };
  const bind = (key) => ({ value: form[key], onChange: (e) => edit({ ...form, [key]: e.target.value }) });
  if (!data) return error ? <ErrorBox error={error} onRetry={load} /> : <PageLoader />;
  const rows = data.items.filter(
    (x) =>
      (!day || x.start.startsWith(day)) &&
      (filter === 'all' || (filter === 'active' ? x.status === 'available' : filter === x.status)),
  );
  return (
    <>
      <AdminTitle
        title="YouTube Live Scheduler"
        subtitle="Paste a YouTube link, check the schedule and audience, then save. The countdown and player update automatically."
        actions={
          <button className="btn btn-green" onClick={() => startEdit()}>
            <CalendarPlus size={17} />
            Schedule video
          </button>
        }
      />
      <ErrorBox error={error} />
      {form && (
        <form
          className="card mb-6 grid gap-4 p-5 text-sm font-medium sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            const { title, description, youtube_url, start, end, time_zone, audience, emails, id } = form;
            change(
              id ? '/' + id : '',
              {
                title,
                description,
                youtube_url,
                start,
                end,
                time_zone,
                audience,
                emails: audience === 'selected' ? emails.split(/[,;\s]+/).filter(Boolean) : [],
              },
              id ? 'PUT' : 'POST',
            );
          }}
        >
          <h2 className="text-lg font-bold sm:col-span-2">{form.id ? 'Edit session' : 'New session'}</h2>
          <label>
            YouTube Live URL
            <input
              className="input mt-1"
              type="url"
              required
              placeholder="https://youtube.com/live/…"
              {...bind('youtube_url')}
            />
          </label>
          <label>
            Video title (optional)
            <input className="input mt-1" placeholder="Use the YouTube title" maxLength={200} {...bind('title')} />
          </label>
          <label className="sm:col-span-2">
            Description
            <textarea className="input mt-1" maxLength={4000} {...bind('description')} />
          </label>
          <label className="min-w-0">
            Start date and time
            <input className="input mt-1" required type="datetime-local" step="1" {...bind('start')} />
          </label>
          <label className="min-w-0">
            End date and time
            <input className="input mt-1" required type="datetime-local" step="1" {...bind('end')} />
          </label>
          <label className="min-w-0">
            Time zone
            <select className="input mt-1" {...bind('time_zone')}>
              {[...new Set([form.time_zone, ...zones])].map((z) => (
                <option key={z}>{z}</option>
              ))}
            </select>
          </label>
          <label className="min-w-0">
            Audience
            <select className="input mt-1" {...bind('audience')}>
              {Object.entries(labels).map(([k, v]) => (
                <option value={k} key={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          {form.audience === 'selected' && (
            <label className="sm:col-span-2">
              Member emails, separated by commas
              <textarea className="input mt-1" required {...bind('emails')} />
            </label>
          )}
          <div className="flex gap-2 sm:col-span-2">
            <button className="btn btn-green" disabled={saving}>
              Save schedule
            </button>
            <button className={button} type="button" onClick={() => edit(null)}>
              Discard
            </button>
          </div>
        </form>
      )}
      <div className="grid items-start gap-5 xl:grid-cols-[20rem_1fr]">
        <ScheduleCalendar
          items={data.items}
          day={day}
          pick={(key) => {
            pick(key);
            select('all');
          }}
        />
        <section className="min-w-0 space-y-3">
          <div className="flex flex-wrap gap-2">
            {['all', 'scheduled', 'active', 'completed', 'cancelled'].map((k) => (
              <button
                key={k}
                onClick={() => {
                  select(k);
                  pick('');
                }}
                className={`btn btn-sm capitalize ${filter === k && !day ? 'btn-green' : 'btn-outline'}`}
              >
                {k === 'scheduled' ? 'Upcoming' : k}
              </button>
            ))}
          </div>
          {day && (
            <button className={button} onClick={() => pick('')}>
              {day} ×
            </button>
          )}
          {!rows.length && <p className="card p-6 text-sm text-slate-500">No sessions in this view.</p>}
          {rows.map((r) => (
            <article key={r.id} className="card space-y-3 break-words p-5 text-sm">
              <div className="flex flex-wrap justify-between gap-2">
                <h2 className="min-w-0 text-lg font-bold">{r.title}</h2>
                <span className="flex items-center gap-1 rounded-lg bg-slate-100 px-2 py-1 text-xs font-bold uppercase">
                  <Radio size={14} />
                  {r.status}
                </span>
              </div>
              <p>{r.description}</p>
              {r.audience === 'selected' && (
                <details>
                  <summary className="cursor-pointer font-medium">Selected members ({r.emails.length})</summary>
                  {r.emails.join(', ')}
                </details>
              )}
              <p className="text-slate-600">
                <Clock3 size={15} className="mr-1 inline" />
                {r.start.replace('T', ' ')} – {r.end.replace('T', ' ')} · {r.time_zone}
              </p>
              <p>
                {labels[r.audience]} ·{' '}
                <a href={r.youtube_url} className="text-brand-blue underline" target="_blank" rel="noreferrer">
                  Review on YouTube
                </a>
              </p>
              {!['completed', 'cancelled'].includes(r.status) && (
                <div className="flex flex-wrap gap-2">
                  <button className={button} onClick={() => startEdit(r)}>
                    Edit schedule
                  </button>
                  <button
                    className={button}
                    disabled={saving}
                    onClick={() => change('/' + r.id + '/extend', { minutes: 15 }, 'POST')}
                  >
                    Extend 15 min
                  </button>
                  {r.status !== 'scheduled' && (
                    <button
                      className={button}
                      disabled={saving}
                      onClick={() =>
                        confirm('Remove the player and end this session now?') &&
                        change('/' + r.id + '/end', {}, 'POST')
                      }
                    >
                      End now
                    </button>
                  )}
                  <button
                    className={button + ' text-red-700'}
                    disabled={saving}
                    onClick={() => confirm('Cancel this session?') && change('/' + r.id + '/cancel', {}, 'POST')}
                  >
                    Cancel session
                  </button>
                </div>
              )}
            </article>
          ))}
        </section>
      </div>
    </>
  );
}
