import YoutubeLive from './YoutubeLive';
import {CommandOverview} from './CommandCentre';
import { Link } from 'react-router-dom';
import {
  ArrowRight, Bell, BookOpen, CalendarDays, CheckCircle2, ClipboardList, Crown, ExternalLink, FolderDown, Gem, Lock,
  MessageCircle, MessageCircleQuestion, PlayCircle, Radio, Sparkles, Video,
} from 'lucide-react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { formatDateTime, formatTime, naira, timeAgo, tierLabel } from '../../lib/format';
import Countdown from '../../components/Countdown';
import { UpcomingLessons } from './VideoLessons';
import { LiveBanner } from './LiveRooms';
import FeatureCatalogue from '../../components/FeatureCatalogue';
import VideoPlayer from '../../components/VideoPlayer';
import { AnnouncementsPanel } from './Announcements';
import { ErrorBox, SkeletonCards, TierBadge, useApi } from '../../components/ui';
import { optimized } from '../../lib/img';

const STAT_TONES = {
  blue: 'from-blue-500 to-brand-blue shadow-blue-500/30',
  green: 'from-emerald-400 to-brand-green shadow-emerald-500/30',
  gold: 'from-gold-300 to-gold-500 shadow-gold-500/30',
  violet: 'from-violet-400 to-violet-600 shadow-violet-500/30',
};

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

function DashboardSkeleton() {
  return (
    <div className="space-y-8" role="status" aria-label="Loading your dashboard">
      <div className="skeleton h-44 rounded-3xl" />
      <SkeletonCards count={4} />
      <div className="grid gap-8 lg:grid-cols-3"><div className="skeleton h-64 lg:col-span-2" /><div className="skeleton h-64" /></div>
    </div>
  );
}

export function CommunityCards({ community, title = 'Community' }) {
  return (
    <section>
      <h2 className="mb-3 text-lg font-semibold text-slate-900">{title}</h2>
      <div className="grid gap-4 md:grid-cols-3">
        {community.map((c) => {
          const tone = c.key === 'vvip' ? 'from-slate-900 to-slate-800 text-white ring-gold-400' : c.key === 'vip' ? 'from-gold-50 to-white ring-gold-300' : 'from-green-50 to-white ring-green-200';
          return (
            <div key={c.key} className={`flex flex-col rounded-2xl bg-gradient-to-br p-5 ring-1 ${tone}`}>
              <div className="mb-2 flex items-center gap-2">
                <MessageCircle className={`h-5 w-5 ${c.key === 'vvip' ? 'text-gold-300' : 'text-brand-green'}`} />
                <h3 className="font-semibold">{c.name}</h3>
              </div>
              <p className={`flex-1 text-sm ${c.key === 'vvip' ? 'text-slate-300' : 'text-slate-600'}`}>{c.description}</p>
              <div className="mt-4">
                {c.locked ? (
                  <Link to="/dashboard/upgrade" className={`flex items-center gap-2 text-sm font-semibold ${c.key === 'vvip' ? 'text-gold-300' : 'text-gold-600'}`}>
                    <Lock className="h-4 w-4" /> {tierLabel(c.min_tier)} members only. Upgrade to join
                  </Link>
                ) : c.url ? (
                  <a href={c.url} target="_blank" rel="noopener noreferrer" className={`btn w-full ${c.key === 'vvip' ? 'btn-gold' : 'btn-green'}`}>
                    Join on WhatsApp <ExternalLink className="h-4 w-4" />
                  </a>
                ) : (
                  <p className={`text-sm ${c.key === 'vvip' ? 'text-slate-400' : 'text-slate-500'}`}>The link will be shared soon.</p>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function SessionRow({ s }) {
  const now = Date.now();
  const live = s.start_at && new Date(s.start_at) <= now && (!s.end_at || new Date(s.end_at) >= now);
  const over = s.end_at && new Date(s.end_at) < now;
  return (
    <li className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-2 font-medium text-slate-900">
          {s.title}
          {s.min_tier !== 'free' && <TierBadge tier={s.min_tier} />}
          {live && <span className="inline-flex items-center gap-1 rounded-full bg-red-600 px-2 py-0.5 text-xs font-bold text-white"><Radio className="h-3 w-3 animate-pulse" /> LIVE</span>}
        </p>
        <p className="text-sm text-slate-500">{s.start_at ? `${formatDateTime(s.start_at)}${s.end_at ? ` – ${formatTime(s.end_at)}` : ''}` : 'Time to be announced'} · <span className="capitalize">{s.session_type}</span></p>
        {s.description && <p className="mt-1 text-sm text-slate-600">{s.description}</p>}
      </div>
      <div className="shrink-0">
        {s.locked ? (
          <Link to="/dashboard/upgrade" className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-600">
            <Lock className="h-3.5 w-3.5 text-gold-500" /> Upgrade to join
          </Link>
        ) : s.meeting_link && !over ? (
          <a href={s.meeting_link} target="_blank" rel="noopener noreferrer" className={`btn btn-sm ${live ? 'btn-danger' : 'btn-green'}`}>
            {live ? 'Join now' : 'Session link'} <ExternalLink className="h-3.5 w-3.5" />
          </a>
        ) : over ? (
          <Link to="/dashboard/library" className="text-xs font-semibold text-brand-blue">Watch recording</Link>
        ) : (
          <span className="text-xs text-slate-500">Link coming soon</span>
        )}
      </div>
    </li>
  );
}

function Stat({ icon: Icon, label, value, to, tone = 'blue' }) {
  return (
    <Link to={to} className="card lift group relative flex items-center gap-3 overflow-hidden p-4">
      <span className={`absolute -right-6 -top-6 h-20 w-20 rounded-full bg-gradient-to-br opacity-10 transition group-hover:scale-125 ${STAT_TONES[tone]}`} />
      <span className={`relative rounded-xl bg-gradient-to-br p-2.5 text-white shadow-lg ${STAT_TONES[tone]}`}><Icon className="h-5 w-5" /></span>
      <span className="relative min-w-0"><span className="block text-2xl font-extrabold leading-tight text-slate-900">{value}</span><span className="block text-xs text-slate-500">{label}</span></span>
    </Link>
  );
}

export default function Dashboard() {
  const { user } = useAuth();
  const { data, loading, error, reload } = useApi(() => api('/member/dashboard'));
  if (loading) return <DashboardSkeleton />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;

  const { tier, program, schedule, community, plans, texts, welcomeVideos, recentContent, progress } = data;
  const premium = tier !== 'free';
  const vvip = tier === 'vvip';
  const sessions = schedule.flatMap((d) => d.sessions.map((s) => ({ ...s, day: d.day_number })));
  const upcoming = sessions.filter((s) => !s.end_at || new Date(s.end_at) > Date.now()).slice(0, 5);
  const upgrades = plans.filter((p) => p.available && p.purchasable);

  return (
    <div className="stagger space-y-8">
      <YoutubeLive/>
      <CommandOverview/>
      <LiveBanner />
      {/* Welcome */}
      <section className={`animate-gradient relative overflow-hidden rounded-3xl p-6 shadow-xl sm:p-8 ${vvip
        ? 'bg-gradient-to-br from-slate-950 via-slate-800 to-slate-950 text-white ring-2 ring-gold-400 shadow-gold-500/10'
        : premium ? 'bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900 text-white shadow-blue-950/20' : 'bg-gradient-to-br from-brand-blue via-blue-700 to-indigo-800 text-white shadow-blue-700/25'}`}>
        <div className="animate-floaty absolute -right-16 -top-16 h-56 w-56 rounded-full bg-gold-400/25 blur-3xl" />
        <div className="animate-floaty absolute -bottom-20 left-1/3 h-48 w-48 rounded-full bg-sky-400/20 blur-3xl [animation-delay:2s]" />
        <div className="pointer-events-none absolute inset-0 opacity-[.07] [background-image:radial-gradient(white_1px,transparent_1px)] [background-size:18px_18px]" />
        <div className="relative flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-xl">
            <div className="mb-3 flex items-center gap-2">
              <TierBadge tier={tier} />
              {premium && <span className="text-xs font-semibold uppercase tracking-widest text-gold-300">{vvip ? 'VVIP experience' : 'VIP experience'}</span>}
            </div>
            <p className="text-sm font-medium text-white/70">{greeting()}, {user.fullName?.split(' ')[0] || 'there'} 👋</p>
            <h1 className="mt-1 text-2xl font-bold sm:text-3xl">{texts.welcome}</h1>
            <p className="mt-2 text-sm text-blue-100">Membership status: <strong className="text-white">{tierLabel(tier)} · {user.membershipStatus === 'active' ? 'Active' : 'Suspended'}</strong></p>
          </div>
          {program && (
            <div className="rounded-2xl bg-white/10 p-4 ring-1 ring-white/15 backdrop-blur">
              <p className="mb-2 text-sm font-semibold text-white">{program.title}</p>
              <Countdown startAt={program.start_at} endAt={program.end_at} serverTime={data.serverTime} label="" dark compact />
            </div>
          )}
        </div>
      </section>

      <UpcomingLessons />

      {/* Quick stats */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat icon={CalendarDays} label="Upcoming sessions" value={upcoming.filter((s) => !s.locked).length} to="/dashboard/program" tone="blue" />
        <Stat icon={Video} label="Videos completed" value={progress.completed} to="/dashboard/library" tone="green" />
        <Stat icon={Bell} label="Unread notifications" value={data.unreadNotifications} to="/dashboard/notifications" tone="violet" />
        <Stat icon={premium ? ClipboardList : FolderDown} label={premium ? 'Assignments' : 'Resources'} value={<ArrowRight className="h-5 w-5" />} to={premium ? '/dashboard/assignments' : '/dashboard/resources'} tone="gold" />
      </div>

      <FeatureCatalogue />

      {/* Exclusive welcome video for paid members */}
      {premium && (welcomeVideos.vip_welcome || welcomeVideos.vvip_welcome) && (
        <section className="card overflow-hidden">
          <div className="grid gap-0 lg:grid-cols-5">
            <div className="p-4 lg:col-span-3">
              <VideoPlayer url={(vvip && welcomeVideos.vvip_welcome?.video_url) || welcomeVideos.vip_welcome?.video_url}
                poster={(vvip && welcomeVideos.vvip_welcome?.thumbnail_url) || welcomeVideos.vip_welcome?.thumbnail_url}
                linkUrl={(vvip && welcomeVideos.vvip_welcome?.video_url) ? welcomeVideos.vvip_welcome?.link_url : welcomeVideos.vip_welcome?.link_url}
                linkLabel={(vvip && welcomeVideos.vvip_welcome?.video_url) ? welcomeVideos.vvip_welcome?.link_label : welcomeVideos.vip_welcome?.link_label}
                extraHtml={(vvip && welcomeVideos.vvip_welcome?.video_url) ? welcomeVideos.vvip_welcome?.extra_html : welcomeVideos.vip_welcome?.extra_html} />
            </div>
            <div className="flex flex-col justify-center p-6 lg:col-span-2">
              <p className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-gold-600">{vvip ? <Gem className="h-4 w-4" /> : <Crown className="h-4 w-4" />} Exclusive welcome</p>
              <h2 className="text-xl font-bold text-slate-900">{((vvip && welcomeVideos.vvip_welcome) || welcomeVideos.vip_welcome)?.title}</h2>
              <p className="mt-2 text-sm text-slate-600">{((vvip && welcomeVideos.vvip_welcome) || welcomeVideos.vip_welcome)?.description}</p>
              <Link to="/vip-welcome" className="btn btn-gold mt-4 self-start">Open my welcome page</Link>
            </div>
          </div>
        </section>
      )}

      <div className="grid gap-8 lg:grid-cols-3">
        {/* Schedule */}
        <section className="card p-5 sm:p-6 lg:col-span-2">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-lg font-semibold text-slate-900">{premium ? 'Your sessions' : 'Program sessions'}</h2>
            <Link to="/dashboard/program" className="text-sm font-semibold text-brand-blue">Full schedule</Link>
          </div>
          {upcoming.length ? (
            <ul className="divide-y divide-slate-100">{upcoming.map((s) => <SessionRow key={s.id} s={s} />)}</ul>
          ) : (
            <p className="py-6 text-sm text-slate-500">{program ? 'Sessions will appear here once the schedule is published.' : 'The next program will be announced soon.'}</p>
          )}
        </section>

        {/* Announcements */}
        <AnnouncementsPanel />
      </div>

      {/* Interactive VIP practical area */}
      {premium && (
        <section className="grid gap-4 md:grid-cols-3">
          {[
            [ClipboardList, 'Practical assignments', 'Complete hands-on exercises and get feedback from the team.', '/dashboard/assignments'],
            [MessageCircleQuestion, 'Ask the team', 'Send questions about your business and the tools you are learning.', '/dashboard/questions'],
            [FolderDown, 'Exclusive resources', 'Download templates, guides and workbooks.', '/dashboard/resources'],
          ].map(([Icon, title, text, to]) => (
            <Link key={to} to={to} className="card lift group p-5">
              <span className="mb-3 inline-flex rounded-xl bg-gradient-to-br from-gold-300 to-gold-500 p-2.5 text-slate-900 shadow-lg shadow-gold-500/25"><Icon className="h-5 w-5" /></span>
              <h3 className="font-semibold text-slate-900">{title}</h3>
              <p className="mt-1 text-sm text-slate-600">{text}</p>
              <span className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-brand-blue">Open <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" /></span>
            </Link>
          ))}
        </section>
      )}

      {/* Training library */}
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-slate-900">{premium ? 'Recordings & rewatch library' : 'Training videos'}</h2>
          <Link to="/dashboard/library" className="text-sm font-semibold text-brand-blue">Open library</Link>
        </div>
        {recentContent.length ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {recentContent.map((c) => (
              <Link key={c.id} to="/dashboard/library" className="card lift group overflow-hidden">
                <div className="relative aspect-video overflow-hidden bg-slate-200">
                  {c.thumbnail_url && <img src={optimized(c.thumbnail_url, 640)} alt="" className="h-full w-full object-cover transition duration-500 group-hover:scale-105" loading="lazy" decoding="async" />}
                  <span className="absolute inset-0 flex items-center justify-center bg-gradient-to-t from-slate-900/50 to-slate-900/10">
                    {c.locked ? <Lock className="h-8 w-8 text-white" /> : <PlayCircle className="h-12 w-12 text-white drop-shadow transition group-hover:scale-110" />}
                  </span>
                </div>
                <div className="p-4">
                  <p className="text-xs font-semibold uppercase text-brand-blue">{c.type === 'recording' ? 'Recording' : c.category || 'Video'}</p>
                  <p className="mt-1 font-medium text-slate-900">{c.title}</p>
                  {c.locked && <p className="mt-1 text-xs text-gold-600">{tierLabel(c.min_tier)} members only</p>}
                </div>
              </Link>
            ))}
          </div>
        ) : <p className="text-sm text-slate-500">Videos will appear here as they are published.</p>}
      </section>

      <CommunityCards community={community} title={texts.communityTitle || 'Community'} />

      {/* Upgrades */}
      {upgrades.length > 0 && (
        <section className={`relative overflow-hidden rounded-3xl p-6 sm:p-8 ${tier === 'vip' ? 'animate-gradient bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 text-white' : 'bg-gradient-to-br from-gold-50 via-white to-gold-100 ring-1 ring-gold-200'}`}>
          <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
            <div className="max-w-xl">
              <p className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-gold-500"><Sparkles className="h-4 w-4" /> Upgrade</p>
              <h2 className="text-2xl font-bold">{texts.upgradeTitle}</h2>
              <p className={`mt-2 ${tier === 'vip' ? 'text-slate-300' : 'text-slate-600'}`}>{texts.upgradeText}</p>
              <ul className="mt-4 grid gap-1 sm:grid-cols-2">
                {upgrades[0].benefits.slice(0, 6).map((b) => (
                  <li key={b} className="flex gap-2 text-sm"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-brand-green" />{b}</li>
                ))}
              </ul>
            </div>
            <div className="flex flex-col gap-2">
              {upgrades.map((p) => (
                <Link key={p.tier} to="/dashboard/upgrade" className={`btn ${p.tier === 'vvip' ? 'btn-gold' : 'btn-green'} px-6 py-3`}>
                  Upgrade to {p.tier.toUpperCase()} · {naira(p.price_naira)}
                </Link>
              ))}
            </div>
          </div>
        </section>
      )}

      {!premium && plans.some((p) => !p.available) && (
        <p className="text-center text-xs text-slate-500">{plans.find((p) => !p.available)?.unavailable_message}</p>
      )}
      <p className="text-center text-xs text-slate-400"><BookOpen className="mr-1 inline h-3.5 w-3.5" />Email updates are {user.emailOptIn ? 'on' : 'off'}. <Link to="/dashboard/profile" className="underline">Change</Link></p>
    </div>
  );
}
