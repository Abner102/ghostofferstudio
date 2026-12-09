// Every feature of the platform as a card: open ones link to their page, locked ones show what an
// upgrade unlocks. Lock status comes from the server; locked cards never carry a link.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BookOpen, CalendarDays, CheckCircle2, Clapperboard, ClipboardList, Clock, Crown, Film, FolderDown, Gem, Gift, HelpCircle,
  Lock, MessageCircle, PlayCircle, Radio, Rocket, ShieldCheck, Sparkles, Star, Users, Wrench,
} from 'lucide-react';
import { api } from '../lib/api';
import { naira } from '../lib/format';
import { ErrorBox, Modal, PageLoader, Spinner, TierBadge, useApi } from './ui';

export const CARD_ICONS = {
  sparkles: Sparkles, radio: Radio, play: PlayCircle, clapperboard: Clapperboard, folder: FolderDown, message: MessageCircle,
  wrench: Wrench, users: Users, crown: Crown, film: Film, clipboard: ClipboardList, help: HelpCircle, gem: Gem, rocket: Rocket,
  gift: Gift, shield: ShieldCheck, calendar: CalendarDays, book: BookOpen, star: Star, lock: Lock,
};

const GROUP_TEXT = {
  free: ['Free features', 'Included with your free account.'],
  vip: ['VIP features', 'Unlock with VIP membership.'],
  vvip: ['VVIP features', 'Our most exclusive experience.'],
};
const TONE = {
  free: 'from-blue-50 to-white text-brand-blue',
  vip: 'from-amber-50 to-white text-amber-600',
  vvip: 'from-slate-900 to-slate-800 text-gold-300',
};

function StatusTag({ item }) {
  if (item.status === 'available') return <span className="inline-flex items-center gap-1 text-xs font-semibold text-green-700"><CheckCircle2 className="h-3.5 w-3.5" /> Included</span>;
  if (item.status === 'coming_soon') return <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500"><Clock className="h-3.5 w-3.5" /> Coming soon</span>;
  if (item.status === 'restricted') return <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500"><Lock className="h-3.5 w-3.5" /> Not available</span>;
  return <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700"><Lock className="h-3.5 w-3.5" /> Locked</span>;
}

function FeatureCard({ item, onOpen }) {
  const Icon = CARD_ICONS[item.icon] || Sparkles;
  const locked = item.status !== 'available';
  const body = (
    <>
      <div className={`relative flex h-28 items-center justify-center overflow-hidden bg-gradient-to-br ${TONE[item.required_tier]}`}>
        {item.image_url
          ? <img src={item.image_url} alt="" className={`h-full w-full object-cover ${locked ? 'opacity-60 grayscale-[40%]' : ''}`} />
          : <Icon className="h-10 w-10" />}
        {locked && <span className="absolute right-2 top-2 rounded-full bg-slate-900/80 p-1.5 text-white"><Lock className="h-3.5 w-3.5" /></span>}
      </div>
      <div className="flex flex-1 flex-col p-4">
        <div className="mb-1 flex items-center justify-between gap-2"><TierBadge tier={item.required_tier} /><StatusTag item={item} /></div>
        <h3 className="font-semibold text-slate-900">{item.title}</h3>
        {item.description && <p className="mt-1 line-clamp-3 text-sm text-slate-600">{item.description}</p>}
        <div className="mt-auto pt-3">
          {item.status === 'available' && item.link_path && <span className="text-sm font-semibold text-brand-blue">Open</span>}
          {item.status === 'locked' && item.upgrade && (
            <span className="btn btn-gold btn-sm w-full">
              {item.upgrade.purchasable && item.upgrade.price_naira ? `Upgrade to ${item.upgrade.tier.toUpperCase()} · ${naira(item.upgrade.price_naira)}` : 'See details'}
            </span>
          )}
          {(item.status === 'coming_soon' || item.status === 'restricted') && <span className="text-sm font-semibold text-slate-500">See details</span>}
        </div>
      </div>
    </>
  );
  const cls = 'card flex flex-col overflow-hidden text-left transition hover:-translate-y-0.5 hover:shadow-md';
  if (item.status === 'available' && item.link_path) return <Link to={item.link_path} className={cls}>{body}</Link>;
  return <button type="button" onClick={() => onOpen(item)} className={cls}>{body}</button>;
}

function UpgradeModal({ item, onClose }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  if (!item) return null;
  const Icon = CARD_ICONS[item.icon] || Sparkles;
  const up = item.upgrade;
  const pay = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api('/payments/initialize', { method: 'POST', body: { tier: up.tier } });
      window.location.assign(r.authorizationUrl);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} title={item.title}
      footer={<>
        <button className="btn btn-outline" onClick={onClose}>Close</button>
        {item.status === 'locked' && up?.purchasable && (
          <button className="btn btn-gold" onClick={pay} disabled={busy}>{busy ? <Spinner className="h-4 w-4" /> : <Crown className="h-4 w-4" />} Upgrade to {up.tier.toUpperCase()} · {naira(up.price_naira)}</button>
        )}
      </>}>
      <div className="space-y-4">
        {item.image_url ? <img src={item.image_url} alt="" className="h-44 w-full rounded-xl object-cover" />
          : <div className={`flex h-28 items-center justify-center rounded-xl bg-gradient-to-br ${TONE[item.required_tier]}`}><Icon className="h-12 w-12" /></div>}
        <div className="flex items-center gap-2"><TierBadge tier={item.required_tier} /><StatusTag item={item} /></div>
        {item.description && <p className="text-sm text-slate-700">{item.description}</p>}
        {item.benefits.length > 0 && (
          <ul className="space-y-1.5">
            {item.benefits.map((b) => <li key={b} className="flex gap-2 text-sm text-slate-700"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-green-600" />{b}</li>)}
          </ul>
        )}
        {item.status === 'locked' && up && (
          <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
            This feature is part of <strong>{up.name}</strong>{up.price_naira ? <> ({naira(up.price_naira)})</> : null}.
            {up.purchasable ? ' Upgrade to unlock it straight away.' : ` ${up.message || ''}`}
          </p>
        )}
        {item.message && <p className="rounded-xl bg-slate-100 p-3 text-sm text-slate-700">{item.message}</p>}
        {error && <ErrorBox error={error} />}
      </div>
    </Modal>
  );
}

/** The catalogue, grouped Free / VIP / VVIP. VVIP is left out by the server until it is activated. */
export default function FeatureCatalogue({ title = 'Everything Ghost Offers Partner offers', subtitle }) {
  const { data, loading, error, reload } = useApi(() => api('/member/features'));
  const [open, setOpen] = useState(null);
  if (loading) return <PageLoader />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!data.groups.length) return null;
  return (
    <section>
      <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
      <p className="mb-4 text-sm text-slate-500">{subtitle || 'See what is included in your membership and what you can unlock by upgrading.'}</p>
      <div className="space-y-8">
        {data.groups.map((g) => (
          <div key={g.tier}>
            <div className="mb-3 flex items-baseline gap-2">
              <h3 className="font-semibold text-slate-900">{GROUP_TEXT[g.tier][0]}</h3>
              <span className="text-xs text-slate-500">{GROUP_TEXT[g.tier][1]}</span>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {g.items.map((item) => <FeatureCard key={item.id} item={item} onOpen={setOpen} />)}
            </div>
          </div>
        ))}
      </div>
      <UpgradeModal item={open} onClose={() => setOpen(null)} />
    </section>
  );
}
