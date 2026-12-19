# Customer AI Workspace

## Private chat, agent work and media

Members enter the Workspace. Super Admin sign-in opens `/admin/ghost-ai` with a personal greeting and a private assistant. The admin command centre remains at `/admin`. Both chats share the composer, business prompts, voice notes and history controls. The admin assistant uses its own 20-request daily allowance and retrieves recent messages from the signed-in administrator's thread. It receives the owner's business profile when memory is enabled and excerpts from explicitly attached documents. Earlier browser-only admin messages cannot be recovered.

Select **Agent work** to use the Workspace queue and published specialists. **Plugins** links to connected apps and offers one granted read per request. The server checks the account, specialist, plan and operation before executing it. Separate approval is still required for email. The private assistant cannot perform actions on admin accounts.

### Files and voice

- **Files** opens the indexed document library. **Media** stores JPEG, PNG, WebP, MP4, WebM, M4A and OGG files. One media file can accompany a message within the plan attachment count. Documents and media share file and storage limits. Each file is limited to 5 MiB.
- **Voice note** requests microphone permission only when recording starts. Stop within two minutes, review the recording and add a transcript or description. Browser dictation is optional and may use the browser vendor's speech service. A recording can be discarded before upload. Vercel allows the microphone on the site's own origin. Camera access remains disabled.
- Media is saved when uploaded. Removing a chip or deleting a conversation leaves the file in the owner's library. Delete it from **Media** to remove the stored original and preview. A written transcript or prior answer remains in any conversation where it was sent.
- Supported visual models receive a bounded JPEG preview on send, with three sampled frames for videos. This excludes sound. For text-only models describe the file in the message. Media uploaded without a preview must be uploaded again on a compatible model for visual analysis.

### Storage and endpoints

`server/src/db/chat.sql` creates the RLS-enabled `studio_admin_threads`, `studio_admin_turns` and `studio_chat_media` tables. Apply the migration before the new UI. No new environment variables are needed.

| Path | Operations |
| --- | --- |
| `/api/admin/studio/assistant` | GET private assistant availability and usage. POST a message with optional conversation and attachment IDs. |
| `/api/admin/studio/assistant/threads` | GET paginated search. GET, PATCH or DELETE a specific thread by ID. |
| `/api/member/studio/chat/media` | GET the owner's library or POST a validated file. GET or DELETE an individual item by ID. |

The implementation is in `server/src/routes/admin-chat.js`, `server/src/services/chat-media.js`, `client/src/pages/member/ChatMedia.jsx` and the shared chat components below. `server/test/admin-chat-browser.js` uses a synthetic microphone and locally generated clips.

Customers enter `/dashboard/ai/workspace` after registration or sign-in. Course onboarding stays optional. OAuth authorization retains its return path. An active paid or authorized promotional term provisions included published specialists and the customer's private Brain. Empty plans cannot be purchased.

## Free member chat and agent trial

Members without a Workspace term open free chat. Send a message, attach files or use **Introduce my business** to save profile details. Free chat uses the Basic model, displayed as Narab 1 by default. It has a separate history and a daily allowance of 10 messages. The counter resets at midnight UTC. Deleting a chat leaves the counter intact. Failed provider calls release the reserved message.

Choose **Start free trial** in chat, Plugins or Plans & usage. The trial lasts 3 days from activation, includes 10 agent tasks in total and allows 2 connected accounts by default. Select Writing assistant or Business planner, or let the Workspace route the question. Plugin reads require an enabled integration, a connected account and an explicit grant. The trial includes no external MCP access, email sending, collaboration or automation. It ends automatically without a charge. Daily free chat remains available during and after the trial.

Super Admin can change the allowance, trial terms, selected agents, display names and MCP help in Subscription Management. Agent setup manages the published instructions. Existing trials retain their terms. The plan editor controls features, limits, activation and prices. Closed standard tiers appear as previews without checkout or draft pricing. MCP setup uses the configured issuer and the existing per-client connection paths.

Apply `server/src/db/member-offer.sql` after chat storage. It seeds two exclusive agents once and adds protected offer settings and UTC counters. No new environment variables are required. Trial jobs use the existing execution counter, provider meter and spend limits. They grant no credits and consume no paid credits.

| API | Purpose |
| --- | --- |
| `/api/member/studio/free` | GET availability or POST a message. The threads subresource supports the same operations as private admin history, isolated by user and channel. |
| `/api/member/studio/trial` | POST an empty object to activate a one-time trial. The server locks the user and checks prior and current terms. |
| `/api/admin/studio/member-offer` | POST validated offer settings as Super Admin. |

## Architecture

| Responsibility | Before | Now |
| --- | --- | --- |
| Customer entry | Course onboarding and a full Studio account query preceded chat. | The session enters chat directly and retrieves a small account-scoped Workspace response. |
| Conversation | A thread and every execution shared one agent. A generic request could receive a local clarification. | A Workspace thread belongs to the user. Each turn records the specialist and subscription that executed it. Ambiguous prompts use the previous eligible role or a default eligible assistant. |
| Routing and work | The first match stayed selected and teams required manual selection. | Each new prompt can switch roles. Strong distinct clause matches can use a bounded team. The coordinator returns one report to the original thread. |
| Knowledge | Profile, onboarding, documents and per-agent notes had separate interfaces. Expiry cleanup could erase history and notes. | Optional guided answers and bounded first-person facts populate the editable profile. Expiry stops execution and preserves knowledge and chat. |
| Operations | Setup APIs existed but the admin chat replaced the controls. | Super Admin AI Chat remains separate from Agent setup, model management and Subscription Management. |

## Code map

- `client/src/lib/auth.jsx`, `App.jsx`, `pages/Onboarding.jsx` and `pages/member/MemberLayout.jsx` separate login from the optional course flow. `PushPrompt.jsx` stays off the chat surface. Scheduled live video remains accessible in Live sessions.
- `Studio.jsx` handles plan selection, verified checkout return and workspace loading. `WorkspaceChat.jsx` coordinates the current thread. `ChatHistory.jsx`, `ChatWelcome.jsx`, `ChatMessages.jsx`, `ChatComposer.jsx`, `ChatTools.jsx`, `useChatStream.js` and `workspace-chat.css` cover conversation controls, Markdown, reports, dictation, attachments, approvals, streaming and mobile layout. `CommandCentre.jsx` links history to chat. `BusinessBrain.jsx` edits the shared profile and memories.
- `pages/admin/AdminGhostAi.jsx`, `AdminLayout.jsx`, `AgentRepository.jsx`, `BrainAdmin.jsx` and `AgentQuestionnaireBuilder.jsx` expose existing setup, import, testing, versioning and legacy controls under `/admin/ghost-ai?view=brain`. `AdminStudio.jsx` configures plans. `AdminModels.jsx` provides connection checks. `components/PlainAssistant.jsx` hosts the separate Super Admin chat.
- `server/src/routes/workspace-chat.js` validates input, scopes history, streams snapshots and enforces email permissions. `services/chat-workspace.js` projects active capabilities and usage. `chat-dispatch.js` serializes request retries and dispatch. `workspace-router.js` ranks authorized pinned settings, prompts, source excerpts and public expertise. `chat-memory.js` handles profile learning.
- `agent-engine.js` and `projects.js` use the existing durable queue, cancellation, execution checks and metering. `brain-runtime.js`, `business-brain.js`, `brain-tools.js`, `routes/brains.js` and `routes/command-centre.js` handle private retrieval, knowledge management, history and MCP access. `ai-provider.js` keeps inference in the three-model gateway.
- `routes/studio.js`, `services/studio-billing.js`, `workforce.js`, `intelligence.js` and `studio-plugins.js` apply pass snapshots, provisioning, model tiers, limits, connection grants and plan tool switches.

## Storage and authorization

Run the normal migration on an isolated staging copy first. `server/src/db/chat.sql` adds `ai_conversations.workspace_chat` and marks existing web chat threads without external turns. It changes `ai_turn_owner` to enforce conversation ownership by user and conversation ID. Composite foreign keys also check the execution's user, agent and subscription and the project's user and conversation. It adds owner and recent-history indexes. Existing private tables keep RLS enabled. Browser roles do not query them directly. The API and worker use explicit owner predicates. No second account, message store or copy of the setup folders is created.

The conversation's agent ID records its latest role. Legacy single-agent and external conversations remain scoped to that agent. External clients cannot list or retrieve private Workspace threads through MCP. MCP still uses its own grants, resource-bound tokens, limits and external reasoning. Deploy the API and worker together. Older code assumes all turns in a thread have the same agent, so rolling back after handoffs needs a compatible reader or a coordinated restore.

## API contract

All paths below require a signed-in session. Requests use the existing API helper. No client-supplied customer identifier is accepted for chat.

| Method and path under `/api/member` | Behavior |
| --- | --- |
| `GET /studio/chat` | New projection of active capabilities, branded model readiness, account usage, active tasks, connection labels and memory status. No billing history or private setup text. |
| `POST /studio/chat/send` | Send a task, UUID request key and optional conversation ID, documents or granted integration read. Returns 202 with the execution or project ID, conversation ID, acting agent and newly saved field names. Existing explicit agent and team requests remain supported. |
| `GET /studio/chat/threads` and `GET /studio/chat/threads/:id` | Search, paginate, read and resume owned history, including completed Workspace chats after expiry. A new execution needs current access. |
| `PATCH /studio/chat/threads/:id` and `DELETE /studio/chat/threads/:id` | Rename, archive, restore or clear a conversation. Independent reports, billing, uploaded files and saved facts are separate. |
| `GET /studio/chat/stream/:id` and `POST /studio/chat/stop` | Authenticated NDJSON snapshots and cancellation. Polling recovers after an interrupted connection. |
| `GET /studio/chat/onboarding` and `POST /studio/chat/onboarding` | Optional one-question setup with skip and resume. Existing specialist setup endpoints remain compatible. |
| `GET /brain`, `PUT /brain` and `POST /brain/tools/:name` | Review and correct business facts, clear fields, manage preferences, upload and delete indexed files. |
| `POST /studio/chat/draft`, `POST /studio/chat/approve`, `POST /studio/decision` | Review before sending an email, cancel projects or explicitly save completed reports. |
| `POST /studio/checkout` and `GET /studio/verify/:ref` | The server selects plan terms, verifies the provider reference, amount, status and currency, or checks the payment enforcement setting for promotional access. |

## Operating limits

- The Super Admin plan endpoint `POST /api/admin/studio/plan` accepts a native intelligence tier, storage, file count, per-message attachments, integration reads, chat email, automation and collaboration options. Existing terms retain their snapshots. Standard plans default to their corresponding model tier. Free plan switches carry usage and the original end date. Credits carry over and only an increase beyond the highest grant in the term adds credits.
- Matching is lexical. It uses approved setup data and does not install missing specialists or execute uploaded code. General chat uses an eligible specialist. Multi-part requests may consume several tasks. Explicit attachments or integration reads stay with one specialist. Declarative workflows can return deterministic results. Open-ended generation requires a configured model. Website planning and outreach drafts do not publish websites or send mail independently.
- Memory uses simple English first-person patterns, only fills empty fields when memory and sharing are enabled, and skips some sensitive patterns. It is not a secret scanner. Avoid sharing credentials. Correct or clear fields in My Business. The guided introduction is optional. Edited messages and regenerated replies are new turns, so earlier responses remain available. Speech requires browser support and microphone permission.
- Files use the existing private index for TXT, Markdown, CSV, JSON, PDF, DOCX and XLSX. There is a 5 MiB per-file ceiling, a maximum of 100 files and up to three direct attachments, subject to plan settings. Scanned PDFs require OCR before upload.

## Release checks

No new production environment variables. Configure the existing database, three enabled native model assignments and server credentials, published setup folders, plan allocations, worker and scheduler. Verify Paystack and signed callbacks for paid terms. Configure the existing integration encryption, OAuth clients and email provider for the tools you offer. Production provider billing, delivery and OAuth connections require separate live checks.

```powershell
npm.cmd --prefix client run build
npm.cmd --prefix server test
node server/test/native-chat.js
node server/test/chat-stream.js
$env:CHAT_BROWSER='1'
$env:BRAIN_BROWSER='1'
$env:NAV_TEST='1'
node server/test/brain.js
```

The isolated PostgreSQL tests substitute inference, payments, OAuth services and outbound email. `server/test/workspace-journey.js` runs inside the platform suite and checks the registered buyer, model routing, session revocation and re-login, database isolation, automatic collaboration, memory, usage, expiry and reactivation. Browser tests use Playwright and local Edge.

## Verification record

| Check | Local result |
| --- | --- |
| Production client build | Passed with 1,910 modules. |
| Admin chat and attachments | Passed personalized greeting, plugin entry, business prompt, recording with a synthetic microphone, private playback, image and video upload, history and reload. |
| Media and permissions | Passed cross-account denial, file validation, deletion, plan restrictions, granted account filtering and simulated provider image payload checks. |
| Server test command | 165 integration checks passed with zero failures. The document, Brain and platform suites also passed, including the paid buyer journey and migration replay. |
| Native chat and stream tests | Passed for evidence checks, denied and missing tools, failure metering, interrupted and cancelled streams, Unicode fragments, branding and private data. |
| Browser checks | Chat passed at 390, 820 and 1,380 pixels. Checks included history reload, a test clipboard, editing and cancelling, regeneration with the original retained, file upload, draft review and cancellation. Admin setup, plan controls, staff restrictions and scheduled video passed. |
| Navigation | All 49 admin and 25 member sidebar destinations passed on desktop, tablet and mobile. |

Real microphone recognition, live model quality and costs, external OAuth grants, payment settlement and email delivery were outside these checks. Run the payment provider's test mode and model health checks on staging before accepting customer traffic.
