import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Radio } from 'lucide-react';

/**
 * Live countdown to the program start date set by Super Admin. Uses the server clock offset
 * so a wrong device clock does not show the wrong time.
 */
export default function Countdown({ startAt, endAt, serverTime, label = 'Program starts in', dark = false, compact = false }) {
  const offset = useMemo(() => (serverTime ? new Date(serverTime).getTime() - Date.now() : 0), [serverTime]);
  const [now, setNow] = useState(() => Date.now() + offset);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() + offset), 1000);
    return () => clearInterval(t);
  }, [offset]);

  if (!startAt) {
    return <p className={dark ? 'text-slate-300' : 'text-slate-500'}>Dates will be announced soon.</p>;
  }

  const start = new Date(startAt).getTime();
  const end = endAt ? new Date(endAt).getTime() : null;

  if (now >= start && (!end || now <= end)) {
    return (
      <div className="inline-flex items-center gap-2 rounded-full bg-red-600 px-4 py-2 text-sm font-bold text-white shadow-lg">
        <Radio className="h-4 w-4 animate-pulse" /> THE PROGRAM IS LIVE NOW
      </div>
    );
  }
  if (end && now > end) {
    return (
      <div className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold ${dark ? 'bg-white/10 text-white' : 'bg-slate-100 text-slate-700'}`}>
        <CheckCircle2 className="h-4 w-4 text-brand-green" /> Program completed. Recordings are in the library.
      </div>
    );
  }

  const diff = Math.max(0, start - now);
  const parts = [
    ['Days', Math.floor(diff / 86_400_000)],
    ['Hours', Math.floor((diff / 3_600_000) % 24)],
    ['Minutes', Math.floor((diff / 60_000) % 60)],
    ['Seconds', Math.floor((diff / 1000) % 60)],
  ];

  return (
    <div>
      {label && <p className={`mb-2 text-xs font-semibold uppercase tracking-widest ${dark ? 'text-gold-300' : 'text-brand-blue'}`}>{label}</p>}
      <div className="flex gap-2 sm:gap-3" role="timer" aria-live="off">
        {parts.map(([name, value]) => (
          <div key={name} className={`text-center ${compact ? 'min-w-12' : 'min-w-16 sm:min-w-20'} rounded-xl px-2 py-2 ${dark ? 'bg-white/10 ring-1 ring-white/20 backdrop-blur' : 'bg-white ring-1 ring-slate-200'}`}>
            <div className={`${compact ? 'text-xl' : 'text-2xl sm:text-4xl'} font-extrabold tabular-nums ${dark ? 'text-white' : 'text-slate-900'}`}>{String(value).padStart(2, '0')}</div>
            <div className={`text-[10px] font-semibold uppercase tracking-wider ${dark ? 'text-slate-300' : 'text-slate-500'}`}>{name}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
