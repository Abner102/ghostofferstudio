import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bot, BrainCircuit, CalendarDays, ChevronDown, Cog, GraduationCap, Rocket, Sparkles, Users, Video, Workflow } from 'lucide-react';
import { useSite } from '../lib/site';
import { useAuth, homePathFor } from '../lib/auth';
import { formatDate } from '../lib/format';
import Countdown from '../components/Countdown';
import PlanCards from '../components/PlanCards';
import { PageLoader, ErrorBox, RichText, SectionTitle } from '../components/ui';
import { PreviewBanner, PublicFooter, PublicHeader } from '../components/PublicLayout';
import Reveal from '../components/Reveal';
import { optimized } from '../lib/img';

const BENEFIT_ICONS = [GraduationCap, Workflow, Video, BrainCircuit, Users, Rocket, Cog, Bot, Sparkles];

/** Hero with crossfading, slowly moving background images set in the CMS. */
function HeroBackground({ images = [], seconds = 7 }) {
  const [index, setIndex] = useState(0);
  const valid = images.filter((i) => i?.url);
  useEffect(() => {
    if (valid.length < 2) return undefined;
    const t = setInterval(() => setIndex((i) => (i + 1) % valid.length), Math.max(3, Number(seconds) || 7) * 1000);
    return () => clearInterval(t);
  }, [valid.length, seconds]);

  return (
    <div className="absolute inset-0 overflow-hidden" aria-hidden="true">
      <div className="absolute inset-0 bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900" />
      {valid.map((img, i) => (
        <div key={img.url + i} className="absolute inset-0 transition-opacity duration-[1500ms]" style={{ opacity: i === index ? 1 : 0 }}>
          <img src={optimized(img.url, 1600)} alt={img.alt || ''} className="animate-kenburns h-full w-full"
            style={{ objectFit: img.fit || 'cover', objectPosition: img.position || 'center' }}
            loading={i === 0 ? 'eager' : 'lazy'} fetchpriority={i === 0 ? 'high' : 'low'} decoding="async" />
          <div className="absolute inset-0 bg-slate-950" style={{ opacity: (Number(img.overlay ?? 70)) / 100 }} />
        </div>
      ))}
      <div className="absolute -left-24 top-1/3 h-72 w-72 rounded-full bg-gold-400/20 blur-3xl animate-floaty" />
      <div className="absolute -right-24 bottom-10 h-80 w-80 rounded-full bg-blue-500/20 blur-3xl animate-floaty" style={{ animationDelay: '2s' }} />
      <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-white to-transparent sm:h-32" />
    </div>
  );
}

export default function Landing() {
  const { site, error, reload } = useSite();
  const { user } = useAuth();

  if (error) return <div className="p-8"><ErrorBox error={error} onRetry={reload} /></div>;
  if (!site) return <PageLoader />;

  const l = site.landing || {};
  const program = site.program;
  const registerOpen = site.features?.registration;

  return (
    <div>
      <PreviewBanner />
      <section className="relative isolate min-h-[100svh] overflow-hidden sm:min-h-[92vh]">
        <HeroBackground images={l.heroImages} seconds={l.slideSeconds} />
        <PublicHeader transparent />
        <div className="relative z-10 mx-auto flex min-h-[100svh] max-w-7xl flex-col justify-center px-4 pb-28 pt-28 sm:min-h-[92vh] sm:px-6 sm:pb-24 sm:pt-32">
          <div className="max-w-3xl">
            <p className="animate-fade-up mb-5 inline-flex items-center gap-2 rounded-full bg-white/10 px-4 py-1.5 text-[11px] font-semibold uppercase tracking-widest text-gold-200 ring-1 ring-white/20 backdrop-blur sm:text-xs">
              <Sparkles className="h-4 w-4 shrink-0" /> {l.heroBadge}
            </p>
            <h1 className="animate-fade-up text-[2.15rem] font-extrabold leading-[1.1] text-white [animation-delay:.12s] sm:text-6xl">
              {l.heroTitle}
            </h1>
            <p className="animate-fade-up mt-5 max-w-2xl text-base leading-relaxed text-slate-200 [animation-delay:.24s] sm:mt-6 sm:text-lg">{l.heroSubtitle}</p>
            <div className="animate-fade-up mt-8 flex flex-wrap gap-3 [animation-delay:.36s]">
              {user ? (
                <Link to={homePathFor(user)} className="btn btn-green px-6 py-3 text-base">{site.navigation?.dashboard || 'My dashboard'}</Link>
              ) : (
                <>
                  {registerOpen && <Link to="/register" className="btn btn-gold px-6 py-3 text-base">{l.heroPrimaryButton || 'Register'}</Link>}
                  <Link to="/login" className="btn border border-white/40 bg-white/10 px-6 py-3 text-base text-white backdrop-blur hover:bg-white/20">{l.heroSecondaryButton || 'Log in'}</Link>
                </>
              )}
            </div>
            {program?.start_at && program.phase !== 'completed' && (
              <div className="animate-fade-up mt-10 [animation-delay:.48s]">
                <Countdown startAt={program.start_at} endAt={program.end_at} serverTime={site.server_time} label={`${program.title}: ${l.countdownLabel || 'starts in'}`} dark />
              </div>
            )}
          </div>
          <a href="#mission" className="absolute bottom-6 left-1/2 hidden -translate-x-1/2 text-slate-500 sm:block" aria-label="Scroll down"><ChevronDown className="h-7 w-7 animate-bounce" /></a>
        </div>
      </section>

      {(site.banners?.items || []).length > 0 && (
        <section className="mx-auto max-w-7xl px-4 pt-8 sm:px-6">
          <div className="grid gap-4 md:grid-cols-2">
            {site.banners.items.map((b, i) => (
              <Reveal key={i} delay={i * 100} className="lift relative overflow-hidden rounded-2xl bg-slate-900 text-white shadow">
                {b.imageUrl && <img src={optimized(b.imageUrl, 900)} alt={b.title || ''} loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-cover opacity-50" style={{ objectPosition: b.position || 'center' }} />}
                <div className="relative p-6 sm:p-8">
                  {b.title && <h3 className="text-xl font-bold">{b.title}</h3>}
                  {b.text && <p className="mt-2 text-slate-200">{b.text}</p>}
                  {b.buttonLabel && b.buttonUrl && <a href={b.buttonUrl} className="btn btn-gold mt-4">{b.buttonLabel}</a>}
                </div>
              </Reveal>
            ))}
          </div>
        </section>
      )}

      <section id="mission" className="mx-auto grid max-w-7xl items-center gap-10 px-4 py-16 sm:px-6 sm:py-20 lg:grid-cols-2">
        <Reveal from="left">
          <SectionTitle eyebrow="Who we are" title={l.missionTitle} />
          <RichText html={l.missionHtml} className="mt-5 text-base text-slate-600 sm:text-lg" />
        </Reveal>
        <div className="grid grid-cols-2 gap-3 sm:gap-4">
          {[['AI tools', BrainCircuit, 'bg-blue-50 text-brand-blue'], ['Automation', Workflow, 'bg-green-50 text-brand-green'], ['Digital skills', GraduationCap, 'bg-gold-50 text-gold-600'], ['Business growth', Rocket, 'bg-slate-100 text-slate-800']].map(([t, Icon, cls], i) => (
            <Reveal key={t} from="zoom" delay={i * 90} className={i % 2 ? 'translate-y-6' : ''}>
              <div className="card lift flex h-full flex-col items-start gap-3 p-5 sm:p-6">
                <span className={`rounded-xl p-3 ${cls}`}><Icon className="h-6 w-6" /></span>
                <span className="font-semibold text-slate-900">{t}</span>
              </div>
            </Reveal>
          ))}
        </div>
      </section>

      <section id="benefits" className="bg-slate-50 py-16 sm:py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <Reveal><SectionTitle center eyebrow="Benefits" title={l.benefitsTitle} subtitle={l.benefitsSubtitle} /></Reveal>
          <div className="mt-10 grid gap-5 sm:mt-12 sm:grid-cols-2 sm:gap-6 lg:grid-cols-3">
            {(l.benefits || []).map((b, i) => {
              const Icon = BENEFIT_ICONS[i % BENEFIT_ICONS.length];
              return (
                <Reveal key={i} delay={(i % 3) * 110} className="card lift overflow-hidden">
                  {b.imageUrl && <img src={optimized(b.imageUrl, 700)} alt="" className="h-40 w-full object-cover" loading="lazy" decoding="async" />}
                  <div className="p-6">
                    {!b.imageUrl && <span className="mb-4 inline-flex rounded-xl bg-blue-50 p-3 text-brand-blue"><Icon className="h-6 w-6" /></span>}
                    <h3 className="text-lg font-semibold text-slate-900">{b.title}</h3>
                    <p className="mt-2 text-slate-600">{b.text}</p>
                  </div>
                </Reveal>
              );
            })}
          </div>
        </div>
      </section>

      <section id="program" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-20">
        <Reveal><SectionTitle center eyebrow={l.programTitle} title={program?.title || l.programTitle} subtitle={program?.summary || l.programSubtitle} /></Reveal>
        {program ? (
          <div className="mt-12 grid gap-8 lg:grid-cols-5">
            <Reveal from="left" className="lg:col-span-2">
              {program.image_url && <img src={optimized(program.image_url, 900)} alt="" loading="lazy" decoding="async" className="mb-6 aspect-video w-full rounded-2xl object-cover shadow" />}
              <div className="card p-6">
                <p className="flex items-center gap-2 text-sm font-semibold text-brand-blue"><CalendarDays className="h-4 w-4" /> {program.start_at ? formatDate(program.start_at) : 'Dates to be announced'}</p>
                <div className="mt-4"><Countdown startAt={program.start_at} endAt={program.end_at} serverTime={site.server_time} label="" compact /></div>
                <RichText html={program.description?.includes('<') ? program.description : null} className="mt-5 text-slate-600" />
                {!program.description?.includes('<') && program.description && <p className="mt-5 text-slate-600">{program.description}</p>}
              </div>
            </Reveal>
            <ol className="space-y-4 lg:col-span-3">
              {program.days.map((d, i) => (
                <Reveal as="li" key={d.day_number} from="right" delay={Math.min(i, 6) * 80} className="card lift flex gap-4 p-4 sm:p-5">
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-gold-300 to-gold-500 text-lg font-extrabold text-slate-900">{d.day_number}</span>
                  <div>
                    <h3 className="font-semibold text-slate-900">{d.title}</h3>
                    {d.day_date && <p className="text-xs font-medium text-brand-blue">{formatDate(d.day_date)}</p>}
                    {d.description && <p className="mt-1 text-sm text-slate-600">{d.description}</p>}
                  </div>
                </Reveal>
              ))}
            </ol>
          </div>
        ) : (
          <p className="mt-8 text-center text-slate-500">The next program will be announced soon. Register to be notified.</p>
        )}
      </section>

      <section id="membership" className="bg-gradient-to-b from-white to-gold-50 py-16 sm:py-20">
        <div className="mx-auto max-w-5xl px-4 sm:px-6">
          <Reveal><SectionTitle center eyebrow="Membership" title={l.plansTitle} subtitle={l.plansSubtitle} /></Reveal>
          <Reveal from="zoom" delay={120} className="mt-10"><PlanCards plans={site.plans} mode="info" /></Reveal>
        </div>
      </section>

      {site.faq && (
        <section id="faq" className="mx-auto max-w-3xl px-4 py-16 sm:px-6 sm:py-20">
          <Reveal><SectionTitle center eyebrow="FAQ" title={site.faq.title} /></Reveal>
          <div className="mt-10 space-y-3">
            {(site.faq.items || []).map((f, i) => (
              <Reveal key={i} delay={Math.min(i, 5) * 70}><details className="card group p-5">
                <summary className="flex cursor-pointer list-none items-center justify-between font-semibold text-slate-900">
                  <span className="pr-3">{f.question}</span> <ChevronDown className="h-5 w-5 shrink-0 transition group-open:rotate-180" />
                </summary>
                <RichText html={f.answerHtml} className="mt-3 text-slate-600" />
              </details></Reveal>
            ))}
          </div>
        </section>
      )}

      <section className="px-4 pb-16 sm:px-6 sm:pb-20">
        <Reveal from="zoom" className="animate-gradient relative mx-auto max-w-5xl overflow-hidden rounded-3xl bg-gradient-to-r from-blue-800 via-brand-blue to-blue-900 p-7 text-center text-white shadow-xl sm:p-10">
          <h2 className="text-2xl font-bold sm:text-3xl">{l.ctaTitle}</h2>
          <p className="mt-3 text-blue-100">{l.ctaText}</p>
          {!user && registerOpen && <Link to="/register" className="btn btn-gold mt-6 px-8 py-3 text-base">{l.ctaButton}</Link>}
          {user && <Link to={homePathFor(user)} className="btn btn-green mt-6 px-8 py-3 text-base">{site.navigation?.dashboard || 'My dashboard'}</Link>}
        </Reveal>
      </section>
      <PublicFooter />
    </div>
  );
}
