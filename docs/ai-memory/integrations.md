# Integrations - Ghost Offers Studio

## AI Providers

### Supported Providers

**OpenAI**
- Environment: `STUDIO_OPENAI_KEY`
- Models: GPT-4, GPT-3.5-turbo, etc.
- Base URL: https://api.openai.com/v1

**Anthropic**
- Environment: `STUDIO_ANTHROPIC_KEY`
- Models: Claude 3 Opus, Claude 3 Sonnet, Claude 3 Haiku
- Base URL: https://api.anthropic.com/v1

**Gemini**
- Environment: `STUDIO_GEMINI_KEY`
- Models: Gemini Pro, Gemini Pro Vision
- Base URL: https://generativelanguage.googleapis.com/v1beta

**OpenRouter**
- Environment: `STUDIO_OPENROUTER_KEY`
- Models: Various provider models
- Base URL: https://openrouter.ai/api/v1

**Groq**
- Environment: `STUDIO_GROQ_KEY`
- Models: Llama2-70b-4096, Mixtral-8x7b-32768
- Base URL: https://api.groq.com/openai/v1

**Together**
- Environment: `STUDIO_TOGETHER_KEY`
- Models: Various open-source models
- Base URL: https://api.together.xyz/v1

**Ollama**
- Environment: `STUDIO_OLLAMA_URL`, `STUDIO_OLLAMA_KEY`
- Models: Self-hosted models
- Base URL: Configured via environment

**OpenAI-compatible**
- Environment: `STUDIO_COMPATIBLE_URL`, `STUDIO_OPENAI_COMPATIBLE_KEY`
- Models: Compatible with OpenAI API
- Base URL: Configured via environment

### BYOK (Bring Your Own Key)

Customers can provide their own API keys for supported providers:
- Keys encrypted with AES-256-GCM
- Encryption key: `AI_CREDENTIAL_ENCRYPTION_KEY`
- Stored in `ai_agent_model_credentials` table
- Keys never exposed in API responses

## Payment Integration

### Paystack

**Purpose:** Primary payment processor

**Environment Variables:**
- `PAYSTACK_SECRET_KEY` - Backend only
- `PAYSTACK_PUBLIC_KEY` - Frontend

**Features:**
- Payment initialization
- Payment verification
- Webhook signature verification (HMAC-SHA512)
- Multi-currency support (NGN, USD)
- Refund processing

**Webhook URL:** `<PUBLIC_API_URL>/api/payments/webhook`

## Email Integration

### Resend

**Purpose:** Email sending service

**Environment Variables:**
- `RESEND_API_KEY` - Backend only
- `EMAIL_FROM` - Verified email address
- `RESEND_WEBHOOK_SECRET` - Webhook signing secret

**Features:**
- Transactional emails
- Email campaigns
- Delivery tracking
- Suppression list
- Rate limiting

**Webhook URL:** `<PUBLIC_API_URL>/api/webhooks/resend`

**Limits:**
- Daily: 100 (configurable)
- Monthly: 3000 (configurable)
- Transactional reserve: 20 (configurable)

## Push Notifications

### OneSignal

**Purpose:** Web push notification service

**Environment Variables:**
- `ONESIGNAL_APP_ID` - Frontend and backend
- `ONESIGNAL_REST_API_KEY` - Backend only

**Features:**
- Push notifications
- Category-based subscriptions
- Delivery tracking

**Categories:**
- offers
- payments
- account
- rewards
- announcements

## File Storage

### Cloudinary

**Purpose:** Cloud file storage

**Environment Variables:**
- `CLOUDINARY_CLOUD_NAME`
- `CLOUDINARY_API_KEY`
- `CLOUDINARY_API_SECRET`
- `CLOUDINARY_FOLDER`

**Features:**
- Image upload
- Video upload
- Document upload
- Signature verification

**File Size Limits:**
- Video: 2048 MB
- Image: 10 MB
- Document: 100 MB

## Database

### Supabase PostgreSQL

**Purpose:** Managed PostgreSQL database

**Environment Variable:**
- `DATABASE_URL` - Connection string

**Features:**
- Connection pooling
- SSL enabled
- RLS policies
- Automatic backups
- Point-in-time recovery

**Connection String:** Use Session pooler string on Render

## OAuth Providers

### Google OAuth

**Purpose:** Gmail, Drive, Sheets integration

**Environment Variables:**
- `STUDIO_GOOGLE_CLIENT_ID`
- `STUDIO_GOOGLE_CLIENT_SECRET`

**Redirect URI:** `<FRONTEND_URL>/dashboard/ai/plugins`

**Scopes:** Gmail, Drive, Sheets

### GitHub OAuth

**Purpose:** GitHub integration

**Environment Variables:**
- `STUDIO_GITHUB_CLIENT_ID`
- `STUDIO_GITHUB_CLIENT_SECRET`

**Redirect URI:** `<FRONTEND_URL>/dashboard/ai/plugins`

**Scopes:** Repository access

### Slack OAuth

**Purpose:** Slack integration

**Environment Variables:**
- `STUDIO_SLACK_CLIENT_ID`
- `STUDIO_SLACK_CLIENT_SECRET`

**Redirect URI:** `<FRONTEND_URL>/dashboard/ai/plugins`

**Scopes:** Chat, channels

### Notion OAuth

**Purpose:** Notion integration

**Environment Variables:**
- `STUDIO_NOTION_CLIENT_ID`
- `STUDIO_NOTION_CLIENT_SECRET`

**Redirect URI:** `<FRONTEND_URL>/dashboard/ai/plugins`

**Scopes:** Pages, databases

## MCP OAuth

### ChatGPT Integration

**Purpose:** OAuth-based integration with ChatGPT

**Environment Variables:**
- `MCP_ISSUER_URL` - API base URL
- `MCP_TOKEN_SECRET` - Token signing secret
- `MCP_ACCESS_TOKEN_SECONDS` - 900
- `MCP_REFRESH_TOKEN_DAYS` - 30

**Features:**
- OAuth 2.0 with PKCE (RFC 9728)
- Resource-bound tokens
- Token rotation
- Scope-based authorization

### Claude Integration

**Purpose:** OAuth-based integration with Claude

**Environment Variables:** Same as ChatGPT

**Features:** Same as ChatGPT

## Hosting

### Render (Backend)

**Purpose:** Backend hosting

**Configuration File:** `render.yaml`

**Features:**
- Automatic deployments from Git
- Environment variable management
- SSL/TLS termination
- Log aggregation

### Vercel (Frontend)

**Purpose:** Frontend hosting

**Configuration File:** `vercel.json`

**Features:**
- Automatic deployments from Git
- Edge network
- Preview deployments
- Analytics

## Not Implemented

### Redis

**Status:** Not implemented

**Purpose:** Caching and job queue

**Planned For:** Phase 5 - Performance and scalability

### Affiliate Programme

**Status:** Not implemented

**Purpose:** Affiliate tracking and commissions

**Planned For:** Phase 3 - Affiliate programme
