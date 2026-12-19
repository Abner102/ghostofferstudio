# PROJECT_CONTEXT.md - Ghost Offers Studio Technical and Business Description

The main customer product is a subscription-based private AI chat. Published agent templates supply the specialists behind each customer's Workspace. See [Workspace architecture](WORKSPACE-CHAT.md) for current entry points, plan enforcement and data ownership.

## BUSINESS PURPOSE

Ghost Offers Studio is an AI-powered platform designed to help businesses leverage artificial intelligence through:

1. **AI Agent Marketplace** - A curated marketplace of AI agents that customers can discover, subscribe to, and use to automate business tasks
2. **Business Brain** - Each customer receives an isolated knowledge base where they can store business documents, data, and information that AI agents can access
3. **MCP Integration** - OAuth-based connections to popular AI platforms like ChatGPT and Claude, allowing agents to work within familiar interfaces
4. **Plugin Ecosystem** - Multi-account connections to productivity tools (Gmail, Drive, Sheets, GitHub, Slack, Notion)
5. **Training Platform** - Educational content including videos, resources, assignments, and live sessions
6. **Subscription Management** - Multi-tier subscription system with AI credits and usage-based billing

## PRODUCT OVERVIEW

### Target Customers

- Nigerian businesses and entrepreneurs (primary market)
- International customers seeking AI automation tools
- Businesses looking to integrate AI into their workflows
- Individuals seeking AI-powered productivity tools

### Platform Features

1. **AI Workspace**
   - Subscription-based AI workspace with token credits
   - Multiple AI model providers (OpenAI, Anthropic, Gemini, etc.)
   - Bring Your Own Key (BYOK) option for customers
   - Rate limiting and cost tracking

2. **Agent Marketplace**
   - Public catalog of AI agents
   - Agent subscriptions with Paystack billing
   - Trial periods for agents
   - Usage limits and billing periods

3. **Business Brain**
   - Document ingestion (PDF, DOCX, XLSX, CSV, TXT, Markdown, JSON)
   - Full-text search and retrieval
   - Agent-specific memory
   - Shared brain across agents

4. **MCP Integration**
   - OAuth 2.0 with PKCE for ChatGPT and Claude
   - Resource-bound tokens
   - Token rotation
   - Scoped permissions

5. **Plugin Connections**
   - OAuth connections to Google, GitHub, Slack, Notion
   - Multi-account support
   - Grant-based authorization per agent

6. **Training Platform**
   - Video lessons with tier-based access
   - Program schedules and live sessions
   - Assignments and resources
   - Progress tracking

7. **Content Management**
   - CMS for website content
   - Announcements with audience targeting
   - Email campaigns
   - Media library

8. **Notifications**
   - Email notifications via Resend
   - Push notifications via OneSignal
   - In-app notifications
   - Delivery tracking

## CUSTOMER JOURNEY

### Registration Flow

1. User registers with email, password, and WhatsApp number
2. Onboarding flow:
   - Welcome screen
   - Membership selection (Free, VIP, VVIP)
   - Program introduction
   - VIP welcome (if applicable)
3. Business Brain automatically created on registration
4. Redirected to dashboard based on onboarding completion

### Membership Tiers

- **Free** - Basic access to free agents and resources
- **VIP** - Access to VIP agents, video lessons, live sessions
- **VVIP** - Full access including VVIP-specific content and features

### AI Workspace Subscription

- Separate from membership tiers
- Workspace plans: Starter, Professional, Business, Enterprise
- Token-based billing
- MCP access plans
- Top-up options

## SUBSCRIPTION STRUCTURE

### Membership Plans (via Paystack)

- **VIP** - Monthly/yearly subscription
- **VVIP** - Fixed price (business rule)
- Free tier always available

### AI Workspace Plans (Internal Billing)

- **Starter** - 500,000 tokens, 2 agents, 2 plugins
- **Professional** - 2,000,000 tokens, 5 agents, 10 plugins
- **Business** - 5,000,000 tokens, 10 agents, 25 plugins
- **Enterprise** - 15,000,000 tokens, custom limits

### Agent Subscriptions

- Individual agent subscriptions via Paystack
- Trial periods available
- Monthly/yearly billing
- Usage limits per agent

## AGENT MARKETPLACE

### Agent Structure

- Organized in folders
- Each agent has:
  - Public catalog entry (name, description, capabilities)
  - Private backend configuration (system prompt, execution config)
  - Questionnaire for setup
  - File attachments
  - Pricing (NGN or USD)

### Access Control

Agents can be accessed via:
- **Grant** - Admin-granted access
- **Purchase** - Direct payment
- **Membership** - Included in membership tier
- **Trial** - Free trial period
- **Free** - Completely free
- **Bundle** - Included in workspace plan

### Agent Execution

- Declarative JSON workflows
- Execution logged with status tracking
- Token usage and cost tracking
- 30-day retention for results
- Conversation history
- Idempotency support

## BUSINESS BRAIN

### Brain Creation

- Automatically created for each new member
- Trigger: studio_registration trigger on users table
- Isolated by user_id
- Contains business profile JSONB
- Memory enabled by default

### Document Ingestion

- Supported formats: PDF, DOCX, XLSX, CSV, TXT, Markdown, JSON
- Documents stored in `ai_documents` table (BYTEA)
- Chunked for search in `ai_chunks` table
- Full-text search with GIN index on to_tsvector
- Processing status tracked (queued, processing, indexed, failed)

### Memory System

- **Agent-specific memory** - Stored in `ai_memories` table
- **Shared brain** - share_brain flag allows agents to share knowledge
- **Key-value storage** - Per agent
- **Conversation history** - Stored in `ai_conversations` table
- **Support access** - Optional allow_support flag

### Data Isolation

- All data scoped to user_id
- RLS policies enforce isolation at database level
- Backend checks enforce at application level
- MCP access controlled by grants

## AI MODEL ARCHITECTURE

### Model Gateway

- Multiple AI providers supported:
  - OpenAI
  - Anthropic
  - Gemini
  - OpenRouter
  - Groq
  - Together
  - Ollama (self-hosted)
  - OpenAI-compatible endpoints

### Model Configuration

- Models configured in `studio_models` table
- Each model has:
  - Provider and model name
  - Input/output cost per token
  - Rate limit (requests per minute)
  - Priority for selection
  - Premium flag
  - Health status

### Model Selection

- Based on plan and agent configuration
- Premium models require premium plans
- Rate limiting per model
- Cost tracking per execution
- Fallback support

### BYOK (Bring Your Own Key)

- Customers can provide their own API keys
- Keys encrypted before storage
- Encryption key: AI_CREDENTIAL_ENCRYPTION_KEY
- Keys never exposed in API responses
- Only used for that customer's executions

### Cost Management

- Reserve tokens before execution
- Settle actual cost after execution
- Recover tokens on failure
- Ledger entries for all credit movements
- Exhaustion handling

## MCP ARCHITECTURE

### OAuth 2.0 with PKCE

- RFC 9728 compliant metadata endpoints
- Authorization code flow with PKCE S256
- Resource-bound tokens
- Token rotation
- Separate access per endpoint:
  - /mcp
  - /api/mcp/openai
  - /api/mcp/claude

### Connection Management

- Connections in `mcp_connections` table
- OAuth clients in `oauth_clients` table
- Authorization codes in `oauth_authorization_codes` table
- Refresh tokens in `oauth_refresh_tokens` table
- Account version tracking for token rotation

### Scopes

- `brain:read` - Read Business Brain
- `brain:write` - Write to Business Brain
- `tools:read` - List available tools
- `tools:execute` - Execute tools

### Security

- Tokens resource-bound to MCP endpoint
- Token version tracking
- Revocation support
- Account version mismatch detection

## PLUGIN ECOSYSTEM

### Supported Plugins

- Gmail
- Google Drive
- Google Sheets
- GitHub
- Slack
- Notion

### OAuth Connections

- OAuth credentials configured per plugin
- Multi-account support per user
- Connections stored in `studio_connections` table
- Encrypted credentials
- Expiration tracking

### Grant-Based Authorization

- Grants in `studio_grants` table
- Per-agent authorization
- User can grant specific agents access to specific connections
- Revocation support

## AFFILIATE PROGRAMME

**Status: NOT IMPLEMENTED**

The affiliate programme is planned but not yet implemented. Requirements include:
- Affiliate registration
- Referral tracking
- Commission calculation
- Withdrawal management
- Payment processing

## LEGAL AND POLICY MANAGEMENT

**Status: NOT IMPLEMENTED**

Legal and policy management is planned but not yet implemented. Requirements include:
- Policy versions
- Acceptance tracking
- Terms of service
- Privacy policy
- Cookie policy

## PAYMENT ARCHITECTURE

### Payment Provider

- Paystack for Nigerian payments
- Supports NGN and USD
- Webhook signature verification
- Duplicate prevention

### Payment Types

1. **Membership Payments** - VIP/VVIP subscriptions
2. **Agent Subscriptions** - Individual agent purchases
3. **Workspace Plans** - Internal billing with token credits
4. **Top-ups** - Additional token purchases

### Payment Flow

1. Customer initiates payment
2. Paystack checkout
3. Webhook callback or manual verification
4. Status update
5. Feature activation

### Webhook Verification

- HMAC-SHA512 signature verification
- Duplicate prevention
- Amount verification
- Status tracking

### Refunds

- Refund status tracking
- Refund reason recording
- Admin review workflow

## ADMINISTRATION HIERARCHY

### User Roles

1. **Member** - Regular customer
2. **Main Admin** - Administrative staff with granular permissions
3. **Super Admin** - Full system access

### Main Admin

- Granular permissions array
- Department assignments
- Status tracking (invited, active, suspended, revoked)
- Invitation system with hash-based links
- Login attempt tracking
- Cannot promote to Super Admin

### Super Admin

- Full system access
- Can manage Main Admins
- Can modify all settings
- Can access all data

### Permission Enforcement

- Backend middleware checks roles
- Database RLS policies
- API route guards
- Frontend route guards (visual only)

## SECURITY ARCHITECTURE

### Authentication

- JWT tokens with HMAC signing
- Token includes user ID, token version, session ID
- Token version allows revocation of all tokens
- Session tracking in `web_sessions` table
- Main Admin sessions expire after 8 hours
- Regular sessions expire after 7 days

### Password Security

- Hashed with bcrypt (12 rounds)
- Never stored in plain text
- Never logged or exposed

### Tenant Isolation

- Every customer's data isolated by user_id
- RLS policies on all private tables
- Backend checks on all queries
- Cross-tenant access prevention

### Secrets Management

- All secrets in environment variables
- Never committed to git
- Never logged
- Never exposed in API responses

### Rate Limiting

- API rate limiting (300 requests per minute default)
- Upload rate limiting (20 per minute)
- MCP endpoint rate limiting (120 per minute)

### Input Validation

- Zod schema validation on all API inputs
- SQL injection prevention via parameterized queries
- XSS prevention
- HTML sanitization

## DEPLOYMENT ARCHITECTURE

### Hosting

- **Backend**: Render (Node.js)
- **Frontend**: Vercel (React)
- **Database**: Supabase (PostgreSQL)

### Environment Configuration

- Backend environment variables on Render
- Frontend environment variables on Vercel
- Database connection via Supabase pooler
- SSL required for database connections

### Build Process

- Frontend: Vite build to dist/
- Backend: Node.js server
- Migrations run on startup
- Advisory lock for concurrent migrations

### Domain Configuration

- Frontend: Vercel domain
- Backend: Render domain
- CORS configuration
- Webhook endpoints

## INTEGRATIONS

### AI Providers

- OpenAI
- Anthropic
- Gemini
- OpenRouter
- Groq
- Together
- Ollama (self-hosted)

### Email

- Resend for transactional and marketing emails
- Webhook delivery tracking
- Suppression list management
- Campaign scheduling

### Push Notifications

- OneSignal for web push
- Per-user external IDs
- Category-based subscriptions
- Delivery tracking

### File Storage

- Cloudinary for image and video storage
- Signed URLs for private content
- File type validation
- Size limits

### Payments

- Paystack for Nigerian payments
- Webhook verification
- Multi-currency support

### OAuth Providers

- Google (Gmail, Drive, Sheets)
- GitHub
- Slack
- Notion

## DATA RETENTION

### Agent Executions

- 30-day retention for execution results
- Configurable via `ai_retention` table
- Automatic cleanup

### Email Logs

- Kept for delivery tracking
- No automatic deletion

### Audit Logs

- Kept indefinitely
- No automatic deletion

## PERFORMANCE CONSIDERATIONS

### Database

- Connection pooling (max 5 connections per app process; configurable with `DATABASE_POOL_MAX` but hard-capped at 5 for Supabase Session pooler headroom)
- Idle connection timeout (5 minutes)
- TCP keep-alive
- Advisory locks for migrations

### API

- Rate limiting
- Lazy loading for routes
- Response caching where appropriate

### Frontend

- Code splitting
- Lazy loading
- Service worker for PWA
- Image optimization

## MONITORING

### Health Checks

- Database connection health
- Model health checks
- Scheduler status

### Logging

- Error logging
- Audit logging
- Email delivery logging
- AI event logging

### Metrics

- Token usage
- Execution counts
- Payment tracking
- User engagement

## KNOWN LIMITATIONS

1. **Redis Not Implemented** - No caching or job queue system
2. **Affiliate Programme** - Not implemented
3. **Legal Management** - Not implemented
4. **Backup System** - No automated backups
5. **Load Testing** - Not performed at production scale
6. **Penetration Testing** - Not performed

## FUTURE ROADMAP

See DEVELOPMENT_ROADMAP.md for detailed development phases and priorities.
