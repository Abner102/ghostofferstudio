# CHANGELOG.md - Development Milestones and Changes

## Free member chat, trial agents and Plans & usage

- Opened private daily chat and business setup to members without a purchase. Added per-user limits, failure recovery and channel isolation.
- Added one-time trial activation and editable starter agents. Trial tasks use a separate allowance while preserving provider metering.
- Added a responsive tier comparison, MCP setup and Super Admin controls for free chat, trials and Narab model names. Paid sales settings are unchanged.
- Added migration replay coverage, allowance and ownership checks, and a browser journey for an unpaid account.

## Personal chat and private media

- Added a shared chat design with a first-name greeting, business shortcuts, top-bar voice notes and access to connected apps.
- Saved direct admin conversations separately from agent work and added search, archive, rename and deletion.
- Added account-scoped image, short video and voice uploads, playback and optional visual previews within existing storage limits. Enabled same-origin microphone permission on Vercel.
- Added database, access-control, provider payload and browser tests. No new server credentials are required.

## Subscription-based customer chat

- Made chat the member landing page and separated history, composition, streaming and message controls.
- Added automatic routing across authorized specialists, multi-part projects, optional guided setup and editable profile learning.
- Added a compact workspace API, owner constraints and durable conversation history across plan changes. Kept external MCP sessions separate.
- Restored Super Admin access to specialist setup and added model, file and tool controls. Prevented repeated promotional switches from stacking grants.
- Added a paid customer journey and responsive browser coverage. See [release checks](WORKSPACE-CHAT.md).

## Startup loading fallback

- Added a pre-React recovery message and reload action when the app bundle does not mount.
- Bounded initial session validation so an unresponsive auth request cannot hold the startup screen forever.

## Chat-first Super Admin AI

- Replaced the Super Admin agent-management page with a plain chatbot for general questions, platform guidance, writing, and task planning.
- Routed the Super Admin AI Workspace directly to the same chatbot, bypassing specialist selection and subscription or plan requirements.
- Selected the configured enabled model directly, preferring the low-cost Basic/OpenRouter tier before other configured tiers.
- Removed agent repository, marketplace, folder, publishing, and pricing links from the visible AI admin navigation; old folder URLs now redirect to chat.
- Removed orphaned agent upload and questionnaire UI components after confirming they had no other imports.
- Kept existing agent, subscription, payment, Brain, and MCP data and backend records intact.

## Subscription-free Super Admin Workspace assistant

- Added a Super Admin-only conversational assistant in AI Workspace for platform help and task planning without a paid plan.
- Enforced a 20-message daily limit server-side and capped each response.
- Kept the assistant read-only: it offers guidance but cannot change settings or perform external actions.

## Simpler agent upload and publishing

- Added clear Save as draft and Publish now actions to the agent folder quick setup.
- Made the display name optional and moved Workspace plan choices into an optional section.
- Kept the sample test required for immediate publishing and retained advanced tools below the simplified flow.

## Simpler agent folder setup

- Reduced folder creation to a name-only form and automatically generated the internal folder ID.
- Clarified that the computer folder picker imports an agent package; agent folders and plan assignments remain managed in the existing agent and plan editors.

## Premium interface refresh and Super Admin plan testing

- Refreshed shared buttons, cards, inputs, account headings, and the member and admin dashboard shells for a consistent workspace interface.
- Added collapsible desktop sidebars and exposed Plans & usage and Connected apps in the member navigation.
- Simplified the Plans & usage screen and added direct Super Admin controls to start or end a one-day simulated Workspace plan, using existing backend endpoints without payment or revenue records.
- Corrected the Super Admin account badge so it no longer appears as a Free membership.

## Super Admin Workspace chat readiness

- Reactivate existing Super Admin agent access and bypass legacy form gating for published specialists, so the Workspace onboarding conversation can run.
- Let the default Super Admin workspace fall back to another configured and enabled native model tier when its preferred tier has no ready route; simulated customer plans still use the exact tier being tested.
- Add direct admin links from workspace readiness messages to agent publishing, plan assignment, and model readiness.
- Add regression coverage for a published legacy questionnaire not blocking Super Admin specialist access.

## Super Admin paid Workspace plan testing

- Keep Basic, Pro, and Premium Workspace offers visible on the Super Admin Plans & usage page and allow real Paystack checkout alongside included admin access, regardless of the customer payment-enforcement switch.
- Set the Pro test price to ₦1,000 (100,000 kobo) and populate empty plan rosters from already-published agents in a one-time guarded migration without changing regular customer sales availability.
- Preserve future admin pricing, currency, availability, and plan roster edits on subsequent migration runs.
- Cover Super Admin plan visibility, the NGN price, and checkout initialization in the platform integration test.

## Agent setup batch imports and Super Admin plan testing

- Added ZIP batch analysis for one Markdown setup per agent, skipping byte-identical duplicate files and reviewing each generated agent before saving.
- Added atomic batch approval into private drafts; every agent remains unpublished until it is individually tested and published from the Agent Repository.
- Added a one-day simulated Workspace subscription for the signed-in Super Admin with plan-selected agents, model tier, limits and credits. It creates no Paystack charge, invoice or revenue entry; stopping it removes unused test credits.
- Kept payment enforcement enabled and excluded simulated subscriptions from active customer and subscription reporting.

## Automatic specialist access and request routing

- Workspace checkout now provisions the plan's included agents automatically; the customer no longer chooses an install roster.
- The welcome page lists entitled specialists and accepts requests in one central composer without a preselected agent.
- Added backend routing against the authorized specialists' pinned setup prompts and source files, with clarification for ambiguous requests and a plan-access explanation when the matching capability is unavailable.
- Search and recent conversation navigation now span the customer's entitled specialists. Added route, clarification, and authorization integration coverage.

## Chat-first customer workspace and agent initialization

- Route completed customer logins and `/dashboard` directly to the ChatGPT-style AI Workspace; keep account onboarding routes unchanged.
- Added the requested in-chat navigation for agents, conversations, Brain, files, tasks, subscription and settings.
- First opening of a provisioned agent now queues an idempotent real model response grounded in its pinned setup-folder instructions. Customer answers are stored in that customer's Business Brain context and agent memory; onboarding can be skipped or marked ready.
- Preserve per-agent onboarding context when customers update their shared Brain profile. Added file-level integration coverage for initialization deduplication, answer persistence, completion, and the existing workspace task flow.

## Subscription payment enforcement control

- Added a database-backed Super Admin switch that controls Workspace plan checkout on the server.
- With enforcement disabled, plan selections activate expiring promotional passes, preserve plan limits and provisioning, and create no paid invoice or transaction record.
- Existing promotional passes are grandfathered through their expiry if enforcement is turned back on. Admins can review affected accounts and setting history.
- Setting changes do not alter customer data or sessions.

## Agent setup analysis model fallback

- Select the highest-priority enabled, permitted native Ghost Intelligence model with server credentials for Super Admin setup analysis, falling back across configured tiers instead of requiring Premium.
- Return a specific setup configuration message when no eligible server model is available.

## Deployment migration deadlock recovery

- Avoid long lock waits during rolling deploys, then retry the complete rolled-back migration up to ten times for PostgreSQL deadlocks and lock timeouts with capped backoff. Other migration errors still fail immediately.

## Agent worker lock contention and database connections

- Consolidate stale execution cleanup and queued job claims into one transaction per worker tick, claiming up to the configured concurrency with `SKIP LOCKED`.
- Retry bounded worker tick deadlocks and lock timeouts with jittered backoff, and cap each app process's PostgreSQL pool at five connections to preserve Supabase Session pooler headroom during Render deploy overlap.

## Super Admin AI Workspace access

- Add a direct AI Workspace link to Super Admin navigation and provide role-checked Workspace access without a paid Workspace pass or customer token balance.
- Grant published agents to the Super Admin's isolated account, retain model usage and cost tracking, and allow admin Workspace projects without a subscription pass. Customer entitlement enforcement is unchanged.

## Simplified Super Admin agent publishing

- Rename the setup tab to **Upload & Publish Agent** and show review, draft approval, sample test and publish as the primary steps.
- Surface the marketplace publish action directly and move optional advanced tests into a collapsed section.

## Customer Workspace chat

- Open the Workspace directly into an expanded, responsive chat view without the command-centre header or unrelated plan/workforce panels below it.
- Added authenticated chat streams, conversation search and lifecycle controls, Markdown, browser dictation and document selection.
- Connected the active roster and existing orchestration worker to a shared chat with customer-approved collaboration, progress and per-agent results.
- Added scoped integration reads, editable Business Brain memories, scheduled briefings and single-use approval of email drafts.
- Added an additive chat migration and tests covering streaming, account boundaries, workflow actions and browser controls. See [Workspace chat](WORKSPACE-CHAT.md).

## Customer experience simplification

- Replaced the long customer sidebar with six primary destinations and a collapsible More menu that keeps existing member features reachable.
- Reworked Home around live AI team, task and business profile data, and added direct chat links for active AI employees.
- Made personal Business information available before agent activation and added customer-friendly business goals and preferences fields with strict account ownership.
- Added a server-checked **Skip for now** path through optional onboarding content while preserving any existing paid membership.

## Automatic AI Workspace provisioning

- Workspace payment verification now installs the plan's selected published agents in the verified activation transaction, defaulting to the first assigned agent if checkout omitted a selection.
- Ensured the private Business Brain exists, pinned each installed agent instance to its blueprint version, and recorded installation state and time against the paid pass.
- Added a deduplicated Workspace-ready notification and resumable, skippable Business Brain onboarding inside chat. Customers can start chatting before setup is complete.
- Refuse Workspace plan checkout while no published agent is assigned to the plan.

## Subscription workforce and Ghost Intelligence

- Restricted native inference to three verified families, removed customer overrides and added tool round trips, per-customer metering and server-only activation checks.
- Added plan and category enforcement, project coordination, review and document approval, versioned blueprint previews and weekly task delivery.
- Added workforce schema, migration and test coverage. See [release notes](WORKFORCE-RELEASE.md) for verification limits.

## Studio dashboard expansion

- Repaired startup and build failures in the model, token and subscription code. Made extension migrations repeatable and kept private tables behind the API.
- Integrated the 20 Super Admin areas and customer navigation, Workspace model assignments, authenticated usage reports, scheduled tasks and affiliate workflows.
- Added regression tests for role boundaries, provider routing, billing, navigation and responsive layouts. Added non-secret deployment revision markers.

## OVERVIEW

This changelog documents significant development milestones, feature additions, bug fixes, and changes to the Ghost Offers Studio platform.

## VERSION HISTORY

### Current Version: 1.0.0 (Initial Release)

**Release Date:** TBD

**Status:** Production-ready core systems implemented (~75% complete)

---

## MAJOR MILESTONES

### 2024 - Platform Foundation

#### Q1 2024: Core Infrastructure
- Database schema implementation
- Authentication and authorization system
- User management
- Membership system
- Payment integration (Paystack)
- Email integration (Resend)
- Push notification integration (OneSignal)
- File storage integration (Cloudinary)

#### Q2 2024: AI Systems
- AI Model Gateway implementation
- Multi-provider support (OpenAI, Anthropic, Gemini, OpenRouter, Groq, Together, Ollama)
- Business Brain implementation
- Document ingestion and indexing
- Agent marketplace
- Agent execution engine
- Token-based billing
- Credit ledger system

#### Q3 2024: MCP & Plugins
- MCP OAuth 2.0 with PKCE implementation
- ChatGPT integration
- Claude integration
- Plugin ecosystem (Google, GitHub, Slack, Notion)
- OAuth connections
- Tool authorization
- Action logging

#### Q4 2024: Training & Content
- Training platform implementation
- Program management
- Video lessons
- Live sessions
- Assignments
- Resources
- Content management system
- Email campaigns
- YouTube Live scheduling

---

## RECENT CHANGES

### December 2024: Documentation & API Tokens

#### Documentation System
- Created comprehensive AI-readable documentation
- AGENTS.md - Permanent instruction manual for AI assistants
- PROJECT_CONTEXT.md - Technical and business description
- WORKSPACE_MAP.md - Project directory documentation
- DATABASE_ARCHITECTURE.md - Complete database documentation
- AI_SYSTEM_ARCHITECTURE.md - AI system documentation
- BUSINESS_BRAIN_ARCHITECTURE.md - Brain documentation
- API_AND_MCP_DOCUMENTATION.md - API and MCP documentation
- INTEGRATIONS.md - Integration documentation
- ADMIN_AND_PERMISSIONS.md - Roles and permissions
- PAYMENTS_AND_SUBSCRIPTIONS.md - Payments documentation
- SECURITY_AND_BACKUPS.md - Security documentation
- DEPLOYMENT_GUIDE.md - Deployment guide
- TESTING_AND_VERIFICATION.md - Testing documentation
- CURRENT_PROJECT_STATUS.md - Development status
- DEVELOPMENT_ROADMAP.md - Development roadmap

#### Customer API Tokens
- Implemented customer API token system
- Token generation with bcrypt hashing
- Permission-based access control
- Resource authorization
- Usage tracking
- Expiry support
- Revocation support
- Frontend API token management UI
- Backend API token routes and middleware

**Files Added:**
- `server/src/db/tokens.sql`
- `server/src/services/api-tokens.js`
- `server/src/routes/api-tokens.js`
- `client/src/pages/member/ApiTokens.jsx`

**Files Modified:**
- `server/src/app.js` - Added API token routes
- `server/src/db/migrate.js` - Added tokens migration
- `client/src/pages/member/MemberLayout.jsx` - Added navigation link
- `client/src/App.jsx` - Added route

---

## FEATURE IMPLEMENTATIONS

### Authentication & Authorization

**Implemented:**
- JWT authentication with token versioning
- Session management with individual revocation
- Password reset via email
- Role-based access control (member, main_admin, super_admin)
- Main Admin with granular permissions
- Department-based access
- Login attempt tracking
- Account lockout

**Database Tables:**
- `users`
- `web_sessions`
- `main_admins`

### Membership System

**Implemented:**
- Free tier
- VIP tier (via Paystack)
- VVIP tier (fixed price)
- Membership permissions
- Tier-based content access
- Agent auto-assignment on tier change
- Upgrade flow

**Database Tables:**
- `memberships`
- `membership_plans`
- `membership_permissions`

### Payment Processing

**Implemented:**
- Paystack integration
- Payment initialization
- Payment verification (callback, webhook, manual)
- Webhook signature verification (HMAC-SHA512)
- Duplicate prevention
- Payment status tracking
- Refund processing
- Multi-currency support (NGN, USD)

**Database Tables:**
- `payments`
- `agent_billing_records`

### AI Model Gateway

**Implemented:**
- Multi-provider support (OpenAI, Anthropic, Gemini, OpenRouter, Groq, Together, Ollama, OpenAI-compatible)
- Model configuration in database
- Model selection logic
- Rate limiting per model
- Cost tracking
- Token usage tracking
- BYOK (Bring Your Own Key) with encryption
- Health status tracking

**Database Tables:**
- `studio_models`
- `studio_model_calls`
- `ai_agent_model_credentials`

### Business Brain

**Implemented:**
- Automatic brain creation on registration
- Document ingestion (PDF, DOCX, XLSX, CSV, TXT, Markdown, JSON)
- Document chunking
- Full-text search with GIN index
- Agent-specific memory
- Shared brain support
- Conversation history
- Tenant isolation (RLS)
- MCP access control

**Database Tables:**
- `ai_brains`
- `ai_documents`
- `ai_chunks`
- `ai_memories`
- `ai_conversations`

### Agent Marketplace

**Implemented:**
- Agent folder organization
- Agent CRUD operations
- Agent questionnaires
- Agent file attachments
- Agent versioning
- Public catalog
- Private backend configuration
- Access control (grant, purchase, membership, trial, free, bundle)
- Paystack plan integration
- Trial periods
- Usage limits

**Database Tables:**
- `ai_agent_folders`
- `ai_agents`
- `ai_agent_subscriptions`
- `ai_agent_executions`
- `ai_agent_usage`
- `ai_versions`
- `ai_sources`

### Agent Execution

**Implemented:**
- Declarative JSON workflows
- Execution queue
- Background worker
- Token reservation
- Token settlement
- Token recovery on failure
- Cost calculation
- Status tracking (queued, running, succeeded, failed, cancelled)
- Idempotency support
- Conversation linking
- 30-day retention
- Tool calling framework

**Database Tables:**
- `ai_agent_executions`
- `ai_events`

### MCP Integration

**Implemented:**
- OAuth 2.0 with PKCE (RFC 9728 compliant)
- Authorization code flow
- Resource-bound tokens
- Token rotation
- Account version tracking
- Separate access per endpoint (/mcp, /api/mcp/openai, /api/mcp/claude)
- Scope-based authorization (brain:read, brain:write, tools:read, tools:execute)
- Connection management
- Token revocation

**Database Tables:**
- `mcp_connections`
- `oauth_clients`
- `oauth_authorization_codes`
- `oauth_refresh_tokens`

### Plugin Ecosystem

**Implemented:**
- Plugin provider registry
- OAuth connections (Google, GitHub, Slack, Notion)
- Multi-account support
- Encrypted credentials
- Expiration tracking
- Grant-based authorization per agent
- Tool cost tracking
- Action logging

**Database Tables:**
- `studio_plugins`
- `studio_connections`
- `studio_grants`
- `studio_oauth`
- `studio_actions`

### AI Workspace

**Implemented:**
- Workspace plans (Basic, Pro, Premium)
- Token-based billing
- Credit ledger
- Token reservation/settlement/recovery
- Pass management
- Usage metering
- Rate limiting
- Plan limits (agents, plugins, requests, executions)
- Grace periods
- Top-up support

**Database Tables:**
- `studio_plans`
- `studio_invoices`
- `studio_passes`
- `studio_ledger`
- `studio_selections`
- `studio_plan_agents`

### Training Platform

**Implemented:**
- Program management
- Program day scheduling
- Session management
- Video lessons
- Assignments
- Resources
- Member questions
- Learning progress tracking
- Tier-based access control
- Live session management

**Database Tables:**
- `programs`
- `program_days`
- `sessions`
- `videos`
- `resources`
- `assignments`
- `member_questions`
- `learning_progress`

### Content Management

**Implemented:**
- Website settings (CMS)
- Feature cards
- Announcements
- Email campaigns
- Content series
- Content videos with scheduling
- Campaign management
- Media library (Cloudinary)
- Content versioning
- Draft/publish workflow
- YouTube live scheduling

**Database Tables:**
- `feature_cards`
- `announcements`
- `email_campaigns`
- `content_series`
- `content_videos`
- `youtube_live_rooms`
- `youtube_live_sessions`

### Notification System

**Implemented:**
- In-app notifications
- Email notifications (Resend)
- Push notifications (OneSignal)
- Scheduled notifications
- Audience targeting (all, free, vip, vvip, custom)
- Category-based push subscriptions
- Delivery tracking
- Suppression list
- Notification rules

**Database Tables:**
- `notifications`
- `notification_rules`
- `email_logs`

### Main Admin System

**Implemented:**
- Team invitation system
- Granular permissions array
- Department assignments
- Status tracking (invited, active, suspended, revoked)
- Login hash verification
- Login attempt tracking
- Permission checking
- Department-based access
- Audit logging

**Database Tables:**
- `main_admins`
- `audit_logs`

---

## DATABASE MIGRATIONS

### Initial Schema (schema.sql)
- Core tables (users, memberships, payments)
- AI tables (ai_brains, ai_agents, ai_agent_subscriptions, ai_agent_executions)
- MCP tables (mcp_connections, oauth_clients, oauth_authorization_codes, oauth_refresh_tokens)
- Training tables (programs, sessions, videos, resources, assignments)
- Content tables (feature_cards, announcements, email_campaigns)
- Notification tables (notifications, notification_rules)
- Audit tables (audit_logs)

### Platform Extension (platform.sql)
- Studio platform tables (studio_plans, studio_invoices, studio_passes, studio_ledger)
- AI model tables (studio_models, studio_model_calls)
- Plugin tables (studio_plugins, studio_connections, studio_grants, studio_oauth, studio_actions)
- MCP extension tables (studio_policies, studio_feedback, studio_requests, studio_ideas)

### Management Extension (management.sql)
- Main Admin tables (main_admins)
- Plan-agent linking (studio_plan_agents)
- Workspace selections (studio_selections)
- Enhanced studio_plans

### Token System (tokens.sql)
- Customer API tokens (customer_api_tokens)
- Token validation functions
- Usage tracking functions

---

## TESTING

### Test Suites Implemented
- API integration tests (164 passing)
- Document extraction tests
- Agent repository tests
- Agent memory tests
- Workspace tests
- MCP tests
- Payments tests
- Plans tests
- Main Admin tests
- Browser tests
- Migration replay tests

**Test Coverage:** ~70%

---

## DEPLOYMENT

### Backend (Render)
- Node.js 22.13+
- Express.js
- PostgreSQL (Supabase)
- Environment variables configured
- Database migrations running
- Scheduler running
- Agent worker running
- Health check endpoint

### Frontend (Vercel)
- React 18+
- Vite
- Tailwind CSS
- Environment variables configured
- Build successful
- PWA enabled
- Service worker registered

### Database (Supabase)
- PostgreSQL
- Connection pooling enabled
- SSL enabled
- RLS policies enabled
- Backups enabled

---

## KNOWN LIMITATIONS

### Not Implemented
- Automatic membership renewals
- Automatic agent subscription renewals
- Downgrade support
- Prorated refunds
- Currency conversion
- Three-tier model assignment (DeepSeek Flash, Qwen Plus, Claude) - database support only
- Document versioning (basic support only)
- Advanced search (filters, faceting)
- Streaming responses
- Multi-agent collaboration
- Social login
- SSO
- 2FA
- Affiliate programme
- Legal management

### Security Gaps
- No automated code backups
- No disaster recovery plan documented
- No penetration testing performed
- No security monitoring (automated alerts)
- No intrusion detection
- No DDoS protection (relies on hosting providers)
- No email encryption (TLS only)
- No file encryption at rest (Cloudinary handles this)

### Performance Gaps
- No caching (Redis not implemented)
- No CDN for static assets (relies on Vercel)
- No query optimization performed
- No load testing performed
- No database performance monitoring

---

## FUTURE PLANS

See DEVELOPMENT_ROADMAP.md for detailed development phases.

### Phase 1: Automation & Renewals
- Membership auto-renewals
- Agent subscription auto-renewals
- Dunning process

### Phase 2: Three-Tier Model Assignment
- DeepSeek Flash for Basic
- Qwen Plus for Pro
- Claude for Premium

### Phase 3: Affiliate Programme
- Affiliate registration
- Referral tracking
- Commission calculation
- Withdrawal management

### Phase 4: Legal Management
- Policy management
- Acceptance tracking
- Cookie consent

### Phase 5: Performance Optimization
- Redis caching
- Query optimization
- CDN integration

### Phase 6: Security Enhancements
- 2FA
- Security monitoring
- Intrusion detection

### Phase 7: Advanced AI Features
- Streaming responses
- Multi-agent collaboration
- Advanced tool orchestration

### Phase 8: User Experience Improvements
- Mobile optimization
- Accessibility
- UI/UX improvements

### Phase 9: Testing & Quality Assurance
- Frontend component tests
- E2E tests
- CI/CD pipeline

### Phase 10: Disaster Recovery & Backups
- Automated code backups
- Disaster recovery plan

---

## CONTRIBUTION GUIDELINES

### For Developers

1. Read AGENTS.md before making changes
2. Read PROJECT_CONTEXT.md for business context
3. Read DATABASE_ARCHITECTURE.md for schema understanding
4. Use parameterized queries only
5. Implement RLS on all private tables
6. Add tests for new features
7. Update documentation for changes
8. Follow existing code patterns
9. Use ES modules (import/export)
10. Async/await for asynchronous operations

### Code Review Checklist

- [ ] No secrets exposed
- [ ] No hardcoded values (use environment variables)
- [ ] Parameterized queries used
- [ ] RLS policies enabled on private tables
- [ ] Error handling implemented
- [ ] Tests added
- [ ] Documentation updated
- [ ] No breaking changes
- [ ] Follows existing patterns
- [ ] TypeScript-like prop validation (frontend)

---

## VERSIONING

This project uses semantic versioning (SemVer):

- MAJOR version for incompatible API changes
- MINOR version for backwards-compatible functionality additions
- PATCH version for backwards-compatible bug fixes

Current version: 1.0.0

---

## SUPPORT

For support, refer to:
- AGENTS.md - For AI assistants
- PROJECT_CONTEXT.md - For business context
- DEPLOYMENT_GUIDE.md - For deployment issues
- TESTING_AND_VERIFICATION.md - For testing procedures
# Super Admin agent setup analysis

- Added folder and ZIP selection, structured Ghost Intelligence analysis, private draft approval, sandbox previews, integration configuration checks, and explicit marketplace publishing.
- Uploaded scripts remain untrusted source and are never executed; integration configuration checks do not claim live customer access.
