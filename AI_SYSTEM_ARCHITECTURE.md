# AI_SYSTEM_ARCHITECTURE.md - Complete AI Architecture Documentation

## Super Admin setup package analysis

Agent setup uploads use the existing Agent Repository and version registry. The Super Admin endpoint accepts bounded folder-file data or ZIP archives, validates paths, extracts supported documents in process, and sends bounded text to Ghost Intelligence as untrusted input. It returns a structured report and generated package for review; approval stores a private draft in the existing `ai_agents`, `ai_versions`, and `ai_sources` tables. Publishing is a separate explicit Super Admin action. Test previews use sample data and do not perform external actions. Provider configuration checks do not claim live customer integration access.

## OVERVIEW

Ghost Offers Studio implements a comprehensive AI system with:

- **Multi-provider AI model gateway** supporting OpenAI, Anthropic, Gemini, OpenRouter, Groq, Together, and Ollama
- **BYOK (Bring Your Own Key)** support for customers to use their own API keys
- **Agent execution engine** with declarative JSON workflows
- **Business Brain** for document ingestion and retrieval
- **MCP (Managed Conversation Platform)** integration for ChatGPT and Claude
- **Token-based billing** with credit management
- **Cost tracking** and rate limiting

## AI MODEL GATEWAY

### Provider Support

The system supports multiple AI providers through a unified gateway:

| Provider | Environment Variable | Status |
|----------|---------------------|--------|
| OpenAI | STUDIO_OPENAI_KEY | Configured |
| Anthropic | STUDIO_ANTHROPIC_KEY | Configured |
| Gemini | STUDIO_GEMINI_KEY | Configured |
| OpenRouter | STUDIO_OPENROUTER_KEY | Configured |
| Groq | STUDIO_GROQ_KEY | Configured |
| Together | STUDIO_TOGETHER_KEY | Configured |
| Ollama | STUDIO_OLLAMA_URL, STUDIO_OLLAMA_KEY | Configured |
| OpenAI-compatible | STUDIO_COMPATIBLE_URL, STUDIO_OPENAI_COMPATIBLE_KEY | Configured |

### Model Configuration

Models are configured in the `studio_models` table:

**Columns:**
- `id` (UUID) - Primary key
- `label` (TEXT) - Human-readable model name
- `provider` (TEXT) - Provider name
- `model` (TEXT) - Model identifier (e.g., "gpt-4", "claude-3-opus")
- `enabled` (BOOLEAN) - Whether the model is available
- `premium` (BOOLEAN) - Whether the model requires premium plans
- `input_cost` (BIGINT) - Cost per input token (in micro-USD)
- `output_cost` (BIGINT) - Cost per output token (in micro-USD)
- `priority` (INTEGER) - Selection priority (lower = higher priority)
- `rpm` (INTEGER) - Rate limit (requests per minute)
- `checked_at` (TIMESTAMPTZ) - Last health check
- `healthy` (BOOLEAN) - Health status

**Unique Constraint:** (provider, model)

### Model Selection Logic

Model selection is based on:

1. **Plan restrictions** - Premium models require premium workspace plans
2. **Agent configuration** - Agents can specify allowed models via `studio_models` array
3. **Customer choice** - Customers can choose a model via `chosen_model` in subscriptions
4. **BYOK preference** - If customer provides their own key, that takes precedence
5. **Health status** - Only healthy models are selected
6. **Priority** - Higher priority models selected first
7. **Rate limits** - Models are selected based on available RPM quota

### Model Gateway Service

**File:** `server/src/services/ai-provider.js`

**Key Functions:**

- `modelCredentials(row)` - Retrieves API credentials for a model
- `invokeModel(config, messages, tools)` - Invokes a model with messages and tools
- `getCustomerCredentials(userId, provider)` - Retrieves customer BYOK credentials
- `encryptCredential(plaintext)` - Encrypts API keys for storage
- `decryptCredential(ciphertext)` - Decrypts stored API keys

### Provider API Configuration

**OpenAI:**
- Base URL: `https://api.openai.com/v1`
- Models: gpt-4, gpt-3.5-turbo, etc.
- Headers: Authorization: Bearer {key}

**Anthropic:**
- Base URL: `https://api.anthropic.com/v1`
- Models: claude-3-opus, claude-3-sonnet, claude-3-haiku
- Headers: x-api-key: {key}, anthropic-version: 2023-06-01

**Gemini:**
- Base URL: `https://generativelanguage.googleapis.com/v1beta`
- Models: gemini-pro, gemini-pro-vision
- Headers: x-goog-api-key: {key}

**OpenRouter:**
- Base URL: `https://openrouter.ai/api/v1`
- Models: Various provider models
- Headers: Authorization: Bearer {key}

**Groq:**
- Base URL: `https://api.groq.com/openai/v1`
- Models: llama2-70b-4096, mixtral-8x7b-32768
- Headers: Authorization: Bearer {key}

**Together:**
- Base URL: `https://api.together.xyz/v1`
- Models: Various open-source models
- Headers: Authorization: Bearer {key}

**Ollama:**
- Base URL: Configured via `STUDIO_OLLAMA_URL`
- Models: Self-hosted models
- Headers: None (local)

**OpenAI-compatible:**
- Base URL: Configured via `STUDIO_COMPATIBLE_URL`
- Models: Compatible with OpenAI API
- Headers: Authorization: Bearer {key}

## BYOK (BRING YOUR OWN KEY)

### Purpose

Customers can provide their own API keys for supported providers, allowing them to:

- Use their own API quotas
- Keep costs on their own accounts
- Access models not configured on the platform
- Maintain control over their credentials

### Implementation

**Storage:** `ai_agent_model_credentials` table

**Columns:**
- `id` (UUID) - Primary key
- `subscription_id` (UUID) - Foreign key to ai_agent_subscriptions (unique)
- `user_id` (UUID) - Foreign key to users
- `provider` (TEXT) - Provider name
- `model` (TEXT) - Model name
- `api_key_ciphertext` (TEXT) - Encrypted API key
- `created_at` (TIMESTAMPTZ) - Creation timestamp
- `updated_at` (TIMESTAMPTZ) - Last update timestamp

**Encryption:**
- Algorithm: AES-256-GCM
- Key: `AI_CREDENTIAL_ENCRYPTION_KEY` environment variable
- Keys never exposed in API responses
- Keys only used for that customer's executions

### BYOK Flow

1. Customer provides API key in agent settings
2. Key is encrypted and stored in `ai_agent_model_credentials`
3. During execution, key is decrypted and used for API calls
4. Key is never logged or exposed

## AGENT EXECUTION

### Agent Structure

Agents are defined in the `ai_agents` table with:

**Public Catalog:**
- `name` - Agent name
- `description` - Agent description
- `capabilities` - Array of capability descriptions
- `icon` - Icon name
- `cover_url` - Cover image URL
- `public_skills` - Public skills
- `public_workflows` - Public workflows

**Private Backend:**
- `backend_agent_id` - Backend agent identifier
- `system_prompt` - System prompt
- `execution_config` - JSON execution configuration
- `studio_models` - Allowed models array
- `integrations` - Required integrations

### Execution Flow

**File:** `server/src/services/agent-engine.js`

**Steps:**

1. **Queue Execution**
   - Create `ai_agent_executions` row with status 'queued'
   - Reserve tokens from customer's balance
   - Add to background worker queue

2. **Select Model**
   - Check for BYOK credentials
   - Check agent's allowed models
   - Check customer's chosen model
   - Check plan restrictions
   - Select healthy model with highest priority

3. **Prepare Context**
   - Retrieve Business Brain documents if enabled
   - Retrieve agent-specific memory
   - Retrieve conversation history
   - Prepare tools based on integrations

4. **Invoke Model**
   - Call provider API with messages
   - Handle tool calls if any
   - Track token usage
   - Calculate cost

5. **Process Response**
   - Update execution status to 'succeeded' or 'failed'
   - Store result data
   - Update conversation history
   - Store memory if enabled

6. **Settle Billing**
   - Settle actual token cost
   - Update ledger
   - Release reserved tokens

### Execution Status

**Status Values:**
- `queued` - Waiting in queue
- `running` - Currently executing
- `succeeded` - Completed successfully
- `failed` - Failed with error
- `cancelled` - Cancelled by user

### Execution Configuration

**execution_config JSONB structure:**
```json
{
  "max_tokens": 2000,
  "temperature": 0.7,
  "top_p": 1.0,
  "tools": [...],
  "tool_choice": "auto",
  "stream": false
}
```

### Idempotency

Executions support idempotency via `idempotency_key`:
- Same key + same user + same agent = same execution
- Prevents duplicate charges
- Unique constraint on (user_id, agent_id, idempotency_key)

### Conversation History

**Storage:** `ai_conversations` table

**Columns:**
- `id` (UUID) - Primary key
- `user_id` (UUID) - Foreign key to users
- `agent_id` (UUID) - Foreign key to ai_agents
- `title` (TEXT) - Conversation title
- `summary` (TEXT) - Conversation summary
- `updated_at` (TIMESTAMPTZ) - Last update timestamp

**Unique:** (user_id, agent_id, id)

**Relationship:** One-to-many with `ai_agent_executions`

### Memory System

**Storage:** `ai_memories` table

**Columns:**
- `user_id` (UUID) - Foreign key to users
- `agent_id` (UUID) - Foreign key to ai_agents
- `key` (TEXT) - Memory key
- `value` (TEXT) - Memory value
- `updated_at` (TIMESTAMPTZ) - Last update timestamp

**Primary Key:** (user_id, agent_id, key)

**Shared Brain:** Controlled by `share_brain` flag in `ai_agent_subscriptions`

## TOKEN TRACKING

### Token Types

- **Input tokens** - Tokens sent to the model
- **Output tokens** - Tokens received from the model
- **Total tokens** - Input + output

### Cost Calculation

**Formula:**
```
cost = (input_tokens * input_cost_per_million / 1_000_000) +
      (output_tokens * output_cost_per_million / 1_000_000)
```

**Units:** micro-USD (1 micro-USD = 0.000001 USD)

### Cost Tracking

**Tables:**
- `ai_agent_executions` - Per-execution cost
- `ai_agent_usage` - Per-subscription usage
- `studio_model_calls` - Per-model call tracking
- `studio_ledger` - Credit ledger

### Ledger System

**Storage:** `studio_ledger` table

**Columns:**
- `entry` (TEXT) - Entry identifier (primary key)
- `user_id` (UUID) - Foreign key to users
- `amount` (BIGINT) - Credit amount (positive = credit, negative = debit)
- `created_at` (TIMESTAMPTZ) - Creation timestamp
- `valid_from` (TIMESTAMPTZ) - Valid from timestamp
- `execution_id` (UUID) - Foreign key to ai_agent_executions
- `reason` (TEXT) - Transaction reason

**Balance Calculation:** Sum of amounts where valid_from <= now()

## CREDIT MANAGEMENT

### Token Reservations

**Purpose:** Reserve tokens before execution to prevent overspending

**Flow:**
1. Calculate estimated cost
2. Check available balance
3. Reserve tokens (deduct from balance)
4. Execute
5. Settle actual cost (refund difference if any)

**Service:** `server/src/services/studio-billing.js`

**Functions:**
- `reserve(userId, amount, executionId)` - Reserve tokens
- `settle(userId, amount, executionId)` - Settle actual cost
- `recover(userId, amount, executionId)` - Recover on failure

### Exhaustion Handling

When balance is insufficient:
- Execution is rejected before queueing
- User is notified
- Option to purchase top-up

### Top-ups

**Plan:** `refill` (kind: 'topup')
- Fixed token amount (100,000 tokens)
- One-time purchase
- Added to ledger immediately

## RATE LIMITING

### Model-Level Rate Limiting

**Storage:** `studio_models.rpm` column

**Enforcement:**
- Per-model RPM limit
- Per-customer tracking
- Reject when limit exceeded

### Plan-Level Rate Limiting

**Storage:** `studio_plans.rpm` column

**Enforcement:**
- Per-plan RPM limit
- Per-customer tracking
- Reject when limit exceeded

### Request Limits

**Storage:** `studio_plans.request_limit` column

**Enforcement:**
- Total requests per billing period
- Per-customer tracking
- Reject when limit exceeded

## TOOL CALLING

### Tool Definition

Tools are defined in agent's `execution_config`:

```json
{
  "tools": [
    {
      "type": "function",
      "function": {
        "name": "search_brain",
        "description": "Search Business Brain",
        "parameters": {
          "type": "object",
          "properties": {
            "query": {"type": "string"}
          },
          "required": ["query"]
        }
      }
    }
  ]
}
```

### Tool Execution

**Available Tools:**
- `search_brain` - Search Business Brain
- `read_document` - Read specific document
- `web_search` - Web search (if enabled)
- Plugin tools - Gmail, Drive, Sheets, GitHub, Slack, Notion

**Tool Authorization:**
- Tools require explicit grants
- Per-agent authorization via `studio_grants`
- Per-connection authorization

### Tool Cost Tracking

**Storage:** `studio_actions` table

**Columns:**
- `id` (UUID) - Primary key
- `user_id` (UUID) - Foreign key to users
- `agent_id` (UUID) - Foreign key to ai_agents
- `provider` (TEXT) - Plugin provider
- `connection_id` (UUID) - Foreign key to studio_connections
- `channel` (TEXT) - Tool channel
- `operation` (TEXT) - Operation name
- `success` (BOOLEAN) - Success flag
- `latency` (INTEGER) - Latency in ms
- `cost` (BIGINT) - Operation cost
- `created_at` (TIMESTAMPTZ) - Creation timestamp

## BACKGROUND TASKS

### Agent Worker

**File:** `server/src/services/agent-engine.js`

**Purpose:** Processes queued agent executions

**Startup:** `startAgentWorker()` in `server/src/index.js`

**Shutdown:** `stopAgentWorker()` in `server/src/index.js`

**Configuration:**
- `AI_MAX_CONCURRENT_JOBS` - Maximum concurrent executions (default: 2)
- `AI_TIMEOUT_MS` - Execution timeout (default: 90000ms)

### Document Worker

**Purpose:** Processes queued document ingestion

**Status:** Implemented (see `server/src/services/brain-extract.js`)

### Email Campaign Worker

**Purpose:** Processes scheduled email campaigns

**Status:** Implemented (see `server/src/services/campaigns.js`)

### Notification Worker

**Purpose:** Processes scheduled notifications

**Status:** Implemented (see `server/src/services/scheduler.js`)

## ERROR HANDLING

### Execution Errors

**Types:**
- Model unavailable
- Rate limit exceeded
- Insufficient credits
- Invalid configuration
- Provider API error
- Timeout

**Handling:**
- Update execution status to 'failed'
- Store error message
- Release reserved tokens
- Notify user
- Log for debugging

### Retry Logic

**Current Implementation:** No automatic retry

**Future Enhancement:** Exponential backoff for transient errors

## AI COST MONITORING

### Per-Execution Tracking

**Storage:** `ai_agent_executions`

**Columns:**
- `input_tokens` (INTEGER)
- `output_tokens` (INTEGER)
- `cost_microusd` (BIGINT)
- `model` (TEXT)
- `provider` (TEXT)

### Per-Model Tracking

**Storage:** `studio_model_calls`

**Columns:**
- `model_id` (UUID) - Foreign key to studio_models
- `execution_id` (UUID) - Foreign key to ai_agent_executions
- `success` (BOOLEAN)
- `input_tokens` (BIGINT)
- `output_tokens` (BIGINT)
- `cost` (BIGINT)

### Per-Customer Tracking

**Storage:** `ai_agent_usage`

**Columns:**
- `execution_id` (UUID) - Foreign key to ai_agent_executions
- `user_id` (UUID) - Foreign key to users
- `agent_id` (UUID) - Foreign key to ai_agents
- `subscription_id` (UUID) - Foreign key to ai_agent_subscriptions
- `input_tokens` (INTEGER)
- `output_tokens` (INTEGER)
- `cost_microusd` (BIGINT)

## HEALTH CHECKING

### Model Health

**Storage:** `studio_models`

**Columns:**
- `checked_at` (TIMESTAMPTZ)
- `healthy` (BOOLEAN)

**Status:** Health checks not yet implemented

**Future Enhancement:** Periodic health checks for all models

## IMPLEMENTED VS PLANNED

### Implemented

- Multi-provider AI model gateway
- BYOK (Bring Your Own Key)
- Agent execution engine
- Token tracking and cost calculation
- Credit ledger system
- Token reservation and settlement
- Rate limiting (model and plan level)
- Tool calling framework
- Background agent worker
- Conversation history
- Agent-specific memory
- Shared brain support

### Planned

- Automatic retry logic
- Model health checks
- Advanced tool orchestration
- Streaming responses
- Multi-agent collaboration
- Agent versioning deployment
- Cost optimization recommendations

## THREE-TIER AI MODEL SUBSCRIPTION

**Status:** PARTIALLY IMPLEMENTED

The database schema supports three-tier model assignment via:
- `studio_models.premium` flag
- `studio_plans.premium` flag
- `studio_plans.backend_model` flag

**Missing Implementation:**
- DeepSeek Flash configuration
- Qwen Plus configuration
- Claude model assignment to plans
- Plan-specific model routing logic

**Required:**
1. Add DeepSeek and Qwen models to `studio_models`
2. Configure plan-specific model assignments
3. Implement model selection based on plan tier
4. Update agent execution to respect plan model assignments

## SECURITY CONSIDERATIONS

### API Key Security

- BYOK keys encrypted with AES-256-GCM
- Encryption key in environment variable
- Keys never exposed in logs or API responses
- Keys only used for customer's executions

### Tenant Isolation

- All executions scoped to user_id
- RLS policies on all AI tables
- Backend checks on all queries
- Cross-tenant access prevention

### Cost Protection

- Token reservation before execution
- Balance checks
- Plan limits enforced
- Exhaustion handling

### Rate Limiting

- Model-level RPM limits
- Plan-level RPM limits
- Request limits per billing period
- Rejection when limits exceeded

## PERFORMANCE CONSIDERATIONS

### Concurrency

- Configurable max concurrent jobs
- Queue system for pending executions
- Background worker processing

### Caching

**Status:** No caching implemented

**Future Enhancement:** Cache model responses for identical inputs

### Connection Pooling

- Database connection pooling
- HTTP connection reuse for provider APIs
- Keep-alive connections

## MONITORING

### Metrics Tracked

- Execution counts per agent
- Token usage per customer
- Cost per execution
- Model success rates
- Tool usage statistics
- Error rates

### Logging

- Execution logs in `ai_agent_executions`
- Tool logs in `studio_actions`
- Event logs in `ai_events`
- Audit logs in `audit_logs`
