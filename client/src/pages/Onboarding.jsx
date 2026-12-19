import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowRight, CalendarDays, CheckCircle2, Crown, ExternalLink, Gem, LogOut, MonitorPlay, PlayCircle, Radio,
  Sparkles, Users, Wrench, XCircle,
} from 'lucide-react';
import { api } from '../lib/api';
import { coursePathFor as homePathFor, useAuth } from '../lib/auth';
import { formatDate, formatDateTime, naira, personalize } from '../lib/format';
import VideoPlayer from '../components/VideoPlayer';
import PlanCards from '../components/PlanCards';
import Countdown from '../components/Countdown';
import { ErrorBox, Logo, PageLoader, RichText, Spinner, TierBadge, useApi } from '../components/ui';

const STEPS = [['intro', 'Welcome'], ['membership', 'Membership'], ['program_intro', 'Program'], ['complete', 'Dashboard']];

function Shell({ step, children, wide }) {
  const { user, logout } = useAuth();
  const current = STEPS.findIndex(([k]) => k === step);
  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 to-white">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 sm:px-6">
          <Logo />
          <div className="flex items-center gap-3">
            {user && <TierBadge tier={user.tier} />}
            {user?.role === 'member' && user.onboardingStep !== 'complete' && <SkipOnboarding />}
            <button className="btn btn-ghost btn-sm" onClick={logout}><LogOut className="h-4 w-4" /> <span className="hidden sm:inline">Log out</span></button>
          </div>
        </div>
      </header>
      {current >= 0 && (
        <nav aria-label="Onboarding progress" className="mx-auto max-w-3xl px-4 pt-6">
          <ol className="flex items-center gap-2">
            {STEPS.map(([key, label], i) => (
              <li key={key} className="flex flex-1 items-center gap-2">
                <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${i < current ? 'bg-brand-green text-white' : i === current ? 'bg-brand-blue text-white' : 'bg-slate-200 text-slate-500'}`}>
                  {i < current ? <CheckCircle2 className="h-4 w-4" /> : i + 1}
                </span>
                <span className={`hidden text-xs font-medium sm:inline ${i === current ? 'text-slate-900' : 'text-slate-500'}`}>{label}</span>
                {i < STEPS.length - 1 && <span className="h-px flex-1 bg-slate-200" />}
              </li>
            ))}
          </ol>
        </nav>
      )}
      <main className={`mx-auto ${wide ? 'max-w-6xl' : 'max-w-4xl'} px-4 py-8 sm:px-6`}>{children}</main>
    </div>
  );
}

function useAdvance() {
  const { setUser } = useAuth();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const advance = async (action) => {
    setBusy(true);
    setError(null);
    try {
      const r = await api('/onboarding/advance', { method: 'POST', body: { action } });
      setUser(r.user);
      navigate(homePathFor(r.user));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  return { advance, busy, error };
}

function SkipOnboarding() {
  const { advance, busy, error } = useAdvance();
  return (
    <div className="flex items-center gap-2">
      {error && <span role="alert" className="hidden max-w-48 text-xs text-red-700 sm:inline">{error}</span>}
      <button className="btn btn-outline btn-sm" disabled={busy} onClick={() => advance('skip_optional')}>
        {busy ? 'Please wait…' : 'Skip for now'}
      </button>
    </div>
  );
}

function VideoBlock({ video, fallbackTitle }) {
  return (
    <section className="space-y-3">
      <h2 className="flex items-center gap-2 text-xl font-semibold text-slate-900"><PlayCircle className="h-5 w-5 text-brand-blue" /> {video?.title || fallbackTitle}</h2>
      <VideoPlayer url={video?.video_url} poster={video?.thumbnail_url} title={video?.title} linkUrl={video?.link_url} linkLabel={video?.link_label} extraHtml={video?.extra_html} />
      {video?.description && <p className="text-slate-600">{video.description}</p>}
    </section>
  );
}

// ---------------------------------------------------------------- Step 1: introductory videos

export function Welcome() {
  const { user } = useAuth();
  const { data, loading, error, reload } = useApi(() => api('/onboarding'));
  const { advance, busy, error: advError } = useAdvance();
  if (loading) return <Shell step="intro"><PageLoader /></Shell>;
  if (error) return <Shell step="intro"><ErrorBox error={error} onRetry={reload} /></Shell>;
  const o = data.onboarding;
  const h = data.highfield;
  const nextAction = user.onboardingStep === 'intro' ? 'intro_done' : null;

  return (
    <Shell step="intro">
      <div className="mb-8 text-center">
        <div className="mb-4 flex flex-wrap justify-center gap-2"><Link to="/dashboard/agents" className="btn btn-outline btn-sm">Browse AI agents</Link><Link to="/dashboard/ai/plans" className="btn btn-outline btn-sm">Compare agent plans</Link></div>
        <h1 className="text-3xl font-bold text-slate-900 sm:text-4xl">{personalize(o.welcomeTitle, user)}, {user.fullName.split(' ')[0]}</h1>
        <p className="mt-2 text-slate-600">{o.welcomeSubtitle}</p>
      </div>
      <div className="space-y-10">
        <VideoBlock video={data.videos.intro_1} fallbackTitle="Welcome video" />

        <section className="card p-6 sm:p-8">
          <h2 className="flex items-center gap-2 text-xl font-semibold text-slate-900"><Sparkles className="h-5 w-5 text-gold-500" /> {o.opportunityTitle}</h2>
          <RichText html={o.opportunityHtml} className="mt-3 text-slate-600" />
        </section>

        {h.url && (
          <section className="rounded-2xl border-2 border-brand-blue/20 bg-blue-50 p-6 sm:p-8">
            <h2 className="text-xl font-semibold text-slate-900">{h.label || 'Highfield registration'}</h2>
            {h.description && <p className="mt-2 text-slate-700">{h.description}</p>}
            <a href={h.url} target="_blank" rel="noopener noreferrer" className="btn btn-blue mt-4">{h.label || 'Open Highfield'} <ExternalLink className="h-4 w-4" /></a>
          </section>
        )}

        <VideoBlock video={data.videos.intro_2} fallbackTitle="How the program works" />

        <ErrorBox error={advError} />
        <div className="flex justify-end">
          {nextAction ? (
            <button className="btn btn-green px-8 py-3 text-base" disabled={busy} onClick={() => advance(nextAction)}>
              {busy ? <Spinner className="h-4 w-4" /> : <>{o.continueButton || 'Continue'} <ArrowRight className="h-4 w-4" /></>}
            </button>
          ) : (
            <Link to={homePathFor(user)} className="btn btn-green px-8 py-3 text-base">Continue <ArrowRight className="h-4 w-4" /></Link>
          )}
        </div>
      </div>
    </Shell>
  );
}

// ---------------------------------------------------------------- Step 2: membership selection

export function Membership() {
  const { user } = useAuth();
  const { data, loading, error, reload } = useApi(() => api('/onboarding'));
  const { advance, busy, error: advError } = useAdvance();
  if (loading) return <Shell step="membership" wide><PageLoader /></Shell>;
  if (error) return <Shell step="membership" wide><ErrorBox error={error} onRetry={reload} /></Shell>;
  const o = data.onboarding;
  const p = data.program;

  return (
    <Shell step="membership" wide>
      <div className="mb-8 text-center">
        <h1 className="text-3xl font-bold text-slate-900 sm:text-4xl">{o.membershipTitle}</h1>
        <p className="mx-auto mt-2 max-w-2xl text-slate-600">{o.membershipSubtitle}</p>
      </div>

      <div className="mb-10 grid gap-6 lg:grid-cols-3">
        <div className="card p-6 lg:col-span-2">
          <h2 className="text-lg font-semibold text-slate-900">{p?.title || 'The four-day program'}</h2>
          <RichText html={o.programExplanationHtml} className="mt-2 text-slate-600" />
          {p?.days?.length > 0 && (
            <ol className="mt-4 grid gap-2 sm:grid-cols-2">
              {p.days.map((d) => (
                <li key={d.day_number} className="flex gap-3 rounded-xl bg-slate-50 p-3 text-sm">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gold-400 font-bold text-slate-900">{d.day_number}</span>
                  <span className="text-slate-700">{d.title}</span>
                </li>
              ))}
            </ol>
          )}
        </div>
        <div className="card flex flex-col p-6">
          <h2 className="text-lg font-semibold text-slate-900">Free membership</h2>
          <p className="mt-1 text-3xl font-extrabold text-slate-900">{naira(0)}</p>
          <ul className="mt-4 flex-1 space-y-2 text-sm text-slate-600">
            {['Public live sessions', 'Program countdown and announcements', 'Public training videos', 'Public WhatsApp channel', 'Preview of membership benefits'].map((b) => (
              <li key={b} className="flex gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-brand-green" />{b}</li>
            ))}
          </ul>
          <ErrorBox error={advError} />
          <button className="btn btn-outline mt-4 w-full" disabled={busy} onClick={() => advance('skip_membership')}>
            {busy ? <Spinner className="h-4 w-4" /> : o.skipButton || 'Continue with Free'}
          </button>
          <p className="mt-2 text-center text-xs text-slate-500">{o.skipNote}</p>
        </div>
      </div>

      <PlanCards plans={data.plans} currentTier={user.tier} />
    </Shell>
  );
}

// ---------------------------------------------------------------- Step 3: program introduction

export function ProgramIntro() {
  const { data, loading, error, reload } = useApi(() => api('/onboarding'));
  const { advance, busy, error: advError } = useAdvance();
  const { user } = useAuth();
  if (loading) return <Shell step="program_intro"><PageLoader /></Shell>;
  if (error) return <Shell step="program_intro"><ErrorBox error={error} onRetry={reload} /></Shell>;
  const o = data.onboarding;
  const p = data.program;
  const prep = p?.preparation?.length ? p.preparation : o.preparation || [];

  const block = (Icon, title, items, tone) => items?.length > 0 && (
    <div className="card p-6">
      <h3 className="mb-3 flex items-center gap-2 font-semibold text-slate-900"><Icon className={`h-5 w-5 ${tone}`} />{title}</h3>
      <ul className="space-y-2 text-sm text-slate-600">
        {items.map((i) => <li key={i} className="flex gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-brand-green" />{i}</li>)}
      </ul>
    </div>
  );

  return (
    <Shell step="program_intro">
      <div className="mb-8 text-center">
        <h1 className="text-3xl font-bold text-slate-900 sm:text-4xl">{o.programIntroTitle}</h1>
        {p?.start_at && <p className="mt-2 flex items-center justify-center gap-2 text-brand-blue"><CalendarDays className="h-4 w-4" /> Starts {formatDateTime(p.start_at)}</p>}
      </div>
      <div className="space-y-8">
        <VideoBlock video={data.videos.program_intro} fallbackTitle="Program introduction" />
        {p?.start_at && <div className="flex justify-center"><Countdown startAt={p.start_at} endAt={p.end_at} /></div>}
        <div className="grid gap-6 md:grid-cols-2">
          {block(Sparkles, 'What you will learn', p?.what_you_learn, 'text-gold-500')}
          {block(Wrench, 'Tools we will demonstrate', p?.tools, 'text-brand-blue')}
          {block(CalendarDays, 'How the sessions are organised', p?.days?.map((d) => `Day ${d.day_number}: ${d.title.replace(/^Day \d+:\s*/, '')}${d.day_date ? ` (${formatDate(d.day_date)})` : ''}`), 'text-brand-green')}
          {block(CheckCircle2, 'Prepare before the program starts', prep, 'text-brand-green')}
        </div>
        <ErrorBox error={advError} />
        <div className="flex justify-end">
          {user.onboardingStep === 'program_intro' ? (
            <button className="btn btn-green px-8 py-3 text-base" disabled={busy} onClick={() => advance('program_intro_done')}>
              {busy ? <Spinner className="h-4 w-4" /> : <>Continue <ArrowRight className="h-4 w-4" /></>}
            </button>
          ) : (
            <Link to={homePathFor(user)} className="btn btn-green px-8 py-3 text-base">Continue <ArrowRight className="h-4 w-4" /></Link>
          )}
        </div>
      </div>
    </Shell>
  );
}

// ---------------------------------------------------------------- VIP / VVIP exclusive welcome

export function VipWelcome() {
  const { user } = useAuth();
  const { data, loading, error } = useApi(() => api('/onboarding/vip-welcome'));
  const { advance, busy, error: advError } = useAdvance();
  const navigate = useNavigate();

  useEffect(() => {
    if (error?.status === 403) navigate('/dashboard', { replace: true });
  }, [error, navigate]);

  if (loading) return <div className="min-h-screen bg-slate-950"><PageLoader /></div>;
  if (error) return <div className="p-8"><ErrorBox error={error} /></div>;
  const o = data.onboarding;
  const vvip = data.tier === 'vvip';
  const sections = [
    [Users, 'Private sessions with our team', o.privateSessionsHtml],
    [MonitorPlay, 'Practical demonstrations', o.demonstrationsHtml],
    [Radio, 'How to join live sessions', o.liveSessionsHtml],
    [PlayCircle, 'How to access recordings', o.recordingsHtml],
  ];
  const upcoming = data.schedule.flatMap((d) => d.sessions).filter((s) => !s.locked).slice(0, 4);

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-950 via-slate-900 to-slate-950 text-white">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4 sm:px-6">
        <Logo dark />
        <TierBadge tier={data.tier} />
      </header>
      <main className="mx-auto max-w-5xl px-4 pb-16 sm:px-6">
        <div className="py-10 text-center">
          {vvip ? <Gem className="mx-auto mb-4 h-12 w-12 text-gold-300" /> : <Crown className="mx-auto mb-4 h-12 w-12 text-gold-300" />}
          <p className="text-sm font-semibold uppercase tracking-[0.25em] text-gold-300">{vvip ? 'VVIP' : 'VIP'} member</p>
          <h1 className="mt-2 text-3xl font-extrabold sm:text-5xl">
            <span className="text-gold-gradient">{o.vipWelcomeTitle}</span>
          </h1>
          <p className="mt-3 text-lg text-slate-300">{user.fullName}</p>
        </div>

        <VideoPlayer url={data.videos.vip_welcome?.video_url} poster={data.videos.vip_welcome?.thumbnail_url} title={data.videos.vip_welcome?.title} linkUrl={data.videos.vip_welcome?.link_url} linkLabel={data.videos.vip_welcome?.link_label} extraHtml={data.videos.vip_welcome?.extra_html} />
        {vvip && data.videos.vvip_welcome && (
          <div className="mt-8"><VideoPlayer url={data.videos.vvip_welcome.video_url} poster={data.videos.vvip_welcome.thumbnail_url} title={data.videos.vvip_welcome.title} linkUrl={data.videos.vvip_welcome.link_url} linkLabel={data.videos.vvip_welcome.link_label} extraHtml={data.videos.vvip_welcome.extra_html} /></div>
        )}

        <div className="mt-10 rounded-2xl bg-white/5 p-6 ring-1 ring-gold-400/40 sm:p-8">
          <RichText html={o.vipWelcomeHtml} className="text-lg text-slate-200" />
        </div>

        <div className="mt-8 grid gap-5 md:grid-cols-2">
          <div className="rounded-2xl bg-white/5 p-6 ring-1 ring-white/10 md:col-span-2">
            <h2 className="mb-3 flex items-center gap-2 font-semibold text-gold-300"><Sparkles className="h-5 w-5" /> Your exclusive benefits</h2>
            <ul className="grid gap-2 sm:grid-cols-2">
              {data.benefits.map((b) => <li key={b} className="flex gap-2 text-sm text-slate-200"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-gold-300" />{b}</li>)}
            </ul>
          </div>
          {sections.map(([Icon, title, html]) => html && (
            <div key={title} className="rounded-2xl bg-white/5 p-6 ring-1 ring-white/10">
              <h2 className="mb-2 flex items-center gap-2 font-semibold text-white"><Icon className="h-5 w-5 text-gold-300" />{title}</h2>
              <RichText html={html} className="text-sm text-slate-300" />
            </div>
          ))}
          {(o.preparation || []).length > 0 && (
            <div className="rounded-2xl bg-white/5 p-6 ring-1 ring-white/10 md:col-span-2">
              <h2 className="mb-3 font-semibold text-white">Prepare for the program</h2>
              <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-300">{o.preparation.map((p) => <li key={p}>{p}</li>)}</ol>
            </div>
          )}
          {upcoming.length > 0 && (
            <div className="rounded-2xl bg-white/5 p-6 ring-1 ring-white/10 md:col-span-2">
              <h2 className="mb-3 font-semibold text-white">Your upcoming sessions</h2>
              <ul className="divide-y divide-white/10">
                {upcoming.map((s) => (
                  <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                    <span className="text-slate-200">{s.title} {s.min_tier !== 'free' && <TierBadge tier={s.min_tier} className="ml-1" />}</span>
                    <span className="text-slate-400">{formatDateTime(s.start_at)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <ErrorBox error={advError} />
        <div className="mt-10 text-center">
          {user.onboardingStep === 'vip_welcome' ? (
            <button className="btn btn-gold px-10 py-3 text-base" disabled={busy} onClick={() => advance('vip_welcome_done')}>
              {busy ? <Spinner className="h-4 w-4" /> : <>Enter my {vvip ? 'VVIP' : 'VIP'} dashboard <ArrowRight className="h-4 w-4" /></>}
            </button>
          ) : (
            <Link to="/dashboard" className="btn btn-gold px-10 py-3 text-base">Go to my dashboard <ArrowRight className="h-4 w-4" /></Link>
          )}
        </div>
      </main>
    </div>
  );
}

// ---------------------------------------------------------------- Paystack return page

export function PaymentCallback() {
  const [params] = useSearchParams();
  const reference = params.get('reference') || params.get('trxref');
  const { refresh } = useAuth();
  const [state, setState] = useState({ loading: true });
  const navigate = useNavigate();

  useEffect(() => {
    let cancelled = false;
    let attempts = 0;
    const check = async () => {
      try {
        const r = await api(`/payments/verify/${encodeURIComponent(reference)}`);
        if (cancelled) return;
        // Bank transfers can take a moment; check again while Paystack still says pending.
        if (r.status === 'pending' && attempts++ < 5) return setTimeout(check, 4000);
        setState({ loading: false, result: r });
        if (r.status === 'success') await refresh();
      } catch (err) {
        if (!cancelled) setState({ loading: false, error: err.message });
      }
    };
    if (reference) check();
    else setState({ loading: false, error: 'No payment reference was found.' });
    return () => { cancelled = true; };
  }, [reference, refresh]);

  const r = state.result;
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
      <div className="card w-full max-w-md p-8 text-center">
        {state.loading ? (
          <><Spinner className="mx-auto h-10 w-10 text-brand-blue" /><p className="mt-4 text-slate-600">Confirming your payment with Paystack…</p></>
        ) : r?.status === 'success' ? (
          <>
            <CheckCircle2 className="mx-auto h-14 w-14 text-brand-green" />
            <h1 className="mt-4 text-2xl font-bold text-slate-900">Payment confirmed</h1>
            <p className="mt-2 text-slate-600">Your {r.tier.toUpperCase()} membership is now active.</p>
            <button className="btn btn-gold mt-6 w-full" onClick={async () => navigate(homePathFor(await refresh()))}>Continue</button>
          </>
        ) : r?.status === 'review' ? (
          <>
            <CheckCircle2 className="mx-auto h-14 w-14 text-gold-500" />
            <h1 className="mt-4 text-2xl font-bold text-slate-900">Payment received</h1>
            <p className="mt-2 text-slate-600">{r.review_reason}</p>
            <Link to="/dashboard" className="btn btn-outline mt-6 w-full">Go to dashboard</Link>
          </>
        ) : (
          <>
            <XCircle className="mx-auto h-14 w-14 text-red-500" />
            <h1 className="mt-4 text-2xl font-bold text-slate-900">Payment not completed</h1>
            <p className="mt-2 text-slate-600">{state.error || (r?.status === 'pending' ? 'Paystack has not confirmed this payment yet. If you were charged, your membership will update automatically within a few minutes.' : 'The payment was not successful. You have not been charged for an upgrade.')}</p>
            <div className="mt-6 grid gap-2">
              <Link to="/dashboard/upgrade" className="btn btn-green">Try again</Link>
              <Link to="/dashboard" className="btn btn-outline">Go to dashboard</Link>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
