# Architecture - Ghost Offers Studio

## System Architecture

Ghost Offers Studio follows a three-tier architecture:

1. **Frontend** - React SPA hosted on Vercel
2. **Backend** - Node.js/Express API hosted on Render
3. **Database** - PostgreSQL hosted on Supabase

## Backend Architecture

### Entry Point
- `server/src/index.js` - Initializes Express app, runs migrations, starts scheduler and agent worker

### Application Setup
- `server/src/app.js` - Express app configuration, middleware, routes
- `server/src/config.js` - Environment variable loading

### Database Layer
- `server/src/db/pool.js` - PostgreSQL connection pool
- `server/src/db/schema.sql` - Core database schema
- `server/src/db/platform.sql` - Platform extensions
- `server/src/db/management.sql` - Admin extensions
- `server/src/db/tokens.sql` - API token system
- `server/src/db/migrate.js` - Migration runner

### Services Layer
- `server/src/services/auth.js` - Authentication (JWT, sessions)
- `server/src/services/ai-provider.js` - AI model gateway
- `server/src/services/agent-engine.js` - Agent execution engine
- `server/src/services/business-brain.js` - Business Brain management
- `server/src/services/studio-billing.js` - Subscription billing
- `server/src/services/studio-plugins.js` - Plugin OAuth
- `server/src/services/email.js` - Email sending (Resend)
- `server/src/services/push.js` - Push notifications (OneSignal)
- `server/src/services/paystack.js` - Payment processing
- `server/src/services/audit.js` - Audit logging
- `server/src/services/main-admin.js` - Main Admin management
- `server/src/services/api-tokens.js` - Customer API tokens

### Routes Layer
- `server/src/routes/auth.js` - Authentication endpoints
- `server/src/routes/member.js` - Member endpoints
- `server/src/routes/admin.js` - Super Admin endpoints
- `server/src/routes/main-admin.js` - Main Admin endpoints
- `server/src/routes/studio.js` - AI workspace endpoints
- `server/src/routes/brains.js` - Business Brain endpoints
- `server/src/routes/oauth-mcp.js` - MCP OAuth endpoints
- `server/src/routes/payments.js` - Payment endpoints
- `server/src/routes/api-tokens.js` - API token endpoints

### Middleware
- `server/src/middleware/auth.js` - JWT authentication, role checking

## Frontend Architecture

### Entry Point
- `client/src/main.jsx` - React entry point
- `client/src/App.jsx` - React app root with routing

### Utilities
- `client/src/lib/auth.jsx` - Auth context and functions
- `client/src/lib/api.js` - API client wrapper
- `client/src/lib/push.js` - Push notification utilities

### Pages
- `client/src/pages/public/` - Public pages (login, register, onboarding)
- `client/src/pages/member/` - Member dashboard pages
- `client/src/pages/admin/` - Super Admin pages

### Components
- `client/src/components/` - Reusable UI components

## Data Flow

### Authentication Flow
1. User submits login credentials
2. Backend verifies credentials
3. Backend generates JWT token
4. Frontend stores token in localStorage
5. Frontend includes token in Authorization header
6. Backend verifies token on each request
7. Backend loads user from database
8. Backend checks role and permissions

### Agent Execution Flow
1. User submits agent execution request
2. Backend checks subscription and credits
3. Backend reserves tokens from balance
4. Backend queues execution
5. Background worker picks up execution
6. Worker selects model based on plan/agent/BYOK
7. Worker invokes AI provider API
8. Worker tracks token usage and cost
9. Worker settles actual cost
10. Worker updates execution status
11. Frontend polls for result

### Payment Flow
1. User initiates payment
2. Backend initializes Paystack transaction
3. User completes payment on Paystack
4. Paystack sends webhook to backend
5. Backend verifies webhook signature
6. Backend updates payment status
7. Backend activates subscription
8. Backend triggers agent assignments

## Database Architecture

### Connection Pooling
- Use Session pooler string on Render
- Pool size: 10 connections (configurable)
- SSL enabled by default

### Row Level Security (RLS)
- Enabled on all private tables
- Policies enforce user_id isolation
- Backend checks provide additional layer

### Transactions
- Use `withTransaction()` for multi-step operations
- Automatic rollback on failure
- Advisory locks for migrations

## Security Architecture

### Authentication
- JWT tokens with HMAC-SHA256
- Token version for revocation
- Session tracking
- Password hashing with bcrypt (12 rounds)

### Authorization
- Role-based access control (RBAC)
- Granular permissions for Main Admin
- Department-based access
- Resource-level authorization

### Tenant Isolation
- RLS policies on all private tables
- Backend user_id checks
- Cross-tenant access prevention

### Secrets Management
- All secrets in environment variables
- BYOK encryption with AES-256-GCM
- Never expose secrets in logs or API responses

## Integration Architecture

### AI Providers
- Multi-provider gateway (OpenAI, Anthropic, Gemini, etc.)
- Provider-specific configuration
- Model selection logic
- Cost tracking per provider

### Payment
- Paystack integration
- Webhook signature verification
- Duplicate prevention

### Email
- Resend integration
- Webhook delivery tracking
- Campaign management

### Push Notifications
- OneSignal integration
- Category-based subscriptions
- Delivery tracking

### File Storage
- Cloudinary integration
- Signature verification
- File type validation

### OAuth
- Google, GitHub, Slack, Notion
- Multi-account support
- Encrypted credential storage

### MCP
- OAuth 2.0 with PKCE (RFC 9728)
- Resource-bound tokens
- Token rotation
- Scope-based authorization

## Background Tasks

### Agent Worker
- Processes queued agent executions
- Configurable concurrency (default: 2)
- Timeout handling (default: 90s)

### Document Worker
- Processes queued document ingestion
- Text extraction
- Chunking
- Indexing

### Email Campaign Worker
- Processes scheduled campaigns
- Batch processing
- Rate limiting

### Scheduler
- Runs periodic tasks
- Notification scheduling
- Cleanup tasks

## Caching Strategy

**Current:** No caching implemented

**Planned:** Redis for:
- Session caching
- API response caching
- Rate limit tracking
- Query result caching

## Monitoring

**Current:** Basic logging

**Planned:**
- Application performance monitoring
- Error tracking
- Security alerts
- Cost monitoring

## Scalability

**Current:**
- Connection pooling
- Background workers
- Rate limiting

**Planned:**
- Redis caching
- Load balancing
- CDN for static assets
- Database read replicas
