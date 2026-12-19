git# Customer AI Workspace

After login and required account onboarding, customers land directly in **AI Workspace**. `/dashboard` also resolves to the Workspace chat. The in-chat sidebar opens New Chat, installed agents, recent conversations, My AI Brain, Files and Knowledge, Tasks and Briefings, Subscription and Settings. Clicking an installed agent opens its conversation immediately.

The unselected home view welcomes the customer, lists only entitled specialists, and keeps one composer ready. Customers can type a request without choosing a specialist; the server matches it against the authorized agents' pinned blueprint prompts and uploaded setup sources. Ambiguous requests receive a short clarification. If the strongest match is not available under the current plan, the server explains that the capability is unavailable. Chosen specialist and conversation IDs are saved together, and Recent Conversations searches across the customer's entitled agents.

On a customer's first visit to an installed agent, the server queues a real model response using that agent's pinned, published setup-folder instructions and onboarding configuration. It asks one relevant question at a time. The first initialization request is idempotent per customer and agent. Customer answers in that onboarding conversation are saved to the customer's private Business Brain profile and agent memory; the central setup template is unchanged. Customers can skip the interview or mark the agent ready, and normal chat remains available. Existing agent conversations are not overwritten.

The chat supports conversation history/search, streaming responses, copy and regenerate, voice input where the browser supports speech recognition, and upload/selection of private Business Brain documents. Task execution, integration reads and briefings use the existing authenticated backend and approval checks. The conversation URL includes agent and conversation identifiers for reload.

The Workspace opens directly into an expanded chat layout sized for the available screen. On smaller screens the conversation list and intelligence panel adapt above the chat area; account and integration controls remain reachable from its sidebar and dashboard navigation.

Customer navigation keeps Home, My AI Team, AI Workspace, My Business, My Tasks and Settings visible. Less common learning, billing, integration and developer pages remain under **More**. The Home screen reads real customer task history and active employee assignments. A customer can now view and update their own Business information before activating an agent. Business information and documents are account-scoped; remote MCP access continues to check its subscription, agent grants and Business Brain permissions.

New members can skip the optional welcome videos, membership details and program introduction to enter the dashboard. The server keeps existing memberships and creates Free membership only if the account does not yet have one.

Paid Workspace activation is confirmed on the server through Paystack transaction verification. The signed payment webhook uses the same verification path. Provisioning is idempotent: it creates the private customer Brain if needed, installs the agents included in the paid plan without a customer selection step, pins each instance to its published blueprint version, and grants the plan's configured intelligence tier and limits. A plan without an assigned, published agent cannot be purchased. A retried payment event does not duplicate passes, agent instances, or the deduplicated Workspace-ready notification.

Agent onboarding is now initiated by the active assistant from its own approved setup. Customers can skip it or mark it complete and can continue ordinary chat throughout.

Super Admins can open the same Workspace from **AI Workspace** in the admin navigation. Backend role checks grant them a private administrative Workspace and access records for published agents without a paid Workspace pass or customer token balance. Calls still use configured Ghost Intelligence models and are included in platform usage and cost records. Customer accounts continue to require their own subscriptions, agent entitlements and credits.

## How requests run

- The chat routes live under `/api/member/studio/chat`. The existing execution queue validates user ownership, published subscription, activation, plan slots, concurrency and credit availability. A request UUID deduplicates retries. A project reserves the conversation until the coordinator finishes or the customer stops it.
- New messages without a selected specialist are matched server-side against published setup instructions and public capabilities, limited to agents the customer is authorized to use. An explicit specialist suggestion can still start that agent's conversation. The existing project worker checks access, runs each selected role once and combines the findings. Review contributions, matched quotations and warnings before saving a report.
- One assistant can receive up to three indexed documents and one explicitly selected integration read. The worker uses bounded excerpts, checks ownership again and passes authorised context to the native gateway. The account holder can inspect the read result in the thread. Teams share authorised Brain context. Direct file attachments and integration reads are limited to individual requests.
- Text streams through the gateway and worker to authenticated NDJSON snapshots. Reopening an active thread reconnects. Conversation history polling provides a fallback. Stop cancels queued and running tasks. An interrupted stream may end before final provider metering arrives. No token counts are estimated for those missing usage events.
- Saving a memory requires a customer action. Users can review, edit and remove agent memories or open shared profile and document settings. Deleting a conversation clears its messages, partial replies, integration output and chat drafts. Billing, independent project results, email logs, saved memories and uploaded Brain documents have separate lifecycles.
- Draft email from a completed reply. Review the exact recipient, subject and body. Approval is single use and expires after 30 minutes. The trial restricts recipients to the account email. Scheduled briefings support one-time, daily and weekly runs. Email delivery requires explicit opt-in. Check Automation for run and email status. A sent status means acceptance. A delivery event requires the existing Resend webhook.
- Markdown disables raw HTML and remote images. Voice input depends on browser speech recognition and microphone permission. Use the text composer when unavailable.

## Release checks

Apply the normal server migration, which includes `server/src/db/chat.sql`. Run the API, worker and enabled scheduler with the existing database, model credentials, integration encryption and email configuration. This feature adds no environment variables.

Run from the repository root with project dependencies installed.

```powershell
npm.cmd --prefix client run build
node server/test/native-chat.js
node server/test/chat-stream.js
node server/test/run-integration.js
$env:BRAIN_BROWSER='1'
$env:NAV_TEST='1'
node server/test/brain.js
```

The local tests isolate account data in a disposable database and substitute provider responses and outbound email. Browser coverage requires Edge or a Playwright Chromium channel selected with BRAIN_BROWSER_CHANNEL. Check all three live model tool probes and separately verify an authorised test email and delivery event before certifying production.
