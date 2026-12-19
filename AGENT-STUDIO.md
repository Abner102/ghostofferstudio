# Ghost Offers Studio agent operations

## Current Super Admin AI experience

The Super Admin opens `/admin/ghost-ai` for a direct chatbot. Agent folder, edit, and publish controls are no longer shown in that page or its navigation. Existing agent, subscription, payment, Brain, and MCP records remain intact; this change does not migrate or delete customer data. The separate customer billing and entitlement system remains available for current customers.

## Launch checklist

Use Node 22.13 or newer, install the locked client and server dependencies, and build the client as before. Set VITE_API_URL to the public API origin when hosting the frontend separately. Do not deploy a build pointing at localhost. The current Render start command runs the existing migrations and job worker. Use an always-on API instance for continuous processing.

Back up the database before upgrading. Use a private PostgreSQL connection with the schema owner for migrations. The private tables have row level security enabled without browser policies. The server role needs authorized access to these tables. Verify that Supabase public browser roles cannot access them. Test migrations in staging on a snapshot, including existing agents and billing. Do not copy production customer data to development.

Check /api/health and verify an authenticated MCP initialize, a test document and a queued workflow after deployment. Monitor worker errors, queue age, storage and model billing. The admin operations panel shows recent events and configured model availability. It does not probe or bill remote APIs. Model costs are estimates using the existing input and output cost settings.

Keep JWT_SECRET, MCP_TOKEN_SECRET and AI_CREDENTIAL_ENCRYPTION_KEY distinct and stable in the hosting secret store. Preserve any existing billing encryption keys. Back up encryption keys separately from database backups. Losing the credential key makes saved keys unreadable.

## Plans, billing and operations

Run `npm --prefix server run migrate` once per release using the existing server configuration. The migration loads schema.sql, platform.sql and management.sql in order. It keeps the existing users and purchases. Check the role migration on staging first. A Main Admin uses the same users table and login form as a customer.

### Super Admin setup

1. Configure Resend and a verified sender, a public HTTPS frontend and the API origin. Test transactional delivery to a controlled mailbox. In Main Admin Management choose Create Main Admin or promote a customer by email. Promotion disables customer sign-in until invitation acceptance. Give only the required permissions. Departments are descriptive and grant no access.
2. The single-use email link expires in one hour. The recipient sets a password of at least 12 characters and signs in with a five-minute email code. The code allows five attempts. The server also rate-limits authentication and expires Main Admin sessions after eight hours. Protect the mailbox with MFA. Both recovery and sign-in depend on that mailbox.
3. Use Admin Permissions to change assignments. Changes invalidate the existing sessions. Suspend permits reactivation. Revoke requires a fresh invitation through recovery. If an email fails, fix delivery and send a new recovery invitation. Delete removes the delegation and disables the account, preserving history and purchases. Demote an active administrator to restore customer access. Review Admin Activity Logs for changes, failures and reads. Staff see their own history in Operations. Even a fully delegated account cannot administer roles, inspect master folders, change credentials for other users or read raw provider keys.
4. Add agents in the repository. In quick setup, choose the agent setup folder and select Save as draft to keep it private, or Publish now to run the required sample test and include it in the selected Workspace plans. The agent name defaults from the folder/setup; plan choices are optional until publishing. Create an agent folder by entering its name; the folder ID is generated automatically. Choose individual sales, package-only, paid add-on or hidden. In Agent Plans, select eligible agents for each plan; the same agent can be selected for multiple plans. Set the number of included slots. Review pricing, models, permissions, tax and trial settings before enabling sales. The seeded Basic, Pro and Premium plans start disabled at USD 19, 49 and 99 with 2, 5 and 10 slots. Other packages also start disabled. Confirm merchant currency support before publishing. Store money as minor units, tax as basis points and discounts as percentages. There is no automatic currency conversion.
5. Configure the existing Paystack integration and send signed events to `/api/payments/webhook`. On staging use test credentials and check the final charge amount, failed payments, refunds and repeated notifications. A signed-in member chooses agents at checkout or fills remaining slots later. Purchases snapshot terms and prices. Adding an agent to the catalogue does not change a paid snapshot.
6. Studio terms are prepaid with manual renewal. The default is 30 days with a 365-day annual option. Upgrades replace the current term immediately without proration. Downgrades switch at term end and can retain the previous agents during a configured grace period. Cancellation marks the end of the prepaid term. Separate legacy agent subscriptions retain their existing renewal logic. Review invoice conflicts and payment disputes against the payment dashboard before restoring access. Full Studio refunds can be requested once per paid invoice. Reconcile partial refunds, failed refunds and dispute resolutions manually.
7. Website inference requires a Workspace term and sufficient credits. Top-ups require an active term. Unspent credits carry over. An execution temporarily reserves an upper estimate for input and output. The final adjustment uses reported token usage. A long request may be rejected before the full balance is used. Legacy direct access still supports declarative workflows. An independent MCP plan or explicit MCP inclusion is required for external access. MCP does not spend website credits. MCP always uses external reasoning. It cannot invoke native Workspace inference even if an earlier pass contains a backend inference flag.

Super Admins can use the included AI Workspace assistant without a paid plan when no specialist is selected. It answers platform questions and helps plan tasks, with a server-enforced limit of 20 messages per day. It uses the configured Workspace model and provides guidance only; it does not change settings or perform external actions. The conversation is held in the browser session.

### Models and integrations

Set only the server-side variables needed for each provider in server/.env.example. Add provider and model identifiers in Super Admin, set priority and limits, then assign approved models to agents. Basic, Pro and Premium use one plan-specific model. Custom plans can try up to three eligible models. An optional customer key policy starts disabled. Use a private trusted endpoint for Ollama or OpenAI-compatible hosting. Provider usage and cost estimates need reconciliation with actual invoices. Review the advisor's aggregate findings before applying changes. Recommendations do not deploy code or change pricing automatically.

Register `https://YOUR-FRONTEND/dashboard/ai/plugins` as the exact redirect for each enabled OAuth app. Google credentials are shared by Gmail, Drive and Sheets. Use separate GitHub, Slack and Notion credentials. Enable the required read scopes and test authorization, disconnect and reconnection for each account. Customers select an account and grant access by agent. External clients additionally need the plugins:read scope. Current operations read Gmail message and thread IDs, Drive file metadata, Sheets A1 through J20, public repository metadata, Slack channels and Notion page search results. They cannot send mail or change external data.

Before launch, exercise hosted inference, payment and email delivery, actual OAuth consent and an external MCP client in staging. The local harness simulates provider responses and does not establish provider approval or credential validity.

## First agent

1. Open Admin → Ghost AI → Agent brains & versions. Choose the server/examples/campaign-planner folder or a ZIP containing it. A package needs agent.json with a lowercase hyphenated slug and name, and UTF-8 instructions.md at its root. Description, capabilities and execution_config are optional. A ZIP may include several sibling packages. Put all files inside packages. Shared root folders and nested agent definitions are rejected. Maximum 200 files, 1 MiB per source file and 5 MiB total. Archive paths are relative to each agent root.
2. Review the source tree and configure pricing, listing, questionnaire and usage limit in Agent management. New agents start as drafts. Publish when ready. Imports with an existing slug immediately activate a new private revision while preserving the listing and subscription pricing. Use a different slug to stage an independent agent. Compare revisions by path and content digest. Restore changes the active revision for future runs. Queued versioned jobs retain the version they were submitted against.
3. Grant access to a registered test account or use the existing marketplace checkout. The account is the business boundary. A single account can subscribe to many agents. Shared staff seats are not implemented.
4. Under My AI Agents complete setup and activate the agent. Add the company, products, pricing and audience under Business Brain & conversations. Upload a text-searchable document and wait for ready. Ask for a launch campaign mentioning a product from the document.
5. Copy the conversation ID to an authorized second client and request the history. Disconnect the first connection and confirm that the second one still works.

### Super Admin batch setup imports and paid-plan testing

In Agent brains & versions, upload a ZIP containing one Markdown setup per agent to analyze the files independently. Exact duplicate contents are skipped. Review the generated agent names, purpose and warnings, then approve the batch into private drafts. Each draft must be tested and published separately before customers can see it. This importer expects Markdown files for this batch workflow; use the regular folder/ZIP package flow for structured packages with `agent.json` and `instructions.md`.

In Subscription Management, start a simulated Workspace subscription to exercise plan-specific agent access, models, limits, and credits from the Super Admin account. The test lasts one day and can be ended early. It does not charge Paystack, create an invoice, or count as revenue. Payment enforcement for customers stays enabled. Unused test credits are removed when the test ends; model usage still incurs the platform's actual provider cost.

## Runtime contract

Only declarative JSON files under workflows/ execute. See the example package. The worker selects the workflow matching the most case-insensitive phrases from match. Empty match is a fallback. Ties use path order. Available steps are search_business_knowledge, read_memory and read_history. The single-pass output template supports {{task}}, {{context}}, {{parameters}}, {{business.company}} and the other profile field names, {{knowledge}}, {{memory}}, {{previous}} and {{summary}}. Treat templates as customer-visible. Workflows never run JavaScript, Python, network commands or shell commands. Scripts and tool definitions are stored for inspection only. Binary agent attachments are stored but not used as prompt text.

If no workflow matches, model runs use the private prompt and settings, selected skill, guide, template and knowledge excerpts, setup answers, relevant business data and bounded conversation history. Keep secrets out of all agent files. As with any generative model, review outputs before publication. A model is needed for open-ended generation. Without authorization the task fails explicitly. MCP clients can also reason over authorized structured tool outputs themselves.

The Business Brain accepts text, Markdown, JSON, CSV, text PDFs, DOCX and XLSX. Scans require OCR before upload. Check storage settings for the customer's plan before upload. Each document can be up to 5 MiB. Extraction is limited to one million characters and 150 PDF pages. Search uses PostgreSQL ranked lexical matching. A failed document can be removed and resubmitted. Removing a document drops its index. Earlier conversation replies may still contain excerpts.

## Connections and model consent

Use the API domain with /mcp for ChatGPT, /api/mcp/claude for Claude, or /api/mcp/client for other compatible clients. The earlier /api/mcp/openai URL remains available. Keep MCP_ISSUER_URL identical to the public API origin. Configure allowed browser origins explicitly. Use public OAuth clients with PKCE S256, an exact registered redirect and the full matching MCP URL as resource. Existing connections must reauthorize for new scopes. Grant brain:read for shared history and retrieval, brain:write for document and memory changes. Only send the intended user message. The server cannot see unrelated client chats.

Call list_available_agents, then run_agent with agent_id, task and a unique idempotency_key. Poll get_task_results with task_id set to the returned id. Supply conversation_id on the next run or use send_agent_message. Documents use name plus base64 data. List tools support numeric offset where advertised.

The example workflow and client-side reasoning need no hosted inference key. For hosted inference assign a model in Super Admin. For existing subscriptions using the legacy server model, keep the original AI_PROVIDER settings and customer consent. A customer-provided key takes precedence when permitted. External providers receive selected task inputs and instructions for inference. Review privacy and retention terms before enabling use.

## Recovery, retention and tests

Schedule encrypted PostgreSQL backups and verify restores on an isolated instance. A custom-format pg_dump of the application database includes versioned files, business documents, indexes, queue and conversations. Restore into an empty staging database using pg_restore with the appropriate owner. Disable outgoing delivery and processing while verifying row counts, active versions and file digests. Test credentials with the correct key before resuming workers. Existing Cloudinary setup files need separate backup coverage. If rolling the server code back, leave additive tables intact. Restore the database only as part of a coordinated recovery.

By default business data persists after cancellation. Optional retention removes inactive subscriptions' conversation content, agent memory and provider keys after the specified period. Accounting rows and the account-wide profile and document library remain. Tool events expire after 90 days. Deletions are logical database deletions and do not erase historical backups. Cancellation prevents late worker results from being saved. Already dispatched model requests may still incur charges.

Run npm test from server for the original suite and isolated brain tests. For the browser smoke test build client first, set BRAIN_BROWSER=1 and run node test/brain.js from server with Edge installed. BRAIN_BROWSER_CHANNEL can select a different installed Playwright Chromium channel. The browser harness points API requests to its local fixture and blocks external requests. This is not a live ChatGPT, Claude, Supabase or model-provider certification.

## Access and the customer dashboard

The existing Ghost Offers account owns purchases, conversations, workspaces and OAuth connections. The dashboard overview links to My AI Agents, Business Brain, activity, conversations, usage, security and connections. A new sign-in registers a revocable session. Older sessions issued before this upgrade stay valid until expiry or a token version change.

A verified agent purchase, a current membership with the agent included, or an explicit admin grant can authorize paid access across clients. Free listings and valid trials retain their own eligibility checks. External clients also need an active MCP entitlement and an eligible account with the client provider. In the Super Admin library set the included tier and optionally restrict new sales to the plan. VIP inclusion also applies to VVIP. Use public skills and workflow summaries for information members can read. Keep private implementation details out of those fields.

OAuth checkout returns to consent in the same tab. If the browser loses that tab, restart the connection from the client using the same account. The server checks the existing purchase again. Revoking a connection invalidates its tokens. Clients can only see conversations and executions recorded by this service.

## YouTube Live Scheduler

Run the standard migration with `npm --prefix server run migrate` against the existing database before starting the upgraded API. The scheduler uses the same service and database as other automated releases. Keep `SCHEDULER_ENABLED=true` on a running server. No YouTube credentials are needed.

Open YouTube Live Scheduler in the admin dashboard. Paste an embeddable video link, review the start, end, time zone and audience, then save. Title and description are optional. When the title is blank the server tries YouTube oEmbed, falling back to a generic title if unavailable. Dates on the calendar follow each event's chosen zone. Members see their local time. Choose UTC to disambiguate repeated local times when clocks move back. Nonexistent local times are rejected. An administrator can change the schedule, extend it, end it early or cancel it. None of these actions affect the original video on YouTube.

The database clock determines visibility on every read. This applies even if a background tick is delayed. The background worker reconciles database status without contacting YouTube. Expired records remain in admin history.

The schedule controls when the player is Available. The [YouTube iframe player](https://developers.google.com/youtube/iframe_api_reference) handles playback. The dashboard adds LIVE NOW only during playback when the player supplies a positive live flag for that exact video. This optional flag is undocumented and may be absent. When unavailable, the embed retains its native controls and the dashboard says Available. No browser signal changes server permissions or the stored schedule.

The member dashboard checks changes every 15 seconds and at scheduled boundaries. The countdown uses server time, and upcoming thumbnails pass through the authenticated API. Access is enforced on Ghost Offers. Viewers can see the YouTube video ID once the player opens. An unlisted link can be shared outside the dashboard. Use appropriate restrictions at the video host for confidential streams and test playback with a real intended viewer before release.

For a staging check, schedule a short embeddable broadcast for one test member. Verify another account cannot see the card. Confirm release, verify the badge against the actual broadcast, then end the session and check the admin history. Automated browser tests block third-party requests, so they cover the player lifecycle but cannot certify playback or YouTube privacy settings.

