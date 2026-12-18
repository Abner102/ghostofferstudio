# Ghost Intelligence and Workforce release

## Existing implementation reviewed

The repository already had authenticated customer and owner routes, a Super Admin role guard, an OAuth MCP service, verified agent and Workspace purchases, plan snapshots, a token ledger, bundle selection, paid add-ons, agent execution queues and a shared Business Brain. It also had folder and ZIP imports, version history, private blueprint storage, customer questionnaires, document indexing and scoped integration reads.

Basic, Pro and Premium were already seeded with 2, 5 and 10 agent slots. Operators can change future terms under Subscription Management. An administrator must explicitly enable sales. A customer’s purchased term keeps its snapshot. Existing custom plans retain their previous limits.

## What changed

- The server accepts three native routes. Basic uses Qwen through OpenRouter, Pro uses DeepSeek through OpenRouter and Premium uses Claude Sonnet through Anthropic. Each is locked to its provider and family. A custom Workspace plan can select a level. Earlier snapshots use their premium entitlement, Professional maps to Pro and other standard plans map to Basic. Legacy API settings and saved customer keys cannot supply inference.
- Customer APIs return branded levels. Provider configuration, pricing and billable test actions require Super Admin. MCP conversations continue to use the client’s model. External reasoning cannot call the native gateway or consume native tokens.
- Each paid agent turn reserves credits before sending data, checks plan access, records usage and releases unused credits. A read-only knowledge search can be followed by one answer turn. Tools receive their tenant from the authenticated job. Failed second turns retain charges for completed first turns. Per-call usage includes customer, execution, latency, estimated micro-USD cost and response success. Costs use returned OpenRouter cost where available and configured estimates otherwise. Provider invoices remain authoritative.
- Workspace terms enforce activation and queue limits, allowed categories, integration limits, automation access, collaboration and team size. Paid add-ons carry one dedicated extra slot each. Standard purchases still require a base slot. If a plan shrinks, earlier eligible active subscriptions get priority. Pause one to switch employees. The system retains purchases, historical records and Brain documents.
- Customers start a team project from AI Workspace. Matching uses published expertise and request terms, or an explicit specialist selection. Each team member must have active access and Brain sharing enabled. A database-backed worker dispatches one step at a time, checks permissions again and sends the coordinator earlier findings as untrusted context. Reviewers and coordinators are instructed to cross-check important evidence, flag conflicting claims and disclose uncertainties. The server matches named quotes against the first 100 indexed chunks of each retrieved document and flags differing values for matching numeric labels. These checks do not establish factual accuracy. The customer must approve the report to save it in the shared Brain. Email to the account requires a separate action.
- Folder ingestion supports common manifest and prompt filenames. Supported binary references are extracted in an isolated worker. Super Admin can test a revision with sample data. Already versioned instances stay pinned until the owner migrates compatible, idle employees. Scripts are never run. Existing integrations retain their original account and grant checks.
- Scheduled tasks support one-time, daily and weekly intervals. Email is opt-in per schedule. The delivery state reflects the mail service response. Provider acceptance does not guarantee inbox delivery.

## Checks and deployment gate

The local navigation sweep visited 50 administrator and 27 member destinations with authenticated test sessions, then checked widths of 1380, 820 and 390 pixels. No route or overflow issue was recorded. The final client build compiled successfully. These checks use a local API and isolated data.

Local results include 164 passing integration tests, a successful production client build, and a passing isolated Brain suite covering subscription changes, team allocation, approval, monthly credits, scheduled email and simulated tool calls. The native transport tests exercise denied tools, HTTP failures, citation matches and conflicting metrics. Local live tests were blocked by missing provider keys. Real delivery and billing are unverified.

Use `node server/test/run-integration.js` for regression tests and `node server/test/brain.js` for isolated PostgreSQL, MCP, billing and workforce exercises. Set `NAV_TEST=1` and `BRAIN_BROWSER=1` for the local Edge suites after building the client. Fixtures simulate providers and payment services.

Run `node server/scripts/test-native-models.js` to exercise the environment credentials. A successful test requires a real model to call a verification tool and return the fresh private code from its result. The synthetic tests exclude customer data. On production startup each newly configured route is claimed once in the database for this tool check. If a key was absent, restart after configuring it. Use Super Admin → AI Model Management to retry failed tests. These checks may incur provider charges. Public health requests only read status.

Use `node server/scripts/verify-release.js` after pushing. The release remains unverified until the frontend and API serve the intended revision, OAuth and authorization checks pass, and all three tool checks pass. Keep credentials in the private server environment.

## Remaining limits

The knowledge tool and existing integrations are read-only. Outreach can draft messages. Automated prospect discovery, inbox reply monitoring, unrestricted external actions and automatic third-party outreach are outside the implemented tools. Project matching uses text relevance. The system does not independently establish the truth of arbitrary external research. Some blueprint formats still require a structured manifest and an instruction file. The interface does not implement every requested workspace customization, multimodal streaming, calendar source or conversational onboarding behavior. A complete live end-to-end acceptance test requires configured provider accounts and authenticated production sessions.
