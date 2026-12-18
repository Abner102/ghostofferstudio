# Database Schema - Ghost Offers Studio

## Overview

Ghost Offers Studio uses PostgreSQL with Row Level Security (RLS) for tenant isolation. The schema is organized into multiple SQL files:

- `schema.sql` - Core tables (users, payments, AI, MCP, training, content, notifications)
- `platform.sql` - Studio platform extensions (plans, billing, models, plugins)
- `management.sql` - Admin extensions (main_admins, plan-agent linking)
- `tokens.sql` - Customer API token system

## Core Tables

### users
User accounts with role-based access control.

**Columns:**
- `id` (UUID) - Primary key
- `email` (TEXT) - Unique email
- `password_hash` (TEXT) - Bcrypt hash
- `full_name` (TEXT)
- `whatsapp` (TEXT)
- `role` (TEXT) - 'member', 'main_admin', 'super_admin'
- `token_version` (INTEGER) - For token revocation
- `onboarding_step` (INTEGER)
- `email_opt_in` (BOOLEAN)
- `created_at` (TIMESTAMPTZ)
- `updated_at` (TIMESTAMPTZ)

**Indexes:**
- `users_email_idx` - (email)

### memberships
Customer membership tiers.

**Columns:**
- `user_id` (UUID) - Foreign key to users (primary key)
- `tier` (TEXT) - 'free', 'vip', 'vvip'
- `updated_at` (TIMESTAMPTZ)

### payments
Payment records via Paystack.

**Columns:**
- `id` (UUID) - Primary key
- `user_id` (UUID) - Foreign key to users
- `reference` (TEXT) - Paystack reference (unique)
- `tier` (TEXT) - Target tier
- `amount_kobo` (BIGINT) - Amount in kobo
- `currency` (TEXT) - 'NGN', 'USD'
- `status` (TEXT) - 'pending', 'success', 'failed', 'abandoned', 'review'
- `paystack_transaction_id` (TEXT) - Paystack transaction ID (unique)
- `verified_via` (TEXT) - 'callback', 'webhook', 'admin'
- `paid_at` (TIMESTAMPTZ)
- `fulfilled_at` (TIMESTAMPTZ)
- `raw` (JSONB) - Raw gateway response
- `created_at` (TIMESTAMPTZ)
- `updated_at` (TIMESTAMPTZ)

## AI Tables

### ai_brains
Each customer's isolated Business Brain.

**Columns:**
- `user_id` (UUID) - Foreign key to users (primary key)
- `profile` (JSONB) - Business profile data
- `memory_enabled` (BOOLEAN) - Memory enabled flag
- `allow_support` (BOOLEAN) - Support access flag
- `updated_at` (TIMESTAMPTZ)

**Trigger:** `studio_new_brain()` - Auto-creates brain on registration

### ai_agents
AI agent listings in the marketplace.

**Columns:**
- `id` (UUID) - Primary key
- `folder_id` (UUID) - Foreign key to ai_agent_folders
- `slug` (TEXT) - Unique slug
- `name` (TEXT)
- `description` (TEXT)
- `icon` (TEXT)
- `cover_url` (TEXT)
- `public_skills` (JSONB)
- `public_workflows` (JSONB)
- `capabilities` (JSONB)
- `backend_agent_id` (TEXT)
- `system_prompt` (TEXT)
- `execution_config` (JSONB)
- `studio_models` (TEXT[]) - Allowed models
- `integrations` (JSONB)
- `sales_mode` (TEXT) - 'individual', 'addon', 'exclusive', 'hidden'
- `addon_price` (BIGINT)
- `published` (BOOLEAN)
- `created_at` (TIMESTAMPTZ)
- `updated_at` (TIMESTAMPTZ)

### ai_agent_subscriptions
Customer subscriptions to agents.

**Columns:**
- `id` (UUID) - Primary key
- `user_id` (UUID) - Foreign key to users
- `agent_id` (UUID) - Foreign key to ai_agents
- `status` (TEXT) - 'pending', 'trialing', 'active', 'past_due', 'paused', 'cancelled', 'expired'
- `billing_period` (TEXT) - 'monthly', 'yearly', 'one_time'
- `price_minor` (BIGINT)
- `currency` (TEXT)
- `provider` (TEXT) - 'paystack', 'admin'
- `provider_subscription_code` (TEXT) - Paystack subscription code (unique)
- `share_brain` (BOOLEAN)
- `mcp_enabled` (BOOLEAN)
- `interview` (JSONB)
- `created_at` (TIMESTAMPTZ)
- `updated_at` (TIMESTAMPTZ)

**Unique:** (user_id, agent_id)

### ai_agent_executions
Agent execution logs.

**Columns:**
- `id` (UUID) - Primary key
- `user_id` (UUID) - Foreign key to users
- `agent_id` (UUID) - Foreign key to ai_agents
- `subscription_id` (UUID) - Foreign key to ai_agent_subscriptions
- `conversation_id` (UUID) - Foreign key to ai_conversations
- `status` (TEXT) - 'queued', 'running', 'succeeded', 'failed', 'cancelled'
- `input_tokens` (INTEGER)
- `output_tokens` (INTEGER)
- `cost_microusd` (BIGINT)
- `model` (TEXT)
- `provider` (TEXT)
- `result` (JSONB)
- `error` (TEXT)
- `idempotency_key` (TEXT)
- `created_at` (TIMESTAMPTZ)
- `updated_at` (TIMESTAMPTZ)

**Indexes:**
- `ai_turns` - (conversation_id, created_at)
- `ai_executions_user` - (user_id, created_at DESC)

**Retention:** 30 days (configurable via `ai_retention` table)

### ai_documents
Customer documents in Business Brain.

**Columns:**
- `id` (UUID) - Primary key
- `user_id` (UUID) - Foreign key to users
- `name` (TEXT)
- `body` (BYTEA) - Document content (binary)
- `status` (TEXT) - 'queued', 'processing', 'indexed', 'failed'
- `created_at` (TIMESTAMPTZ)
- `started_at` (TIMESTAMPTZ)
- `indexed_at` (TIMESTAMPTZ)

**Indexes:**
- `ai_document_queue` - (status, created_at)

**Unique:** (user_id, id)

### ai_chunks
Document chunks for search.

**Columns:**
- `user_id` (UUID) - Foreign key to users
- `document_id` (UUID) - Foreign key to ai_documents
- `position` (INTEGER) - Chunk position
- `content` (TEXT) - Chunk text content

**Primary Key:** (document_id, position)

**Indexes:**
- `ai_search` - GIN index on to_tsvector('simple', content)
- `ai_chunks_owner` - (user_id)

### ai_memories
Agent-specific memory.

**Columns:**
- `user_id` (UUID) - Foreign key to users
- `agent_id` (UUID) - Foreign key to ai_agents
- `key` (TEXT) - Memory key
- `value` (TEXT) - Memory value
- `updated_at` (TIMESTAMPTZ)

**Primary Key:** (user_id, agent_id, key)

### ai_conversations
Conversation history.

**Columns:**
- `id` (UUID) - Primary key
- `user_id` (UUID) - Foreign key to users
- `agent_id` (UUID) - Foreign key to ai_agents
- `title` (TEXT)
- `summary` (TEXT)
- `updated_at` (TIMESTAMPTZ)

**Unique:** (user_id, agent_id, id)

## MCP Tables

### mcp_connections
MCP OAuth connections.

**Columns:**
- `id` (UUID) - Primary key
- `user_id` (UUID) - Foreign key to users
- `provider` (TEXT) - 'chatgpt', 'claude', 'mcp'
- `oauth_client_id` (TEXT)
- `scopes` (TEXT[])
- `status` (TEXT) - 'active', 'revoked'
- `created_at` (TIMESTAMPTZ)
- `last_seen_at` (TIMESTAMPTZ)
- `revoked_at` (TIMESTAMPTZ)
- `account_version` (INTEGER)

### oauth_clients
OAuth client registrations.

**Columns:**
- `client_id` (TEXT) - Primary key
- `name` (TEXT)
- `redirect_uris` (TEXT[])
- `scopes` (TEXT[])
- `created_at` (TIMESTAMPTZ)

### oauth_authorization_codes
OAuth authorization codes.

**Columns:**
- `code` (TEXT) - Primary key
- `client_id` (TEXT) - Foreign key to oauth_clients
- `user_id` (UUID) - Foreign key to users
- `redirect_uri` (TEXT)
- `scopes` (TEXT[])
- `code_challenge` (TEXT)
- `expires_at` (TIMESTAMPTZ)

### oauth_refresh_tokens
OAuth refresh tokens.

**Columns:**
- `token_id` (TEXT) - Primary key
- `connection_id` (UUID) - Foreign key to mcp_connections
- `user_id` (UUID) - Foreign key to users
- `expires_at` (TIMESTAMPTZ)

## Studio Platform Tables

### studio_plans
Subscription plans for AI workspace.

**Columns:**
- `code` (TEXT) - Primary key
- `kind` (TEXT) - 'workspace', 'mcp', 'topup'
- `name` (TEXT)
- `price` (BIGINT)
- `enabled` (BOOLEAN)
- `tokens` (BIGINT)
- `days` (INTEGER)
- `agent_limit` (INTEGER)
- `plugin_limit` (INTEGER)
- `request_limit` (INTEGER)
- `execution_limit` (INTEGER)
- `rpm` (INTEGER)
- `premium` (BOOLEAN)
- `backend_model` (BOOLEAN)

### studio_passes
Active subscription passes.

**Columns:**
- `id` (UUID) - Primary key
- `user_id` (UUID) - Foreign key to users
- `kind` (TEXT) - 'workspace', 'mcp'
- `plan` (JSONB)
- `starts` (TIMESTAMPTZ)
- `ends` (TIMESTAMPTZ)
- `reference` (TEXT) - Foreign key to studio_invoices (unique)
- `requests` (INTEGER)
- `executions` (INTEGER)
- `remote_executions` (INTEGER)
- `stopped_at` (TIMESTAMPTZ)
- `cancelled_at` (TIMESTAMPTZ)
- `grace_until` (TIMESTAMPTZ)
- `created_at` (TIMESTAMPTZ)

**Indexes:**
- `studio_pass_owner` - (user_id, kind, ends)

### studio_ledger
Token/credit accounting.

**Columns:**
- `entry` (TEXT) - Primary key
- `user_id` (UUID) - Foreign key to users
- `amount` (BIGINT) - Credit amount (positive = credit, negative = debit)
- `created_at` (TIMESTAMPTZ)
- `valid_from` (TIMESTAMPTZ)
- `execution_id` (UUID) - Foreign key to ai_agent_executions
- `reason` (TEXT)

**Indexes:**
- `studio_balance` - (user_id, valid_from)

### studio_models
AI model configurations.

**Columns:**
- `id` (UUID) - Primary key
- `label` (TEXT)
- `provider` (TEXT)
- `model` (TEXT)
- `enabled` (BOOLEAN)
- `premium` (BOOLEAN)
- `input_cost` (BIGINT)
- `output_cost` (BIGINT)
- `priority` (INTEGER)
- `rpm` (INTEGER)
- `checked_at` (TIMESTAMPTZ)
- `healthy` (BOOLEAN)

**Unique:** (provider, model)

### studio_connections
Plugin OAuth connections.

**Columns:**
- `id` (UUID) - Primary key
- `user_id` (UUID) - Foreign key to users
- `provider` (TEXT)
- `account_id` (TEXT)
- `account_email` (TEXT)
- `access_token_ciphertext` (TEXT)
- `refresh_token_ciphertext` (TEXT)
- `expires_at` (TIMESTAMPTZ)
- `created_at` (TIMESTAMPTZ)

### studio_grants
Agent tool permissions.

**Columns:**
- `id` (UUID) - Primary key
- `user_id` (UUID) - Foreign key to users
- `agent_id` (UUID) - Foreign key to ai_agents
- `connection_id` (UUID) - Foreign key to studio_connections
- `channel` (TEXT)
- `created_at` (TIMESTAMPTZ)

## Admin Tables

### main_admins
Main Admin accounts.

**Columns:**
- `user_id` (UUID) - Foreign key to users (primary key)
- `permissions` (TEXT[]) - Granular permissions
- `departments` (TEXT[]) - Department assignments
- `status` (TEXT) - 'invited', 'active', 'suspended', 'revoked'
- `invitation_hash` (TEXT)
- `invitation_until` (TIMESTAMPTZ)
- `login_hash` (TEXT)
- `login_until` (TIMESTAMPTZ)
- `attempts` (INTEGER)

### audit_logs
Audit trail for sensitive operations.

**Columns:**
- `id` (UUID) - Primary key
- `actor_id` (UUID) - Foreign key to users
- `actor_email` (TEXT)
- `action` (TEXT)
- `entity_type` (TEXT)
- `entity_id` (TEXT)
- `details` (JSONB)
- `ip_address` (TEXT)
- `created_at` (TIMESTAMPTZ)

## API Token Tables

### customer_api_tokens
Customer API tokens for external access.

**Columns:**
- `id` (UUID) - Primary key
- `user_id` (UUID) - Foreign key to users
- `name` (TEXT)
- `token_hash` (TEXT) - Bcrypt hash
- `permissions` (TEXT[])
- `expires_at` (TIMESTAMPTZ)
- `last_used_at` (TIMESTAMPTZ)
- `status` (TEXT) - 'active', 'expired', 'revoked'
- `created_at` (TIMESTAMPTZ)

## Important Notes

- All private tables have RLS enabled
- RLS policies enforce user_id isolation
- Backend checks provide additional security layer
- CASCADE deletes used where appropriate
- UUID primary keys for all tables
- TIMESTAMPTZ for all timestamps
- JSONB for flexible data storage
