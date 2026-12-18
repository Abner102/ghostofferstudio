# Project Overview - Ghost Offers Studio

## What is Ghost Offers Studio?

Ghost Offers Studio is a comprehensive AI-powered SaaS platform that provides:

- **AI Agent Marketplace** - Customers discover, subscribe to, and use specialized AI agents
- **Business Brain** - Each customer gets an isolated knowledge base for their business data
- **MCP Integration** - OAuth-based connections to ChatGPT, Claude, and other AI platforms
- **Plugin Ecosystem** - Multi-account connections to Gmail, Drive, Sheets, GitHub, Slack, Notion
- **Subscription Management** - Multi-tier subscription system with AI credits
- **Training Platform** - Educational content, videos, resources, and assignments
- **Payment Processing** - Paystack integration for Nigerian and international payments
- **Notification System** - Email (Resend) and push notifications (OneSignal)

## Technology Stack

**Backend:**
- Node.js 22.13+
- Express.js
- PostgreSQL (Supabase)
- JWT authentication
- bcrypt for password hashing

**Frontend:**
- React 18+
- Vite
- Tailwind CSS
- React Router
- Lucide React icons

**Deployment:**
- Backend: Render
- Frontend: Vercel
- Database: Supabase PostgreSQL

## Key Business Concepts

### Customer Journey
1. User registers → Automatic Business Brain creation
2. Onboarding → Select membership tier (Free, VIP, VVIP)
3. Browse Agent Marketplace → Purchase agents
4. Configure agents → Connect integrations
5. Use agents → Execute tasks via AI Workspace or MCP

### Subscription Tiers
- **Free** - Basic access, free agents, limited content
- **VIP** - Enhanced access, VIP agents, priority support
- **VVIP** - Premium access, VVIP-specific content, premium support

### AI Workspace Plans
- **Basic** ($1,900) - 2 agents, 500K tokens, 2 plugins
- **Pro** ($4,900) - 5 agents, 2M tokens, 10 plugins
- **Premium** ($9,900) - 10 agents, 5M tokens, 25 plugins

## Critical Rules for AI Assistants

1. **Always read AGENTS.md** before making changes
2. **Never expose secrets** - Use environment variables only
3. **Use parameterized queries** - Never string concatenation for SQL
4. **Enforce tenant isolation** - All data scoped to user_id
5. **Preserve working functionality** - Don't break existing features
6. **Follow existing patterns** - Use established code conventions
7. **Test before deploying** - Verify changes don't break tests

## Project Structure

```
ghost-offers-partner/
├── server/                 # Backend (Node.js + Express)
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
│   └── package.json
├── client/                # Frontend (React + Vite)
│   ├── src/
│   │   ├── pages/         # React page components
│   │   ├── components/    # Reusable UI components
│   │   ├── lib/           # Frontend utilities
│   │   ├── App.jsx        # React app root
│   │   └── main.jsx       # React entry point
│   ├── public/            # Static assets (PWA)
│   └── package.json
└── docs/                  # Documentation
```

## Database Schema Highlights

**Core Tables:**
- `users` - User accounts with role (member, main_admin, super_admin)
- `memberships` - Customer membership tiers (free, vip, vvip)
- `payments` - Payment records via Paystack

**AI Tables:**
- `ai_brains` - Each customer's isolated Business Brain
- `ai_agents` - AI agent listings in the marketplace
- `ai_agent_subscriptions` - Customer subscriptions to agents
- `ai_agent_executions` - Agent execution logs
- `ai_documents` - Customer documents in Business Brain
- `ai_chunks` - Document chunks for search
- `ai_memories` - Agent-specific memory
- `ai_conversations` - Conversation history

**MCP Tables:**
- `mcp_connections` - MCP OAuth connections
- `oauth_clients` - OAuth client registrations
- `oauth_authorization_codes` - OAuth authorization codes
- `oauth_refresh_tokens` - OAuth refresh tokens

**Studio Tables:**
- `studio_plans` - Subscription plans for AI workspace
- `studio_passes` - Active subscription passes
- `studio_ledger` - Token/credit accounting
- `studio_models` - AI model configurations
- `studio_connections` - Plugin OAuth connections
- `studio_grants` - Agent tool permissions

## Authentication

- JWT tokens signed with JWT_SECRET
- Token version allows revocation of all tokens
- Session tracking in `web_sessions` table
- Main Admin sessions expire after 8 hours
- Regular sessions expire after 7 days

## Roles

- **member** - Regular customer
- **main_admin** - Administrative staff with granular permissions
- **super_admin** - Full system access

## Security

- Row Level Security (RLS) on all private tables
- Tenant isolation enforced by RLS and backend checks
- BYOK credentials encrypted with AES-256-GCM
- Webhook signature verification (Paystack, Resend)
- Rate limiting on API endpoints

## Data Retention

- Agent execution results: 30 days
- Audit logs: No automatic deletion
- Email logs: No automatic deletion

## Important Files to Reference

- `AGENTS.md` - Complete instruction manual for AI assistants
- `PROJECT_CONTEXT.md` - Detailed technical and business description
- `DATABASE_ARCHITECTURE.md` - Complete database documentation
- `API_AND_MCP_DOCUMENTATION.md` - API routes and MCP documentation
- `ENVIRONMENT_VARIABLES.md` - All environment variables
