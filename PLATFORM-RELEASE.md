# Ghost Offers Studio dashboard release audit

## What the source audit found

| Before this release | Evidence and changes |
| --- | --- |
| Implemented | React Router, the shared JWT login, member onboarding, Super Admin authorization, Main Admin delegation, memberships and VIP, questions, payments, receipts, campaigns, push, announcements, CMS and training. Existing admin and customer layouts remain in place. |
| Backend available with limited visibility | The agent folder and version store, per-user Business Brain, subscription ledger, Studio plans, AI usage, OAuth grants, plugin connections and improvement proposals already had database records or API handlers. Some controls were scattered among training, agent and subscription subviews. The sidebar now links these directly. |
| Partial or broken | Six draft pages called methods missing from the API helper. The model route used missing middleware, announced assignments without persisting them and treated a timestamp update as a successful test. The model migration conflicted with a boolean column. The token page failed compilation. Renewal imports prevented startup. Draft database policies depended on missing functions, and triggers failed on replay. |
| Missing | Functional scheduled customer agent tasks, integrated affiliate registration to payout review, cross-product finance reporting, explicit plan model assignments and a deployed revision check. |

## Connected functionality

The six completed pages for AI models, Business Brains, MCP, plugins, finance and credits use authenticated APIs. Automation, affiliate and infrastructure views were added. Corresponding customer routes share the existing account and layout. Communication, support, website, settings, security, agent and subscription entries use the existing working tools. All owner endpoints require Super Admin. Main Admins remain on the separate permissions-limited operations screen.

- `/api/admin/platform` provides database counters, indexing status, retry of failed documents, permission revocation, integration readiness, credit grants, task monitoring and payment totals separated by currency. Brain management shows metadata only. Database triggers and backfill create one brain per customer.
- `/api/admin/models` reads real usage and persists model selection. Studio settings edit model IDs, cost rates and provider limits. The explicit provider test sends a short billable request. Setup checks indicate configuration presence. Costs are estimates, subject to rate changes. Confirm them with provider statements.
- Basic, Pro and Premium refer to paid Workspace plan codes. VIP membership alone cannot select a paid model. Basic uses [Qwen on OpenRouter](https://openrouter.ai/qwen/qwen3-235b-a22b-2507), Pro uses [DeepSeek on OpenRouter](https://openrouter.ai/deepseek/deepseek-v3.2) and Premium uses [Claude Sonnet on Anthropic](https://platform.claude.com/docs/en/about-claude/models/overview). The example IDs and rates are initial defaults. A paid term requires published plans, agents and configured provider access. Custom plans keep their existing model routing.
- MCP authorization still uses OAuth, PKCE, scopes, revocable connections and the separate MCP entitlement. External assistants use their own models with allowed context and tools. The server runs declarative workflows. A remote task requiring native generation fails closed. Discovery strips a mistakenly configured endpoint path from the issuer.
- `/api/member/platform/automation` schedules an activated agent once or every 24 hours. Customers can pause and resume. Super Admin can pause. A scheduler tick locks due records and enqueues each run in the same transaction. Missed daily slots collapse into one catch-up run. Results appear in Agent activity. Regular terms are prepaid and require manual renewal. The reminder worker uses actual Studio end times and existing email logs.
- `/api/admin/affiliates` and `/api/member/affiliates` handle versioned affiliate terms, email verification, approvals, suspension, plan commission rules, withdrawal reservations and recording completed transfers. Use a zero rate to disable a plan. New terms require renewed acceptance. Eligible registration links retain attribution for 30 days. Verified Workspace invoices create unique commissions. Reversed invoices invalidate outstanding commissions. Reconcile paid reversals manually. Payout approval and recording are separate actions. The operator must verify recipient and transfer outside Studio.
- Deployment loads the additive SQL through the existing transaction and advisory lock. Private extension tables use row-level security with API-only access. No production data was copied into the test fixtures.

## Sidebar inventory

Each link below is a route on the intended domain. Authenticated page tests were run against the isolated production build. These links require an account with the corresponding role.

### Super Admin

| Page | Route |
| --- | --- |
| Command Centre | [/admin](https://ghostofferstudio.com/admin) |
| Customers | [/admin/members](https://ghostofferstudio.com/admin/members) |
| AI Agent Repository | [/admin/ghost-ai?view=brain](https://ghostofferstudio.com/admin/ghost-ai?view=brain) |
| Agent Marketplace | [/admin/ghost-ai](https://ghostofferstudio.com/admin/ghost-ai) |
| AI Model Management | [/admin/models](https://ghostofferstudio.com/admin/models) |
| Business Brain Management | [/admin/brains](https://ghostofferstudio.com/admin/brains) |
| MCP Management | [/admin/mcp](https://ghostofferstudio.com/admin/mcp) |
| Plugin Marketplace | [/admin/plugins](https://ghostofferstudio.com/admin/plugins) |
| Subscription Management | [/admin/studio](https://ghostofferstudio.com/admin/studio) |
| Finance and Revenue | [/admin/finance](https://ghostofferstudio.com/admin/finance) |
| AI Credit Management | [/admin/credits](https://ghostofferstudio.com/admin/credits) |
| Automation Management | [/admin/automation](https://ghostofferstudio.com/admin/automation) |
| AI Intelligence Assistant | [/admin/studio?view=ideas](https://ghostofferstudio.com/admin/studio?view=ideas) |
| Communication Centre | [/admin/campaigns](https://ghostofferstudio.com/admin/campaigns) |
| Customer Support | [/admin/questions](https://ghostofferstudio.com/admin/questions) |
| Affiliate Management | [/admin/affiliates](https://ghostofferstudio.com/admin/affiliates) |
| Infrastructure Monitoring | [/admin/infrastructure](https://ghostofferstudio.com/admin/infrastructure) |
| Security and Permissions | [/admin/audit](https://ghostofferstudio.com/admin/audit) |
| Website Content Management | [/admin/content](https://ghostofferstudio.com/admin/content) |
| System Settings | [/admin/features](https://ghostofferstudio.com/admin/features) |
| Payments | [/admin/payments](https://ghostofferstudio.com/admin/payments) |
| Memberships & VIP | [/admin/memberships](https://ghostofferstudio.com/admin/memberships) |
| Feature catalogue | [/admin/feature-cards](https://ghostofferstudio.com/admin/feature-cards) |
| Agent folders | [/admin/ghost-ai/folders](https://ghostofferstudio.com/admin/ghost-ai/folders) |
| Send a message | [/admin/messages](https://ghostofferstudio.com/admin/messages) |
| Announcements | [/admin/announcements](https://ghostofferstudio.com/admin/announcements) |
| Push notifications | [/admin/notifications](https://ghostofferstudio.com/admin/notifications) |
| Sent emails | [/admin/campaigns/history](https://ghostofferstudio.com/admin/campaigns/history) |
| Email logs | [/admin/email-logs](https://ghostofferstudio.com/admin/email-logs) |
| Main Admin Management | [/admin/team](https://ghostofferstudio.com/admin/team) |
| Create Main Admin | [/admin/team?view=create](https://ghostofferstudio.com/admin/team?view=create) |
| Admin Permissions | [/admin/team?view=permissions](https://ghostofferstudio.com/admin/team?view=permissions) |
| Admin Activity Logs | [/admin/team?view=logs](https://ghostofferstudio.com/admin/team?view=logs) |
| YouTube Live Scheduler | [/admin/youtube-live](https://ghostofferstudio.com/admin/youtube-live) |
| Live rooms | [/admin/live](https://ghostofferstudio.com/admin/live) |
| Programs & schedule | [/admin/programs](https://ghostofferstudio.com/admin/programs) |
| Video centre | [/admin/videos](https://ghostofferstudio.com/admin/videos) |
| Recordings | [/admin/recordings](https://ghostofferstudio.com/admin/recordings) |
| Resources | [/admin/resources](https://ghostofferstudio.com/admin/resources) |
| Assignments | [/admin/assignments](https://ghostofferstudio.com/admin/assignments) |
| Media library | [/admin/media](https://ghostofferstudio.com/admin/media) |
| WhatsApp communities | [/admin/community](https://ghostofferstudio.com/admin/community) |
| Scheduled videos | [/admin/content-videos](https://ghostofferstudio.com/admin/content-videos) |
| Add video | [/admin/content-videos/new](https://ghostofferstudio.com/admin/content-videos/new) |
| Video series | [/admin/content-videos/series](https://ghostofferstudio.com/admin/content-videos/series) |
| Video analytics | [/admin/content-videos/analytics](https://ghostofferstudio.com/admin/content-videos/analytics) |
| Write an email | [/admin/campaigns/new](https://ghostofferstudio.com/admin/campaigns/new) |
| Unsubscribes & blocks | [/admin/campaigns/audience](https://ghostofferstudio.com/admin/campaigns/audience) |
| Delivery reports | [/admin/campaigns/reports](https://ghostofferstudio.com/admin/campaigns/reports) |
| Paystack & integrations | [/admin/integrations](https://ghostofferstudio.com/admin/integrations) |

### Customer

| Page | Route |
| --- | --- |
| Overview | [/dashboard](https://ghostofferstudio.com/dashboard) |
| AI Workspace | [/dashboard/ai/workspace](https://ghostofferstudio.com/dashboard/ai/workspace) |
| Integrations | [/dashboard/ai/plugins](https://ghostofferstudio.com/dashboard/ai/plugins) |
| Subscription Management | [/dashboard/ai/plans](https://ghostofferstudio.com/dashboard/ai/plans) |
| My AI Workforce | [/dashboard/ai/agents](https://ghostofferstudio.com/dashboard/ai/agents) |
| My Business Brain | [/dashboard/ai/brain](https://ghostofferstudio.com/dashboard/ai/brain) |
| Automation | [/dashboard/ai/automation](https://ghostofferstudio.com/dashboard/ai/automation) |
| Affiliate Centre | [/dashboard/ai/affiliates](https://ghostofferstudio.com/dashboard/ai/affiliates) |
| Conversations | [/dashboard/ai/conversations](https://ghostofferstudio.com/dashboard/ai/conversations) |
| Agent activity | [/dashboard/ai/activity](https://ghostofferstudio.com/dashboard/ai/activity) |
| MCP Access | [/dashboard/ai/connections](https://ghostofferstudio.com/dashboard/ai/connections) |
| AI Usage and Credits | [/dashboard/ai/usage](https://ghostofferstudio.com/dashboard/ai/usage) |
| Profile & security | [/dashboard/ai/security](https://ghostofferstudio.com/dashboard/ai/security) |
| API Tokens | [/dashboard/api-tokens](https://ghostofferstudio.com/dashboard/api-tokens) |
| Live | [/dashboard/live](https://ghostofferstudio.com/dashboard/live) |
| All features | [/dashboard/features](https://ghostofferstudio.com/dashboard/features) |
| AI Agent Marketplace | [/dashboard/agents](https://ghostofferstudio.com/dashboard/agents) |
| Program schedule | [/dashboard/program](https://ghostofferstudio.com/dashboard/program) |
| Video lessons | [/dashboard/lessons](https://ghostofferstudio.com/dashboard/lessons) |
| Videos & recordings | [/dashboard/library](https://ghostofferstudio.com/dashboard/library) |
| Resources | [/dashboard/resources](https://ghostofferstudio.com/dashboard/resources) |
| Assignments | [/dashboard/assignments](https://ghostofferstudio.com/dashboard/assignments) |
| Customer Support | [/dashboard/questions](https://ghostofferstudio.com/dashboard/questions) |
| Announcements | [/dashboard/announcements](https://ghostofferstudio.com/dashboard/announcements) |
| Notifications | [/dashboard/notifications](https://ghostofferstudio.com/dashboard/notifications) |
| Membership | [/dashboard/upgrade](https://ghostofferstudio.com/dashboard/upgrade) |
| Account Settings | [/dashboard/profile](https://ghostofferstudio.com/dashboard/profile) |

## Verification and rollout

The integration suite checks the existing membership, training, communication, payments, email, push and OAuth functions. The Studio suite checks migration replay, isolation, document processing, provider routing, duplicate payment and credit protection, task scheduling, referral commissions and refunds. The browser sweep opens each sidebar entry and checks API responses, page errors and overflow at 1380, 820 and 390 pixels. It does not exercise every destructive action or every editor parameter.

Run `npm.cmd --prefix client run build` and `npm.cmd --prefix server test` from the repository root with development dependencies installed. For the browser checks set `NAV_TEST=1` and `BRAIN_BROWSER=1` before running `node server/test/brain.js` with Edge installed. Tests mock external services and use isolated local databases. The public check `node server/scripts/verify-release.js` compares Git HEAD with the frontend revision marker and API health revision, checks deep links, bundle references, CORS, database health, OAuth discovery and unauthenticated access denial.

Set the secret variables in Render and the public build variables in Vercel as described in [the environment guide](ENVIRONMENT_VARIABLES.md). Back up the database before release. Check auto-migration and scheduler settings. The deployed site can be tested with the public check even without deployment console access. Do not store credentials in the examples.

## Limits

No external account login, live payment, real model request, external OAuth consent, live email delivery, push, bank transfer or production restore is certified by local results. The affiliate programme covers Workspace plan purchases. Separate add-on commissions, marketing asset distribution, general legal-policy management, automatic bank payouts and delegated affiliate finance roles are outside this release. Support uses the existing question and answer flow. Automation supports single-agent schedules. Advanced workflow orchestration, arbitrary provider writes and external API token integrations require additional work. Main Admin removal disables the account and retains history. The [earlier test report](STUDIO-TEST-REPORT.md) describes the state before this release.
