# INTEGRATIONS.md - Complete External Integrations Documentation

## OVERVIEW

Ghost Offers Studio integrates with multiple external services to provide AI capabilities, payments, notifications, file storage, and more. This document documents all discovered integrations, their implementation status, configuration requirements, and relevant files.

## AI PROVIDER INTEGRATIONS

### OpenAI

**Purpose:** AI model provider for GPT models

**Implementation Status:** IMPLEMENTED

**Environment Variables:**
- `STUDIO_OPENAI_KEY` - OpenAI API key (backend only, secret)

**Configuration:**
- Models configured in `studio_models` table
- Provider: 'openai'
- Base URL: https://api.openai.com/v1

**Backend Files:**
- `server/src/services/ai-provider.js` - Model gateway
- `server/src/config.js` - Configuration loading

**Frontend Files:** None (backend-only)

**Testing Procedure:**
1. Set `STUDIO_OPENAI_KEY` in environment
2. Enable model in `studio_models` table
3. Execute agent with OpenAI model
4. Verify token usage and cost tracking

**Known Limitations:**
- Rate limits enforced by OpenAI
- Cost depends on OpenAI pricing

### Anthropic

**Purpose:** AI model provider for Claude models

**Implementation Status:** IMPLEMENTED

**Environment Variables:**
- `STUDIO_ANTHROPIC_KEY` - Anthropic API key (backend only, secret)

**Configuration:**
- Models configured in `studio_models` table
- Provider: 'anthropic'
- Base URL: https://api.anthropic.com/v1

**Backend Files:**
- `server/src/services/ai-provider.js` - Model gateway
- `server/src/config.js` - Configuration loading

**Frontend Files:** None (backend-only)

**Testing Procedure:**
1. Set `STUDIO_ANTHROPIC_KEY` in environment
2. Enable model in `studio_models` table
3. Execute agent with Anthropic model
4. Verify token usage and cost tracking

**Known Limitations:**
- Rate limits enforced by Anthropic
- Cost depends on Anthropic pricing

### Gemini

**Purpose:** AI model provider for Google Gemini models

**Implementation Status:** IMPLEMENTED

**Environment Variables:**
- `STUDIO_GEMINI_KEY` - Google API key (backend only, secret)

**Configuration:**
- Models configured in `studio_models` table
- Provider: 'gemini'
- Base URL: https://generativelanguage.googleapis.com/v1beta

**Backend Files:**
- `server/src/services/ai-provider.js` - Model gateway
- `server/src/config.js` - Configuration loading

**Frontend Files:** None (backend-only)

**Testing Procedure:**
1. Set `STUDIO_GEMINI_KEY` in environment
2. Enable model in `studio_models` table
3. Execute agent with Gemini model
4. Verify token usage and cost tracking

**Known Limitations:**
- Rate limits enforced by Google
- Cost depends on Google pricing

### OpenRouter

**Purpose:** AI model aggregator for multiple providers

**Implementation Status:** IMPLEMENTED

**Environment Variables:**
- `STUDIO_OPENROUTER_KEY` - OpenRouter API key (backend only, secret)

**Configuration:**
- Models configured in `studio_models` table
- Provider: 'openrouter'
- Base URL: https://openrouter.ai/api/v1

**Backend Files:**
- `server/src/services/ai-provider.js` - Model gateway
- `server/src/config.js` - Configuration loading

**Frontend Files:** None (backend-only)

**Testing Procedure:**
1. Set `STUDIO_OPENROUTER_KEY` in environment
2. Enable model in `studio_models` table
3. Execute agent with OpenRouter model
4. Verify token usage and cost tracking

**Known Limitations:**
- Rate limits enforced by OpenRouter
- Cost depends on model pricing

### Groq

**Purpose:** AI model provider for fast inference

**Implementation Status:** IMPLEMENTED

**Environment Variables:**
- `STUDIO_GROQ_KEY` - Groq API key (backend only, secret)

**Configuration:**
- Models configured in `studio_models` table
- Provider: 'groq'
- Base URL: https://api.groq.com/openai/v1

**Backend Files:**
- `server/src/services/ai-provider.js` - Model gateway
- `server/src/config.js` - Configuration loading

**Frontend Files:** None (backend-only)

**Testing Procedure:**
1. Set `STUDIO_GROQ_KEY` in environment
2. Enable model in `studio_models` table
3. Execute agent with Groq model
4. Verify token usage and cost tracking

**Known Limitations:**
- Rate limits enforced by Groq
- Cost depends on Groq pricing

### Together

**Purpose:** AI model provider for open-source models

**Implementation Status:** IMPLEMENTED

**Environment Variables:**
- `STUDIO_TOGETHER_KEY` - Together API key (backend only, secret)

**Configuration:**
- Models configured in `studio_models` table
- Provider: 'together'
- Base URL: https://api.together.xyz/v1

**Backend Files:**
- `server/src/services/ai-provider.js` - Model gateway
- `server/src/config.js` - Configuration loading

**Frontend Files:** None (backend-only)

**Testing Procedure:**
1. Set `STUDIO_TOGETHER_KEY` in environment
2. Enable model in `studio_models` table
3. Execute agent with Together model
4. Verify token usage and cost tracking

**Known Limitations:**
- Rate limits enforced by Together
- Cost depends on Together pricing

### Ollama

**Purpose:** Self-hosted AI model provider

**Implementation Status:** IMPLEMENTED

**Environment Variables:**
- `STUDIO_OLLAMA_URL` - Ollama server URL
- `STUDIO_OLLAMA_KEY` - Optional API key

**Configuration:**
- Models configured in `studio_models` table
- Provider: 'ollama'
- Base URL: Configured via environment variable

**Backend Files:**
- `server/src/services/ai-provider.js` - Model gateway
- `server/src/config.js` - Configuration loading

**Frontend Files:** None (backend-only)

**Testing Procedure:**
1. Set up Ollama server
2. Set `STUDIO_OLLAMA_URL` in environment
3. Enable model in `studio_models` table
4. Execute agent with Ollama model
5. Verify token usage and cost tracking

**Known Limitations:**
- Requires self-hosted Ollama server
- Network latency if remote
- No external cost (self-hosted)

### OpenAI-Compatible

**Purpose:** Generic OpenAI-compatible API endpoints

**Implementation Status:** IMPLEMENTED

**Environment Variables:**
- `STUDIO_COMPATIBLE_URL` - Base URL for compatible endpoint
- `STUDIO_OPENAI_COMPATIBLE_KEY` - API key

**Configuration:**
- Models configured in `studio_models` table
- Provider: 'openai_compatible'
- Base URL: Configured via environment variable

**Backend Files:**
- `server/src/services/ai-provider.js` - Model gateway
- `server/src/config.js` - Configuration loading

**Frontend Files:** None (backend-only)

**Testing Procedure:**
1. Set up compatible endpoint
2. Set environment variables
3. Enable model in `studio_models` table
4. Execute agent with compatible model
5. Verify token usage and cost tracking

**Known Limitations:**
- Depends on third-party endpoint
- Rate limits depend on provider

## EMAIL INTEGRATION

### Resend

**Purpose:** Email sending service for transactional and marketing emails

**Implementation Status:** IMPLEMENTED

**Environment Variables:**
- `RESEND_API_KEY` - Resend API key (backend only, secret)
- `EMAIL_FROM` - From email address (e.g., "Ghost Offers Studio <hello@yourdomain.com>")
- `RESEND_WEBHOOK_SECRET` - Webhook signing secret (backend only, secret)

**Configuration:**
- Domain must be verified in Resend
- Webhook endpoint: `<PUBLIC_API_URL>/api/webhooks/resend`
- Tracked events: email.sent, email.delivered, email.delivery_delayed, email.bounced, email.complained, email.failed

**Backend Files:**
- `server/src/services/email.js` - Email sending service
- `server/src/services/campaigns.js` - Email campaigns
- `server/src/routes/admin-campaigns.js` - Campaign routes

**Frontend Files:**
- `client/src/pages/admin/AdminCampaigns.jsx` - Campaign management UI

**Testing Procedure:**
1. Set up Resend account and verify domain
2. Set `RESEND_API_KEY` and `EMAIL_FROM`
3. Configure webhook endpoint in Resend
4. Set `RESEND_WEBHOOK_SECRET`
5. Send test email via admin panel
6. Verify delivery tracking

**Known Limitations:**
- Rate limits depend on Resend plan
- Campaign daily/monthly limits enforced
- Transactional reserve protects critical emails

**Campaign Limits:**
- `CAMPAIGN_DAILY_LIMIT` - Daily campaign limit (default: 100)
- `CAMPAIGN_MONTHLY_LIMIT` - Monthly campaign limit (default: 3000)
- `CAMPAIGN_TRANSACTIONAL_RESERVE` - Daily reserve for transactional emails (default: 20)
- `CAMPAIGN_BATCH_SIZE` - Emails per batch (default: 50)
- `CAMPAIGN_CONCURRENCY` - Concurrent batches (default: 4)

## PUSH NOTIFICATIONS

### OneSignal

**Purpose:** Web push notification service

**Implementation Status:** IMPLEMENTED

**Environment Variables:**
- `ONESIGNAL_APP_ID` - OneSignal App ID (frontend and backend)
- `ONESIGNAL_REST_API_KEY` - OneSignal REST API key (backend only, secret)

**Configuration:**
- App ID must match between frontend and backend
- REST API key used for server-side notifications
- Categories: offers, payments, account, rewards, announcements

**Backend Files:**
- `server/src/services/push.js` - Push notification service
- `server/src/routes/push.js` - Push routes

**Frontend Files:**
- `client/src/lib/push.js` - Push notification utilities
- `client/src/components/PushPrompt.jsx` - Push prompt UI
- `client/src/components/PushSettings.jsx` - Push settings UI
- `client/src/components/InstallApp.jsx` - PWA install prompt

**Testing Procedure:**
1. Set up OneSignal app
2. Set `ONESIGNAL_APP_ID` in frontend and backend
3. Set `ONESIGNAL_REST_API_KEY` in backend
4. Enable notifications in browser
5. Send test notification via admin panel
6. Verify delivery

**Known Limitations:**
- Requires user permission
- Browser support varies
- Delivery not guaranteed
- Rate limits depend on OneSignal plan

## PAYMENT INTEGRATION

### Paystack

**Purpose:** Payment processing for Nigerian and international payments

**Implementation Status:** IMPLEMENTED

**Environment Variables:**
- `PAYSTACK_SECRET_KEY` - Paystack secret key (backend only, secret)
- `PAYSTACK_PUBLIC_KEY` - Paystack public key (frontend)

**Configuration:**
- Webhook URL: `<PUBLIC_API_URL>/api/payments/webhook`
- Signature verification: HMAC-SHA512
- Currencies: NGN, USD
- Test mode: sk_test_... / pk_test_...
- Live mode: sk_live_... / pk_live_...

**Backend Files:**
- `server/src/services/paystack.js` - Paystack integration
- `server/src/routes/payments.js` - Payment routes
- `server/src/routes/agent-billing.js` - Agent billing

**Frontend Files:**
- `client/src/pages/member/UpgradePage.jsx` - Membership upgrade UI
- `client/src/pages/member/Studio.jsx` - Workspace purchase UI

**Testing Procedure:**
1. Set up Paystack account
2. Set `PAYSTACK_SECRET_KEY` and `PAYSTACK_PUBLIC_KEY`
3. Configure webhook URL in Paystack
4. Test payment flow in test mode
5. Verify webhook signature verification
6. Test in live mode with small amount

**Known Limitations:**
- Primarily for Nigerian payments
- International support limited
- Webhook delivery not guaranteed
- Duplicate prevention required

## FILE STORAGE

### Cloudinary

**Purpose:** Cloud file storage for images, videos, and documents

**Implementation Status:** IMPLEMENTED

**Environment Variables:**
- `CLOUDINARY_CLOUD_NAME` - Cloudinary cloud name (backend only, secret)
- `CLOUDINARY_API_KEY` - Cloudinary API key (backend only, secret)
- `CLOUDINARY_API_SECRET` - Cloudinary API secret (backend only, secret)
- `CLOUDINARY_FOLDER` - Cloudinary folder (default: ghost-offers-partner)

**Configuration:**
- Upload types: image, video, raw
- Delivery types: upload, authenticated
- File size limits:
  - `MAX_VIDEO_MB` - Max video size (default: 2048)
  - `MAX_IMAGE_MB` - Max image size (default: 10)
  - `MAX_DOCUMENT_MB` - Max document size (default: 100)

**Backend Files:**
- `server/src/services/cloudinary.js` - Cloudinary service

**Frontend Files:**
- `client/src/pages/admin/AdminVideos.jsx` - Video upload UI
- `client/src/pages/admin/AdminCMS.jsx` - Media upload UI

**Testing Procedure:**
1. Set up Cloudinary account
2. Set environment variables
3. Test image upload
4. Test video upload
5. Test authenticated delivery
6. Verify file size limits

**Known Limitations:**
- Storage costs depend on Cloudinary plan
- Bandwidth costs apply
- File size limits enforced
- Signature verification for uploads

## DATABASE

### Supabase PostgreSQL

**Purpose:** Managed PostgreSQL database

**Implementation Status:** IMPLEMENTED

**Environment Variables:**
- `DATABASE_URL` - PostgreSQL connection string (backend only, secret)
- `DATABASE_SSL` - SSL enabled (default: true)
- `DATABASE_POOL_MAX` - Max pool size (default: 10)
- `DATABASE_IDLE_MS` - Idle timeout (default: 300000)

**Configuration:**
- Use Session pooler string on Render
- SSL required for production
- Connection pooling for performance
- TCP keep-alive enabled

**Backend Files:**
- `server/src/db/pool.js` - Database connection pool
- `server/src/db/schema.sql` - Core schema
- `server/src/db/platform.sql` - Platform extension
- `server/src/db/management.sql` - Admin extension
- `server/src/db/tokens.sql` - Token system
- `server/src/db/migrate.js` - Migration runner

**Frontend Files:** None (backend-only)

**Testing Procedure:**
1. Set up Supabase project
2. Get connection string (Session pooler)
3. Set `DATABASE_URL` and `DATABASE_SSL`
4. Run migrations
5. Test database operations
6. Verify RLS policies

**Known Limitations:**
- Connection limits depend on Supabase plan
- Storage limits apply
- Row Level Security required for private data
- Backup retention depends on plan

## OAUTH PROVIDERS

### Google OAuth

**Purpose:** OAuth for Gmail, Drive, Sheets integration

**Implementation Status:** IMPLEMENTED

**Environment Variables:**
- `STUDIO_GOOGLE_CLIENT_ID` - Google OAuth client ID
- `STUDIO_GOOGLE_CLIENT_SECRET` - Google OAuth client secret (backend only, secret)

**Configuration:**
- Redirect URI: `<FRONTEND_URL>/dashboard/ai/plugins`
- Scopes: Gmail, Drive, Sheets
- Multi-account support

**Backend Files:**
- `server/src/services/studio-plugins.js` - Plugin OAuth service

**Frontend Files:**
- `client/src/pages/member/Studio.jsx` - Plugin connection UI

**Testing Procedure:**
1. Set up Google Cloud project
2. Create OAuth 2.0 credentials
3. Set environment variables
4. Configure redirect URI
5. Test OAuth flow
6. Test plugin operations

**Known Limitations:**
- Google account required
- OAuth consent screen required
- Rate limits apply
- Scopes must be approved

### GitHub OAuth

**Purpose:** OAuth for GitHub integration

**Implementation Status:** IMPLEMENTED

**Environment Variables:**
- `STUDIO_GITHUB_CLIENT_ID` - GitHub OAuth client ID
- `STUDIO_GITHUB_CLIENT_SECRET` - GitHub OAuth client secret (backend only, secret)

**Configuration:**
- Redirect URI: `<FRONTEND_URL>/dashboard/ai/plugins`
- Scopes: Repository access

**Backend Files:**
- `server/src/services/studio-plugins.js` - Plugin OAuth service

**Frontend Files:**
- `client/src/pages/member/Studio.jsx` - Plugin connection UI

**Testing Procedure:**
1. Set up GitHub OAuth app
2. Set environment variables
3. Configure redirect URI
4. Test OAuth flow
5. Test GitHub operations

**Known Limitations:**
- GitHub account required
- OAuth app must be approved
- Rate limits apply
- Repository access requires permissions

### Slack OAuth

**Purpose:** OAuth for Slack integration

**Implementation Status:** IMPLEMENTED

**Environment Variables:**
- `STUDIO_SLACK_CLIENT_ID` - Slack OAuth client ID
- `STUDIO_SLACK_CLIENT_SECRET` - Slack OAuth client secret (backend only, secret)

**Configuration:**
- Redirect URI: `<FRONTEND_URL>/dashboard/ai/plugins`
- Scopes: Chat, channels

**Backend Files:**
- `server/src/services/studio-plugins.js` - Plugin OAuth service

**Frontend Files:**
- `client/src/pages/member/Studio.jsx` - Plugin connection UI

**Testing Procedure:**
1. Set up Slack app
2. Set environment variables
3. Configure redirect URI
4. Test OAuth flow
5. Test Slack operations

**Known Limitations:**
- Slack workspace required
- OAuth app must be approved
- Rate limits apply
- Bot token required for some operations

### Notion OAuth

**Purpose:** OAuth for Notion integration

**Implementation Status:** IMPLEMENTED

**Environment Variables:**
- `STUDIO_NOTION_CLIENT_ID` - Notion OAuth client ID
- `STUDIO_NOTION_CLIENT_SECRET` - Notion OAuth client secret (backend only, secret)

**Configuration:**
- Redirect URI: `<FRONTEND_URL>/dashboard/ai/plugins`
- Scopes: Pages, databases

**Backend Files:**
- `server/src/services/studio-plugins.js` - Plugin OAuth service

**Frontend Files:**
- `client/src/pages/member/Studio.jsx` - Plugin connection UI

**Testing Procedure:**
1. Set up Notion integration
2. Set environment variables
3. Configure redirect URI
4. Test OAuth flow
5. Test Notion operations

**Known Limitations:**
- Notion account required
- OAuth integration must be approved
- Rate limits apply
- Page access requires sharing

## MCP OAUTH

### ChatGPT Integration

**Purpose:** OAuth-based integration with ChatGPT

**Implementation Status:** IMPLEMENTED

**Environment Variables:**
- `MCP_ISSUER_URL` - MCP issuer URL (default: https://api.ghostofferstudio.com)
- `MCP_TOKEN_SECRET` - Token signing secret (backend only, secret)
- `MCP_ACCESS_TOKEN_SECONDS` - Access token lifetime (default: 900)
- `MCP_REFRESH_TOKEN_DAYS` - Refresh token lifetime (default: 30)

**Configuration:**
- OAuth 2.0 with PKCE (RFC 9728)
- Resource-bound tokens
- Token version tracking
- Account version tracking

**Backend Files:**
- `server/src/routes/oauth-mcp.js` - MCP OAuth routes
- `server/src/services/ai-provider.js` - MCP integration

**Frontend Files:**
- `client/src/pages/OAuthAuthorize.jsx` - OAuth authorization page

**Testing Procedure:**
1. Set `MCP_TOKEN_SECRET`
2. Configure OAuth client in ChatGPT
3. Test authorization flow
4. Test token exchange
5. Test API access
6. Test token refresh

**Known Limitations:**
- Requires ChatGPT Plus or Team
- OAuth client must be configured
- Token lifetime limited
- Resource-bound tokens

### Claude Integration

**Purpose:** OAuth-based integration with Claude

**Implementation Status:** IMPLEMENTED

**Environment Variables:**
- `MCP_ISSUER_URL` - MCP issuer URL (default: https://api.ghostofferstudio.com)
- `MCP_TOKEN_SECRET` - Token signing secret (backend only, secret)
- `MCP_ACCESS_TOKEN_SECONDS` - Access token lifetime (default: 900)
- `MCP_REFRESH_TOKEN_DAYS` - Refresh token lifetime (default: 30)

**Configuration:**
- OAuth 2.0 with PKCE (RFC 9728)
- Resource-bound tokens
- Token version tracking
- Account version tracking

**Backend Files:**
- `server/src/routes/oauth-mcp.js` - MCP OAuth routes
- `server/src/services/ai-provider.js` - MCP integration

**Frontend Files:**
- `client/src/pages/OAuthAuthorize.jsx` - OAuth authorization page

**Testing Procedure:**
1. Set `MCP_TOKEN_SECRET`
2. Configure OAuth client in Claude
3. Test authorization flow
4. Test token exchange
5. Test API access
6. Test token refresh

**Known Limitations:**
- Requires Claude Pro or Team
- OAuth client must be configured
- Token lifetime limited
- Resource-bound tokens

## HOSTING

### Render (Backend)

**Purpose:** Backend hosting on Render

**Implementation Status:** IMPLEMENTED

**Configuration File:** `render.yaml`

**Environment Variables:** Set in Render dashboard

**Features:**
- Automatic deployments from Git
- Environment variable management
- SSL/TLS termination
- Log aggregation
- Metrics

**Testing Procedure:**
1. Connect GitHub repository to Render
2. Configure build settings
3. Set environment variables
4. Deploy
5. Verify health endpoint
6. Test API endpoints

**Known Limitations:**
- Free tier has spin-up delay
- Build time limits
- Resource limits on free tier
- Ephemeral filesystem

### Vercel (Frontend)

**Purpose:** Frontend hosting on Vercel

**Implementation Status:** IMPLEMENTED

**Configuration File:** `vercel.json`

**Environment Variables:** Set in Vercel dashboard

**Features:**
- Automatic deployments from Git
- Edge network
- Environment variable management
- Preview deployments
- Analytics

**Testing Procedure:**
1. Connect GitHub repository to Vercel
2. Configure build settings
3. Set environment variables
4. Deploy
5. Verify site loads
6. Test API calls

**Known Limitations:**
- Build time limits
- Function execution limits
- Bandwidth limits on free tier
- Serverless functions cold starts

## NOT IMPLEMENTED INTEGRATIONS

### Redis

**Status:** NOT IMPLEMENTED

**Purpose:** Caching and job queue

**Requirements:**
- Redis server
- Redis client configuration
- Job queue implementation (BullMQ)

**Planned For:** Phase 7 - Performance and scalability

### Affiliate Programme

**Status:** NOT IMPLEMENTED

**Purpose:** Affiliate tracking and commissions

**Requirements:**
- Affiliate registration system
- Referral tracking
- Commission calculation
- Withdrawal management

**Planned For:** Phase 5 - Affiliate programme

## INTEGRATION TESTING CHECKLIST

### AI Providers

- [ ] Test each provider with valid API key
- [ ] Verify token usage tracking
- [ ] Verify cost calculation
- [ ] Test rate limiting
- [ ] Test error handling
- [ ] Test BYOK functionality

### Email

- [ ] Test transactional email sending
- [ ] Test campaign sending
- [ ] Verify webhook delivery
- [ ] Test delivery tracking
- [ ] Test suppression list
- [ ] Verify rate limits

### Push Notifications

- [ ] Test permission request
- [ ] Test notification sending
- [ ] Test category filtering
- [ ] Test delivery tracking
- [ ] Test settings management

### Payments

- [ ] Test payment initialization
- [ ] Test payment verification
- [ ] Test webhook signature verification
- [ ] Test refund processing
- [ ] Test duplicate prevention
- [ ] Test currency handling

### File Storage

- [ ] Test image upload
- [ ] Test video upload
- [ ] Test document upload
- [ ] Test file size limits
- [ ] Test authenticated delivery
- [ ] Test signature verification

### OAuth Providers

- [ ] Test Google OAuth flow
- [ ] Test GitHub OAuth flow
- [ ] Test Slack OAuth flow
- [ ] Test Notion OAuth flow
- [ ] Test multi-account support
- [ ] Test token refresh

### MCP OAuth

- [ ] Test ChatGPT OAuth flow
- [ ] Test Claude OAuth flow
- [ ] Test PKCE implementation
- [ ] Test resource-bound tokens
- [ ] Test token refresh
- [ ] Test revocation

## SECURITY CONSIDERATIONS

### Secret Management

- All secrets in environment variables
- Never commit secrets to git
- Never log secrets
- Never expose secrets in API responses
- Rotate secrets regularly

### Webhook Verification

- Paystack: HMAC-SHA512
- Resend: Svix
- Verify before processing
- Reject invalid signatures

### OAuth Security

- PKCE for authorization code flow
- State parameter for CSRF protection
- Token encryption for storage
- Short-lived access tokens
- Refresh token rotation

### Rate Limiting

- Enforce API rate limits
- Enforce provider rate limits
- Reject when limits exceeded
- Log rate limit violations

### Data Isolation

- Tenant isolation for all data
- RLS policies on private tables
- Backend checks on all queries
- Cross-tenant access prevention
