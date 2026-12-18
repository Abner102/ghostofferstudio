import {dispatchScheduledTasks} from './automation.js';
import {analyze} from './studio-advisor.js';
import { syncYoutube } from './youtube-live.js';
import { config } from '../config.js';
import { query } from '../db/pool.js';
import { isFeatureEnabled } from './settings.js';
import { processCampaigns } from './campaigns.js';
import { processAnnouncements } from './announcements.js';
import { processContentJobs } from './content-videos.js';
import { audienceForTier, formatDateTime, notifyFromRule, processDueNotifications } from './notifications.js';
import { processAnnouncementPushes } from './push.js';
import { checkUpcomingRenewals, processPendingReminders } from './renewal-scheduler.js';

const DAY = 86_400_000;
const HOUR = 3_600_000;

/**
 * Creates automatic reminders that are due. Each reminder has a trigger key that includes
 * the scheduled start time, so it is sent once, and sent again only if the date is changed.
 */
export async function createAutomaticReminders(now = new Date()) {
  if (!(await isFeatureEnabled('automatic_reminders'))) return 0;
  let created = 0;

  const { rows: programs } = await query(
    `SELECT id, title, start_at FROM programs
      WHERE status = 'published' AND start_at > $1 AND start_at <= $1::timestamptz + interval '7 days'`,
    [now],
  );
  for (const p of programs) {
    const msLeft = new Date(p.start_at) - now;
    // Only the closest reminder window is sent, so a late-scheduled program does not get three at once.
    const ruleKey = msLeft <= DAY ? 'program_1d' : msLeft <= 3 * DAY ? 'program_3d' : 'program_7d';
    const n = await notifyFromRule(
      ruleKey,
      { program: p.title, start: formatDateTime(p.start_at) },
      {
        audience: 'all',
        programId: p.id,
        linkUrl: '/dashboard',
        triggerKey: `${ruleKey}:${p.id}:${new Date(p.start_at).getTime()}`,
      },
    );
    if (n) created++;
  }

  const { rows: sessions } = await query(
    `SELECT s.id, s.title, s.start_at, s.min_tier, p.id AS program_id
       FROM sessions s
       JOIN program_days d ON d.id = s.program_day_id
       JOIN programs p ON p.id = d.program_id
      WHERE p.status = 'published' AND s.is_published
        AND s.start_at BETWEEN $1::timestamptz - interval '15 minutes' AND $1::timestamptz + interval '1 hour'`,
    [now],
  );
  for (const s of sessions) {
    const msLeft = new Date(s.start_at) - now;
    const ruleKey = msLeft > 0 && msLeft <= HOUR ? 'session_1h' : msLeft <= 0 ? 'session_start' : null;
    if (!ruleKey) continue;
    const n = await notifyFromRule(
      ruleKey,
      { session: s.title, start: formatDateTime(s.start_at) },
      {
        audience: audienceForTier(s.min_tier),
        programId: s.program_id,
        linkUrl: '/dashboard/program',
        triggerKey: `${ruleKey}:${s.id}:${new Date(s.start_at).getTime()}`,
      },
    );
    if (n) created++;
  }
  return created;
}

export async function runSchedulerTick() {
  await syncYoutube().catch(()=>console.error('[youtube] Schedule refresh failed'));
  analyze().catch(()=>console.error('[studio] Review unavailable'));
  const reminders = await createAutomaticReminders();
  const due = await processDueNotifications();
  const content = await processContentJobs();
  const announcements = await processAnnouncements();
  const announcementPushes = await processAnnouncementPushes().catch((err) => { console.error('[push] announcements', err.message); return 0; });
  const campaigns = await processCampaigns();
  const automated=await dispatchScheduledTasks().catch(e=>{console.error('[automation] dispatch failed',e.code);return 0;});
  const renewalCheck = await checkUpcomingRenewals().catch((err) => { console.error('[renewal] check failed', err.message); return 0; });
  const renewalProcess = await processPendingReminders().catch((err) => { console.error('[renewal] process failed', err.message); return 0; });
  return { automated, reminders, ...due, content, announcements, announcementPushes, campaigns, renewalCheck, renewalProcess };
}

let timer = null;
let running = false;

export function startScheduler() {
  if (!config.scheduler.enabled || timer) return;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await runSchedulerTick();
    } catch (err) {
      console.error('[scheduler]', err.message);
    } finally {
      running = false;
    }
  };
  timer = setInterval(tick, config.scheduler.intervalMs);
  timer.unref?.();
  setTimeout(tick, 5_000).unref?.();
  console.log(`[scheduler] running every ${Math.round(config.scheduler.intervalMs / 1000)}s`);
}

export function stopScheduler() {
  if (timer) clearInterval(timer);
  timer = null;
}
