# WORKSPACE_MAP.md - Complete Project Directory Documentation

For the customer chat, see the [Workspace code map](WORKSPACE-CHAT.md#code-map). Start at `client/src/pages/member/WorkspaceChat.jsx` and `server/src/routes/workspace-chat.js`. Database changes live in `server/src/db/chat.sql`.

## ROOT DIRECTORY

```
ghost-offers-partner/
├── server/                 # Backend application (Node.js + Express)
├── client/                # Frontend application (React + Vite)
├── docs/                  # Documentation and AI memory
├── AGENT-STUDIO.md        # Operational documentation
├── IMPLEMENTATION-AUDIT.md # Implementation status audit
├── AGENTS.md              # Permanent instruction manual for AI assistants
├── PROJECT_CONTEXT.md     # Technical and business description
├── README.md              # Project overview
├── render.yaml            # Render deployment configuration
├── dev.js                 # Development script
└── package.json           # Root package.json
```

## SERVER DIRECTORY

```
server/
├── src/
│   ├── db/                # Database schema and migrations
│   ├── routes/            # API route handlers
│   ├── services/          # Business logic
│   ├── middleware/        # Express middleware
│   ├── utils/             # Utility functions
│   ├── app.js             # Express app setup
│   ├── config.js          # Configuration
│   └── index.js           # Server entry point
├── test/                  # Backend tests
├── scripts/               # Utility scripts
├── .env                   # Environment variables (not in git)
├── .env.example           # Environment variable template
├── .gitignore             # Git ignore rules
├── package.json           # Backend dependencies
└── package-lock.json      # Dependency lock file
```

### SERVER/SRC/DB/ - Database

| File | Purpose | Dependencies | Safe to Modify Independently |
|------|---------|--------------|------------------------------|
| `schema.sql` | Core database schema (users, memberships, payments, programs, AI tables) | All backend code | NO - Core schema, affects everything |
| `platform.sql` | Studio platform extension (plans, invoices, passes, ledger, models, plugins) | Studio services, billing | NO - Core platform schema |
| `management.sql` | Admin and plan extensions (main_admins, plan_agents, selections) | Admin routes, permissions | NO - Core admin schema |
| `tokens.sql` | Customer API token system | API token routes | NO - Core token schema |
| `migrate.js` | Database migration runner | index.js | NO - Critical startup code |
| `pool.js` | PostgreSQL connection pool | All database queries | NO - Core database connection |
| `defaults.js` | Default data (plans, permissions, features, notifications) | migrate.js | YES - Only affects initial data |
| `create-admin.js` | Script to create super admin | None | YES - Standalone script |

### SERVER/SRC/ROUTES/ - API Routes

| File | Purpose | Dependencies | Safe to Modify Independently |
|------|---------|--------------|------------------------------|
| `auth.js` | Authentication endpoints (login, register, sessions) | middleware/auth.js | CAUTION - Core auth |
| `public.js` | Public endpoints (landing data, features) | None | YES - Public data only |
| `onboarding.js` | Onboarding flow endpoints | auth.js | YES - Onboarding specific |
| `member.js` | Member dashboard endpoints | auth.js, services | CAUTION - Core member features |
| `payments.js` | Payment processing and webhooks | services/paystack.js | CAUTION - Payment critical |
| `admin.js` | Super Admin endpoints (people, training, content) | middleware/auth.js | CAUTION - Admin critical |
| `admin-announcements.js` | Announcement management | admin.js | YES - Feature specific |
| `admin-campaigns.js` | Email campaign management | services/campaigns.js | YES - Feature specific |
| `admin-cms.js` | Content management system | admin.js | YES - Feature specific |
| `admin-content.js` | Content video management | services/content-videos.js | YES - Feature specific |
| `admin-feature-cards.js` | Feature card management | admin.js | YES - Feature specific |
| `admin-ghost-ai.js` | AI agent marketplace management | services/agent-engine.js | CAUTION - AI critical |
| `admin-live.js` | Live room management | services/live-rooms.js | YES - Feature specific |
| `admin-videos.js` | Training video management | services/content-videos.js | YES - Feature specific |
| `main-admin.js` | Main Admin operations | middleware/auth.js | CAUTION - Admin critical |
| `push.js` | Push notification endpoints | services/push.js | YES - Feature specific |
| `studio.js` | Studio workspace endpoints | services/studio-billing.js | CAUTION - Studio critical |
| `oauth-mcp.js` | MCP OAuth endpoints | services/ai-provider.js | CAUTION - MCP critical |
| `youtube-live.js` | YouTube live scheduling | services/youtube-live.js | YES - Feature specific |
| `brains.js` | Business Brain endpoints | services/business-brain.js | CAUTION - Brain critical |
| `command-centre.js` | AI workspace command center | studio.js | YES - UI specific |
| `api-tokens.js` | Customer API token management | services/api-tokens.js | YES - Feature specific |

### SERVER/SRC/SERVICES/ - Business Logic

| File | Purpose | Dependencies | Safe to Modify Independently |
|------|---------|--------------|------------------------------|
| `ai-provider.js` | AI model gateway, provider integration | config.js, db/pool.js | CAUTION - AI critical |
| `agent-engine.js` | Agent execution engine | ai-provider.js, brain-tools.js | CAUTION - AI critical |
| `agent-billing.js` | Agent subscription billing | services/paystack.js | CAUTION - Billing critical |
| `agent-access.js` | Agent access control logic | db/pool.js | CAUTION - Access critical |
| `agent-files.js` | Agent file management | services/cloudinary.js | YES - Feature specific |
| `business-brain.js` | Business Brain operations | db/pool.js | CAUTION - Brain critical |
| `brain-registry.js` | Brain document registry | db/pool.js | CAUTION - Brain critical |
| `brain-extract.js` | Document text extraction | db/pool.js | CAUTION - Brain critical |
| `brain-runtime.js` | Brain runtime operations | db/pool.js | CAUTION - Brain critical |
| `brain-tools.js` | Brain tool functions | db/pool.js | CAUTION - Brain critical |
| `brain-archive.js` | Brain archival operations | db/pool.js | YES - Feature specific |
| `studio-billing.js` | Studio subscription billing | db/pool.js | CAUTION - Billing critical |
| `studio-plugins.js` | Plugin OAuth management | db/pool.js | CAUTION - Plugin critical |
| `studio-advisor.js` | Studio AI advisor | ai-provider.js | YES - Feature specific |
| `paystack.js` | Paystack integration | config.js | CAUTION - Payment critical |
| `email.js` | Email sending (Resend) | config.js | CAUTION - Email critical |
| `campaigns.js` | Email campaign management | email.js | YES - Feature specific |
| `push.js` | Push notifications (OneSignal) | config.js | YES - Feature specific |
| `cloudinary.js` | Cloudinary file storage | config.js | CAUTION - Storage critical |
| `notifications.js` | Notification management | db/pool.js | YES - Feature specific |
| `announcements.js` | Announcement management | db/pool.js | YES - Feature specific |
| `feature-cards.js` | Feature card management | db/pool.js | YES - Feature specific |
| `settings.js` | Website settings | db/pool.js | YES - Feature specific |
| `cms.js` | Content management | db/pool.js | YES - Feature specific |
| `content-videos.js` | Content video management | db/pool.js | YES - Feature specific |
| `content.js` | Content operations | db/pool.js | YES - Feature specific |
| `live-rooms.js` | Live room management | db/pool.js | YES - Feature specific |
| `youtube-live.js` | YouTube live scheduling | db/pool.js | YES - Feature specific |
| `receipts.js` | Receipt generation | db/pool.js | YES - Feature specific |
| `main-admin.js` | Main Admin operations | db/pool.js | CAUTION - Admin critical |
| `scheduler.js` | Cron job scheduler | db/pool.js | CAUTION - Background jobs |
| `audit.js` | Audit logging | db/pool.js | YES - Feature specific |
| `access.js` | Access control utilities | None | YES - Utility |
| `api-tokens.js` | API token operations | db/pool.js | YES - Feature specific |

### SERVER/SRC/MIDDLEWARE/ - Middleware

| File | Purpose | Dependencies | Safe to Modify Independently |
|------|---------|--------------|------------------------------|
| `auth.js` | Authentication middleware (JWT, sessions) | config.js, db/pool.js | NO - Core auth |

### SERVER/SRC/UTILS/ - Utilities

| File | Purpose | Dependencies | Safe to Modify Independently |
|------|---------|--------------|------------------------------|
| `http.js` | HTTP utilities (error helpers, validation) | None | YES - Utility |

### SERVER/SRC/ - Core Files

| File | Purpose | Dependencies | Safe to Modify Independently |
|------|---------|--------------|------------------------------|
| `app.js` | Express app setup, middleware, routes | All routes, middleware | NO - Core app |
| `config.js` | Configuration from environment variables | None | NO - Core config |
| `index.js` | Server entry point, startup, shutdown | app.js, services | NO - Core entry |

### SERVER/TEST/ - Tests

| Directory | Purpose |
|-----------|---------|
| `test/` | Backend test files |

### SERVER/SCRIPTS/ - Scripts

| Directory | Purpose |
|-----------|---------|
| `scripts/` | Utility scripts |

## CLIENT DIRECTORY

```
client/
├── src/
│   ├── pages/             # React page components
│   ├── components/        # Reusable UI components
│   ├── lib/               # Frontend utilities
│   ├── App.jsx            # React app root
│   ├── main.jsx           # React entry point
│   └── index.css          # Global styles
├── public/                # Static assets (PWA, service worker)
├── dist/                  # Production build output
├── .env                   # Environment variables (not in git)
├── .env.example           # Environment variable template
├── .gitignore             # Git ignore rules
├── index.html             # HTML entry point
├── package.json           # Frontend dependencies
├── package-lock.json      # Dependency lock file
├── vite.config.js         # Vite configuration
└── vercel.json            # Vercel deployment configuration
```

### CLIENT/SRC/PAGES/ - Page Components

| File | Purpose | Dependencies | Safe to Modify Independently |
|------|---------|--------------|------------------------------|
| `Landing.jsx` | Landing page | components/PublicLayout | YES - Landing page |
| `Auth.jsx` | Login and registration pages | lib/auth.jsx | CAUTION - Auth critical |
| `Onboarding.jsx` | Onboarding flow pages | lib/auth.jsx | YES - Onboarding specific |
| `OAuthAuthorize.jsx` | MCP OAuth authorization page | lib/api.js | CAUTION - OAuth critical |
| `Unsubscribe.jsx` | Email unsubscribe page | lib/api.js | YES - Feature specific |

### CLIENT/SRC/PAGES/ADMIN/ - Admin Pages

| File | Purpose | Dependencies | Safe to Modify Independently |
|------|---------|--------------|------------------------------|
| `AdminLayout.jsx` | Admin dashboard layout | lib/auth.jsx | CAUTION - Layout critical |
| `AdminPeople.jsx` | People management (members, payments, memberships) | adminKit.js | YES - Feature specific |
| `AdminTraining.jsx` | Training management (programs, videos, resources) | adminKit.js | YES - Feature specific |
| `AdminWebsite.jsx` | Website content management | adminKit.js | YES - Feature specific |
| `AdminSystem.jsx` | System settings (notifications, features, integrations, audit) | adminKit.js | YES - Feature specific |
| `AdminCampaigns.jsx` | Email campaign management | emailTools.js | YES - Feature specific |
| `AdminAnnouncements.jsx` | Announcement management | adminKit.js | YES - Feature specific |
| `AdminLive.jsx` | Live room management | adminKit.js | YES - Feature specific |
| `AdminMessages.jsx` | Admin messages | adminKit.js | YES - Feature specific |
| `AdminFeatureCards.jsx` | Feature card management | adminKit.js | YES - Feature specific |
| `AdminGhostAi.jsx` | AI agent marketplace management | adminKit.js | CAUTION - AI critical |
| `AdminStudio.jsx` | Studio workspace management | adminKit.js | CAUTION - Studio critical |
| `AdminVideos.jsx` | Content video management | adminKit.js | YES - Feature specific |
| `Team.jsx` | Main Admin team management | adminKit.js | CAUTION - Admin critical |
| `YoutubeScheduler.jsx` | YouTube live scheduling | adminKit.js | YES - Feature specific |
| `BrainAdmin.jsx` | Business Brain admin | adminKit.js | CAUTION - Brain critical |
| `AgentQuestionnaireBuilder.jsx` | Agent questionnaire builder | adminKit.js | YES - Feature specific |
| `adminKit.js` | Shared admin utilities and components | components/ui.jsx | YES - Utility |
| `emailTools.jsx` | Email campaign utilities | components/ui.jsx | YES - Utility |

### CLIENT/SRC/PAGES/MEMBER/ - Member Pages

| File | Purpose | Dependencies | Safe to Modify Independently |
|------|---------|--------------|------------------------------|
| `MemberLayout.jsx` | Member dashboard layout | lib/auth.jsx | CAUTION - Layout critical |
| `MemberPages.jsx` | Member page exports | lib/auth.jsx | YES - Export file |
| `Dashboard.jsx` | Member dashboard overview | lib/api.js | YES - Feature specific |
| `CommandCentre.jsx` | AI workspace command center | lib/api.js | YES - Feature specific |
| `Studio.jsx` | Studio workspace page | lib/api.js | CAUTION - Studio critical |
| `BusinessBrain.jsx` | Business Brain management | lib/api.js | CAUTION - Brain critical |
| `AgentMarketplace.jsx` | AI agent marketplace | lib/api.js | CAUTION - AI critical |
| `ApiTokens.jsx` | API token management | lib/api.js | YES - Feature specific |
| `VideoLessons.jsx` | Video lessons page | lib/api.js | YES - Feature specific |
| `LiveRooms.jsx` | Live rooms page | lib/api.js | YES - Feature specific |
| `YoutubeLive.jsx` | YouTube live page | lib/api.js | YES - Feature specific |
| `Announcements.jsx` | Announcements page | lib/api.js | YES - Feature specific |
| `AssignmentsPage.jsx` | Assignments page (exported from MemberPages) | lib/api.js | YES - Feature specific |
| `LibraryPage.jsx` | Video library page (exported from MemberPages) | lib/api.js | YES - Feature specific |
| `NotificationsPage.jsx` | Notifications page (exported from MemberPages) | lib/api.js | YES - Feature specific |
| `ProfilePage.jsx` | Profile settings page (exported from MemberPages) | lib/api.js | YES - Feature specific |
| `ProgramPage.jsx` | Program page (exported from MemberPages) | lib/api.js | YES - Feature specific |
| `QuestionsPage.jsx` | Questions page (exported from MemberPages) | lib/api.js | YES - Feature specific |
| `ResourcesPage.jsx` | Resources page (exported from MemberPages) | lib/api.js | YES - Feature specific |
| `UpgradePage.jsx` | Membership upgrade page (exported from MemberPages) | lib/api.js | YES - Feature specific |

### CLIENT/SRC/COMPONENTS/ - Reusable Components

| File | Purpose | Dependencies | Safe to Modify Independently |
|------|---------|--------------|------------------------------|
| `ui.jsx` | Shared UI components (buttons, forms, modals, etc.) | None | CAUTION - Core UI |
| `PublicLayout.jsx` | Public page layout | ui.jsx | YES - Layout specific |
| `FeatureCatalogue.jsx` | Feature catalogue display | ui.jsx | YES - Feature specific |
| `VideoPlayer.jsx` | Video player component | ui.jsx | YES - Feature specific |
| `Countdown.jsx` | Countdown timer | ui.jsx | YES - Feature specific |
| `InstallApp.jsx` | PWA install prompt | lib/push.js | YES - Feature specific |
| `PushPrompt.jsx` | Push notification prompt | lib/push.js | YES - Feature specific |
| `PushSettings.jsx` | Push notification settings | lib/push.js | YES - Feature specific |
| `Reveal.jsx` | Reveal/hide content component | ui.jsx | YES - Utility |

### CLIENT/SRC/LIB/ - Frontend Utilities

| File | Purpose | Dependencies | Safe to Modify Independently |
|------|---------|--------------|------------------------------|
| `auth.jsx` | Authentication context and utilities | api.js | NO - Core auth |
| `api.js` | API client helper | None | NO - Core API |
| `push.js` | Push notification utilities | api.js | YES - Feature specific |
| `splash.js` | Splash screen logic | None | YES - Feature specific |

### CLIENT/SRC/ - Core Files

| File | Purpose | Dependencies | Safe to Modify Independently |
|------|---------|--------------|------------------------------|
| `App.jsx` | React app root, routing | All pages | CAUTION - Core routing |
| `main.jsx` | React entry point | App.jsx | NO - Core entry |
| `index.css` | Global styles | None | YES - Styles only |

### CLIENT/PUBLIC/ - Static Assets

| File | Purpose |
|------|---------|
| `manifest.json` | PWA manifest |
| `service-worker.js` | PWA service worker |
| Other assets | Images, icons, etc. |

## DOCS/ DIRECTORY

```
docs/
└── ai-memory/            # AI memory system
```

## IMPORTANT NOTES

### Critical Files (Do Not Modify Without Understanding Dependencies)

**Backend:**
- `server/src/db/schema.sql` - Core database schema
- `server/src/db/platform.sql` - Studio platform extension
- `server/src/db/management.sql` - Admin extensions
- `server/src/middleware/auth.js` - Authentication
- `server/src/config.js` - Configuration
- `server/src/app.js` - Express app
- `server/src/index.js` - Server entry

**Frontend:**
- `client/src/lib/auth.jsx` - Authentication
- `client/src/lib/api.js` - API client
- `client/src/App.jsx` - React app root
- `client/src/main.jsx` - React entry

### Feature-Specific Files (Safe to Modify Independently)

Most route files, service files, and page components are feature-specific and can be modified independently. However, always check:
1. What imports from the file
2. What the file exports
3. Database schema dependencies
4. API contract dependencies

### Database Schema Dependencies

Before modifying database-related code:
1. Check the schema files for table definitions
2. Check for foreign key relationships
3. Check for RLS policies
4. Check for triggers
5. Check for functions

### API Contract Dependencies

Before modifying API routes:
1. Check what frontend components call the endpoint
2. Check the request/response format
3. Check authentication requirements
4. Check permission requirements
