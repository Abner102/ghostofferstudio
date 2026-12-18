-- Ghost Offers Studio, powered by EasySalesExport
-- PostgreSQL schema (Supabase compatible). Safe to run repeatedly.

CREATE TABLE IF NOT EXISTS users (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name       TEXT NOT NULL,
  email           TEXT NOT NULL,
  whatsapp        TEXT NOT NULL,
  password_hash   TEXT NOT NULL,
  role            TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('member', 'super_admin')),
  onboarding_step TEXT NOT NULL DEFAULT 'intro'
                  CHECK (onboarding_step IN ('intro', 'membership', 'program_intro', 'vip_welcome', 'complete')),
  is_active       BOOLEAN NOT NULL DEFAULT TRUE,
  email_opt_in    BOOLEAN NOT NULL DEFAULT TRUE,
  token_version   INTEGER NOT NULL DEFAULT 0,
  last_login_at   TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_idx ON users (lower(email));

-- One membership row per user. Tier is the single source of truth for access.
CREATE TABLE IF NOT EXISTS memberships (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  tier         TEXT NOT NULL DEFAULT 'free' CHECK (tier IN ('free', 'vip', 'vvip')),
  status       TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  source       TEXT NOT NULL DEFAULT 'registration' CHECK (source IN ('registration', 'skip', 'payment', 'admin')),
  activated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  notes        TEXT,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Paid plans. Prices are kept in kobo (100 kobo = 1 naira).
CREATE TABLE IF NOT EXISTS membership_plans (
  tier        TEXT PRIMARY KEY CHECK (tier IN ('vip', 'vvip')),
  name        TEXT NOT NULL,
  price_kobo  BIGINT NOT NULL CHECK (price_kobo > 0),
  currency    TEXT NOT NULL DEFAULT 'NGN',
  tagline     TEXT,
  benefits    JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- What each tier may use. Enforced by the API, editable by Super Admin.
CREATE TABLE IF NOT EXISTS membership_permissions (
  tier           TEXT NOT NULL CHECK (tier IN ('free', 'vip', 'vvip')),
  permission_key TEXT NOT NULL,
  allowed        BOOLEAN NOT NULL DEFAULT FALSE,
  description    TEXT,
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tier, permission_key)
);

CREATE TABLE IF NOT EXISTS payments (
  id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                 UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reference               TEXT NOT NULL UNIQUE,
  tier                    TEXT NOT NULL CHECK (tier IN ('vip', 'vvip')),
  amount_kobo             BIGINT NOT NULL,
  currency                TEXT NOT NULL DEFAULT 'NGN',
  status                  TEXT NOT NULL DEFAULT 'pending'
                          CHECK (status IN ('pending', 'success', 'failed', 'abandoned', 'review')),
  paystack_transaction_id TEXT UNIQUE,
  channel                 TEXT,
  gateway_response        TEXT,
  verified_via            TEXT CHECK (verified_via IN ('callback', 'webhook', 'admin')),
  review_reason           TEXT,
  paid_at                 TIMESTAMPTZ,
  fulfilled_at            TIMESTAMPTZ,
  raw                     JSONB,
  created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS payments_user_idx ON payments (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS programs (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title         TEXT NOT NULL,
  slug          TEXT NOT NULL UNIQUE,
  summary       TEXT,
  description   TEXT,
  start_at      TIMESTAMPTZ,
  end_at        TIMESTAMPTZ,
  status        TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  is_featured   BOOLEAN NOT NULL DEFAULT FALSE,
  what_you_learn JSONB NOT NULL DEFAULT '[]'::jsonb,
  tools         JSONB NOT NULL DEFAULT '[]'::jsonb,
  preparation   JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Only one program is featured on the landing page and countdown at a time.
CREATE UNIQUE INDEX IF NOT EXISTS programs_one_featured_idx ON programs (is_featured) WHERE is_featured;

CREATE TABLE IF NOT EXISTS program_enrollments (
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  program_id  UUID NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
  enrolled_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, program_id)
);

CREATE TABLE IF NOT EXISTS program_days (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  program_id  UUID NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
  day_number  INTEGER NOT NULL CHECK (day_number > 0),
  title       TEXT NOT NULL,
  description TEXT,
  day_date    DATE,
  assignment_note TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (program_id, day_number)
);

-- A day can hold several sessions, e.g. a public session plus a private VIP clinic.
CREATE TABLE IF NOT EXISTS sessions (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  program_day_id UUID NOT NULL REFERENCES program_days(id) ON DELETE CASCADE,
  title          TEXT NOT NULL,
  description    TEXT,
  session_type   TEXT NOT NULL DEFAULT 'live' CHECK (session_type IN ('live', 'demonstration', 'qa', 'workshop')),
  start_at       TIMESTAMPTZ,
  end_at         TIMESTAMPTZ,
  meeting_link   TEXT,
  min_tier       TEXT NOT NULL DEFAULT 'free' CHECK (min_tier IN ('free', 'vip', 'vvip')),
  is_published   BOOLEAN NOT NULL DEFAULT TRUE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sessions_start_idx ON sessions (start_at);

-- Videos: onboarding "slot" videos (intro_1, intro_2, program_intro, vip_welcome, vvip_welcome)
-- and training videos attached to a program day or session.
CREATE TABLE IF NOT EXISTS videos (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slot           TEXT UNIQUE,
  program_id     UUID REFERENCES programs(id) ON DELETE CASCADE,
  program_day_id UUID REFERENCES program_days(id) ON DELETE CASCADE,
  session_id     UUID REFERENCES sessions(id) ON DELETE SET NULL,
  title          TEXT NOT NULL,
  description    TEXT,
  video_url      TEXT,
  thumbnail_url  TEXT,
  category       TEXT,
  min_tier       TEXT NOT NULL DEFAULT 'free' CHECK (min_tier IN ('free', 'vip', 'vvip')),
  is_published   BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order     INTEGER NOT NULL DEFAULT 0,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS recordings (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  program_id     UUID REFERENCES programs(id) ON DELETE CASCADE,
  program_day_id UUID REFERENCES program_days(id) ON DELETE CASCADE,
  session_id     UUID REFERENCES sessions(id) ON DELETE SET NULL,
  title          TEXT NOT NULL,
  description    TEXT,
  video_url      TEXT NOT NULL,
  thumbnail_url  TEXT,
  category       TEXT,
  duration_minutes INTEGER,
  min_tier       TEXT NOT NULL DEFAULT 'vip' CHECK (min_tier IN ('free', 'vip', 'vvip')),
  is_published   BOOLEAN NOT NULL DEFAULT FALSE,
  published_at   TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS resources (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  program_id     UUID REFERENCES programs(id) ON DELETE CASCADE,
  program_day_id UUID REFERENCES program_days(id) ON DELETE CASCADE,
  session_id     UUID REFERENCES sessions(id) ON DELETE SET NULL,
  title          TEXT NOT NULL,
  description    TEXT,
  file_url       TEXT NOT NULL,
  file_type      TEXT,
  min_tier       TEXT NOT NULL DEFAULT 'vip' CHECK (min_tier IN ('free', 'vip', 'vvip')),
  is_published   BOOLEAN NOT NULL DEFAULT TRUE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS assignments (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  program_id     UUID REFERENCES programs(id) ON DELETE CASCADE,
  program_day_id UUID REFERENCES program_days(id) ON DELETE CASCADE,
  title          TEXT NOT NULL,
  instructions   TEXT,
  due_at         TIMESTAMPTZ,
  min_tier       TEXT NOT NULL DEFAULT 'vip' CHECK (min_tier IN ('free', 'vip', 'vvip')),
  is_published   BOOLEAN NOT NULL DEFAULT TRUE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS assignment_submissions (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  assignment_id UUID NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  content       TEXT,
  link_url      TEXT,
  status        TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'reviewed')),
  feedback      TEXT,
  submitted_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_at   TIMESTAMPTZ,
  UNIQUE (assignment_id, user_id)
);

-- Questions members ask the team (VIP interactivity).
CREATE TABLE IF NOT EXISTS member_questions (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_id  UUID REFERENCES sessions(id) ON DELETE SET NULL,
  question    TEXT NOT NULL,
  answer      TEXT,
  answered_by UUID REFERENCES users(id) ON DELETE SET NULL,
  answered_at TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS learning_progress (
  user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  content_type TEXT NOT NULL CHECK (content_type IN ('video', 'recording')),
  content_id   UUID NOT NULL,
  progress_pct INTEGER NOT NULL DEFAULT 0 CHECK (progress_pct BETWEEN 0 AND 100),
  completed_at TIMESTAMPTZ,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, content_type, content_id)
);

-- Notifications: one row per announcement; delivered to users through user_notifications.
CREATE TABLE IF NOT EXISTS notifications (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title         TEXT NOT NULL,
  body          TEXT NOT NULL,
  category      TEXT NOT NULL DEFAULT 'announcement',
  link_url      TEXT,
  audience      TEXT NOT NULL DEFAULT 'all'
                CHECK (audience IN ('all', 'free', 'vip', 'vvip', 'vip_and_above', 'user')),
  target_user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  program_id    UUID REFERENCES programs(id) ON DELETE SET NULL,
  send_email    BOOLEAN NOT NULL DEFAULT TRUE,
  scheduled_for TIMESTAMPTZ NOT NULL DEFAULT now(),
  status        TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'sending', 'sent', 'cancelled', 'failed')),
  trigger_key   TEXT UNIQUE,
  recipients    INTEGER NOT NULL DEFAULT 0,
  sent_at       TIMESTAMPTZ,
  created_by    UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS notifications_due_idx ON notifications (status, scheduled_for);

CREATE TABLE IF NOT EXISTS user_notifications (
  notification_id UUID NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  read_at         TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (notification_id, user_id)
);
CREATE INDEX IF NOT EXISTS user_notifications_user_idx ON user_notifications (user_id, created_at DESC);

-- Automatic notification rules (7/3/1 days before, 1 hour before a session, etc.).
CREATE TABLE IF NOT EXISTS notification_rules (
  rule_key        TEXT PRIMARY KEY,
  label           TEXT NOT NULL,
  enabled         BOOLEAN NOT NULL DEFAULT TRUE,
  send_email      BOOLEAN NOT NULL DEFAULT TRUE,
  title_template  TEXT NOT NULL,
  body_template   TEXT NOT NULL,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS email_logs (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             UUID REFERENCES users(id) ON DELETE SET NULL,
  notification_id     UUID REFERENCES notifications(id) ON DELETE SET NULL,
  to_email            TEXT NOT NULL,
  subject             TEXT NOT NULL,
  template            TEXT,
  status              TEXT NOT NULL CHECK (status IN ('sent', 'failed', 'skipped')),
  error               TEXT,
  provider_message_id TEXT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS email_logs_created_idx ON email_logs (created_at DESC);

CREATE TABLE IF NOT EXISTS feature_settings (
  feature_key TEXT PRIMARY KEY,
  enabled     BOOLEAN NOT NULL,
  label       TEXT NOT NULL,
  description TEXT,
  updated_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS website_settings (
  setting_key TEXT PRIMARY KEY,
  value       JSONB NOT NULL,
  updated_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id    UUID REFERENCES users(id) ON DELETE SET NULL,
  actor_email TEXT,
  action      TEXT NOT NULL,
  entity_type TEXT,
  entity_id   TEXT,
  details     JSONB,
  ip_address  TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_logs_created_idx ON audit_logs (created_at DESC);

-- ---------------------------------------------------------------------------
-- Content management system
-- ---------------------------------------------------------------------------
ALTER TABLE website_settings ADD COLUMN IF NOT EXISTS is_published BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE website_settings ADD COLUMN IF NOT EXISTS published_at TIMESTAMPTZ;
ALTER TABLE programs ADD COLUMN IF NOT EXISTS image_url TEXT;
ALTER TABLE membership_plans ADD COLUMN IF NOT EXISTS image_url TEXT;
ALTER TABLE videos ADD COLUMN IF NOT EXISTS media_asset_id UUID;
ALTER TABLE recordings ADD COLUMN IF NOT EXISTS media_asset_id UUID;
ALTER TABLE resources ADD COLUMN IF NOT EXISTS media_asset_id UUID;

-- Unpublished edits. Publishing copies the draft into website_settings.
CREATE TABLE IF NOT EXISTS content_drafts (
  setting_key TEXT PRIMARY KEY,
  value       JSONB NOT NULL,
  updated_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Every published version, so earlier content can be restored.
CREATE TABLE IF NOT EXISTS content_versions (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  setting_key  TEXT NOT NULL,
  value        JSONB NOT NULL,
  published_by UUID REFERENCES users(id) ON DELETE SET NULL,
  published_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  note         TEXT
);
CREATE INDEX IF NOT EXISTS content_versions_key_idx ON content_versions (setting_key, published_at DESC);

-- Media metadata only. The files live in Cloudinary.
CREATE TABLE IF NOT EXISTS media_assets (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  public_id         TEXT NOT NULL UNIQUE,
  resource_type     TEXT NOT NULL CHECK (resource_type IN ('image', 'video', 'raw')),
  kind              TEXT NOT NULL CHECK (kind IN ('image', 'video', 'document')),
  format            TEXT,
  url               TEXT NOT NULL,
  thumbnail_url     TEXT,
  bytes             BIGINT,
  width             INTEGER,
  height            INTEGER,
  duration_seconds  NUMERIC,
  original_filename TEXT,
  folder            TEXT,
  title             TEXT,
  alt_text          TEXT,
  created_by        UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS media_assets_kind_idx ON media_assets (kind, created_at DESC);

-- ------------------------------------------------------------------ Email campaigns (marketing)
-- Transactional emails (registration, payments, reminders) keep using email_logs.

CREATE TABLE IF NOT EXISTS email_campaigns (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name             TEXT NOT NULL,
  subject          TEXT NOT NULL,
  preheader        TEXT,
  heading          TEXT,
  body_html        TEXT NOT NULL DEFAULT '',
  cta_label        TEXT,
  cta_url          TEXT,
  audiences        TEXT[] NOT NULL DEFAULT '{}',
  individuals      JSONB NOT NULL DEFAULT '[]'::jsonb,
  status           TEXT NOT NULL DEFAULT 'draft'
                   CHECK (status IN ('draft', 'scheduled', 'sending', 'quota_wait', 'paused', 'completed', 'cancelled')),
  scheduled_for    TIMESTAMPTZ,
  pause_reason     TEXT,
  total_recipients INTEGER NOT NULL DEFAULT 0,
  audience_stats   JSONB,
  created_by       UUID REFERENCES users(id) ON DELETE SET NULL,
  sent_by          UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  started_at       TIMESTAMPTZ,
  completed_at     TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS email_campaigns_status_idx ON email_campaigns (status, scheduled_for);

-- One row per person per campaign. The unique key stops anyone getting the same campaign twice.
CREATE TABLE IF NOT EXISTS email_campaign_recipients (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id         UUID NOT NULL REFERENCES email_campaigns(id) ON DELETE CASCADE,
  user_id             UUID REFERENCES users(id) ON DELETE SET NULL,
  email               TEXT NOT NULL,
  full_name           TEXT,
  source              TEXT NOT NULL,
  status              TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sending', 'sent', 'failed', 'skipped')),
  attempts            INTEGER NOT NULL DEFAULT 0,
  next_attempt_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  claimed_at          TIMESTAMPTZ,
  provider            TEXT,
  provider_message_id TEXT,
  error               TEXT,
  delivery_status     TEXT,
  delivery_updated_at TIMESTAMPTZ,
  sent_at             TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (campaign_id, email)
);
CREATE INDEX IF NOT EXISTS email_campaign_recipients_queue_idx ON email_campaign_recipients (campaign_id, status, next_attempt_at);
CREATE INDEX IF NOT EXISTS email_campaign_recipients_msg_idx ON email_campaign_recipients (provider_message_id);
CREATE INDEX IF NOT EXISTS email_campaign_recipients_sent_idx ON email_campaign_recipients (sent_at);

-- Addresses that must not receive marketing email (unsubscribed, bounced, blocked, complaints).
CREATE TABLE IF NOT EXISTS email_suppressions (
  email      TEXT PRIMARY KEY,
  reason     TEXT NOT NULL CHECK (reason IN ('unsubscribed', 'hard_bounce', 'blocked', 'spam', 'invalid', 'manual')),
  source     TEXT,
  note       TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ------------------------------------------------------------------ Scheduled content and video lessons
-- Private Cloudinary uploads are stored with delivery type "authenticated" and played through signed URLs.
ALTER TABLE media_assets ADD COLUMN IF NOT EXISTS delivery_type TEXT NOT NULL DEFAULT 'upload';

-- Content released by the content scheduler can target several groups and individual people.
ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_audience_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_audience_check
  CHECK (audience IN ('all', 'free', 'vip', 'vvip', 'vip_and_above', 'user', 'custom'));

CREATE TABLE IF NOT EXISTS content_series (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title        TEXT NOT NULL,
  description  TEXT,
  thumbnail_url TEXT,
  status       TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused')),
  created_by   UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS content_videos (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  series_id            UUID REFERENCES content_series(id) ON DELETE SET NULL,
  lesson_number        INTEGER,
  sort_order           INTEGER NOT NULL DEFAULT 0,
  title                TEXT NOT NULL,
  description          TEXT,
  category             TEXT,
  tags                 TEXT[] NOT NULL DEFAULT '{}',
  source_type          TEXT NOT NULL DEFAULT 'upload' CHECK (source_type IN ('upload', 'external')),
  media_asset_id       UUID REFERENCES media_assets(id) ON DELETE SET NULL,
  external_url         TEXT,
  external_provider    TEXT,
  thumbnail_url        TEXT,
  cover_url            TEXT,
  duration_seconds     NUMERIC,
  audiences            TEXT[] NOT NULL DEFAULT '{}',
  status               TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'paused')),
  manual_lock          BOOLEAN NOT NULL DEFAULT FALSE,
  release_at           TIMESTAMPTZ,
  release_timezone     TEXT NOT NULL DEFAULT 'Africa/Lagos',
  released_at          TIMESTAMPTZ,
  expiry_mode          TEXT NOT NULL DEFAULT 'none' CHECK (expiry_mode IN ('none', 'days', 'at')),
  expire_after_days    INTEGER,
  expires_at           TIMESTAMPTZ,
  access_window_hours  INTEGER,
  notify_enabled       BOOLEAN NOT NULL DEFAULT TRUE,
  notify_dashboard     BOOLEAN NOT NULL DEFAULT TRUE,
  notify_email         BOOLEAN NOT NULL DEFAULT TRUE,
  notify_at_release    BOOLEAN NOT NULL DEFAULT TRUE,
  reminder_minutes     INTEGER[] NOT NULL DEFAULT '{1440,60}',
  created_by           UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_by           UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS content_videos_release_idx ON content_videos (status, release_at);
CREATE INDEX IF NOT EXISTS content_videos_series_idx ON content_videos (series_id, sort_order);
CREATE INDEX IF NOT EXISTS content_videos_audiences_idx ON content_videos USING GIN (audiences);

-- Individual members a video is targeted to (in addition to the audience groups).
CREATE TABLE IF NOT EXISTS content_video_members (
  video_id UUID NOT NULL REFERENCES content_videos(id) ON DELETE CASCADE,
  user_id  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (video_id, user_id)
);
CREATE INDEX IF NOT EXISTS content_video_members_user_idx ON content_video_members (user_id);

-- Persistent job queue for release notifications and reminders. Survives restarts and deploys.
-- dedupe_key includes the release time, so a job runs once per release time.
CREATE TABLE IF NOT EXISTS content_jobs (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  video_id        UUID NOT NULL REFERENCES content_videos(id) ON DELETE CASCADE,
  kind            TEXT NOT NULL CHECK (kind IN ('reminder', 'release')),
  offset_minutes  INTEGER NOT NULL DEFAULT 0,
  for_release_at  TIMESTAMPTZ NOT NULL,
  run_at          TIMESTAMPTZ NOT NULL,
  status          TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'done', 'skipped', 'failed')),
  attempts        INTEGER NOT NULL DEFAULT 0,
  last_error      TEXT,
  recipients      INTEGER,
  dedupe_key      TEXT NOT NULL UNIQUE,
  started_at      TIMESTAMPTZ,
  finished_at     TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS content_jobs_due_idx ON content_jobs (status, run_at);
CREATE INDEX IF NOT EXISTS content_jobs_video_idx ON content_jobs (video_id);

-- Real opens and player progress. "source" separates our player from clicks to external sites.
CREATE TABLE IF NOT EXISTS content_video_views (
  video_id        UUID NOT NULL REFERENCES content_videos(id) ON DELETE CASCADE,
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tier_at_open    TEXT NOT NULL,
  source          TEXT NOT NULL CHECK (source IN ('player', 'external')),
  first_opened_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_opened_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  open_count      INTEGER NOT NULL DEFAULT 1,
  progress_pct    INTEGER CHECK (progress_pct BETWEEN 0 AND 100),
  completed_at    TIMESTAMPTZ,
  PRIMARY KEY (video_id, user_id)
);
CREATE INDEX IF NOT EXISTS content_video_views_opened_idx ON content_video_views (first_opened_at);

-- Feature catalogue: every feature of the platform, shown to all members as open or locked cards.
-- Only the card text is public; the protected content itself stays behind its own access checks.
CREATE TABLE IF NOT EXISTS feature_cards (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  card_key       TEXT UNIQUE,
  title          TEXT NOT NULL,
  description    TEXT,
  benefits       JSONB NOT NULL DEFAULT '[]'::jsonb,
  icon           TEXT NOT NULL DEFAULT 'sparkles',
  image_url      TEXT,
  required_tier  TEXT NOT NULL DEFAULT 'free' CHECK (required_tier IN ('free', 'vip', 'vvip')),
  permission_key TEXT,
  link_path      TEXT,
  is_visible     BOOLEAN NOT NULL DEFAULT TRUE,
  is_active      BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order     INT NOT NULL DEFAULT 0,
  updated_by     UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS feature_cards_order_idx ON feature_cards (required_tier, sort_order);

-- SMTP2GO webhook: what actually happened to each account email after SMTP2GO accepted it.
ALTER TABLE email_logs ADD COLUMN IF NOT EXISTS delivery_status TEXT;
ALTER TABLE email_logs ADD COLUMN IF NOT EXISTS delivery_updated_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS email_logs_msg_idx ON email_logs (provider_message_id);

-- Optional button shown under a video (form, product page, ...).
ALTER TABLE videos ADD COLUMN IF NOT EXISTS link_url TEXT;
ALTER TABLE videos ADD COLUMN IF NOT EXISTS link_label TEXT;
-- Optional formatted text under a video, with as many links as needed (sanitized on save).
ALTER TABLE videos ADD COLUMN IF NOT EXISTS extra_html TEXT;
-- A video file saved as a thumbnail shows as a broken picture; use a still frame of it instead.
UPDATE videos SET thumbnail_url = regexp_replace(thumbnail_url, '\.(mp4|mov|webm|m4v|avi|mkv|ogv|3gp)(\?.*)?$', '.jpg\2', 'i')
  WHERE thumbnail_url ~* '^https://res\.cloudinary\.com/[^/]+/video/upload/.+\.(mp4|mov|webm|m4v|avi|mkv|ogv|3gp)(\?.*)?$';
UPDATE recordings SET thumbnail_url = regexp_replace(thumbnail_url, '\.(mp4|mov|webm|m4v|avi|mkv|ogv|3gp)(\?.*)?$', '.jpg\2', 'i')
  WHERE thumbnail_url ~* '^https://res\.cloudinary\.com/[^/]+/video/upload/.+\.(mp4|mov|webm|m4v|avi|mkv|ogv|3gp)(\?.*)?$';

-- ---------------------------------------------------------------- Resend delivery
-- Every account email attempt: which provider, how many attempts, who sent it (admin test emails),
-- and, while it is not sent, its content so it can be retried from the delivery log.
ALTER TABLE email_logs ADD COLUMN IF NOT EXISTS provider TEXT;
ALTER TABLE email_logs ADD COLUMN IF NOT EXISTS attempts INT NOT NULL DEFAULT 1;
ALTER TABLE email_logs ADD COLUMN IF NOT EXISTS sent_by UUID REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE email_logs ADD COLUMN IF NOT EXISTS body_html TEXT;
ALTER TABLE email_logs ADD COLUMN IF NOT EXISTS body_text TEXT;
ALTER TABLE email_logs ADD COLUMN IF NOT EXISTS headers JSONB;
CREATE INDEX IF NOT EXISTS email_logs_status_idx ON email_logs (status, created_at DESC);

-- Each Resend webhook event (svix-id) is processed once, even if Resend delivers it again.
CREATE TABLE IF NOT EXISTS email_webhook_events (
  id          TEXT PRIMARY KEY,
  type        TEXT,
  email_id    TEXT,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Campaign attachments (files from the media library) and the kind of mailing.
ALTER TABLE email_campaigns ADD COLUMN IF NOT EXISTS attachments JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE email_campaigns ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'campaign';

-- ---------------------------------------------------------------- Announcements
-- Shown inside the dashboards of the chosen members. Who may see one is decided by the server
-- at the moment of reading, from the member's current membership.
CREATE TABLE IF NOT EXISTS announcements (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title             TEXT NOT NULL,
  body_html         TEXT NOT NULL DEFAULT '',
  image_url         TEXT,
  link_url          TEXT,
  link_label        TEXT,
  category          TEXT NOT NULL DEFAULT 'general',
  priority          TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal', 'important', 'urgent')),
  audiences         TEXT[] NOT NULL DEFAULT '{}',
  status            TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'scheduled', 'published')),
  publish_at        TIMESTAMPTZ,
  published_at      TIMESTAMPTZ,
  expires_at        TIMESTAMPTZ,
  is_pinned         BOOLEAN NOT NULL DEFAULT FALSE,
  is_enabled        BOOLEAN NOT NULL DEFAULT TRUE,
  send_email        BOOLEAN NOT NULL DEFAULT FALSE,
  email_campaign_id UUID REFERENCES email_campaigns(id) ON DELETE SET NULL,
  created_by        UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_by        UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS announcements_status_idx ON announcements (status, publish_at);

CREATE TABLE IF NOT EXISTS announcement_members (
  announcement_id UUID NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (announcement_id, user_id)
);
CREATE INDEX IF NOT EXISTS announcement_members_user_idx ON announcement_members (user_id);

CREATE TABLE IF NOT EXISTS announcement_reads (
  announcement_id UUID NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  read_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (announcement_id, user_id)
);

-- ------------------------------------------------------------------ Web push notifications (OneSignal)
-- Each user's OneSignal external ID is a random value, never their email or database id. It is replaced
-- when the password changes, so a device that was signed in before stops receiving their private pushes.
ALTER TABLE users ADD COLUMN IF NOT EXISTS push_external_id UUID NOT NULL DEFAULT gen_random_uuid();
CREATE UNIQUE INDEX IF NOT EXISTS users_push_external_id_idx ON users (push_external_id);
-- Push categories the user wants. Promotional is opt-in.
ALTER TABLE users ADD COLUMN IF NOT EXISTS push_categories TEXT[] NOT NULL
  DEFAULT ARRAY['offers', 'payments', 'account', 'rewards', 'announcements']::text[];

-- Push is one more delivery channel of a notification, claimed once (push_status) like the other channels.
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS inbox BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS send_push BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS push_category TEXT;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS image_url TEXT;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS push_include_visitors BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS push_status TEXT;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS push_message_ids TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS push_targeted INTEGER NOT NULL DEFAULT 0;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS push_error TEXT;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS push_sent_at TIMESTAMPTZ;

ALTER TABLE notification_rules ADD COLUMN IF NOT EXISTS send_push BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE content_videos ADD COLUMN IF NOT EXISTS notify_push BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE announcements ADD COLUMN IF NOT EXISTS send_push BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE announcements ADD COLUMN IF NOT EXISTS push_notification_id UUID REFERENCES notifications(id) ON DELETE SET NULL;

-- Live rooms: one each for Everyone, Free, VIP and VVIP members.
CREATE TABLE IF NOT EXISTS live_rooms (
  room_key     TEXT PRIMARY KEY CHECK (room_key IN ('everyone', 'free', 'vip', 'vvip')),
  title        TEXT NOT NULL,
  description  TEXT,
  youtube_url  TEXT,
  room_url     TEXT,
  room_label   TEXT,
  start_at     TIMESTAMPTZ,
  show_chat    BOOLEAN NOT NULL DEFAULT TRUE,
  is_live      BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO live_rooms (room_key, title) VALUES
  ('everyone', 'Live for everyone'), ('free', 'Free members live'), ('vip', 'VIP live room'), ('vvip', 'VVIP live room')
  ON CONFLICT (room_key) DO NOTHING;

-- ------------------------------------------------------------------ Ghost AI marketplace foundation
-- Agent execution remains behind the private server. Only public descriptions and capabilities
-- are returned to customers; backend IDs and execution configuration are admin-only.
CREATE TABLE IF NOT EXISTS ai_agent_folders (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_folder_id  UUID REFERENCES ai_agent_folders(id) ON DELETE SET NULL,
  name              TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
  slug              TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  description       TEXT,
  created_by        UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_by        UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_agent_folders_parent_idx ON ai_agent_folders(parent_folder_id);

CREATE TABLE IF NOT EXISTS ai_agents (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  folder_id         UUID REFERENCES ai_agent_folders(id) ON DELETE SET NULL,
  slug              TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  name              TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 160),
  description       TEXT NOT NULL DEFAULT '',
  icon              TEXT NOT NULL DEFAULT 'sparkles',
  cover_url         TEXT,
  capabilities      JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(capabilities) = 'array'),
  backend_agent_id  TEXT,
  execution_config  JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(execution_config) = 'object'),
  price_minor       BIGINT NOT NULL DEFAULT 0 CHECK (price_minor >= 0),
  yearly_price_minor BIGINT CHECK (yearly_price_minor IS NULL OR yearly_price_minor >= 0),
  currency          TEXT NOT NULL DEFAULT 'NGN' CHECK (currency ~ '^[A-Z]{3}$'),
  billing_period    TEXT NOT NULL DEFAULT 'monthly' CHECK (billing_period IN ('monthly', 'yearly', 'one_time')),
  trial_days        INTEGER NOT NULL DEFAULT 0 CHECK (trial_days BETWEEN 0 AND 90),
  usage_limit       INTEGER CHECK (usage_limit IS NULL OR usage_limit > 0),
  status            TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'disabled')),
  created_by        UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_by        UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (status <> 'published' OR (backend_agent_id IS NOT NULL AND length(trim(backend_agent_id)) > 0))
);
CREATE INDEX IF NOT EXISTS ai_agents_folder_idx ON ai_agents(folder_id, name);
CREATE INDEX IF NOT EXISTS ai_agents_catalog_idx ON ai_agents(status, folder_id, name);

CREATE TABLE IF NOT EXISTS ai_agent_questionnaires (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id          UUID NOT NULL UNIQUE REFERENCES ai_agents(id) ON DELETE CASCADE,
  title             TEXT NOT NULL DEFAULT 'Agent setup',
  description       TEXT NOT NULL DEFAULT '',
  status            TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  published_at      TIMESTAMPTZ,
  updated_by        UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ai_agent_questions (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  questionnaire_id    UUID NOT NULL REFERENCES ai_agent_questionnaires(id) ON DELETE CASCADE,
  field_type          TEXT NOT NULL CHECK (field_type IN ('short_text', 'long_text', 'single_choice', 'multiple_choice', 'yes_no', 'number', 'date', 'file_upload', 'url')),
  title               TEXT NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 500),
  description         TEXT NOT NULL DEFAULT '',
  is_required         BOOLEAN NOT NULL DEFAULT FALSE,
  answer_options      JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(answer_options) = 'array'),
  validation          JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(validation) = 'object'),
  conditional_visibility JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(conditional_visibility) = 'object'),
  sort_order          INTEGER NOT NULL DEFAULT 0,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_agent_questions_order_idx ON ai_agent_questions(questionnaire_id, sort_order, created_at);

ALTER TABLE ai_agents ADD COLUMN IF NOT EXISTS system_prompt TEXT NOT NULL DEFAULT '';
ALTER TABLE ai_agents ADD COLUMN IF NOT EXISTS paystack_monthly_plan_code TEXT;
ALTER TABLE ai_agents ADD COLUMN IF NOT EXISTS paystack_yearly_plan_code TEXT;
ALTER TABLE ai_agents ADD COLUMN IF NOT EXISTS paystack_monthly_plan_price BIGINT;
ALTER TABLE ai_agents ADD COLUMN IF NOT EXISTS paystack_yearly_plan_price BIGINT;

CREATE TABLE IF NOT EXISTS ai_agent_subscriptions (
  id                        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                   UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  agent_id                  UUID NOT NULL REFERENCES ai_agents(id) ON DELETE RESTRICT,
  status                    TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'trialing', 'active', 'past_due', 'paused', 'cancelled', 'expired')),
  execution_status          TEXT NOT NULL DEFAULT 'needs_setup' CHECK (execution_status IN ('needs_setup', 'configured', 'active', 'paused')),
  billing_period            TEXT NOT NULL CHECK (billing_period IN ('monthly', 'yearly', 'one_time')),
  price_minor               BIGINT NOT NULL CHECK (price_minor >= 0),
  currency                  TEXT NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  current_period_start      TIMESTAMPTZ,
  current_period_end        TIMESTAMPTZ,
  cancel_at_period_end      BOOLEAN NOT NULL DEFAULT FALSE,
  provider                  TEXT NOT NULL DEFAULT 'paystack' CHECK (provider IN ('paystack', 'admin')),
  provider_customer_code    TEXT,
  provider_subscription_code TEXT UNIQUE,
  provider_cancel_token     TEXT,
  cancelled_at              TIMESTAMPTZ,
  created_at                TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at                TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, agent_id)
);
CREATE INDEX IF NOT EXISTS ai_agent_subscriptions_user_idx ON ai_agent_subscriptions(user_id, status, current_period_end);
CREATE INDEX IF NOT EXISTS ai_agent_subscriptions_agent_idx ON ai_agent_subscriptions(agent_id, status);
ALTER TABLE ai_agent_subscriptions ADD COLUMN IF NOT EXISTS execution_status TEXT NOT NULL DEFAULT 'needs_setup'
  CHECK (execution_status IN ('needs_setup', 'configured', 'active', 'paused'));
ALTER TABLE ai_agent_subscriptions ADD COLUMN IF NOT EXISTS provider_cancel_token TEXT;

-- Customer model API credentials are optional BYOK settings. They are encrypted by the server
-- before persistence and are never returned by member or admin catalog endpoints.
CREATE TABLE IF NOT EXISTS ai_agent_model_credentials (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id    UUID NOT NULL UNIQUE REFERENCES ai_agent_subscriptions(id) ON DELETE CASCADE,
  user_id            UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider           TEXT NOT NULL CHECK (provider IN ('openai','anthropic','openrouter','groq','together')),
  model              TEXT NOT NULL CHECK (length(trim(model)) BETWEEN 1 AND 200),
  api_key_ciphertext TEXT NOT NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_agent_model_credentials_owner_idx ON ai_agent_model_credentials(user_id,subscription_id);

CREATE TABLE IF NOT EXISTS agent_billing_records (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id              UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  agent_id             UUID NOT NULL REFERENCES ai_agents(id) ON DELETE RESTRICT,
  subscription_id      UUID REFERENCES ai_agent_subscriptions(id) ON DELETE SET NULL,
  reference            TEXT NOT NULL UNIQUE,
  provider_reference   TEXT UNIQUE,
  billing_kind         TEXT NOT NULL CHECK (billing_kind IN ('initial', 'renewal', 'one_time')),
  amount_minor         BIGINT NOT NULL CHECK (amount_minor >= 0),
  currency             TEXT NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  status               TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'failed', 'review', 'refunded')),
  verified_via         TEXT CHECK (verified_via IN ('callback', 'webhook')),
  gateway_response     TEXT,
  raw                  JSONB,
  paid_at              TIMESTAMPTZ,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS agent_billing_user_idx ON agent_billing_records(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS ai_agent_responses (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id            UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  agent_id           UUID NOT NULL REFERENCES ai_agents(id) ON DELETE CASCADE,
  questionnaire_id   UUID NOT NULL REFERENCES ai_agent_questionnaires(id) ON DELETE CASCADE,
  answers            JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(answers) = 'object'),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, agent_id)
);
CREATE INDEX IF NOT EXISTS ai_agent_responses_owner_idx ON ai_agent_responses(user_id, agent_id);

CREATE TABLE IF NOT EXISTS ai_agent_executions (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id              UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  agent_id             UUID NOT NULL REFERENCES ai_agents(id) ON DELETE RESTRICT,
  subscription_id      UUID REFERENCES ai_agent_subscriptions(id) ON DELETE SET NULL,
  source               TEXT NOT NULL CHECK (source IN ('website', 'chatgpt', 'claude')),
  status               TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'succeeded', 'failed', 'cancelled')),
  request_data         JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(request_data) = 'object'),
  result_data          JSONB CHECK (result_data IS NULL OR jsonb_typeof(result_data) = 'object'),
  error_message        TEXT,
  cancel_requested     BOOLEAN NOT NULL DEFAULT FALSE,
  model                TEXT,
  provider             TEXT,
  input_tokens         INTEGER NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
  output_tokens        INTEGER NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
  cost_microusd        BIGINT NOT NULL DEFAULT 0 CHECK (cost_microusd >= 0),
  attempts             INTEGER NOT NULL DEFAULT 0,
  queued_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  started_at           TIMESTAMPTZ,
  finished_at          TIMESTAMPTZ,
  expires_at           TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '30 days'),
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_agent_executions_queue_idx ON ai_agent_executions(status, queued_at);
CREATE INDEX IF NOT EXISTS ai_agent_executions_owner_idx ON ai_agent_executions(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ai_agent_executions_agent_idx ON ai_agent_executions(agent_id, status, created_at DESC);
ALTER TABLE ai_agent_executions ADD COLUMN IF NOT EXISTS provider TEXT;

CREATE TABLE IF NOT EXISTS ai_agent_usage (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  execution_id       UUID NOT NULL UNIQUE REFERENCES ai_agent_executions(id) ON DELETE CASCADE,
  user_id            UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  agent_id           UUID NOT NULL REFERENCES ai_agents(id) ON DELETE RESTRICT,
  subscription_id    UUID REFERENCES ai_agent_subscriptions(id) ON DELETE SET NULL,
  input_tokens       INTEGER NOT NULL DEFAULT 0,
  output_tokens      INTEGER NOT NULL DEFAULT 0,
  cost_microusd      BIGINT NOT NULL DEFAULT 0,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_agent_usage_period_idx ON ai_agent_usage(subscription_id, created_at DESC);

CREATE TABLE IF NOT EXISTS ai_agent_files (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id            UUID NOT NULL REFERENCES ai_agents(id) ON DELETE CASCADE,
  uploaded_by         UUID REFERENCES users(id) ON DELETE SET NULL,
  storage_public_id   TEXT NOT NULL,
  original_filename   TEXT NOT NULL,
  content_type        TEXT NOT NULL,
  bytes               BIGINT NOT NULL CHECK (bytes > 0),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (agent_id, storage_public_id)
);
CREATE INDEX IF NOT EXISTS ai_agent_files_agent_idx ON ai_agent_files(agent_id, created_at DESC);

CREATE TABLE IF NOT EXISTS mcp_connections (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id            UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider           TEXT NOT NULL CHECK (provider IN ('chatgpt', 'claude')),
  oauth_client_id    TEXT NOT NULL,
  scopes             TEXT[] NOT NULL DEFAULT '{}',
  status             TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at       TIMESTAMPTZ,
  revoked_at         TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS mcp_connections_owner_idx ON mcp_connections(user_id, provider, status);

CREATE TABLE IF NOT EXISTS oauth_clients (
  client_id                 TEXT PRIMARY KEY,
  client_name               TEXT NOT NULL,
  client_uri                TEXT,
  redirect_uris             JSONB NOT NULL CHECK (jsonb_typeof(redirect_uris) = 'array'),
  grant_types               TEXT[] NOT NULL DEFAULT ARRAY['authorization_code', 'refresh_token'],
  response_types            TEXT[] NOT NULL DEFAULT ARRAY['code'],
  token_endpoint_auth_method TEXT NOT NULL DEFAULT 'none',
  created_at                TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS oauth_authorization_codes (
  code_hash            TEXT PRIMARY KEY,
  client_id            TEXT NOT NULL REFERENCES oauth_clients(client_id) ON DELETE CASCADE,
  user_id              UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  connection_id        UUID NOT NULL REFERENCES mcp_connections(id) ON DELETE CASCADE,
  resource             TEXT NOT NULL,
  redirect_uri         TEXT NOT NULL,
  scope                TEXT NOT NULL,
  code_challenge       TEXT NOT NULL,
  expires_at           TIMESTAMPTZ NOT NULL,
  used_at              TIMESTAMPTZ,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS oauth_refresh_tokens (
  token_hash           TEXT PRIMARY KEY,
  client_id            TEXT NOT NULL REFERENCES oauth_clients(client_id) ON DELETE CASCADE,
  user_id              UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  connection_id        UUID NOT NULL REFERENCES mcp_connections(id) ON DELETE CASCADE,
  resource             TEXT NOT NULL,
  scope                TEXT NOT NULL,
  expires_at           TIMESTAMPTZ NOT NULL,
  revoked_at           TIMESTAMPTZ,
  replaced_by_hash     TEXT,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS oauth_refresh_owner_idx ON oauth_refresh_tokens(user_id, client_id, revoked_at);

-- The existing account is the tenant. Versions are immutable, and each turn
-- reuses the execution row so a result and its conversation cannot diverge.
CREATE TABLE IF NOT EXISTS ai_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id UUID NOT NULL REFERENCES ai_agents ON DELETE CASCADE,
  revision INT NOT NULL, author UUID REFERENCES users ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  prompt TEXT NOT NULL, settings JSONB NOT NULL, backend_id TEXT,
  UNIQUE(agent_id,revision), UNIQUE(agent_id,id)
);
CREATE TABLE IF NOT EXISTS ai_sources (
  version_id UUID NOT NULL REFERENCES ai_versions ON DELETE CASCADE,
  path TEXT NOT NULL, kind TEXT NOT NULL, digest TEXT NOT NULL, body BYTEA NOT NULL,
  PRIMARY KEY(version_id,path)
);
ALTER TABLE ai_agents ADD COLUMN IF NOT EXISTS live_version UUID REFERENCES ai_versions ON DELETE SET NULL;
CREATE TABLE IF NOT EXISTS ai_brains (
  user_id UUID PRIMARY KEY REFERENCES users ON DELETE CASCADE,
  profile JSONB NOT NULL DEFAULT '{}', memory_enabled BOOLEAN NOT NULL DEFAULT true,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS ai_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), user_id UUID NOT NULL REFERENCES users ON DELETE CASCADE,
  name TEXT NOT NULL, body BYTEA NOT NULL, status TEXT NOT NULL DEFAULT 'queued',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), started_at TIMESTAMPTZ, indexed_at TIMESTAMPTZ,
  UNIQUE(user_id,id)
);
CREATE INDEX IF NOT EXISTS ai_document_queue ON ai_documents(status,created_at);
CREATE TABLE IF NOT EXISTS ai_chunks (
  user_id UUID NOT NULL, document_id UUID NOT NULL, position INT NOT NULL, content TEXT NOT NULL,
  PRIMARY KEY(document_id,position),
  FOREIGN KEY(user_id,document_id) REFERENCES ai_documents(user_id,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS ai_search ON ai_chunks USING gin(to_tsvector('simple',content));
CREATE INDEX IF NOT EXISTS ai_chunks_owner ON ai_chunks(user_id);
CREATE TABLE IF NOT EXISTS ai_memories (
  user_id UUID NOT NULL, agent_id UUID NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY(user_id,agent_id,key),
  FOREIGN KEY(user_id,agent_id) REFERENCES ai_agent_subscriptions(user_id,agent_id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS ai_conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), user_id UUID NOT NULL, agent_id UUID NOT NULL,
  title TEXT NOT NULL, summary TEXT NOT NULL DEFAULT '', updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(user_id,agent_id,id),
  FOREIGN KEY(user_id,agent_id) REFERENCES ai_agent_subscriptions(user_id,agent_id) ON DELETE CASCADE
);
ALTER TABLE ai_agent_executions ADD COLUMN IF NOT EXISTS conversation_id UUID;
ALTER TABLE ai_agent_executions ADD COLUMN IF NOT EXISTS idempotency_key TEXT;
ALTER TABLE ai_agent_executions ADD COLUMN IF NOT EXISTS version_id UUID REFERENCES ai_versions ON DELETE RESTRICT;
CREATE UNIQUE INDEX IF NOT EXISTS ai_run_once ON ai_agent_executions(user_id,agent_id,idempotency_key);
CREATE INDEX IF NOT EXISTS ai_turns ON ai_agent_executions(conversation_id,created_at);
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='ai_turn_owner') THEN
    ALTER TABLE ai_agent_executions ADD CONSTRAINT ai_turn_owner FOREIGN KEY(user_id,agent_id,conversation_id)
      REFERENCES ai_conversations(user_id,agent_id,id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='ai_byok_protocol') THEN
    ALTER TABLE ai_agent_model_credentials DROP CONSTRAINT IF EXISTS ai_agent_model_credentials_provider_check;
    ALTER TABLE ai_agent_model_credentials ADD CONSTRAINT ai_byok_protocol
      CHECK(provider IN ('openai','anthropic','openrouter','groq','together','gemini'));
  END IF;
END $$;
ALTER TABLE ai_agent_subscriptions ADD COLUMN IF NOT EXISTS server_model TEXT;
ALTER TABLE mcp_connections ADD COLUMN IF NOT EXISTS account_version INT;
UPDATE mcp_connections c SET account_version=u.token_version FROM users u WHERE u.id=c.user_id AND c.account_version IS NULL;
ALTER TABLE ai_brains ADD COLUMN IF NOT EXISTS allow_support BOOLEAN NOT NULL DEFAULT false;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='ai_execution_channel') THEN
    ALTER TABLE ai_agent_executions DROP CONSTRAINT IF EXISTS ai_agent_executions_source_check;
    ALTER TABLE ai_agent_executions ADD CONSTRAINT ai_execution_channel CHECK(source IN ('website','chatgpt','claude','mcp'));
    ALTER TABLE mcp_connections DROP CONSTRAINT IF EXISTS mcp_connections_provider_check;
    ALTER TABLE mcp_connections ADD CONSTRAINT ai_connection_channel CHECK(provider IN ('chatgpt','claude','mcp'));
  END IF;
END $$;
CREATE TABLE IF NOT EXISTS ai_provider_policy (
  provider TEXT PRIMARY KEY, enabled BOOLEAN NOT NULL
);
CREATE TABLE IF NOT EXISTS ai_events (
  id BIGSERIAL PRIMARY KEY, user_id UUID REFERENCES users ON DELETE SET NULL,
  connection_id UUID REFERENCES mcp_connections ON DELETE SET NULL,
  operation TEXT NOT NULL, outcome TEXT NOT NULL, created_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_events_time ON ai_events(created_at DESC);
CREATE TABLE IF NOT EXISTS ai_retention (
  singleton BOOLEAN PRIMARY KEY DEFAULT true CHECK(singleton), days INTEGER CHECK(days >= 30)
);
-- Supabase browser roles must never read the private API tables directly.
DO $$ DECLARE r record; BEGIN
  FOR r IN SELECT tablename FROM pg_tables WHERE schemaname=current_schema()
    AND tablename IN ('ai_agent_folders','ai_agents','ai_agent_questionnaires','ai_agent_questions','ai_agent_subscriptions','ai_agent_model_credentials','agent_billing_records','ai_agent_responses','ai_agent_executions','ai_agent_usage','ai_agent_files','mcp_connections','oauth_clients','oauth_authorization_codes','oauth_refresh_tokens','ai_versions','ai_sources','ai_brains','ai_documents','ai_chunks','ai_memories','ai_conversations','ai_provider_policy','ai_events','ai_retention') LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',r.tablename);
  END LOOP;
END $$;

-- An agent assignment is the existing unique (user, agent) subscription. The
-- same row owns setup, history, credentials and usage regardless of the client.
ALTER TABLE ai_agents ADD COLUMN IF NOT EXISTS included_tier TEXT REFERENCES membership_plans(tier);
ALTER TABLE ai_agents ADD COLUMN IF NOT EXISTS plan_only BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE ai_agent_subscriptions ADD COLUMN IF NOT EXISTS plan_assignment BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE ai_agent_subscriptions ADD COLUMN IF NOT EXISTS payment_id UUID REFERENCES agent_billing_records(id) ON DELETE SET NULL;
ALTER TABLE ai_agent_subscriptions ADD COLUMN IF NOT EXISTS workspace_admin_access BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE agent_billing_records ADD COLUMN IF NOT EXISTS checkout_period TEXT;
CREATE INDEX IF NOT EXISTS agent_billing_subscription_idx ON agent_billing_records(subscription_id,paid_at DESC);

-- Reuse historical verified purchases. Don't resurrect a refunded last charge.
UPDATE ai_agent_subscriptions s SET payment_id=(
  SELECT b.id FROM agent_billing_records b WHERE b.subscription_id=s.id AND b.user_id=s.user_id
    AND b.agent_id=s.agent_id AND b.status IN ('paid','refunded') AND b.paid_at IS NOT NULL
  ORDER BY b.paid_at DESC,b.created_at DESC LIMIT 1
) WHERE s.provider='paystack' AND s.price_minor>0 AND s.payment_id IS NULL AND s.status='active';

CREATE OR REPLACE FUNCTION ai_direct_access(subscription UUID) RETURNS TEXT
LANGUAGE sql STABLE AS $access$
  SELECT CASE
    WHEN NOT u.is_active OR a.status<>'published' THEN NULL
    WHEN s.workspace_admin_access AND u.role='super_admin' AND s.status IN ('active','trialing')
      AND (s.current_period_end IS NULL OR s.current_period_end>now()) THEN 'grant'
    WHEN NOT s.plan_assignment AND s.status IN ('active','trialing')
      AND (s.current_period_end IS NULL OR s.current_period_end>now())
      AND s.provider='admin' AND NOT s.workspace_admin_access THEN 'grant'
    WHEN NOT s.plan_assignment AND s.status='active'
      AND (s.current_period_end IS NULL OR s.current_period_end>now())
      AND s.price_minor>0 AND b.status='paid' AND b.paid_at IS NOT NULL AND b.verified_via IS NOT NULL
      AND b.amount_minor=s.price_minor AND b.currency=s.currency THEN 'purchase'
    WHEN a.included_tier IS NOT NULL AND m.status='active' AND m.source IN ('payment','admin')
      AND (a.included_tier=m.tier OR (a.included_tier='vip' AND m.tier='vvip')) THEN 'membership'
    WHEN NOT s.plan_assignment AND NOT a.plan_only AND s.status='trialing'
      AND s.current_period_end>now() AND a.trial_days>0 THEN 'trial'
    WHEN NOT s.plan_assignment AND NOT a.plan_only AND s.status='active'
      AND (s.current_period_end IS NULL OR s.current_period_end>now()) AND s.price_minor=0
      AND (a.price_minor=0 OR (s.billing_period='yearly' AND a.yearly_price_minor=0)) THEN 'free'
  END
  FROM ai_agent_subscriptions s JOIN users u ON u.id=s.user_id JOIN ai_agents a ON a.id=s.agent_id
  LEFT JOIN memberships m ON m.user_id=s.user_id
  LEFT JOIN agent_billing_records b ON b.id=s.payment_id AND b.user_id=s.user_id AND b.agent_id=s.agent_id AND b.subscription_id=s.id
  WHERE s.id=subscription
$access$;
REVOKE ALL ON FUNCTION ai_direct_access(UUID) FROM PUBLIC;

-- Provision on both publication and later purchases/upgrades. Never overwrite
-- a direct payment, customer pause or setup when a membership changes.
CREATE OR REPLACE FUNCTION ai_assign_included() RETURNS trigger LANGUAGE plpgsql AS $assign$
DECLARE owner_id UUID; listing_id UUID;
BEGIN
  IF TG_TABLE_NAME='memberships' THEN
    owner_id:=NEW.user_id;
    IF NEW.status<>'active' OR NEW.tier='free' THEN RETURN NEW; END IF;
  ELSE
    listing_id:=NEW.id;
    IF NEW.status<>'published' OR NEW.included_tier IS NULL THEN RETURN NEW; END IF;
  END IF;
  INSERT INTO ai_agent_subscriptions(user_id,agent_id,status,execution_status,provider,plan_assignment,billing_period,price_minor,currency,current_period_start)
  SELECT m.user_id,a.id,'active',
    CASE WHEN EXISTS (SELECT 1 FROM ai_agent_questionnaires q WHERE q.agent_id=a.id AND q.status='published')
         THEN 'needs_setup' ELSE 'active' END,
    'admin',true,'one_time',0,a.currency,now()
  FROM memberships m JOIN ai_agents a ON a.included_tier=m.tier OR (a.included_tier='vip' AND m.tier='vvip')
  WHERE a.status='published' AND m.status='active' AND m.source IN ('payment','admin')
    AND (owner_id IS NULL OR m.user_id=owner_id) AND (listing_id IS NULL OR a.id=listing_id)
  ON CONFLICT(user_id,agent_id) DO NOTHING;
  RETURN NEW;
END $assign$;
DROP TRIGGER IF EXISTS ai_membership_assign ON memberships;
CREATE TRIGGER ai_membership_assign AFTER INSERT OR UPDATE OF status,tier,source ON memberships
  FOR EACH ROW EXECUTE FUNCTION ai_assign_included();
DROP TRIGGER IF EXISTS ai_publish_assign ON ai_agents;
CREATE TRIGGER ai_publish_assign AFTER INSERT OR UPDATE OF status,included_tier ON ai_agents
  FOR EACH ROW EXECUTE FUNCTION ai_assign_included();

CREATE OR REPLACE FUNCTION ai_link_brain() RETURNS trigger LANGUAGE plpgsql AS $link$
BEGIN
  INSERT INTO ai_brains(user_id) VALUES(NEW.user_id) ON CONFLICT DO NOTHING;
  RETURN NEW;
END $link$;
DROP TRIGGER IF EXISTS ai_new_assignment ON ai_agent_subscriptions;
CREATE TRIGGER ai_new_assignment AFTER INSERT ON ai_agent_subscriptions FOR EACH ROW EXECUTE FUNCTION ai_link_brain();
INSERT INTO ai_brains(user_id) SELECT DISTINCT user_id FROM ai_agent_subscriptions ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS youtube_live_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  youtube_id TEXT NOT NULL CHECK (youtube_id ~ '^[a-zA-Z0-9_-]{11}$'),
  youtube_url TEXT NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
  start_at TIMESTAMPTZ NOT NULL, end_at TIMESTAMPTZ NOT NULL, time_zone TEXT NOT NULL,
  audience TEXT NOT NULL CHECK(audience IN ('everyone','free','vip','vvip','selected')),
  user_ids UUID[] NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK(status IN ('scheduled','available','live','completed','cancelled')),
  created_by UUID REFERENCES users ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK(end_at>start_at), CHECK(audience<>'selected' OR cardinality(user_ids)>0)
);
CREATE UNIQUE INDEX IF NOT EXISTS youtube_slot ON youtube_live_sessions(youtube_id,start_at) WHERE status<>'cancelled';
CREATE INDEX IF NOT EXISTS youtube_window ON youtube_live_sessions(end_at,start_at) WHERE status<>'cancelled';
ALTER TABLE youtube_live_sessions ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS web_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), user_id UUID NOT NULL REFERENCES users ON DELETE CASCADE,
  token_version INTEGER NOT NULL, device TEXT NOT NULL, created_at TIMESTAMPTZ DEFAULT now(),
  last_seen_at TIMESTAMPTZ DEFAULT now(), expires_at TIMESTAMPTZ NOT NULL, revoked_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS web_session_owner ON web_sessions(user_id,expires_at);
ALTER TABLE web_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_agents ADD COLUMN IF NOT EXISTS public_skills TEXT NOT NULL DEFAULT '';
ALTER TABLE ai_agents ADD COLUMN IF NOT EXISTS public_workflows TEXT NOT NULL DEFAULT '';
