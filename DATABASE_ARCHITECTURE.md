# DATABASE_ARCHITECTURE.md - Complete Database Documentation

## OVERVIEW

Ghost Offers Studio uses PostgreSQL (hosted on Supabase) with Row Level Security (RLS) enabled on all private tables. The database is divided into three main schema files:

- `schema.sql` - Core schema (users, memberships, payments, programs, AI tables)
- `platform.sql` - Studio platform extension (plans, invoices, passes, ledger, models, plugins)
- `management.sql` - Admin and plan extensions (main_admins, plan_agents, selections)
- `tokens.sql` - Customer API token system

## CORE TABLES (schema.sql)

### users

**Purpose:** User accounts and authentication

**Primary Key:** `id` (UUID)

**Columns:**
- `id` (UUID) - Primary key
- `full_name` (TEXT) - User'sfull name
- `email` (TEXT) - User's email (unique, case-insensitive)
- `whatsapp` (TEXT) - WhatsApp number
- `password_hash` (TEXT) - Bcrypt hashed password
- `role` (TEXT) - user role: 'member', 'main_admin', 'super_admin'
- `onboarding_step` (TEXT) - Onboarding progress: 'intro', 'membership', 'program_intro', 'vip_welcome', 'complete'
- `is_active` (BOOLEAN) - Account active status
- `email_opt_in` (BOOLEAN) - Email subscription preference
- `token_version` (INTEGER) - JWT token version for revocation
- `last_login_at` (TIMESTAMPTZ) - Last login timestamp
- `created_at` (TIMESTAMPTZ) - Account creation timestamp
- `updated_at` (TIMESTAMPTZ) - Last update timestamp
- `push_external_id` (UUID) - OneSignal external ID (unique)
- `push_categories` (TEXT[]) - Push notification categories

**Indexes:**
- `users_email_lower_idx` - Unique index on lower(email)

**Relationships:**
- One-to-one with `memberships` (user_id)
- One-to-one with `ai_brains` (user_id)
- One-to-many with `payments` (user_id)
- One-to-many with `ai_agent_subscriptions` (user_id)
- One-to-many with `mcp_connections` (user_id)

**RLS:** Enabled (private table)

### memberships

**Purpose:** Customer membership tiers (free, vip, vvip)

**Primary Key:** `id` (UUID)

**Columns:**
- `id` (UUID) - Primary key
- `user_id` (UUID) - Foreign key to users (unique)
- `tier` (TEXT) - Membership tier: 'free', 'vip', 'vvip'
- `status` (TEXT) - Status: 'active', 'suspended'
- `source` (TEXT) - Source: 'registration', 'skip', 'payment', 'admin'
- `activated_at` (TIMESTAMPTZ) - Activation timestamp
- `notes` (TEXT) - Admin notes
- `updated_at` (TIMESTAMPTZ) - Last update timestamp

**Relationships:**
- Many-to-one with `users` (user_id)
- Many-to-one with `membership_plans` (tier)

**RLS:** Enabled (private table)

**Triggers:**
- `ai_membership_assign` - Auto-assigns included agents on tier change

### membership_plans

**Purpose:** Paid membership plan definitions

**Primary Key:** `tier` (TEXT)

**Columns:**
- `tier` (TEXT) - Primary key: 'vip', 'vvip'
- `name` (TEXT) - Plan name
- `price_kobo` (BIGINT) - Price in kobo (100 kobo = 1 NGN)
- `currency` (TEXT) - Currency code (default: 'NGN')
- `tagline` (TEXT) - Marketing tagline
- `benefits` (JSONB) - Array of benefit descriptions
- `updated_at` (TIMESTAMPTZ) - Last update timestamp
- `image_url` (TEXT) - Plan image URL

**Relationships:**
- One-to-many with `memberships` (tier)
- One-to-many with `ai_agents` (included_tier)

**RLS:** Not enabled (public table)

### membership_permissions

**Purpose:** Permission flags per membership tier

**Primary Key:** (tier, permission_key)

**Columns:**
- `tier` (TEXT) - 'free', 'vip', 'vvip'
- `permission_key` (TEXT) - Permission identifier
- `allowed` (BOOLEAN) - Whether permission is granted
- `description` (TEXT) - Permission description
- `updated_at` (TIMESTAMPTZ) - Last update timestamp

**RLS:** Not enabled (public table)

### payments

**Purpose:** Membership payment records

**Primary Key:** `id` (UUID)

**Columns:**
- `id` (UUID) - Primary key
- `user_id` (UUID) - Foreign key to users
- `reference` (TEXT) - Paystack reference (unique)
- `tier` (TEXT) - Target tier: 'vip', 'vvip'
- `amount_kobo` (BIGINT) - Amount in kobo
- `currency` (TEXT) - Currency (default: 'NGN')
- `status` (TEXT) - 'pending', 'success', 'failed', 'abandoned', 'review'
- `paystack_transaction_id` (TEXT) - Paystack transaction ID (unique)
- `channel` (TEXT) - Payment channel
- `gateway_response` (TEXT) - Gateway response data
- `verified_via` (TEXT) - Verification method: 'callback', 'webhook', 'admin'
- `review_reason` (TEXT) - Reason for review status
- `paid_at` (TIMESTAMPTZ) - Payment timestamp
- `fulfilled_at` (TIMESTAMPTZ) - Fulfillment timestamp
- `raw` (JSONB) - Raw gateway response
- `created_at` (TIMESTAMPTZ) - Creation timestamp
- `updated_at` (TIMESTAMPTZ) - Last update timestamp

**Indexes:**
- `payments_user_idx` - (user_id, created_at DESC)

**Relationships:**
- Many-to-one with `users` (user_id)

**RLS:** Enabled (private table)

### programs

**Purpose:** Training programs

**Primary Key:** `id` (UUID)

**Columns:**
- `id` (UUID) - Primary key
- `title` (TEXT) - Program title
- `slug` (TEXT) - URL slug (unique)
- `summary` (TEXT) - Program summary
- `description` (TEXT) - Full description
- `start_at` (TIMESTAMPTZ) - Start date
- `end_at` (TIMESTAMPTZ) - End date
- `status` (TEXT) - 'draft', 'published', 'archived'
- `is_featured` (BOOLEAN) - Featured on landing page
- `what_you_learn` (JSONB) - Learning outcomes array
- `tools` (JSONB) - Tools used array
- `preparation` (JSONB) - Preparation requirements array
- `created_at` (TIMESTAMPTZ) - Creation timestamp
- `updated_at` (TIMESTAMPTZ) - Last update timestamp
- `image_url` (TEXT) - Program image URL

**Indexes:**
- `programs_one_featured_idx` - Unique index where is_featured

**Relationships:**
- One-to-many with `program_days`
- One-to-many with `program_enrollments`

**RLS:** Not enabled (public table)

### program_enrollments

**Purpose:** User program enrollments

**Primary Key:** (user_id, program_id)

**Columns:**
- `user_id` (UUID) - Foreign key to users
- `program_id` (UUID) - Foreign key to programs
- `enrolled_at` (TIMESTAMPTZ) - Enrollment timestamp

**Relationships:**
- Many-to-one with `users` (user_id)
- Many-to-one with `programs` (program_id)

**RLS:** Enabled (private table)

### program_days

**Purpose:** Program day schedule

**Primary Key:** `id` (UUID)

**Columns:**
- `id` (UUID) - Primary key
- `program_id` (UUID) - Foreign key to programs
- `day_number` (INTEGER) - Day number (unique per program)
- `title` (TEXT) - Day title
- `description` (TEXT) - Day description
- `day_date` (DATE) - Scheduled date
- `assignment_note` (TEXT) - Assignment notes
- `created_at` (TIMESTAMPTZ) - Creation timestamp
- `updated_at` (TIMESTAMPTZ) - Last update timestamp

**Relationships:**
- Many-to-one with `programs` (program_id)
- One-to-many with `sessions`

**RLS:** Not enabled (public table)

### sessions

**Purpose:** Program session events

**Primary Key:** `id` (UUID)

**Columns:**
- `id` (UUID) - Primary key
- `program_day_id` (UUID) - Foreign key to program_days
- `title` (TEXT) - Session title
- `description` (TEXT) - Session description
- `session_type` (TEXT) - 'live', 'demonstration', 'qa', 'workshop'
- `start_at` (TIMESTAMPTZ) - Start time
- `end_at` (TIMESTAMPTZ) - End time
- `meeting_link` (TEXT) - Meeting URL
- `min_tier` (TEXT) - Minimum tier: 'free', 'vip', 'vvip'
- `is_published` (BOOLEAN) - Published status
- `created_at` (TIMESTAMPTZ) - Creation timestamp
- `updated_at` (TIMESTAMPTZ) - Last update timestamp

**Indexes:**
- `sessions_start_idx` - (start_at)

**Relationships:**
- Many-to-one with `program_days` (program_day_id)
- One-to-many with `recordings`

**RLS:** Not enabled (public table)

### videos

**Purpose:** Video content (onboarding slots, training videos)

**Primary Key:** `id` (UUID)

**Columns:**
- `id` (UUID) - Primary key
- `slot` (TEXT) - Onboarding slot (unique)
- `program_id` (UUID) - Foreign key to programs
- `program_day_id` (UUID) - Foreign key to program_days
- `session_id` (UUID) - Foreign key to sessions
- `title` (TEXT) - Video title
- `description` (TEXT) - Video description
- `video_url` (TEXT) - Video URL
- `thumbnail_url` (TEXT) - Thumbnail URL
- `category` (TEXT) - Video category
- `min_tier` (TEXT) - Minimum tier: 'free', 'vip', 'vvip'
- `is_published` (BOOLEAN) - Published status
- `sort_order` (INTEGER) - Display order
- `created_at` (TIMESTAMPTZ) - Creation timestamp
- `updated_at` (TIMESTAMPTZ) - Last update timestamp
- `link_url` (TEXT) - Optional button link
- `link_label` (TEXT) - Optional button label
- `extra_html` (TEXT) - Optional formatted text
- `media_asset_id` (UUID) - Foreign key to media_assets

**Relationships:**
- Many-to-one with `programs` (program_id)
- Many-to-one with `program_days` (program_day_id)
- Many-to-one with `sessions` (session_id)

**RLS:** Not enabled (public table)

### recordings

**Purpose:** Session recordings

**Primary Key:** `id` (UUID)

**Columns:**
- `id` (UUID) - Primary key
- `program_id` (UUID) - Foreign key to programs
- `program_day_id` (UUID) - Foreign key to program_days
- `session_id` (UUID) - Foreign key to sessions
- `title` (TEXT) - Recording title
- `description` (TEXT) - Recording description
- `video_url` (TEXT) - Video URL
- `thumbnail_url` (TEXT) - Thumbnail URL
- `category` (TEXT) - Recording category
- `duration_minutes` (INTEGER) - Duration in minutes
- `min_tier` (TEXT) - Minimum tier: 'free', 'vip', 'vvip'
- `is_published` (BOOLEAN) - Published status
- `published_at` (TIMESTAMPTZ) - Publication timestamp
- `created_at` (TIMESTAMPTZ) - Creation timestamp
- `updated_at` (TIMESTAMPTZ) - Last update timestamp
- `media_asset_id` (UUID) - Foreign key to media_assets

**Relationships:**
- Many-to-one with `programs` (program_id)
- Many-to-one with `program_days` (program_day_id)
- Many-to-one with `sessions` (session_id)

**RLS:** Not enabled (public table)

### resources

**Purpose:** Downloadable resources

**Primary Key:** `id` (UUID)

**Columns:**
- `id` (UUID) - Primary key
- `program_id` (UUID) - Foreign key to programs
- `program_day_id` (UUID) - Foreign key to program_days
- `session_id` (UUID) - Foreign key to sessions
- `title` (TEXT) - Resource title
- `description` (TEXT) - Resource description
- `file_url` (TEXT) - File URL
- `file_type` (TEXT) - File type
- `min_tier` (TEXT) - Minimum tier: 'free', 'vip', 'vvip'
- `is_published` (BOOLEAN) - Published status
- `created_at` (TIMESTAMPTZ) - Creation timestamp
- `updated_at` (TIMESTAMPTZ) - Last update timestamp
- `media_asset_id` (UUID) - Foreign key to media_assets

**Relationships:**
- Many-to-one with `programs` (program_id)
- Many-to-one with `program_days` (program_day_id)
- Many-to-one with `sessions` (session_id)

**RLS:** Not enabled (public table)

### assignments

**Purpose:** Program assignments

**Primary Key:** `id` (UUID)

**Columns:**
- `id` (UUID) - Primary key
- `program_id` (UUID) - Foreign key to programs
- `program_day_id` (UUID) - Foreign key to program_days
- `title` (TEXT) - Assignment title
- `instructions` (TEXT) - Assignment instructions
- `due_at` (TIMESTAMPTZ) - Due date
- `min_tier` (TEXT) - Minimum tier: 'free', 'vip', 'vvip'
- `is_published` (BOOLEAN) - Published status
- `created_at` (TIMESTAMPTZ) - Creation timestamp
- `updated_at` (TIMESTAMPTZ) - Last update timestamp

**Relationships:**
- Many-to-one with `programs` (program_id)
- Many-to-one with `program_days` (program_day_id)
- One-to-many with `assignment_submissions`

**RLS:** Not enabled (public table)

### assignment_submissions

**Purpose:** Assignment submissions

**Primary Key:** `id` (UUID)

**Columns:**
- `id` (UUID) - Primary key
- `assignment_id` (UUID) - Foreign key to assignments
- `user_id` (UUID) - Foreign key to users
- `content` (TEXT) - Submission content
- `link_url` (TEXT) - Submission link
- `status` (TEXT) - 'submitted', 'reviewed'
- `feedback` (TEXT) - Reviewer feedback
- `submitted_at` (TIMESTAMPTZ) - Submission timestamp
- `reviewed_at` (TIMESTAMPTZ) - Review timestamp

**Unique:** (assignment_id, user_id)

**Relationships:**
- Many-to-one with `assignments` (assignment_id)
- Many-to-one with `users` (user_id)

**RLS:** Enabled (private table)

### member_questions

**Purpose:** Member questions (VIP interactivity)

**Primary Key:** `id` (UUID)

**Columns:**
- `id` (UUID) - Primary key
- `user_id` (UUID) - Foreign key to users
- `session_id` (UUID) - Foreign key to sessions
- `question` (TEXT) - Question text
- `answer` (TEXT) - Answer text
- `answered_by` (UUID) - Foreign key to users (answerer)
- `answered_at` (TIMESTAMPTZ) - Answer timestamp
- `created_at` (TIMESTAMPTZ) - Creation timestamp
- `support_status` (TEXT) - Support status: 'open', 'in_progress', 'resolved'

**Relationships:**
- Many-to-one with `users` (user_id)
- Many-to-one with `sessions` (session_id)

**RLS:** Enabled (private table)

### learning_progress

**Purpose:** Learning progress tracking

**Primary Key:** (user_id, content_type, content_id)

**Columns:**
- `user_id` (UUID) - Foreign key to users
- `content_type` (TEXT) - 'video', 'recording'
- `content_id` (UUID) - Content ID
- `progress_pct` (INTEGER) - Progress percentage (0-100)
- `completed_at` (TIMESTAMPTZ) - Completion timestamp
- `updated_at` (TIMESTAMPTZ) - Last update timestamp

**Relationships:**
- Many-to-one with `users` (user_id)

**RLS:** Enabled (private table)

### notifications

**Purpose:** System notifications

**Primary Key:** `id` (UUID)

**Columns:**
- `id` (UUID) - Primary key
- `title` (TEXT) - Notification title
- `body` (TEXT) - Notification body
- `category` (TEXT) - Category (default: 'announcement')
- `link_url` (TEXT) - Link URL
- `audience` (TEXT) - 'all', 'free', 'vip', 'vvip', 'vip_and_above', 'user', 'custom'
- `target_user_id` (UUID) - Foreign key to users (for 'user' audience)
- `program_id` (UUID) - Foreign key to programs
- `send_email` (BOOLEAN) - Send email flag
- `scheduled_for` (TIMESTAMPTZ) - Schedule time
- `status` (TEXT) - 'scheduled', 'sending', 'sent', 'cancelled', 'failed'
- `trigger_key` (TEXT) - Unique trigger key
- `recipients` (INTEGER) - Recipient count
- `sent_at` (TIMESTAMPTZ) - Sent timestamp
- `created_by` (UUID) - Foreign key to users (creator)
- `created_at` (TIMESTAMPTZ) - Creation timestamp
- `inbox` (BOOLEAN) - Show in inbox
- `send_push` (BOOLEAN) - Send push notification
- `push_category` (TEXT) - Push category
- `image_url` (TEXT) - Push image URL
- `push_include_visitors` (BOOLEAN) - Include non-logged-in users
- `push_status` (TEXT) - Push delivery status
- `push_message_ids` (TEXT[]) - Push message IDs
- `push_targeted` (INTEGER) - Push target count
- `push_error` (TEXT) - Push error message
- `push_sent_at` (TIMESTAMPTZ) - Push sent timestamp

**Indexes:**
- `notifications_due_idx` - (status, scheduled_for)

**Relationships:**
- One-to-many with `user_notifications`
- Many-to-one with `users` (created_by)

**RLS:** Not enabled (public table)

### user_notifications

**Purpose:** User notification delivery

**Primary Key:** (notification_id, user_id)

**Columns:**
- `notification_id` (UUID) - Foreign key to notifications
- `user_id` (UUID) - Foreign key to users
- `read_at` (TIMESTAMPTZ) - Read timestamp
- `created_at` (TIMESTAMPTZ) - Creation timestamp

**Indexes:**
- `user_notifications_user_idx` - (user_id, created_at DESC)

**Relationships:**
- Many-to-one with `notifications` (notification_id)
- Many-to-one with `users` (user_id)

**RLS:** Enabled (private table)

### notification_rules

**Purpose:** Automatic notification rules

**Primary Key:** `rule_key` (TEXT)

**Columns:**
- `rule_key` (TEXT) - Rule identifier
- `label` (TEXT) - Rule label
- `enabled` (BOOLEAN) - Enabled status
- `send_email` (BOOLEAN) - Send email flag
- `send_push` (BOOLEAN) - Send push flag
- `title_template` (TEXT) - Title template
- `body_template` (TEXT) - Body template
- `updated_at` (TIMESTAMPTZ) - Last update timestamp

**RLS:** Not enabled (public table)

### email_logs

**Purpose:** Email delivery logs

**Primary Key:** `id` (UUID)

**Columns:**
- `id` (UUID) - Primary key
- `user_id` (UUID) - Foreign key to users
- `notification_id` (UUID) - Foreign key to notifications
- `to_email` (TEXT) - Recipient email
- `subject` (TEXT) - Email subject
- `template` (TEXT) - Template used
- `status` (TEXT) - 'sent', 'failed', 'skipped'
- `error` (TEXT) - Error message
- `provider_message_id` (TEXT) - Provider message ID
- `provider` (TEXT) - Email provider
- `attempts` (INTEGER) - Delivery attempts
- `sent_by` (UUID) - Foreign key to users (sender)
- `body_html` (TEXT) - Email HTML body
- `body_text` (TEXT) - Email text body
- `headers` (JSONB) - Email headers
- `delivery_status` (TEXT) - Delivery status
- `delivery_updated_at` (TIMESTAMPTZ) - Delivery update timestamp
- `created_at` (TIMESTAMPTZ) - Creation timestamp

**Indexes:**
- `email_logs_created_idx` - (created_at DESC)
- `email_logs_status_idx` - (status, created_at DESC)
- `email_logs_msg_idx` - (provider_message_id)

**Relationships:**
- Many-to-one with `users` (user_id)
- Many-to-one with `notifications` (notification_id)

**RLS:** Not enabled (public table)

### feature_settings

**Purpose:** Feature flags

**Primary Key:** `feature_key` (TEXT)

**Columns:**
- `feature_key` (TEXT) - Feature identifier
- `enabled` (BOOLEAN) - Enabled status
- `label` (TEXT) - Feature label
- `description` (TEXT) - Feature description
- `updated_by` (UUID) - Foreign key to users
- `updated_at` (TIMESTAMPTZ) - Last update timestamp

**RLS:** Not enabled (public table)

### website_settings

**Purpose:** Website content settings

**Primary Key:** `setting_key` (TEXT)

**Columns:**
- `setting_key` (TEXT) - Setting identifier
- `value` (JSONB) - Setting value
- `is_published` (BOOLEAN) - Published status
- `published_at` (TIMESTAMPTZ) - Publication timestamp
- `updated_by` (UUID) - Foreign key to users
- `updated_at` (TIMESTAMPTZ) - Last update timestamp

**RLS:** Not enabled (public table)

### audit_logs

**Purpose:** Audit trail

**Primary Key:** `id` (UUID)

**Columns:**
- `id` (UUID) - Primary key
- `actor_id` (UUID) - Foreign key to users
- `actor_email` (TEXT) - Actor email
- `action` (TEXT) - Action performed
- `entity_type` (TEXT) - Entity type
- `entity_id` (TEXT) - Entity ID
- `details` (JSONB) - Action details
- `ip_address` (TEXT) - IP address
- `created_at` (TIMESTAMPTZ) - Creation timestamp

**Indexes:**
- `audit_logs_created_idx` - (created_at DESC)

**RLS:** Not enabled (public table)

### content_drafts

**Purpose:** Unpublished content drafts

**Primary Key:** `setting_key` (TEXT)

**Columns:**
- `setting_key` (TEXT) - Setting identifier
- `value` (JSONB) - Draft value
- `updated_by` (UUID) - Foreign key to users
- `updated_at` (TIMESTAMPTZ) - Last update timestamp

**RLS:** Not enabled (public table)

### content_versions

**Purpose:** Content version history

**Primary Key:** `id` (UUID)

**Columns:**
- `id` (UUID) - Primary key
- `setting_key` (TEXT) - Setting identifier
- `value` (JSONB) - Version value
- `published_by` (UUID) - Foreign key to users
- `published_at` (TIMESTAMPTZ) - Publication timestamp
- `note` (TEXT) - Version note

**Indexes:**
- `content_versions_key_idx` - (setting_key, published_at DESC)

**RLS:** Not enabled (public table)

### media_assets

**Purpose:** Media metadata (files stored in Cloudinary)

**Primary Key:** `id` (UUID)

**Columns:**
- `id` (UUID) - Primary key
- `public_id` (TEXT) - Cloudinary public ID (unique)
- `resource_type` (TEXT) - 'image', 'video', 'raw'
- `kind` (TEXT) - 'image', 'video', 'document'
- `format` (TEXT) - File format
- `url` (TEXT) - File URL
- `thumbnail_url` (TEXT) - Thumbnail URL
- `bytes` (BIGINT) - File size
- `width` (INTEGER) - Image width
- `height` (INTEGER) - Image height
- `duration_seconds` (NUMERIC) - Video duration
- `original_filename` (TEXT) - Original filename
- `folder` (TEXT) - Cloudinary folder
- `title` (TEXT) - Asset title
- `alt_text` (TEXT) - Alt text
- `delivery_type` (TEXT) - 'upload', 'authenticated'
- `created_by` (UUID) - Foreign key to users
- `created_at` (TIMESTAMPTZ) - Creation timestamp

**Indexes:**
- `media_assets_kind_idx` - (kind, created_at DESC)

**Relationships:**
- One-to-many with `videos` (media_asset_id)
- One-to-many with `recordings` (media_asset_id)
- One-to-many with `resources` (media_asset_id)

**RLS:** Not enabled (public table)

### email_campaigns

**Purpose:** Email marketing campaigns

**Primary Key:** `id` (UUID)

**Columns:**
- `id` (UUID) - Primary key
- `name` (TEXT) - Campaign name
- `subject` (TEXT) - Email subject
- `preheader` (TEXT) - Email preheader
- `heading` (TEXT) - Email heading
- `body_html` (TEXT) - Email HTML body
- `cta_label` (TEXT) - CTA button label
- `cta_url` (TEXT) - CTA button URL
- `audiences` (TEXT[]) - Target audiences
- `individuals` (JSONB) - Individual recipients
- `status` (TEXT) - 'draft', 'scheduled', 'sending', 'quota_wait', 'paused', 'completed', 'cancelled'
- `scheduled_for` (TIMESTAMPTZ) - Schedule time
- `pause_reason` (TEXT) - Pause reason
- `total_recipients` (INTEGER) - Total recipients
- `audience_stats` (JSONB) - Audience statistics
- `created_by` (UUID) - Foreign key to users (creator)
- `sent_by` (UUID) - Foreign key to users (sender)
- `created_at` (TIMESTAMPTZ) - Creation timestamp
- `updated_at` (TIMESTAMPTZ) - Last update timestamp
- `started_at` (TIMESTAMPTZ) - Start timestamp
- `completed_at` (TIMESTAMPTZ) - Completion timestamp
- `attachments` (JSONB) - Attachment list
- `kind` (TEXT) - Campaign kind

**Indexes:**
- `email_campaigns_status_idx` - (status, scheduled_for)

**Relationships:**
- One-to-many with `email_campaign_recipients`
- Many-to-one with `users` (created_by, sent_by)

**RLS:** Not enabled (public table)

### email_campaign_recipients

**Purpose:** Campaign recipient records

**Primary Key:** `id` (UUID)

**Unique:** (campaign_id, email)

**Columns:**
- `id` (UUID) - Primary key
- `campaign_id` (UUID) - Foreign key to email_campaigns
- `user_id` (UUID) - Foreign key to users
- `email` (TEXT) - Recipient email
- `full_name` (TEXT) - Recipient name
- `source` (TEXT) - Source
- `status` (TEXT) - 'pending', 'sending', 'sent', 'failed', 'skipped'
- `attempts` (INTEGER) - Send attempts
- `next_attempt_at` (TIMESTAMPTZ) - Next attempt time
- `claimed_at` (TIMESTAMPTZ) - Claimed timestamp
- `provider` (TEXT) - Email provider
- `provider_message_id` (TEXT) - Provider message ID
- `error` (TEXT) - Error message
- `delivery_status` (TEXT) - Delivery status
- `delivery_updated_at` (TIMESTAMPTZ) - Delivery update timestamp
- `sent_at` (TIMESTAMPTZ) - Sent timestamp
- `created_at` (TIMESTAMPTZ) - Creation timestamp

**Indexes:**
- `email_campaign_recipients_queue_idx` - (campaign_id, status, next_attempt_at)
- `email_campaign_recipients_msg_idx` - (provider_message_id)
- `email_campaign_recipients_sent_idx` - (sent_at)

**Relationships:**
- Many-to-one with `email_campaigns` (campaign_id)
- Many-to-one with `users` (user_id)

**RLS:** Not enabled (public table)

### email_suppressions

**Purpose:** Email suppression list

**Primary Key:** `email` (TEXT)

**Columns:**
- `email` (TEXT) - Suppressed email
- `reason` (TEXT) - 'unsubscribed', 'hard_bounce', 'blocked', 'spam', 'invalid', 'manual'
- `source` (TEXT) - Suppression source
- `note` (TEXT) - Note
- `created_at` (TIMESTAMPTZ) - Creation timestamp

**RLS:** Not enabled (public table)

### content_series

**Purpose:** Content video series

**Primary Key:** `id` (UUID)

**Columns:**
- `id` (UUID) - Primary key
- `title` (TEXT) - Series title
- `description` (TEXT) - Series description
- `thumbnail_url` (TEXT) - Thumbnail URL
- `status` (TEXT) - 'active', 'paused'
- `created_by` (UUID) - Foreign key to users
- `created_at` (TIMESTAMPTZ) - Creation timestamp
- `updated_at` (TIMESTAMPTZ) - Last update timestamp

**Relationships:**
- One-to-many with `content_videos`

**RLS:** Not enabled (public table)

### content_videos

**Purpose:** Scheduled content videos

**Primary Key:** `id` (UUID)

**Columns:**
- `id` (UUID) - Primary key
- `series_id` (UUID) - Foreign key to content_series
- `lesson_number` (INTEGER) - Lesson number
- `sort_order` (INTEGER) - Display order
- `title` (TEXT) - Video title
- `description` (TEXT) - Video description
- `category` (TEXT) - Video category
- `tags` (TEXT[]) - Video tags
- `source_type` (TEXT) - 'upload', 'external'
- `media_asset_id` (UUID) - Foreign key to media_assets
- `external_url` (TEXT) - External video URL
- `external_provider` (TEXT) - External provider
- `thumbnail_url` (TEXT) - Thumbnail URL
- `cover_url` (TEXT) - Cover image URL
- `duration_seconds` (NUMERIC) - Video duration
- `audiences` (TEXT[]) - Target audiences
- `status` (TEXT) - 'draft', 'published', 'paused'
- `manual_lock` (BOOLEAN) - Manual lock flag
- `release_at` (TIMESTAMPTZ) - Release time
- `release_timezone` (TEXT) - Release timezone
- `released_at` (TIMESTAMPTZ) - Actual release timestamp
- `expiry_mode` (TEXT) - 'none', 'days', 'at'
- `expire_after_days` (INTEGER) - Days until expiry
- `expires_at` (TIMESTAMPTZ) - Expiry timestamp
- `access_window_hours` (INTEGER) - Access window in hours
- `notify_enabled` (BOOLEAN) - Notification enabled
- `notify_dashboard` (BOOLEAN) - Notify in dashboard
- `notify_email` (BOOLEAN) - Notify via email
- `notify_at_release` (BOOLEAN) - Notify at release
- `notify_push` (BOOLEAN) - Notify via push
- `reminder_minutes` (INTEGER[]) - Reminder times
- `created_by` (UUID) - Foreign key to users (creator)
- `updated_by` (UUID) - Foreign key to users (updater)
- `created_at` (TIMESTAMPTZ) - Creation timestamp
- `updated_at` (TIMESTAMPTZ) - Last update timestamp

**Indexes:**
- `content_videos_release_idx` - (status, release_at)
- `content_videos_series_idx` - (series_id, sort_order)
- `content_videos_audiences_idx` - GIN index on audiences

**Relationships:**
- Many-to-one with `content_series` (series_id)
- Many-to-one with `media_assets` (media_asset_id)
- One-to-many with `content_video_members`
- One-to-many with `content_jobs`
- One-to-many with `content_video_views`

**RLS:** Not enabled (public table)

### content_video_members

**Purpose:** Individual video access grants

**Primary Key:** (video_id, user_id)

**Columns:**
- `video_id` (UUID) - Foreign key to content_videos
- `user_id` (UUID) - Foreign key to users

**Indexes:**
- `content_video_members_user_idx` - (user_id)

**Relationships:**
- Many-to-one with `content_videos` (video_id)
- Many-to-one with `users` (user_id)

**RLS:** Not enabled (public table)

### content_jobs

**Purpose:** Content release job queue

**Primary Key:** `id` (UUID)

**Columns:**
- `id` (UUID) - Primary key
- `video_id` (UUID) - Foreign key to content_videos
- `kind` (TEXT) - 'reminder', 'release'
- `offset_minutes` (INTEGER) - Offset from release
- `for_release_at` (TIMESTAMPTZ) - Target release time
- `run_at` (TIMESTAMPTZ) - Scheduled run time
- `status` (TEXT) - 'pending', 'running', 'done', 'skipped', 'failed'
- `attempts` (INTEGER) - Run attempts
- `last_error` (TEXT) - Last error
- `recipients` (INTEGER) - Recipient count
- `dedupe_key` (TEXT) - Deduplication key (unique)
- `started_at` (TIMESTAMPTZ) - Start timestamp
- `finished_at` (TIMESTAMPTZ) - Finish timestamp
- `created_at` (TIMESTAMPTZ) - Creation timestamp

**Indexes:**
- `content_jobs_due_idx` - (status, run_at)
- `content_jobs_video_idx` - (video_id)

**Relationships:**
- Many-to-one with `content_videos` (video_id)

**RLS:** Not enabled (public table)

### content_video_views

**Purpose:** Video view tracking

**Primary Key:** (video_id, user_id)

**Columns:**
- `video_id` (UUID) - Foreign key to content_videos
- `user_id` (UUID) - Foreign key to users
- `tier_at_open` (TEXT) - User tier at open
- `source` (TEXT) - 'player', 'external'
- `first_opened_at` (TIMESTAMPTZ) - First open timestamp
- `last_opened_at` (TIMESTAMPTZ) - Last open timestamp
- `open_count` (INTEGER) - Open count
- `progress_pct` (INTEGER) - Progress percentage
- `completed_at` (TIMESTAMPTZ) - Completion timestamp

**Indexes:**
- `content_video_views_opened_idx` - (first_opened_at)

**Relationships:**
- Many-to-one with `content_videos` (video_id)
- Many-to-one with `users` (user_id)

**RLS:** Not enabled (public table)

### feature_cards

**Purpose:** Feature catalogue cards

**Primary Key:** `id` (UUID)

**Columns:**
- `id` (UUID) - Primary key
- `card_key` (TEXT) - Card identifier (unique)
- `title` (TEXT) - Card title
- `description` (TEXT) - Card description
- `benefits` (JSONB) - Benefits array
- `icon` (TEXT) - Icon name
- `image_url` (TEXT) - Card image URL
- `required_tier` (TEXT) - 'free', 'vip', 'vvip'
- `permission_key` (TEXT) - Required permission
- `link_path` (TEXT) - Link path
- `is_visible` (BOOLEAN) - Visibility flag
- `is_active` (BOOLEAN) - Active flag
- `sort_order` (INTEGER) - Display order
- `updated_by` (UUID) - Foreign key to users
- `created_at` (TIMESTAMPTZ) - Creation timestamp
- `updated_at` (TIMESTAMPTZ) - Last update timestamp

**Indexes:**
- `feature_cards_order_idx` - (required_tier, sort_order)

**RLS:** Not enabled (public table)

### email_webhook_events

**Purpose:** Resend webhook event tracking

**Primary Key:** `id` (TEXT)

**Columns:**
- `id` (TEXT) - Svix event ID
- `type` (TEXT) - Event type
- `email_id` (TEXT) - Resend email ID
- `received_at` (TIMESTAMPTZ) - Received timestamp

**RLS:** Not enabled (public table)

### announcements

**Purpose:** Dashboard announcements

**Primary Key:** `id` (UUID)

**Columns:**
- `id` (UUID) - Primary key
- `title` (TEXT) - Announcement title
- `body_html` (TEXT) - Announcement body
- `image_url` (TEXT) - Announcement image
- `link_url` (TEXT) - Link URL
- `link_label` (TEXT) - Link label
- `category` (TEXT) - Category
- `priority` (TEXT) - 'normal', 'important', 'urgent'
- `audiences` (TEXT[]) - Target audiences
- `status` (TEXT) - 'draft', 'scheduled', 'published'
- `publish_at` (TIMESTAMPTZ) - Publish time
- `published_at` (TIMESTAMPTZ) - Published timestamp
- `expires_at` (TIMESTAMPTZ) - Expiry timestamp
- `is_pinned` (BOOLEAN) - Pinned flag
- `is_enabled` (BOOLEAN) - Enabled flag
- `send_email` (BOOLEAN) - Send email flag
- `email_campaign_id` (UUID) - Foreign key to email_campaigns
- `send_push` (BOOLEAN) - Send push flag
- `push_notification_id` (UUID) - Foreign key to notifications
- `created_by` (UUID) - Foreign key to users (creator)
- `updated_by` (UUID) - Foreign key to users (updater)
- `created_at` (TIMESTAMPTZ) - Creation timestamp
- `updated_at` (TIMESTAMPTZ) - Last update timestamp

**Indexes:**
- `announcements_status_idx` - (status, publish_at)

**Relationships:**
- One-to-many with `announcement_members`
- One-to-many with `announcement_reads`
- Many-to-one with `email_campaigns` (email_campaign_id)
- Many-to-one with `notifications` (push_notification_id)

**RLS:** Not enabled (public table)

### announcement_members

**Purpose:** Announcement target members

**Primary Key:** (announcement_id, user_id)

**Columns:**
- `announcement_id` (UUID) - Foreign key to announcements
- `user_id` (UUID) - Foreign key to users

**Indexes:**
- `announcement_members_user_idx` - (user_id)

**Relationships:**
- Many-to-one with `announcements` (announcement_id)
- Many-to-one with `users` (user_id)

**RLS:** Not enabled (public table)

### announcement_reads

**Purpose:** Announcement read tracking

**Primary Key:** (announcement_id, user_id)

**Columns:**
- `announcement_id` (UUID) - Foreign key to announcements
- `user_id` (UUID) - Foreign key to users
- `read_at` (TIMESTAMPTZ) - Read timestamp

**Relationships:**
- Many-to-one with `announcements` (announcement_id)
- Many-to-one with `users` (user_id)

**RLS:** Not enabled (public table)

### live_rooms

**Purpose:** Live streaming rooms

**Primary Key:** `room_key` (TEXT)

**Columns:**
- `room_key` (TEXT) - 'everyone', 'free', 'vip', 'vvip'
- `title` (TEXT) - Room title
- `description` (TEXT) - Room description
- `youtube_url` (TEXT) - YouTube URL
- `room_url` (TEXT) - Room URL
- `room_label` (TEXT) - Room label
- `start_at` (TIMESTAMPTZ) - Start time
- `show_chat` (BOOLEAN) - Show chat flag
- `is_live` (BOOLEAN) - Live flag
- `updated_at` (TIMESTAMPTZ) - Last update timestamp

**RLS:** Not enabled (public table)

## AI AGENT TABLES (schema.sql)

### ai_agent_folders

**Purpose:** Agent folder organization

**Primary Key:** `id` (UUID)

**Columns:**
- `id` (UUID) - Primary key
- `parent_folder_id` (UUID) - Foreign key to ai_agent_folders (self-reference)
- `name` (TEXT) - Folder name
- `slug` (TEXT) - URL slug (unique)
- `description` (TEXT) - Folder description
- `created_by` (UUID) - Foreign key to users
- `updated_by` (UUID) - Foreign key to users
- `created_at` (TIMESTAMPTZ) - Creation timestamp
- `updated_at` (TIMESTAMPTZ) - Last update timestamp

**Indexes:**
- `ai_agent_folders_parent_idx` - (parent_folder_id)

**Relationships:**
- One-to-many with `ai_agents` (folder_id)
- Self-reference for nested folders

**RLS:** Enabled (private table)

### ai_agents

**Purpose:** AI agent marketplace listings

**Primary Key:** `id` (UUID)

**Columns:**
- `id` (UUID) - Primary key
- `folder_id` (UUID) - Foreign key to ai_agent_folders
- `slug` (TEXT) - URL slug (unique)
- `name` (TEXT) - Agent name
- `description` (TEXT) - Agent description
- `icon` (TEXT) - Icon name
- `cover_url` (TEXT) - Cover image URL
- `capabilities` (JSONB) - Capabilities array
- `backend_agent_id` (TEXT) - Backend agent ID
- `execution_config` (JSONB) - Execution configuration
- `system_prompt` (TEXT) - System prompt
- `price_minor` (BIGINT) - Price in minor units
- `yearly_price_minor` (BIGINT) - Yearly price
- `currency` (TEXT) - Currency code
- `billing_period` (TEXT) - 'monthly', 'yearly', 'one_time'
- `trial_days` (INTEGER) - Trial days
- `usage_limit` (INTEGER) - Usage limit
- `status` (TEXT) - 'draft', 'published', 'disabled'
- `included_tier` (TEXT) - Included membership tier
- `plan_only` (BOOLEAN) - Plan-only flag
- `sales_mode` (TEXT) - 'individual', 'addon', 'exclusive', 'hidden'
- `addon_price` (BIGINT) - Add-on price
- `studio_models` (UUID[]) - Allowed studio models
- `integrations` (TEXT[]) - Required integrations
- `use_cases` (TEXT) - Use cases
- `instructions_public` (TEXT) - Public instructions
- `public_skills` (TEXT) - Public skills
- `public_workflows` (TEXT) - Public workflows
- `paystack_monthly_plan_code` (TEXT) - Paystack monthly plan code
- `paystack_yearly_plan_code` (TEXT) - Paystack yearly plan code
- `paystack_monthly_plan_price` (BIGINT) - Paystack monthly price
- `paystack_yearly_plan_price` (BIGINT) - Paystack yearly price
- `live_version` (UUID) - Foreign key to ai_versions
- `created_by` (UUID) - Foreign key to users
- `updated_by` (UUID) - Foreign key to users
- `created_at` (TIMESTAMPTZ) - Creation timestamp
- `updated_at` (TIMESTAMPTZ) - Last update timestamp

**Indexes:**
- `ai_agents_folder_idx` - (folder_id, name)
- `ai_agents_catalog_idx` - (status, folder_id, name)

**Relationships:**
- Many-to-one with `ai_agent_folders` (folder_id)
- One-to-many with `ai_agent_questionnaires`
- One-to-many with `ai_agent_subscriptions`
- One-to-many with `ai_agent_files`
- Many-to-one with `membership_plans` (included_tier)
- Many-to-one with `ai_versions` (live_version)

**RLS:** Enabled (private table)

**Triggers:**
- `ai_publish_assign` - Auto-assigns to members on publication

### ai_agent_questionnaires

**Purpose:** Agent setup questionnaires

**Primary Key:** `id` (UUID)

**Columns:**
- `id` (UUID) - Primary key
- `agent_id` (UUID) - Foreign key to ai_agents (unique)
- `title` (TEXT) - Questionnaire title
- `description` (TEXT) - Questionnaire description
- `status` (TEXT) - 'draft', 'published'
- `published_at` (TIMESTAMPTZ) - Publication timestamp
- `updated_by` (UUID) - Foreign key to users
- `created_at` (TIMESTAMPTZ) - Creation timestamp
- `updated_at` (TIMESTAMPTZ) - Last update timestamp

**Relationships:**
- Many-to-one with `ai_agents` (agent_id)
- One-to-many with `ai_agent_questions`
- One-to-many with `ai_agent_responses`

**RLS:** Enabled (private table)

### ai_agent_questions

**Purpose:** Questionnaire questions

**Primary Key:** `id` (UUID)

**Columns:**
- `id` (UUID) - Primary key
- `questionnaire_id` (UUID) - Foreign key to ai_agent_questionnaires
- `field_type` (TEXT) - 'short_text', 'long_text', 'single_choice', 'multiple_choice', 'yes_no', 'number', 'date', 'file_upload', 'url'
- `title` (TEXT) - Question title
- `description` (TEXT) - Question description
- `is_required` (BOOLEAN) - Required flag
- `answer_options` (JSONB) - Answer options
- `validation` (JSONB) - Validation rules
- `conditional_visibility` (JSONB) - Conditional visibility
- `sort_order` (INTEGER) - Display order
- `created_at` (TIMESTAMPTZ) - Creation timestamp
- `updated_at` (TIMESTAMPTZ) - Last update timestamp

**Indexes:**
- `ai_agent_questions_order_idx` - (questionnaire_id, sort_order, created_at)

**Relationships:**
- Many-to-one with `ai_agent_questionnaires` (questionnaire_id)

**RLS:** Enabled (private table)

### ai_agent_subscriptions

**Purpose:** Customer agent subscriptions

**Primary Key:** `id` (UUID)

**Unique:** (user_id, agent_id)

**Columns:**
- `id` (UUID) - Primary key
- `user_id` (UUID) - Foreign key to users
- `agent_id` (UUID) - Foreign key to ai_agents
- `status` (TEXT) - 'pending', 'trialing', 'active', 'past_due', 'paused', 'cancelled', 'expired'
- `execution_status` (TEXT) - 'needs_setup', 'configured', 'active', 'paused'
- `billing_period` (TEXT) - 'monthly', 'yearly', 'one_time'
- `price_minor` (BIGINT) - Price in minor units
- `currency` (TEXT) - Currency code
- `current_period_start` (TIMESTAMPTZ) - Period start
- `current_period_end` (TIMESTAMPTZ) - Period end
- `cancel_at_period_end` (BOOLEAN) - Cancel at period end flag
- `provider` (TEXT) - 'paystack', 'admin'
- `provider_customer_code` (TEXT) - Provider customer code
- `provider_subscription_code` (TEXT) - Provider subscription code (unique)
- `provider_cancel_token` (TEXT) - Provider cancel token
- `cancelled_at` (TIMESTAMPTZ) - Cancellation timestamp
- `plan_assignment` (BOOLEAN) - Plan assignment flag
- `payment_id` (UUID) - Foreign key to agent_billing_records
- `server_model` (TEXT) - Server model
- `chosen_model` (UUID) - Foreign key to studio_models
- `share_brain` (BOOLEAN) - Share brain flag
- `mcp_enabled` (BOOLEAN) - MCP enabled flag
- `interview` (JSONB) - Interview data
- `created_at` (TIMESTAMPTZ) - Creation timestamp
- `updated_at` (TIMESTAMPTZ) - Last update timestamp

**Indexes:**
- `ai_agent_subscriptions_user_idx` - (user_id, status, current_period_end)
- `ai_agent_subscriptions_agent_idx` - (agent_id, status)

**Relationships:**
- Many-to-one with `users` (user_id)
- Many-to-one with `ai_agents` (agent_id)
- Many-to-one with `agent_billing_records` (payment_id)
- Many-to-one with `studio_models` (chosen_model)
- One-to-many with `ai_agent_model_credentials`
- One-to-many with `ai_agent_executions`
- One-to-many with `ai_agent_usage`
- One-to-many with `ai_memories`
- One-to-many with `ai_conversations`

**RLS:** Enabled (private table)

**Triggers:**
- `ai_new_assignment` - Creates brain on new subscription

### ai_agent_model_credentials

**Purpose:** Customer BYOK credentials

**Primary Key:** `id` (UUID)

**Columns:**
- `id` (UUID) - Primary key
- `subscription_id` (UUID) - Foreign key to ai_agent_subscriptions (unique)
- `user_id` (UUID) - Foreign key to users
- `provider` (TEXT) - 'openai', 'anthropic', 'openrouter', 'groq', 'together', 'gemini'
- `model` (TEXT) - Model name
- `api_key_ciphertext` (TEXT) - Encrypted API key
- `created_at` (TIMESTAMPTZ) - Creation timestamp
- `updated_at` (TIMESTAMPTZ) - Last update timestamp

**Indexes:**
- `ai_agent_model_credentials_owner_idx` - (user_id, subscription_id)

**Relationships:**
- Many-to-one with `ai_agent_subscriptions` (subscription_id)
- Many-to-one with `users` (user_id)

**RLS:** Enabled (private table)

### agent_billing_records

**Purpose:** Agent payment records

**Primary Key:** `id` (UUID)

**Columns:**
- `id` (UUID) - Primary key
- `user_id` (UUID) - Foreign key to users
- `agent_id` (UUID) - Foreign key to ai_agents
- `subscription_id` (UUID) - Foreign key to ai_agent_subscriptions
- `reference` (TEXT) - Payment reference (unique)
- `provider_reference` (TEXT) - Provider reference (unique)
- `billing_kind` (TEXT) - 'initial', 'renewal', 'one_time'
- `amount_minor` (BIGINT) - Amount in minor units
- `currency` (TEXT) - Currency code
- `status` (TEXT) - 'pending', 'paid', 'failed', 'review', 'refunded'
- `verified_via` (TEXT) - 'callback', 'webhook'
- `gateway_response` (TEXT) - Gateway response
- `raw` (JSONB) - Raw response
- `paid_at` (TIMESTAMPTZ) - Payment timestamp
- `checkout_period` (TEXT) - Checkout period
- `is_addon` (BOOLEAN) - Add-on flag
- `created_at` (TIMESTAMPTZ) - Creation timestamp
- `updated_at` (TIMESTAMPTZ) - Last update timestamp

**Indexes:**
- `agent_billing_user_idx` - (user_id, created_at DESC)
- `agent_billing_subscription_idx` - (subscription_id, paid_at DESC)

**Relationships:**
- Many-to-one with `users` (user_id)
- Many-to-one with `ai_agents` (agent_id)
- Many-to-one with `ai_agent_subscriptions` (subscription_id)
- One-to-many with `ai_agent_subscriptions` (payment_id)

**RLS:** Enabled (private table)

### ai_agent_responses

**Purpose:** Agent questionnaire responses

**Primary Key:** `id` (UUID)

**Unique:** (user_id, agent_id)

**Columns:**
- `id` (UUID) - Primary key
- `user_id` (UUID) - Foreign key to users
- `agent_id` (UUID) - Foreign key to ai_agents
- `questionnaire_id` (UUID) - Foreign key to ai_agent_questionnaires
- `answers` (JSONB) - Response answers
- `updated_at` (TIMESTAMPTZ) - Last update timestamp

**Indexes:**
- `ai_agent_responses_owner_idx` - (user_id, agent_id)

**Relationships:**
- Many-to-one with `users` (user_id)
- Many-to-one with `ai_agents` (agent_id)
- Many-to-one with `ai_agent_questionnaires` (questionnaire_id)

**RLS:** Enabled (private table)

### ai_agent_executions

**Purpose:** Agent execution logs

**Primary Key:** `id` (UUID)

**Columns:**
- `id` (UUID) - Primary key
- `user_id` (UUID) - Foreign key to users
- `agent_id` (UUID) - Foreign key to ai_agents
- `subscription_id` (UUID) - Foreign key to ai_agent_subscriptions
- `source` (TEXT) - 'website', 'chatgpt', 'claude', 'mcp'
- `status` (TEXT) - 'queued', 'running', 'succeeded', 'failed', 'cancelled'
- `request_data` (JSONB) - Request data
- `result_data` (JSONB) - Result data
- `error_message` (TEXT) - Error message
- `cancel_requested` (BOOLEAN) - Cancel requested flag
- `model` (TEXT) - Model used
- `provider` (TEXT) - Provider used
- `input_tokens` (INTEGER) - Input tokens
- `output_tokens` (INTEGER) - Output tokens
- `cost_microusd` (BIGINT) - Cost in micro-USD
- `attempts` (INTEGER) - Execution attempts
- `queued_at` (TIMESTAMPTZ) - Queued timestamp
- `started_at` (TIMESTAMPTZ) - Start timestamp
- `finished_at` (TIMESTAMPTZ) - Finish timestamp
- `expires_at` (TIMESTAMPTZ) - Expiry timestamp (30 days)
- `conversation_id` (UUID) - Foreign key to ai_conversations
- `idempotency_key` (TEXT) - Idempotency key
- `version_id` (UUID) - Foreign key to ai_versions
- `pass_id` (UUID) - Foreign key to studio_passes
- `connection_id` (UUID) - Foreign key to mcp_connections
- `created_at` (TIMESTAMPTZ) - Creation timestamp

**Indexes:**
- `ai_agent_executions_queue_idx` - (status, queued_at)
- `ai_agent_executions_owner_idx` - (user_id, created_at DESC)
- `ai_agent_executions_agent_idx` - (agent_id, status, created_at DESC)
- `ai_run_once` - Unique (user_id, agent_id, idempotency_key)
- `ai_turns` - (conversation_id, created_at)

**Relationships:**
- Many-to-one with `users` (user_id)
- Many-to-one with `ai_agents` (agent_id)
- Many-to-one with `ai_agent_subscriptions` (subscription_id)
- Many-to-one with `ai_conversations` (conversation_id)
- Many-to-one with `ai_versions` (version_id)
- Many-to-one with `studio_passes` (pass_id)
- Many-to-one with `mcp_connections` (connection_id)
- One-to-many with `ai_agent_usage`

**RLS:** Enabled (private table)

### ai_agent_usage

**Purpose:** Agent usage tracking

**Primary Key:** `id` (UUID)

**Columns:**
- `id` (UUID) - Primary key
- `execution_id` (UUID) - Foreign key to ai_agent_executions (unique)
- `user_id` (UUID) - Foreign key to users
- `agent_id` (UUID) - Foreign key to ai_agents
- `subscription_id` (UUID) - Foreign key to ai_agent_subscriptions
- `input_tokens` (INTEGER) - Input tokens
- `output_tokens` (INTEGER) - Output tokens
- `cost_microusd` (BIGINT) - Cost in micro-USD
- `created_at` (TIMESTAMPTZ) - Creation timestamp

**Indexes:**
- `ai_agent_usage_period_idx` - (subscription_id, created_at DESC)

**Relationships:**
- Many-to-one with `ai_agent_executions` (execution_id)
- Many-to-one with `users` (user_id)
- Many-to-one with `ai_agents` (agent_id)
- Many-to-one with `ai_agent_subscriptions` (subscription_id)

**RLS:** Enabled (private table)

### ai_agent_files

**Purpose:** Agent file attachments

**Primary Key:** `id` (UUID)

**Unique:** (agent_id, storage_public_id)

**Columns:**
- `id` (UUID) - Primary key
- `agent_id` (UUID) - Foreign key to ai_agents
- `uploaded_by` (UUID) - Foreign key to users
- `storage_public_id` (TEXT) - Cloudinary public ID
- `original_filename` (TEXT) - Original filename
- `content_type` (TEXT) - Content type
- `bytes` (BIGINT) - File size
- `created_at` (TIMESTAMPTZ) - Creation timestamp

**Indexes:**
- `ai_agent_files_agent_idx` - (agent_id, created_at DESC)

**Relationships:**
- Many-to-one with `ai_agents` (agent_id)
- Many-to-one with `users` (uploaded_by)

**RLS:** Enabled (private table)

## BUSINESS BRAIN TABLES (schema.sql)

### ai_brains

**Purpose:** Customer Business Brain

**Primary Key:** `user_id` (UUID)

**Columns:**
- `user_id` (UUID) - Foreign key to users (primary key)
- `profile` (JSONB) - Business profile data
- `memory_enabled` (BOOLEAN) - Memory enabled flag
- `allow_support` (BOOLEAN) - Support access flag
- `updated_at` (TIMESTAMPTZ) - Last update timestamp

**Relationships:**
- One-to-one with `users` (user_id)

**RLS:** Enabled (private table)

### ai_documents

**Purpose:** Business Brain documents

**Primary Key:** `id` (UUID)

**Unique:** (user_id, id)

**Columns:**
- `id` (UUID) - Primary key
- `user_id` (UUID) - Foreign key to users
- `name` (TEXT) - Document name
- `body` (BYTEA) - Document content
- `status` (TEXT) - 'queued', 'processing', 'indexed', 'failed'
- `created_at` (TIMESTAMPTZ) - Creation timestamp
- `started_at` (TIMESTAMPTZ) - Processing start
- `indexed_at` (TIMESTAMPTZ) - Indexing completion

**Indexes:**
- `ai_document_queue` - (status, created_at)

**Relationships:**
- Many-to-one with `users` (user_id)
- One-to-many with `ai_chunks`

**RLS:** Enabled (private table)

### ai_chunks

**Purpose:** Document chunks for search

**Primary Key:** (document_id, position)

**Columns:**
- `user_id` (UUID) - Foreign key to users
- `document_id` (UUID) - Foreign key to ai_documents
- `position` (INTEGER) - Chunk position
- `content` (TEXT) - Chunk content

**Indexes:**
- `ai_search` - GIN index on to_tsvector('simple', content)
- `ai_chunks_owner` - (user_id)

**Relationships:**
- Many-to-one with `ai_documents` (document_id)
- Many-to-one with `users` (user_id)

**RLS:** Enabled (private table)

### ai_memories

**Purpose:** Agent-specific memory

**Primary Key:** (user_id, agent_id, key)

**Columns:**
- `user_id` (UUID) - Foreign key to users
- `agent_id` (UUID) - Foreign key to ai_agents
- `key` (TEXT) - Memory key
- `value` (TEXT) - Memory value
- `updated_at` (TIMESTAMPTZ) - Last update timestamp

**Relationships:**
- Many-to-one with `ai_agent_subscriptions` (user_id, agent_id)

**RLS:** Enabled (private table)

### ai_conversations

**Purpose:** Agent conversation history

**Primary Key:** `id` (UUID)

**Unique:** (user_id, agent_id, id)

**Columns:**
- `id` (UUID) - Primary key
- `user_id` (UUID) - Foreign key to users
- `agent_id` (UUID) - Foreign key to ai_agents
- `title` (TEXT) - Conversation title
- `summary` (TEXT) - Conversation summary
- `updated_at` (TIMESTAMPTZ) - Last update timestamp

**Relationships:**
- Many-to-one with `ai_agent_subscriptions` (user_id, agent_id)
- One-to-many with `ai_agent_executions`

**RLS:** Enabled (private table)

## MCP TABLES (schema.sql)

### mcp_connections

**Purpose:** MCP OAuth connections

**Primary Key:** `id` (UUID)

**Columns:**
- `id` (UUID) - Primary key
- `user_id` (UUID) - Foreign key to users
- `provider` (TEXT) - 'chatgpt', 'claude', 'mcp'
- `oauth_client_id` (TEXT) - OAuth client ID
- `scopes` (TEXT[]) - Granted scopes
- `status` (TEXT) - 'active', 'revoked'
- `created_at` (TIMESTAMPTZ) - Creation timestamp
- `last_seen_at` (TIMESTAMPTZ) - Last seen timestamp
- `revoked_at` (TIMESTAMPTZ) - Revocation timestamp
- `account_version` (INTEGER) - Account version

**Indexes:**
- `mcp_connections_owner_idx` - (user_id, provider, status)

**Relationships:**
- Many-to-one with `users` (user_id)
- One-to-many with `oauth_authorization_codes`
- One-to-many with `oauth_refresh_tokens`
- One-to-many with `ai_agent_executions`

**RLS:** Enabled (private table)

### oauth_clients

**Purpose:** OAuth client registrations

**Primary Key:** `client_id` (TEXT)

**Columns:**
- `client_id` (TEXT) - Client ID
- `client_name` (TEXT) - Client name
- `client_uri` (TEXT) - Client URI
- `redirect_uris` (JSONB) - Allowed redirect URIs
- `grant_types` (TEXT[]) - Allowed grant types
- `response_types` (TEXT[]) - Allowed response types
- `token_endpoint_auth_method` (TEXT) - Token endpoint auth method
- `created_at` (TIMESTAMPTZ) - Creation timestamp

**Relationships:**
- One-to-many with `oauth_authorization_codes`
- One-to-many with `oauth_refresh_tokens`

**RLS:** Not enabled (public table)

### oauth_authorization_codes

**Purpose:** OAuth authorization codes

**Primary Key:** `code_hash` (TEXT)

**Columns:**
- `code_hash` (TEXT) - Hashed code
- `client_id` (TEXT) - Foreign key to oauth_clients
- `user_id` (UUID) - Foreign key to users
- `connection_id` (UUID) - Foreign key to mcp_connections
- `resource` (TEXT) - Resource identifier
- `redirect_uri` (TEXT) - Redirect URI
- `scope` (TEXT) - Granted scope
- `code_challenge` (TEXT) - PKCE challenge
- `expires_at` (TIMESTAMPTZ) - Expiry timestamp
- `used_at` (TIMESTAMPTZ) - Used timestamp
- `created_at` (TIMESTAMPTZ) - Creation timestamp

**Relationships:**
- Many-to-one with `oauth_clients` (client_id)
- Many-to-one with `users` (user_id)
- Many-to-one with `mcp_connections` (connection_id)

**RLS:** Enabled (private table)

### oauth_refresh_tokens

**Purpose:** OAuth refresh tokens

**Primary Key:** `token_hash` (TEXT)

**Columns:**
- `token_hash` (TEXT) - Hashed token
- `client_id` (TEXT) - Foreign key to oauth_clients
- `user_id` (UUID) - Foreign key to users
- `connection_id` (UUID) - Foreign key to mcp_connections
- `resource` (TEXT) - Resource identifier
- `scope` (TEXT) - Granted scope
- `expires_at` (TIMESTAMPTZ) - Expiry timestamp
- `revoked_at` (TIMESTAMPTZ) - Revocation timestamp
- `replaced_by_hash` (TEXT) - Replacement token hash
- `created_at` (TIMESTAMPTZ) - Creation timestamp

**Indexes:**
- `oauth_refresh_owner_idx` - (user_id, client_id, revoked_at)

**Relationships:**
- Many-to-one with `oauth_clients` (client_id)
- Many-to-one with `users` (user_id)
- Many-to-one with `mcp_connections` (connection_id)

**RLS:** Enabled (private table)

## AI VERSIONING TABLES (schema.sql)

### ai_versions

**Purpose:** Agent version history

**Primary Key:** `id` (UUID)

**Unique:** (agent_id, revision), (agent_id, id)

**Columns:**
- `id` (UUID) - Primary key
- `agent_id` (UUID) - Foreign key to ai_agents
- `revision` (INTEGER) - Revision number
- `author` (UUID) - Foreign key to users
- `created_at` (TIMESTAMPTZ) - Creation timestamp
- `prompt` (TEXT) - System prompt
- `settings` (JSONB) - Execution settings
- `backend_id` (TEXT) - Backend ID

**Relationships:**
- Many-to-one with `ai_agents` (agent_id)
- Many-to-one with `users` (author)
- One-to-many with `ai_sources`
- One-to-many with `ai_agents` (live_version)

**RLS:** Enabled (private table)

### ai_sources

**Purpose:** Agent source files

**Primary Key:** (version_id, path)

**Columns:**
- `version_id` (UUID) - Foreign key to ai_versions
- `path` (TEXT) - File path
- `kind` (TEXT) - File kind
- `digest` (TEXT) - File digest
- `body` (BYTEA) - File content

**Relationships:**
- Many-to-one with `ai_versions` (version_id)

**RLS:** Enabled (private table)

## AI POLICY TABLES (schema.sql)

### ai_provider_policy

**Purpose:** AI provider enablement

**Primary Key:** `provider` (TEXT)

**Columns:**
- `provider` (TEXT) - Provider name
- `enabled` (BOOLEAN) - Enabled status

**RLS:** Not enabled (public table)

### ai_events

**Purpose:** AI event logging

**Primary Key:** `id` (BIGSERIAL)

**Columns:**
- `id` (BIGSERIAL) - Primary key
- `user_id` (UUID) - Foreign key to users
- `connection_id` (UUID) - Foreign key to mcp_connections
- `operation` (TEXT) - Operation name
- `outcome` (TEXT) - Operation outcome
- `created_at` (TIMESTAMPTZ) - Creation timestamp

**Indexes:**
- `ai_events_time` - (created_at DESC)

**Relationships:**
- Many-to-one with `users` (user_id)
- Many-to-one with `mcp_connections` (connection_id)

**RLS:** Not enabled (public table)

### ai_retention

**Purpose:** AI data retention policy

**Primary Key:** `singleton` (BOOLEAN)

**Columns:**
- `singleton` (BOOLEAN) - Singleton flag
- `days` (INTEGER) - Retention days (minimum 30)

**RLS:** Not enabled (public table)

## YOUTUBE LIVE TABLES (schema.sql)

### youtube_live_sessions

**Purpose:** YouTube live session scheduling

**Primary Key:** `id` (UUID)

**Unique:** (youtube_id, start_at) WHERE status <> 'cancelled'

**Columns:**
- `id` (UUID) - Primary key
- `youtube_id` (TEXT) - YouTube video ID
- `youtube_url` (TEXT) - YouTube URL
- `title` (TEXT) - Session title
- `description` (TEXT) - Session description
- `start_at` (TIMESTAMPTZ) - Start time
- `end_at` (TIMESTAMPTZ) - End time
- `time_zone` (TEXT) - Timezone
- `audience` (TEXT) - 'everyone', 'free', 'vip', 'vvip', 'selected'
- `user_ids` (UUID[]) - Specific user IDs
- `status` (TEXT) - 'scheduled', 'available', 'live', 'completed', 'cancelled'
- `created_by` (UUID) - Foreign key to users
- `created_at` (TIMESTAMPTZ) - Creation timestamp
- `updated_at` (TIMESTAMPTZ) - Last update timestamp

**Indexes:**
- `youtube_slot` - Unique (youtube_id, start_at) WHERE status <> 'cancelled'
- `youtube_window` - (end_at, start_at) WHERE status <> 'cancelled'

**RLS:** Enabled (private table)

## SESSION TABLES (schema.sql)

### web_sessions

**Purpose:** Web session tracking

**Primary Key:** `id` (UUID)

**Columns:**
- `id` (UUID) - Primary key
- `user_id` (UUID) - Foreign key to users
- `token_version` (INTEGER) - Token version
- `device` (TEXT) - Device description
- `created_at` (TIMESTAMPTZ) - Creation timestamp
- `last_seen_at` (TIMESTAMPTZ) - Last seen timestamp
- `expires_at` (TIMESTAMPTZ) - Expiry timestamp
- `revoked_at` (TIMESTAMPTZ) - Revocation timestamp

**Indexes:**
- `web_session_owner` - (user_id, expires_at)

**Relationships:**
- Many-to-one with `users` (user_id)

**RLS:** Enabled (private table)

## STUDIO PLATFORM TABLES (platform.sql)

### studio_plans

**Purpose:** Studio subscription plans

**Primary Key:** `code` (TEXT)

**Columns:**
- `code` (TEXT) - Plan code
- `kind` (TEXT) - 'workspace', 'mcp', 'topup'
- `name` (TEXT) - Plan name
- `price` (BIGINT) - Plan price
- `enabled` (BOOLEAN) - Enabled status
- `tokens` (BIGINT) - Token allocation
- `days` (INTEGER) - Plan duration
- `agent_limit` (INTEGER) - Agent limit
- `plugin_limit` (INTEGER) - Plugin limit
- `request_limit` (INTEGER) - Request limit
- `execution_limit` (INTEGER) - Execution limit
- `rpm` (INTEGER) - Requests per minute
- `premium` (BOOLEAN) - Premium flag
- `backend_model` (BOOLEAN) - Backend model flag
- `request_cost` (INTEGER) - Request cost
- `tool_cost` (INTEGER) - Tool cost
- `storage_cost` (INTEGER) - Storage cost
- `options` (JSONB) - Plan options
- `archived` (BOOLEAN) - Archived flag

**RLS:** Enabled (private table)

### studio_invoices

**Purpose:** Studio invoices

**Primary Key:** `reference` (TEXT)

**Columns:**
- `reference` (TEXT) - Invoice reference
- `user_id` (UUID) - Foreign key to users
- `plan` (JSONB) - Plan details
- `amount` (BIGINT) - Invoice amount
- `status` (TEXT) - Invoice status
- `transaction_id` (TEXT) - Transaction ID (unique)
- `created_at` (TIMESTAMPTZ) - Creation timestamp
- `paid_at` (TIMESTAMPTZ) - Payment timestamp
- `refund_status` (TEXT) - Refund status

**Indexes:**
- `studio_invoice_owner` - (user_id, created_at)

**Relationships:**
- Many-to-one with `users` (user_id)
- One-to-one with `studio_passes`

**RLS:** Enabled (private table)

### studio_passes

**Purpose:** Active subscription passes

**Primary Key:** `id` (UUID)

**Columns:**
- `id` (UUID) - Primary key
- `user_id` (UUID) - Foreign key to users
- `kind` (TEXT) - 'workspace', 'mcp'
- `plan` (JSONB) - Plan details
- `starts` (TIMESTAMPTZ) - Start timestamp
- `ends` (TIMESTAMPTZ) - End timestamp
- `reference` (TEXT) - Foreign key to studio_invoices (unique)
- `requests` (INTEGER) - Request count
- `executions` (INTEGER) - Execution count
- `remote_executions` (INTEGER) - Remote execution count
- `window_start` (TIMESTAMPTZ) - Window start
- `recent` (INTEGER) - Recent count
- `stopped_at` (TIMESTAMPTZ) - Stop timestamp
- `cancelled_at` (TIMESTAMPTZ) - Cancellation timestamp
- `grace_until` (TIMESTAMPTZ) - Grace period end
- `created_at` (TIMESTAMPTZ) - Creation timestamp

**Indexes:**
- `studio_pass_owner` - (user_id, kind, ends)

**Relationships:**
- Many-to-one with `users` (user_id)
- Many-to-one with `studio_invoices` (reference)
- One-to-many with `studio_selections`
- One-to-many with `ai_agent_executions`

**RLS:** Enabled (private table)

### studio_ledger

**Purpose:** Token/credit ledger

**Primary Key:** `entry` (TEXT)

**Columns:**
- `entry` (TEXT) - Entry identifier
- `user_id` (UUID) - Foreign key to users
- `amount` (BIGINT) - Credit amount
- `created_at` (TIMESTAMPTZ) - Creation timestamp
- `valid_from` (TIMESTAMPTZ) - Valid from timestamp
- `execution_id` (UUID) - Foreign key to ai_agent_executions
- `reason` (TEXT) - Transaction reason

**Indexes:**
- `studio_balance` - (user_id, valid_from)

**Relationships:**
- Many-to-one with `users` (user_id)
- Many-to-one with `ai_agent_executions` (execution_id)

**RLS:** Enabled (private table)

### studio_models

**Purpose:** AI model configurations

**Primary Key:** `id` (UUID)

**Unique:** (provider, model)

**Columns:**
- `id` (UUID) - Primary key
- `label` (TEXT) - Model label
- `provider` (TEXT) - Provider name
- `model` (TEXT) - Model name
- `enabled` (BOOLEAN) - Enabled status
- `premium` (BOOLEAN) - Premium flag
- `input_cost` (BIGINT) - Input cost
- `output_cost` (BIGINT) - Output cost
- `priority` (INTEGER) - Selection priority
- `rpm` (INTEGER) - Rate limit
- `checked_at` (TIMESTAMPTZ) - Health check timestamp
- `healthy` (BOOLEAN) - Health status

**Relationships:**
- One-to-many with `studio_model_calls`
- Many-to-one with `ai_agents` (studio_models)
- Many-to-one with `ai_agent_subscriptions` (chosen_model)

**RLS:** Enabled (private table)

### studio_model_calls

**Purpose:** Model call tracking

**Primary Key:** `id` (UUID)

**Columns:**
- `id` (UUID) - Primary key
- `model_id` (UUID) - Foreign key to studio_models
- `execution_id` (UUID) - Foreign key to ai_agent_executions
- `created_at` (TIMESTAMPTZ) - Creation timestamp
- `success` (BOOLEAN) - Success flag
- `input_tokens` (BIGINT) - Input tokens
- `output_tokens` (BIGINT) - Output tokens
- `cost` (BIGINT) - Call cost

**Indexes:**
- `studio_call_time` - (model_id, created_at)

**Relationships:**
- Many-to-one with `studio_models` (model_id)
- Many-to-one with `ai_agent_executions` (execution_id)

**RLS:** Enabled (private table)

### studio_policy

**Purpose:** Studio policy settings

**Primary Key:** `singleton` (BOOLEAN)

**Columns:**
- `singleton` (BOOLEAN) - Singleton flag
- `byok` (BOOLEAN) - BYOK enabled flag
- `advisor` (UUID) - Foreign key to studio_models
- `last_analysis` (TIMESTAMPTZ) - Last analysis timestamp

**Relationships:**
- Many-to-one with `studio_models` (advisor)

**RLS:** Enabled (private table)

### studio_plugins

**Purpose:** Plugin provider registry

**Primary Key:** `provider` (TEXT)

**Columns:**
- `provider` (TEXT) - Provider name
- `enabled` (BOOLEAN) - Enabled status
- `cost` (INTEGER) - Cost per operation

**Relationships:**
- One-to-many with `studio_connections`

**RLS:** Enabled (private table)

### studio_connections

**Purpose:** Plugin OAuth connections

**Primary Key:** `id` (UUID)

**Unique:** (user_id, provider, identity), (user_id, id)

**Columns:**
- `id` (UUID) - Primary key
- `user_id` (UUID) - Foreign key to users
- `provider` (TEXT) - Foreign key to studio_plugins
- `identity` (TEXT) - Provider identity
- `label` (TEXT) - Connection label
- `ciphertext` (TEXT) - Encrypted credentials
- `status` (TEXT) - Connection status
- `expires` (TIMESTAMPTZ) - Expiry timestamp
- `created_at` (TIMESTAMPTZ) - Creation timestamp

**Relationships:**
- Many-to-one with `users` (user_id)
- Many-to-one with `studio_plugins` (provider)
- One-to-many with `studio_grants`
- One-to-many with `studio_oauth`
- One-to-many with `studio_actions`

**RLS:** Enabled (private table)

### studio_grants

**Purpose:** Agent-to-connection authorization

**Primary Key:** (user_id, agent_id, connection_id)

**Columns:**
- `user_id` (UUID) - Foreign key to users
- `agent_id` (UUID) - Foreign key to ai_agents
- `connection_id` (UUID) - Foreign key to studio_connections

**Relationships:**
- Many-to-one with `ai_agent_subscriptions` (user_id, agent_id)
- Many-to-one with `studio_connections` (user_id, id)

**RLS:** Enabled (private table)

### studio_oauth

**Purpose:** Plugin OAuth flow state

**Primary Key:** `digest` (TEXT)

**Columns:**
- `digest` (TEXT) - OAuth flow digest
- `user_id` (UUID) - Foreign key to users
- `provider` (TEXT) - Foreign key to studio_plugins
- `verifier` (TEXT) - PKCE verifier
- `connection_id` (UUID) - Foreign key to studio_connections
- `expires` (TIMESTAMPTZ) - Expiry timestamp
- `account_version` (INTEGER) - Account version

**Relationships:**
- Many-to-one with `users` (user_id)
- Many-to-one with `studio_plugins` (provider)
- Many-to-one with `studio_connections` (connection_id)

**RLS:** Enabled (private table)

### studio_actions

**Purpose:** Plugin action logs

**Primary Key:** `id` (UUID)

**Columns:**
- `id` (UUID) - Primary key
- `user_id` (UUID) - Foreign key to users
- `agent_id` (UUID) - Foreign key to ai_agents
- `provider` (TEXT) - Provider name
- `connection_id` (UUID) - Foreign key to studio_connections
- `channel` (TEXT) - Action channel
- `operation` (TEXT) - Operation name
- `success` (BOOLEAN) - Success flag
- `latency` (INTEGER) - Latency in ms
- `cost` (BIGINT) - Operation cost
- `created_at` (TIMESTAMPTZ) - Creation timestamp

**Relationships:**
- Many-to-one with `users` (user_id)
- Many-to-one with `ai_agents` (agent_id)
- Many-to-one with `studio_connections` (connection_id)

**RLS:** Enabled (private table)

### studio_ideas

**Purpose:** AI-generated ideas

**Primary Key:** `id` (UUID)

**Columns:**
- `id` (UUID) - Primary key
- `fingerprint` (TEXT) - Idea fingerprint (unique)
- `proposal` (JSONB) - Idea proposal
- `status` (TEXT) - 'pending', 'approved', 'rejected'
- `created_at` (TIMESTAMPTZ) - Creation timestamp
- `reviewed_by` (UUID) - Foreign key to users
- `reviewed_at` (TIMESTAMPTZ) - Review timestamp

**Relationships:**
- Many-to-one with `users` (reviewed_by)

**RLS:** Enabled (private table)

### studio_feedback

**Purpose:** User feedback

**Primary Key:** `id` (UUID)

**Columns:**
- `id` (UUID) - Primary key
- `user_id` (UUID) - Foreign key to users
- `topic` (TEXT) - Feedback topic
- `detail` (TEXT) - Feedback detail
- `resolved` (BOOLEAN) - Resolved flag
- `created_at` (TIMESTAMPTZ) - Creation timestamp

**Relationships:**
- Many-to-one with `users` (user_id)

**RLS:** Enabled (private table)

### studio_requests

**Purpose:** User support requests

**Primary Key:** `id` (UUID)

**Columns:**
- `id` (UUID) - Primary key
- `user_id` (UUID) - Foreign key to users
- `body` (TEXT) - Request body
- `status` (TEXT) - 'open', 'in_progress', 'closed'
- `reply` (TEXT) - Support reply
- `created_at` (TIMESTAMPTZ) - Creation timestamp

**RLS:** Enabled (private table)

## MANAGEMENT TABLES (management.sql)

### main_admins

**Purpose:** Main Admin accounts and permissions

**Primary Key:** `user_id` (UUID)

**Columns:**
- `user_id` (UUID) - Foreign key to users (primary key)
- `permissions` (TEXT[]) - Permission array
- `departments` (TEXT[]) - Department assignments
- `status` (TEXT) - 'invited', 'active', 'suspended', 'revoked'
- `invitation_hash` (TEXT) - Invitation hash (unique)
- `invitation_until` (TIMESTAMPTZ) - Invitation expiry
- `login_hash` (TEXT) - Login hash
- `login_until` (TIMESTAMPTZ) - Login expiry
- `attempts` (INTEGER) - Login attempts
- `created_by` (UUID) - Foreign key to users
- `created_at` (TIMESTAMPTZ) - Creation timestamp

**Relationships:**
- One-to-one with `users` (user_id)

**RLS:** Enabled (private table)

### studio_plan_agents

**Purpose:** Plan-included agents

**Primary Key:** (code, agent_id)

**Columns:**
- `code` (TEXT) - Foreign key to studio_plans
- `agent_id` (UUID) - Foreign key to ai_agents

**Relationships:**
- Many-to-one with `studio_plans` (code)
- Many-to-one with `ai_agents` (agent_id)

**RLS:** Enabled (private table)

### studio_selections

**Purpose:** Workspace plan agent selections

**Primary Key:** (pass_id, agent_id)

**Columns:**
- `pass_id` (UUID) - Foreign key to studio_passes
- `agent_id` (UUID) - Foreign key to ai_agents

**Indexes:**
- `studio_selected_agent` - (agent_id, pass_id)

**Relationships:**
- Many-to-one with `studio_passes` (pass_id)
- Many-to-one with `ai_agents` (agent_id)

**RLS:** Enabled (private table)

## API TOKEN TABLES (tokens.sql)

### customer_api_tokens

**Purpose:** Customer API access tokens

**Primary Key:** `id` (UUID)

**Columns:**
- `id` (UUID) - Primary key
- `customer_id` (UUID) - Foreign key to users
- `token_name` (TEXT) - Token name
- `token_hash` (TEXT) - Hashed token (unique)
- `token_prefix` (TEXT) - First 8 characters (shown to user)
- `permissions` (TEXT[]) - Granted permissions
- `authorized_resources` (JSONB) - Resource restrictions
- `expires_at` (TIMESTAMPTZ) - Expiry timestamp
- `last_used_at` (TIMESTAMPTZ) - Last used timestamp
- `status` (TEXT) - 'active', 'revoked', 'expired'
- `revoked_at` (TIMESTAMPTZ) - Revocation timestamp
- `revoked_by` (UUID) - Foreign key to users
- `created_at` (TIMESTAMPTZ) - Creation timestamp
- `updated_at` (TIMESTAMPTZ) - Last update timestamp

**Indexes:**
- `customer_api_tokens_customer_idx` - (customer_id, status, created_at DESC)
- `customer_api_tokens_hash_idx` - (token_hash)
- `customer_api_tokens_expiry_idx` - (expires_at) WHERE expires_at IS NOT NULL

**Relationships:**
- Many-to-one with `users` (customer_id)
- Many-to-one with `users` (revoked_by)

**RLS:** Enabled (private table)

## IMPORTANT DATABASE FUNCTIONS

### ai_direct_access(subscription UUID)

Returns the access basis for an agent subscription:
- 'grant' - Admin-granted
- 'purchase' - Direct payment
- 'membership' - Included in membership tier
- 'trial' - Free trial
- 'free' - Completely free
- NULL - No access

### studio_new_brain()

Trigger function that creates a Business Brain for new members.

### ai_assign_included()

Trigger function that auto-assigns included agents on membership changes or agent publication.

### ai_link_brain()

Trigger function that creates a Business Brain on new agent subscription.

### mark_expired_tokens()

Function that marks expired API tokens.

### validate_api_token(token_hash TEXT)

Function that validates an API token and returns customer data.

### update_token_last_used(token_hash TEXT)

Function that updates the last_used_at timestamp for a token.

## MISSING DATABASE STRUCTURES

Based on the audit, the following structures are missing or incomplete:

1. **Affiliate Tables** - Not implemented (required for affiliate programme)
2. **Legal Policy Tables** - Not implemented (required for legal management)
3. **Backup Tables** - No backup tracking tables

## TENANT ISOLATION

All private tables have:
- Row Level Security (RLS) enabled
- user_id foreign key where applicable
- Policies restricting access to own data
- Indexes on user_id for performance

## DATA RETENTION

- Agent executions: 30 days (configurable via ai_retention table)
- Email logs: No automatic deletion
- Audit logs: No automatic deletion
- Content videos: Based on expiry settings
