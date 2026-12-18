# AGENTS.md - Permanent Instruction Manual for AI Coding Assistants

## MANDATORY PRE-WORK REQUIREMENTS

Before making ANY changes to this codebase, you MUST:

1. **Read this entire file (AGENTS.md)**
2. **Read PROJECT_CONTEXT.md** - Understand the business and technical architecture
3. **Read CURRENT_PROJECT_STATUS.md** - Know what is implemented vs. planned
4. **Read WORKSPACE_MAP.md** - Understand the project structure
5. **Read the relevant technical documentation** for the feature you're modifying
6. **Inspect the existing implementation** - Do not assume features are complete
7. **Understand all dependencies** - Check what other code depends on what you're changing
8. **Preserve existing working functionality** - Never break working features
9. **Implement using current architecture** - Follow existing patterns
10. **Run relevant tests** - Verify your changes don't break existing tests
11. **Update documentation** - Document significant changes
12. **Record new environment variables** - Add to ENVIRONMENT_VARIABLES.md (without values)
13. **Update CURRENT_PROJECT_STATUS.md** - Reflect implementation changes
14. **Update CHANGELOG.md** - Record significant changes
15. **Explain exactly what was changed** - Provide clear commit messages

## WHAT IS GHOST OFFERS STUDIO

Ghost Offers Studio is a comprehensive AI-powered platform that provides:

- **AI Agent Marketplace**: Customers can discover, subscribe to, and use AI agents
- **Business Brain**: Each customer gets an isolated knowledge base for their business data
- **MCP (Managed Conversation Platform) Integration**: OAuth-based connections to ChatGPT, Claude, and other AI platforms
- **Plugin Ecosystem**: Multi-account connections to Gmail, Drive, Sheets, GitHub, Slack, Notion
- **Subscription Management**: Multi-tier subscription system with AI credits
- **Training Platform**: Educational content, videos, resources, and assignments
- **Payment Processing**: Paystack integration for Nigerian and international payments
- **Notification System**: Email (Resend) and push notifications (OneSignal)
- **Content Management**: CMS for website content, announcements, campaigns
- **YouTube Live Scheduling**: Live session management with audience restrictions

## PROJECT ARCHITECTURE

### Technology Stack

**Backend (Node.js + Express):**
- Node.js 22.13+
- Express.js web framework
- PostgreSQL (Supabase) database
- JWT authentication
- bcrypt for password hashing
- Cloudinary for file storage
- Resend for email
- OneSignal for push notifications
- Paystack for payments

**Frontend (React + Vite):**
- React 18+
- Vite build tool
- Tailwind CSS for styling
- React Router for navigation
- Lucide React for icons

**Deployment:**
- Backend: Render
- Frontend: Vercel
- Database: Supabase PostgreSQL

### Directory Structure

```
ghost-offers-partner/
├── server/                 # Backend application
│   ├── src/
│   │   ├── db/            # Database schema and migrations
│   │   ├── routes/        # API route handlers
│   │   ├── services/      # Business logic
│   │   ├── middleware/    # Express middleware
│   │   ├── utils/         # Utility functions
│   │   ├── app.js         # Express app setup
│   │   ├── config.js      # Configuration
│   │   └── index.js       # Server entry point
│   ├── test/              # Backend tests
│   ├── scripts/           # Utility scripts
│   └── package.json
├── client/                # Frontend application
│   ├── src/
│   │   ├── pages/         # React page components
│   │   ├── components/    # Reusable UI components
│   │   ├── lib/           # Frontend utilities (api, auth, push)
│   │   ├── App.jsx        # React app root
│   │   └── main.jsx       # React entry point
│   ├── public/            # Static assets (PWA, service worker)
│   └── package.json
├── docs/                  # Documentation (AI memory)
├── AGENT-STUDIO.md        # Operational documentation
├── IMPLEMENTATION-AUDIT.md # Implementation status
├── README.md              # Project overview
└── package.json           # Root package.json
```

## CODING CONVENTIONS

### Backend

- Use ES modules (import/export)
- Async/await for asynchronous operations
- Parameterized queries only (never string concatenation for SQL)
- Zod for request validation
- Error handling with try/catch and proper HTTP status codes
- Transactional database operations using `withTransaction()`
- Row Level Security (RLS) enabled on all private tables

### Frontend

- Functional components with hooks
- TypeScript-like prop validation (inline checks)
- Tailwind CSS for styling
- API calls through `api()` helper in lib/api.js
- Authentication through `useAuth()` hook in lib/auth.jsx
- Lazy loading for routes

### Database

- All SQL in .sql files in server/src/db/
- Safe to run migrations repeatedly
- UUID primary keys
- TIMESTAMPTZ for all timestamps
- JSONB for flexible data
- CHECK constraints for data integrity
- Foreign keys with CASCADE where appropriate

## DATABASE RULES

### Critical Rules

1. **NEVER expose secrets** - No API keys, passwords, or tokens in queries
2. **ALWAYS use parameterized queries** - Prevent SQL injection
3. **Tenant isolation is mandatory** - Every customer's data is isolated by user_id
4. **Row Level Security (RLS)** is enabled on all private tables
5. **CASCADE deletes** are used where appropriate for cleanup
6. **CHECK constraints** enforce data integrity at the database level
7. **Indexes** are added for performance on frequently queried columns

### Important Tables

- `users` - User accounts with role (member, main_admin, super_admin)
- `memberships` - Customer membership tiers (free, vip, vvip)
- `ai_brains` - Each customer's isolated Business Brain
- `ai_agents` - AI agent listings in the marketplace
- `ai_agent_subscriptions` - Customer subscriptions to agents
- `ai_agent_executions` - Agent execution logs
- `studio_plans` - Subscription plans for AI workspace
- `studio_passes` - Active subscription passes
- `studio_ledger` - Token/credit accounting
- `studio_models` - AI model configurations
- `studio_connections` - Plugin OAuth connections
- `mcp_connections` - MCP OAuth connections
- `oauth_clients` - OAuth client registrations
- `oauth_authorization_codes` - OAuth authorization codes
- `oauth_refresh_tokens` - OAuth refresh tokens
- `payments` - Payment records
- `notifications` - System notifications
- `email_campaigns` - Marketing email campaigns

## AUTHENTICATION RULES

### JWT Authentication

- Tokens signed with JWT_SECRET (minimum 32 characters in production)
- Token includes user ID, token_version, and session ID
- token_version allows revocation of all tokens after password changes
- Session tracking in `web_sessions` table
- Main Admin sessions expire after 8 hours
- Regular sessions expire after 7 days (configurable)

### Password Security

- Hashed with bcrypt (12 rounds)
- Never stored in plain text
- Never logged or exposed in error messages

### Session Management

- Each login creates a `web_sessions` row
- Sessions can be revoked individually
- Token version increment revokes all sessions
- Last seen tracking for active sessions

### Role-Based Access

- `member` - Regular customer
- `main_admin` - Administrative staff with granular permissions
- `super_admin` - Full system access
- Roles enforced in backend middleware
- Main Admin cannot promote to Super Admin

## TENANT ISOLATION REQUIREMENTS

### Critical Security Rule

**Every customer's data MUST be isolated by user_id.**

- Business Brain data is scoped to user_id
- Agent executions are scoped to user_id
- Plugin connections are scoped to user_id
- MCP connections are scoped to user_id
- RLS policies enforce this at the database level
- Backend checks enforce this at the application level

### Cross-Tenant Access Prevention

- NEVER allow a user to access another user's data
- ALWAYS include user_id in WHERE clauses
- ALWAYS verify ownership before allowing modifications
- ALWAYS use RLS policies on private tables

## SECURITY REQUIREMENTS

### Secrets Management

- All secrets in environment variables
- Never commit secrets to git
- Never log secrets
- Never expose secrets in API responses
- Never expose secrets in frontend code

### Webhook Verification

- Paystack webhooks verified with HMAC-SHA512
- Resend webhooks verified with Svix
- Signature verification before processing

### File Upload Security

- Cloudinary signature verification
- File type validation
- File size limits
- Path traversal prevention

### Rate Limiting

- API rate limiting (300 requests per minute default)
- Upload rate limiting (20 per minute)
- MCP endpoint rate limiting (120 per minute)

### Input Validation

- Zod schema validation on all API inputs
- Sanitization of HTML content (sanitize-html)
- SQL injection prevention via parameterized queries
- XSS prevention

## AI INTEGRATION RULES

### AI Model Gateway

- Multiple providers supported (OpenAI, Anthropic, Gemini, OpenRouter, Groq, Together, Ollama)
- Provider configuration in `studio_models` table
- Model selection based on plan and agent configuration
- Rate limiting per model (rpm column)
- Cost tracking per execution
- Token usage tracking

### BYOK (Bring Your Own Key)

- Customer-provided API keys encrypted before storage
- Encryption key: AI_CREDENTIAL_ENCRYPTION_KEY
- Keys never exposed in API responses
- Keys only used for that customer's executions

### Agent Execution

- Declarative JSON workflows only
- No direct script execution
- Execution logged in `ai_agent_executions`
- Token usage tracked
- Cost calculated and recorded
- 30-day retention for execution results

### Cost Management

- Reserve tokens before execution
- Settle actual cost after execution
- Recover tokens on failure
- Ledger entries for all credit movements
- Exhaustion handling

## BUSINESS BRAIN ARCHITECTURE

### Brain Creation

- Automatically created for each new member (trigger: studio_registration)
- Isolated by user_id
- Contains business profile JSONB
- Memory enabled by default

### Document Ingestion

- Supported formats: PDF, DOCX, XLSX, CSV, TXT, Markdown, JSON
- Documents stored in `ai_documents` (BYTEA)
- Chunked for search in `ai_chunks`
- Full-text search with GIN index on to_tsvector
- Processing status tracked

### Memory System

- Agent-specific memory in `ai_memories`
- Shared brain across agents (share_brain flag)
- Key-value storage per agent
- Conversation history in `ai_conversations`

### Data Isolation

- All data scoped to user_id
- RLS policies enforce isolation
- MCP access controlled by grants
- Support access optional (allow_support flag)

## AGENT REPOSITORY RULES

### Agent Structure

- Organized in folders (`ai_agent_folders`)
- Each agent has a unique slug
- Backend configuration private (system_prompt, execution_config)
- Public catalog (capabilities, description)
- Versioning support (`ai_versions`, `ai_sources`)

### Agent Access Control

- Access basis function determines if user can use agent
- Access types: grant, purchase, membership, trial, free
- Plan inclusion via `included_tier`
- Plan assignment via `ai_agent_subscriptions`
- Bundle access via `studio_selections`

### Agent Execution

- Execution logged in `ai_agent_executions`
- Status tracking: queued, running, succeeded, failed, cancelled
- Idempotency support
- Conversation linking
- 30-day retention

## MCP ARCHITECTURE

### OAuth 2.0 with PKCE

- RFC 9728 compliant metadata endpoints
- Authorization code flow with PKCE S256
- Resource-bound tokens
- Token rotation
- Separate access per endpoint (/mcp, /api/mcp/openai, /api/mcp/claude)

### Connection Management

- Connections in `mcp_connections`
- OAuth clients in `oauth_clients`
- Authorization codes in `oauth_authorization_codes`
- Refresh tokens in `oauth_refresh_tokens`
- Account version tracking for token rotation

### Scopes

- brain:read - Read Business Brain
- brain:write - Write to Business Brain
- tools:read - List available tools
- tools:execute - Execute tools

### Security

- Tokens resource-bound to MCP endpoint
- Token version tracking
- Revocation support
- Account version mismatch detection

## PAYMENT RULES

### Paystack Integration

- Paystack secret key and public key
- Webhook signature verification
- Duplicate prevention
- Amount verification
- Status tracking: pending, success, failed, review
- Multi-currency support (NGN, USD)

### Subscription Billing

- Agent subscriptions via Paystack plans
- Studio plans via internal billing
- Ledger-based credit system
- Refund support
- Upgrade/downgrade handling
- Grace periods

### Currency Handling

- Kobo for NGN (100 kobo = 1 naira)
- Minor units for USD (100 minor = 1 USD)
- Separate reporting by currency
- Plan-specific currency configuration

## TESTING REQUIREMENTS

### Running Tests

```bash
# Backend tests
cd server
npm test

# Migration replay
npm run migrate

# Create admin
npm run create-admin

# Email test
npm run email:test
```

### Test Coverage

- API integration tests (164 passing)
- Document extraction tests
- Agent repository and memory tests
- Workspace and MCP tests
- Payments and plans tests
- Main Admin permission tests
- Browser tests
- Migration replay

### Adding Tests

- Write tests for new features
- Test both success and failure cases
- Test edge cases
- Test security (unauthorized access)
- Test tenant isolation

## DEPLOYMENT RESTRICTIONS

### Production Deployment

- Backend deployed to Render
- Frontend deployed to Vercel
- Database on Supabase
- Environment variables set in Render/Vercel dashboards
- Never commit secrets to git
- Never deploy without testing

### Database Migrations

- Migrations run automatically on startup (unless AUTO_MIGRATE=false)
- Safe to run repeatedly
- Use advisory lock to prevent concurrent migrations
- Transaction-based with rollback on failure

### Rollback Procedure

- Git revert for code changes
- Database migrations are NOT automatically rolled back
- Manual SQL may be needed for data changes
- Test rollback procedure before production

## FILES THAT MUST NOT BE MODIFIED WITHOUT UNDERSTANDING DEPENDENCIES

### Critical Files

- `server/src/db/schema.sql` - Core database schema
- `server/src/db/platform.sql` - Studio platform extension
- `server/src/db/management.sql` - Admin and plan extensions
- `server/src/middleware/auth.js` - Authentication logic
- `server/src/config.js` - Configuration
- `server/src/app.js` - Express app setup
- `server/src/index.js` - Server entry point
- `client/src/lib/auth.jsx` - Frontend authentication
- `client/src/lib/api.js` - API client
- `client/src/App.jsx` - React app root

### Before Modifying These Files

1. Read the entire file
2. Understand all dependencies
3. Check what other code imports from it
4. Consider impact on authentication/security
5. Test thoroughly
6. Update documentation

## HOW TO AVOID BREAKING EXISTING FUNCTIONALITY

### Before Making Changes

1. **Read existing implementation** - Don't assume how it works
2. **Understand the data flow** - Trace from API to database
3. **Check all usages** - Search for functions you're modifying
4. **Consider edge cases** - What happens with null values, errors, etc.
5. **Test related functionality** - Run relevant tests

### While Making Changes

1. **Make minimal changes** - Only change what's necessary
2. **Follow existing patterns** - Don't introduce new patterns unless necessary
3. **Preserve backward compatibility** - Don't break existing APIs
4. **Add validation** - Validate inputs and outputs
5. **Handle errors gracefully** - Don't let errors propagate

### After Making Changes

1. **Run all tests** - Ensure nothing is broken
2. **Test manually** - Verify the feature works
3. **Check related features** - Ensure they still work
4. **Update documentation** - Document what changed
5. **Commit with clear message** - Explain what and why

## HOW AI ASSISTANTS SHOULD INSPECT THE PROJECT

### Step 1: Read Documentation

1. Read AGENTS.md (this file)
2. Read PROJECT_CONTEXT.md
3. Read CURRENT_PROJECT_STATUS.md
4. Read WORKSPACE_MAP.md
5. Read relevant technical documentation

### Step 2: Understand the Task

1. Clarify requirements with the user
2. Check if the feature is already implemented
3. Check if similar functionality exists
4. Identify all affected components

### Step 3: Inspect Existing Implementation

1. Find relevant files (use WORKSPACE_MAP.md)
2. Read the files completely
3. Understand the data flow
4. Identify dependencies
5. Check for similar patterns

### Step 4: Plan the Changes

1. Design the solution
2. Identify what needs to change
3. Consider impact on other features
4. Plan testing strategy
5. Plan documentation updates

### Step 5: Implement the Changes

1. Make minimal, focused changes
2. Follow existing patterns
3. Add proper error handling
4. Add validation
5. Preserve existing functionality

### Step 6: Test

1. Run automated tests
2. Test manually
3. Test edge cases
4. Test security
5. Test tenant isolation

### Step 7: Document

1. Update relevant documentation
2. Add new environment variables to ENVIRONMENT_VARIABLES.md
3. Update CURRENT_PROJECT_STATUS.md
4. Update CHANGELOG.md if significant
5. Explain changes in commit message

## PLANNED VS. IMPLEMENTED FEATURES

**CRITICAL:** Never assume a planned feature is already implemented.

- Check CURRENT_PROJECT_STATUS.md for implementation status
- Check the actual code for evidence
- Check the database schema for required tables
- Check the API routes for required endpoints
- If it's not in the code, it's not implemented

## ENVIRONMENT VARIABLES

**CRITICAL:** Never expose actual values in documentation.

- Document new variables in ENVIRONMENT_VARIABLES.md
- Include purpose, required/optional, which integration uses it
- Never include actual values
- Never commit actual values to git

## FINAL CHECKLIST BEFORE SUBMITTING CHANGES

- [ ] Read all relevant documentation
- [ ] Understood existing implementation
- [ ] Made minimal, focused changes
- [ ] Followed existing patterns
- [ ] Added proper error handling
- [ ] Added validation
- [ ] Ran all tests
- [ ] Tested manually
- [ ] Tested security
- [ ] Tested tenant isolation
- [ ] Updated documentation
- [ ] Updated ENVIRONMENT_VARIABLES.md
- [ ] Updated CURRENT_PROJECT_STATUS.md
- [ ] Updated CHANGELOG.md if significant
- [ ] Commit message explains what and why

## CONTACT AND SUPPORT

If you encounter issues or need clarification:

1. Check the documentation first
2. Check the existing implementation
3. Check the test files for examples
4. Ask the user for clarification
5. Never assume or guess

---

**Remember:** This is a commercial application with real customers. Breaking changes can cause real harm. Always be careful, always test, and always preserve existing functionality.
