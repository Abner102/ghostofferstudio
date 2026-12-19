# PAYMENTS_AND_SUBSCRIPTIONS.md - Complete Payments and Subscriptions Documentation

## OVERVIEW

Ghost Offers Studio implements a comprehensive payment and subscription system with:

- **Paystack integration** for Nigerian and international payments
- **Membership tiers** (Free, VIP, VVIP)
- **AI Workspace plans** with token-based billing
- **Agent subscriptions** with Paystack plans
- **Internal billing** for workspace credits
- **Refund support**
- **Webhook verification**

## PAYMENT PROVIDER

### Paystack

**Purpose:** Primary payment processor for Nigerian and international payments

**Implementation Status:** IMPLEMENTED

**Environment Variables:**
- `PAYSTACK_SECRET_KEY` - Paystack secret key (backend only, secret)
- `PAYSTACK_PUBLIC_KEY` - Paystack public key (frontend)

**Configuration:**
- Test mode: sk_test_... / pk_test_...
- Live mode: sk_live_... / pk_live_...
- Webhook URL: `<PUBLIC_API_URL>/api/payments/webhook`
- Signature verification: HMAC-SHA512

**Currencies:**
- NGN (Nigerian Naira) - Primary
- USD (US Dollar) - Supported

**Backend Files:**
- `server/src/services/paystack.js` - Paystack integration
- `server/src/routes/payments.js` - Payment routes

**Frontend Files:**
- `client/src/pages/member/UpgradePage.jsx` - Membership upgrade UI

## MEMBERSHIP PLANS

### Plan Structure

**Table:** `membership_plans`

**Columns:**
- `tier` (TEXT) - Primary key: 'vip', 'vvip'
- `name` (TEXT) - Plan name
- `price_kobo` (BIGINT) - Price in kobo (100 kobo = 1 NGN)
- `currency` (TEXT) - Currency code (default: 'NGN')
- `tagline` (TEXT) - Marketing tagline
- `benefits` (JSONB) - Array of benefit descriptions
- `updated_at` (TIMESTAMPTZ) - Last update timestamp
- `image_url` (TEXT) - Plan image URL

### Available Plans

#### Free Tier

**Price:** Free

**Features:**
- Basic access to platform
- Free agents
- Free training content
- Limited video access

**Database:** `memberships.tier = 'free'`

#### VIP Plan

**Price:** Configurable in `membership_plans`

**Features:**
- All Free features
- VIP agents
- VIP training content
- VIP video lessons
- VIP live sessions
- Priority support

**Database:** `memberships.tier = 'vip'`

#### VVIP Plan

**Price:** Fixed (business rule, not in Paystack)

**Features:**
- All VIP features
- VVIP-specific content
- VVIP live sessions
- Premium support
- Additional benefits

**Database:** `memberships.tier = 'vvip'`

### Membership Permissions

**Table:** `membership_permissions`

**Columns:**
- `tier` (TEXT) - 'free', 'vip', 'vvip'
- `permission_key` (TEXT) - Permission identifier
- `allowed` (BOOLEAN) - Whether permission is granted
- `description` (TEXT) - Permission description
- `updated_at` (TIMESTAMPTZ) - Last update timestamp

**Primary Key:** (tier, permission_key)

### Membership Flow

**Registration Flow:**
1. User registers
2. Onboarding presents membership options
3. User selects tier (Free, VIP, VVIP)
4. If paid tier: Initiate Paystack payment
5. Payment verified via webhook or callback
6. Membership created with status 'active'
7. Agent assignments triggered (if applicable)

**Upgrade Flow:**
1. User navigates to upgrade page
2. Selects target tier
3. Payment initialized with Paystack
4. User completes payment
5. Webhook verifies payment
6. Membership tier updated
7. Agent assignments re-evaluated

## PAYMENT PROCESSING

### Payment Initialization

**Endpoint:** `POST /api/payments/initialize`

**Request:**
```json
{
  "tier": "vip",
  "amount": 50000,
  "currency": "NGN"
}
```

**Response:**
```json
{
  "reference": "paystack_reference",
  "authorization_url": "https://checkout.paystack.co/...",
  "access_code": "access_code"
}
```

**Backend File:** `server/src/routes/payments.js`

### Payment Verification

**Endpoint:** `POST /api/payments/verify`

**Request:**
```json
{
  "reference": "paystack_reference"
}
```

**Response:**
```json
{
  "status": "success",
  "amount": 50000,
  "currency": "NGN"
}
```

**Verification Methods:**
- Callback (after payment completion)
- Webhook (server-to-server)
- Manual (admin review)

### Payment Webhook

**Endpoint:** `POST /api/payments/webhook`

**Verification:**
- HMAC-SHA512 signature verification
- Signature in `x-paystack-signature` header
- Secret: `PAYSTACK_SECRET_KEY`

**Events:**
- `charge.success` - Payment successful
- `charge.failed` - Payment failed
- `transfer.success` - Transfer successful
- `transfer.failed` - Transfer failed

**Payload:**
```json
{
  "event": "charge.success",
  "data": {
    "reference": "payment_reference",
    "amount": 50000,
    "currency": "NGN",
    "status": "success",
    "transaction": 1234567890,
    "customer": {
      "email": "customer@example.com"
    }
  }
}
```

**Duplicate Prevention:**
- Reference uniqueness in database
- Idempotency checks
- Status tracking

### Payment Records

**Table:** `payments`

**Columns:**
- `id` (UUID) - Primary key
- `user_id` (UUID) - Foreign key to users
- `reference` (TEXT) - Paystack reference (unique)
- `tier` (TEXT) - Target tier: 'vip', 'vvip'
- `amount_kobo` (BIGINT) - Amount in kobo
- `currency` (TEXT) - Currency (default: 'NGN')
- `status` (TEXT) - 'pending', 'success', 'failed', 'abandoned', 'review'
- `paystack_transaction_id` (TEXT) - Paystack transaction ID (unique)
- `channel` (TEXT) - Payment channel
- `gateway_response` (TEXT) - Gateway response data
- `verified_via` (TEXT) - 'callback', 'webhook', 'admin'
- `review_reason` (TEXT) - Reason for review status
- `paid_at` (TIMESTAMPTZ) - Payment timestamp
- `fulfilled_at` (TIMESTAMPTZ) - Fulfillment timestamp
- `raw` (JSONB) - Raw gateway response
- `created_at` (TIMESTAMPTZ) - Creation timestamp
- `updated_at` (TIMESTAMPTZ) - Last update timestamp

**Indexes:**
- `payments_user_idx` - (user_id, created_at DESC)

## AI WORKSPACE PLANS

### Global payment enforcement

The Super Admin Subscription Management page includes a persisted **Subscription & Payment Control** setting. Its authoritative value is read by the server's Workspace checkout service. When enabled, Workspace plan purchases use Paystack and are activated only after trusted transaction verification. When disabled, Basic, Pro and Premium selections create a time-limited promotional Workspace pass without initiating Paystack or recording a paid invoice. Each pass still uses the chosen plan's agent assignments, model tier, usage limits and permissions.

Promotional subscriptions are grandfathered through their existing expiry if enforcement is re-enabled; the next selection or renewal requires payment. This policy preserves current sessions and workspaces. Super Admins can see active promotional accounts and the setting change audit log. Promotional access is distinguished on `studio_passes.access_source`; setting history is recorded in `studio_payment_control_audit`.

### Plan Structure

**Table:** `studio_plans`

**Columns:**
- `code` (TEXT) - Plan code (primary key)
- `kind` (TEXT) - 'workspace', 'mcp', 'topup'
- `name` (TEXT) - Plan name
- `price` (BIGINT) - Plan price
- `enabled` (BOOLEAN) - Enabled status
- `tokens` (BIGINT) - Token allocation
- `days` (INTEGER) - Plan duration (default: 30)
- `agent_limit` (INTEGER) - Agent limit (default: 5)
- `plugin_limit` (INTEGER) - Plugin limit (default: 10)
- `request_limit` (INTEGER) - Request limit (default: 5000)
- `execution_limit` (INTEGER) - Execution limit (default: 500)
- `rpm` (INTEGER) - Requests per minute (default: 30)
- `premium` (BOOLEAN) - Premium flag
- `backend_model` (BOOLEAN) - Backend model flag
- `request_cost` (INTEGER) - Request cost
- `tool_cost` (INTEGER) - Tool cost
- `storage_cost` (INTEGER) - Storage cost
- `options` (JSONB) - Plan options
- `archived` (BOOLEAN) - Archived flag

### Available Workspace Plans

#### Basic Plan

**Code:** `basic`

**Price:** $1,900 USD

**Features:**
- 2 agents
- 500,000 tokens
- 2 plugins
- 50 GB storage
- Standard support
- Basic workflows

**Currency:** USD

#### Pro Plan

**Code:** `pro`

**Price:** $4,900 USD

**Features:**
- 5 agents
- 2,000,000 tokens
- 10 plugins
- 250 GB storage
- Priority support
- Advanced workflows
- Priority processing

**Currency:** USD
**Premium:** true

#### Premium Plan

**Code:** `premium`

**Price:** $9,900 USD

**Features:**
- 10 agents
- 5,000,000 tokens
- 25 plugins
- 1000 GB storage
- Premium support
- Advanced workflows
- Premium support

**Currency:** USD
**Premium:** true

### MCP Plans

#### Remote Plan

**Code:** `remote`

**Kind:** `mcp`

**Price:** Free (included with workspace)

**Features:**
- MCP access
- ChatGPT integration
- Claude integration

#### Remote Plus Plan

**Code:** `remote-plus`

**Kind:** `mcp`

**Price:** Free (included with premium workspace)

**Features:**
- Enhanced MCP access
- Additional tools
- Priority processing

### Top-Up Plan

**Code:** `refill`

**Kind:** `topup`

**Price:** Configurable

**Features:**
- 100,000 tokens
- One-time purchase
- No expiry

## AGENT SUBSCRIPTIONS

### Subscription Structure

**Table:** `ai_agent_subscriptions`

**Columns:**
- `id` (UUID) - Primary key
- `user_id` (UUID) - Foreign key to users
- `agent_id` (UUID) - Foreign key to ai_agents
- `status` (TEXT) - 'pending', 'trialing', 'active', 'past_due', 'paused', 'cancelled', 'expired'
- `execution_status` (TEXT) - 'needs_setup', 'configured', 'active', 'paused'
- `billing_period` (TEXT) - 'monthly', 'yearly', 'one_time'
- `price_minor` (BIGINT) - Price in minor units
- `currency` (TEXT) - Currency code
- `current_period_start` (TIMESTAMPTZ) - Period start
- `current_period_end` (TIMESTAMPTZ) - Period end
- `cancel_at_period_end` (BOOLEAN) - Cancel at period end flag
- `provider` (TEXT) - 'paystack', 'admin'
- `provider_customer_code` (TEXT) - Provider customer code
- `provider_subscription_code` (TEXT) - Provider subscription code (unique)
- `provider_cancel_token` (TEXT) - Provider cancel token
- `cancelled_at` (TIMESTAMPTZ) - Cancellation timestamp
- `plan_assignment` (BOOLEAN) - Plan assignment flag
- `payment_id` (UUID) - Foreign key to agent_billing_records
- `server_model` (TEXT) - Server model
- `chosen_model` (UUID) - Foreign key to studio_models
- `share_brain` (BOOLEAN) - Share brain flag
- `mcp_enabled` (BOOLEAN) - MCP enabled flag
- `interview` (JSONB) - Interview data
- `created_at` (TIMESTAMPTZ) - Creation timestamp
- `updated_at` (TIMESTAMPTZ) - Last update timestamp

**Unique:** (user_id, agent_id)

### Agent Billing Records

**Table:** `agent_billing_records`

**Columns:**
- `id` (UUID) - Primary key
- `user_id` (UUID) - Foreign key to users
- `agent_id` (UUID) - Foreign key to ai_agents
- `subscription_id` (UUID) - Foreign key to ai_agent_subscriptions
- `reference` (TEXT) - Payment reference (unique)
- `provider_reference` (TEXT) - Provider reference (unique)
- `billing_kind` (TEXT) - 'initial', 'renewal', 'one_time'
- `amount_minor` (BIGINT) - Amount in minor units
- `currency` (TEXT) - Currency code
- `status` (TEXT) - 'pending', 'paid', 'failed', 'review', 'refunded'
- `verified_via` (TEXT) - 'callback', 'webhook'
- `gateway_response` (TEXT) - Gateway response
- `raw` (JSONB) - Raw response
- `paid_at` (TIMESTAMPTZ) - Payment timestamp
- `checkout_period` (TEXT) - Checkout period
- `is_addon` (BOOLEAN) - Add-on flag
- `created_at` (TIMESTAMPTZ) - Creation timestamp
- `updated_at` (TIMESTAMPTZ) - Last update timestamp

**Indexes:**
- `agent_billing_user_idx` - (user_id, created_at DESC)
- `agent_billing_subscription_idx` - (subscription_id, paid_at DESC)

## REFUNDS

### Refund Process

**Status:** IMPLEMENTED

**Endpoint:** `POST /api/admin/payments/:id/refund`

**Flow:**
1. Admin initiates refund
2. Paystack refund API called
3. Payment status updated to 'refunded'
4. Ledger updated (credit)
5. Agent subscription cancelled (if applicable)
6. User notified

**Refund Status Tracking:**
- `payments.status` - 'refunded'
- `agent_billing_records.status` - 'refunded'
- `studio_invoices.refund_status` - Refund status

## CURRENCY HANDLING

### Supported Currencies

- **NGN** (Nigerian Naira) - Primary for memberships
- **USD** (US Dollar) - For workspace plans

### Currency Conversion

**Status:** NOT IMPLEMENTED

**Planned:** Automatic currency conversion for international payments

### Amount Units

- **Kobo** - For NGN (100 kobo = 1 NGN)
- **Minor** - For USD (100 minor = 1 USD)
- **Micro-USD** - For AI costs (1 micro-USD = 0.000001 USD)

## WEBHOOKS

### Paystack Webhook

**Verification:** HMAC-SHA512

**Events Handled:**
- charge.success
- charge.failed
- transfer.success
- transfer.failed

**Processing:**
1. Signature verification
2. Duplicate check
3. Status update
4. Membership activation
5. Agent subscription activation
6. Email notification

### Resend Webhook

**Verification:** Svix

**Events Handled:**
- email.sent
- email.delivered
- email.delivery_delayed
- email.bounced
- email.complained
- email.failed

**Processing:**
1. Signature verification
2. Event deduplication
3. Status update
4. Suppression list update
5. Campaign status update

## RENEWALS

### Membership Renewals

**Status:** NOT IMPLEMENTED

**Planned:** Automatic membership renewals via Paystack subscriptions

### Agent Subscription Renewals

**Status:** PARTIALLY IMPLEMENTED

**Implementation:**
- Paystack subscription codes configured
- Webhook handles renewals
- Period tracking in `current_period_start/end`

**Missing:**
- Automatic renewal notifications
- Failed renewal handling
- Dunning process

## UPGRADES

### Membership Upgrades

**Flow:**
1. User navigates to upgrade page
2. Selects higher tier
3. Payment difference calculated
4. Paystack payment initialized
5. Payment verified
6. Membership tier updated
7. Agent assignments re-evaluated
8. User notified

### Downgrades

**Status:** NOT IMPLEMENTED

**Planned:** Pro-rated refunds for downgrades

## CANCELLATIONS

### Membership Cancellation

**Status:** NOT IMPLEMENTED

**Planned:** Membership cancellation with prorated refund

### Agent Subscription Cancellation

**Flow:**
1. User requests cancellation
2. `cancel_at_period_end` set to true
3. Access continues until period end
4. Provider cancel token used (if Paystack)
5. Status changed to 'cancelled'
6. User notified

### Workspace Pass Cancellation

**Flow:**
1. User requests cancellation
2. `cancelled_at` timestamp set
3. Access continues until `ends` or `grace_until`
4. No automatic refund
5. User notified

## ADD-ONS

### Agent Add-Ons

**Status:** PARTIALLY IMPLEMENTED

**Database Support:**
- `ai_agents.sales_mode` - 'individual', 'addon', 'exclusive', 'hidden'
- `ai_agents.addon_price` - Add-on price
- `agent_billing_records.is_addon` - Add-on flag

**Missing:**
- Add-on purchase flow
- Add-on billing integration

## AI CREDITS

### Credit System

**Table:** `studio_ledger`

**Credit Types:**
- Purchase credits
- Reserve credits (before execution)
- Settle credits (after execution)
- Recover credits (on failure)
- Refund credits

### Credit Calculation

**Formula:**
```
cost = (input_tokens * input_cost_per_million / 1_000_000) +
      (output_tokens * output_cost_per_million / 1_000_000)
```

**Units:** micro-USD (1 micro-USD = 0.000001 USD)

### Exhaustion Handling

**Flow:**
1. Balance checked before execution
2. If insufficient: reject execution
3. User notified
4. Option to purchase top-up
5. Grace period not implemented

## AFFILIATE COMMISSIONS

**Status:** NOT IMPLEMENTED

**Planned:**
- Affiliate registration
- Referral tracking
- Commission calculation
- Commission payout
- Withdrawal management

## TESTING

### Payment Testing

**Test Mode:**
- Use test API keys
- Test card numbers provided by Paystack
- Webhook testing via Paystack dashboard

**Test Cards:**
- Success: 4084084084084081
- Fail: 5060666666666666

### Webhook Testing

**Tools:**
- Paystack webhook tester
- Local tunnel (ngrok) for local testing
- Signature verification testing

## SECURITY

### Webhook Verification

**Paystack:** HMAC-SHA512
- Secret: `PAYSTACK_SECRET_KEY`
- Header: `x-paystack-signature`
- Reject invalid signatures

**Resend:** Svix
- Secret: `RESEND_WEBHOOK_SECRET`
- Signature verification built-in
- Reject invalid signatures

### Duplicate Prevention

**Reference Uniqueness:**
- Database unique constraints
- Idempotency checks
- Status tracking

### Amount Verification

**Paystack:**
- Verify amount matches expected
- Verify currency matches expected
- Reject mismatches

## KNOWN LIMITATIONS

1. **No automatic membership renewals**
2. **No automatic agent subscription renewals**
3. **No downgrade support**
4. **No currency conversion**
5. **No prorated refunds**
6. **No affiliate programme**
7. **No dunning process**
8. **No grace period for credit exhaustion**
