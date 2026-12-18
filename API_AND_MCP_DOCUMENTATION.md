# API_AND_MCP_DOCUMENTATION.md - Complete API and MCP Documentation

## OVERVIEW

Ghost Offers Studio provides a comprehensive REST API for the frontend application and an OAuth 2.0 with PKCE compliant MCP (Managed Conversation Platform) integration for external AI platforms like ChatGPT and Claude.

## AUTHENTICATION

### JWT Authentication

**Header:** `Authorization: Bearer {token}`

**Token Structure:**
```json
{
  "sub": "user_id",
  "v": "token_version",
  "sid": "session_id"
}
```

**Token Expiration:**
- Main Admin: 8 hours
- Regular users: 7 days (configurable via JWT_EXPIRES_IN)

**Session Tracking:**
- Sessions stored in `web_sessions` table
- Session ID included in token
- Last seen tracking (updated every 60 seconds)
- Individual session revocation

**Token Version:**
- Incremented on password change
- Allows revocation of all tokens
- Checked on every request

### API Token Authentication

**Header:** `Authorization: Bearer {api_token}`

**Purpose:** External API access for customers

**Token Structure:**
- 64-character random string
- First 8 characters shown as prefix
- Full token only shown once at creation
- Hashed with bcrypt before storage

**Permissions:**
- `read:profile` - Read customer profile
- `read:brain` - Read Business Brain
- `write:brain` - Write to Business Brain
- `read:agents` - Read agent subscriptions
- `execute:agents` - Execute agents
- `read:subscriptions` - Read subscription status

**Middleware:** `requireApiToken` in `server/src/routes/api-tokens.js`

## PUBLIC API ROUTES

### Authentication Routes

**File:** `server/src/routes/auth.js`

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| POST | `/api/auth/register` | Register new user | None |
| POST | `/api/auth/login` | Login with email/password | None |
| POST | `/api/auth/logout` | Logout current session | JWT |
| GET | `/api/auth/me` | Get current user | JWT |
| DELETE | `/api/auth/sessions/current` | Revoke current session | JWT |
| DELETE | `/api/auth/sessions/all` | Revoke all sessions | JWT |
| POST | `/api/auth/password` | Change password | JWT |
| POST | `/api/auth/reset-password` | Request password reset | None |
| POST | `/api/auth/reset-password/:token` | Complete password reset | None |

### Public Routes

**File:** `server/src/routes/public.js`

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| GET | `/api/public/features` | Get feature cards | None |
| GET | `/api/public/programs` | Get published programs | None |
| GET | `/api/public/program/:slug` | Get program details | None |
| GET | `/api/public/agents` | Get published agents | None |

## MEMBER API ROUTES

### Member Routes

**File:** `server/src/routes/member.js`

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| GET | `/api/member` | Get member profile | JWT |
| PUT | `/api/member` | Update member profile | JWT |
| GET | `/api/member/membership` | Get membership status | JWT |
| POST | `/api/member/upgrade` | Initiate membership upgrade | JWT |
| GET | `/api/member/programs` | Get enrolled programs | JWT |
| POST | `/api/member/programs/:id/enroll` | Enroll in program | JWT |
| GET | `/api/member/progress` | Get learning progress | JWT |
| PUT | `/api/member/progress` | Update learning progress | JWT |
| GET | `/api/member/questions` | Get member questions | JWT |
| POST | `/api/member/questions` | Submit question | JWT |
| GET | `/api/member/assignments` | Get assignments | JWT |
| POST | `/api/member/assignments/:id/submit` | Submit assignment | JWT |
| GET | `/api/member/notifications` | Get notifications | JWT |
| PUT | `/api/member/notifications/:id/read` | Mark notification read | JWT |

### Business Brain Routes

**File:** `server/src/routes/brains.js`

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| GET | `/api/brains` | Get brain profile | JWT |
| PUT | `/api/brains` | Update brain profile | JWT |
| POST | `/api/brains/documents` | Upload document | JWT |
| GET | `/api/brains/documents` | List documents | JWT |
| GET | `/api/brains/documents/:id` | Get document | JWT |
| DELETE | `/api/brains/documents/:id` | Delete document | JWT |
| GET | `/api/brains/search` | Search brain | JWT |
| GET | `/api/brains/memory` | List memory | JWT |
| PUT | `/api/brains/memory/:key` | Set memory | JWT |
| DELETE | `/api/brains/memory/:key` | Delete memory | JWT |

### Agent Routes

**File:** `server/src/routes/studio.js`

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| GET | `/api/studio/agents` | Get available agents | JWT |
| GET | `/api/studio/agents/:slug` | Get agent details | JWT |
| POST | `/api/studio/agents/:slug/subscribe` | Subscribe to agent | JWT |
| GET | `/api/studio/subscriptions` | Get subscriptions | JWT |
| GET | `/api/studio/subscriptions/:id` | Get subscription details | JWT |
| DELETE | `/api/studio/subscriptions/:id` | Cancel subscription | JWT |
| POST | `/api/studio/subscriptions/:id/setup` | Complete agent setup | JWT |
| GET | `/api/studio/subscriptions/:id/credentials` | Get BYOK credentials | JWT |
| PUT | `/api/studio/subscriptions/:id/credentials` | Set BYOK credentials | JWT |
| POST | `/api/studio/subscriptions/:id/execute` | Execute agent | JWT |
| GET | `/api/studio/subscriptions/:id/executions` | Get execution history | JWT |
| GET | `/api/studio/subscriptions/:id/executions/:id` | Get execution details | JWT |
| DELETE | `/api/studio/subscriptions/:id/executions/:id` | Cancel execution | JWT |
| GET | `/api/studio/subscriptions/:id/conversations` | Get conversations | JWT |
| GET | `/api/studio/subscriptions/:id/conversations/:id` | Get conversation | JWT |
| GET | `/api/studio/plugins` | Get available plugins | JWT |
| GET | `/api/studio/connections` | Get plugin connections | JWT |
| POST | `/api/studio/connections/:provider/authorize` | Initiate OAuth | JWT |
| GET | `/api/studio/connections/:provider/callback` | OAuth callback | JWT |
| DELETE | `/api/studio/connections/:id` | Revoke connection | JWT |
| GET | `/api/studio/grants` | Get agent grants | JWT |
| POST | `/api/studio/grants` | Create grant | JWT |
| DELETE | `/api/studio/grants/:id` | Revoke grant | JWT |
| GET | `/api/studio/plans` | Get available plans | JWT |
| POST | `/api/studio/plans/:code/purchase` | Purchase plan | JWT |
| GET | `/api/studio/passes` | Get active passes | JWT |
| GET | `/api/studio/ledger` | Get ledger entries | JWT |

### API Token Routes

**File:** `server/src/routes/api-tokens.js`

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| GET | `/api/member/api-tokens` | List API tokens | JWT |
| GET | `/api/member/api-tokens/:id` | Get token details | JWT |
| POST | `/api/member/api-tokens` | Create API token | JWT |
| POST | `/api/member/api-tokens/:id/revoke` | Revoke API token | JWT |
| POST | `/api/member/api-tokens/admin/mark-expired` | Mark expired tokens | JWT (Admin) |

### Command Centre Routes

**File:** `server/src/routes/command-centre.js`

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| GET | `/api/command-centre` | Get command centre data | JWT |
| POST | `/api/command-centre/execute` | Execute command | JWT |

## ADMIN API ROUTES

### Super Admin Routes

**File:** `server/src/routes/admin.js`

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| GET | `/api/admin/people` | List users | Super Admin |
| GET | `/api/admin/people/:id` | Get user details | Super Admin |
| PUT | `/api/admin/people/:id` | Update user | Super Admin |
| DELETE | `/api/admin/people/:id` | Delete user | Super Admin |
| POST | `/api/admin/people/:id/activate` | Activate user | Super Admin |
| POST | `/api/admin/people/:id/deactivate` | Deactivate user | Super Admin |
| POST | `/api/admin/people/:id/reset-password` | Reset password | Super Admin |
| GET | `/api/admin/payments` | List payments | Super Admin |
| GET | `/api/admin/payments/:id` | Get payment details | Super Admin |
| POST | `/api/admin/payments/:id/verify` | Verify payment | Super Admin |
| POST | `/api/admin/payments/:id/refund` | Refund payment | Super Admin |
| GET | `/api/admin/memberships` | List memberships | Super Admin |
| PUT | `/api/admin/memberships/:id` | Update membership | Super Admin |
| GET | `/api/admin/programs` | List programs | Super Admin |
| POST | `/api/admin/programs` | Create program | Super Admin |
| PUT | `/api/admin/programs/:id` | Update program | Super Admin |
| DELETE | `/api/admin/programs/:id` | Delete program | Super Admin |
| GET | `/api/admin/sessions` | List live sessions | Super Admin |
| POST | `/api/admin/sessions` | Create session | Super Admin |
| PUT | `/api/admin/sessions/:id` | Update session | Super Admin |
| DELETE | `/api/admin/sessions/:id` | Delete session | Super Admin |
| GET | `/api/admin/videos` | List videos | Super Admin |
| POST | `/api/admin/videos` | Upload video | Super Admin |
| PUT | `/api/admin/videos/:id` | Update video | Super Admin |
| DELETE | `/api/admin/videos/:id` | Delete video | Super Admin |
| GET | `/api/admin/resources` | List resources | Super Admin |
| POST | `/api/admin/resources` | Upload resource | Super Admin |
| PUT | `/api/admin/resources/:id` | Update resource | Super Admin |
| DELETE | `/api/admin/resources/:id` | Delete resource | Super Admin |
| GET | `/api/admin/assignments` | List assignments | Super Admin |
| POST | `/api/admin/assignments` | Create assignment | Super Admin |
| PUT | `/api/admin/assignments/:id` | Update assignment | Super Admin |
| DELETE | `/api/admin/assignments/:id` | Delete assignment | Super Admin |
| GET | `/api/admin/questions` | List questions | Super Admin |
| POST | `/api/admin/questions/:id/answer` | Answer question | Super Admin |

### Main Admin Routes

**File:** `server/src/routes/main-admin.js`

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| GET | `/api/main-admin/team` | List team members | Main Admin |
| POST | `/api/main-admin/team/invite` | Invite team member | Main Admin |
| PUT | `/api/main-admin/team/:id` | Update team member | Main Admin |
| DELETE | `/api/main-admin/team/:id` | Remove team member | Main Admin |
| POST | `/api/main-admin/team/:id/suspend` | Suspend team member | Main Admin |
| POST | `/api/main-admin/team/:id/activate` | Activate team member | Main Admin |

### Admin Feature Routes

**File:** `server/src/routes/admin-feature-cards.js`

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| GET | `/api/admin/feature-cards` | List feature cards | Super Admin |
| POST | `/api/admin/feature-cards` | Create feature card | Super Admin |
| PUT | `/api/admin/feature-cards/:id` | Update feature card | Super Admin |
| DELETE | `/api/admin/feature-cards/:id` | Delete feature card | Super Admin |

### Admin Announcement Routes

**File:** `server/src/routes/admin-announcements.js`

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| GET | `/api/admin/announcements` | List announcements | Super Admin |
| POST | `/api/admin/announcements` | Create announcement | Super Admin |
| PUT | `/api/admin/announcements/:id` | Update announcement | Super Admin |
| DELETE | `/api/admin/announcements/:id` | Delete announcement | Super Admin |
| POST | `/api/admin/announcements/:id/publish` | Publish announcement | Super Admin |
| POST | `/api/admin/announcements/:id/send` | Send announcement | Super Admin |

### Admin Campaign Routes

**File:** `server/src/routes/admin-campaigns.js`

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| GET | `/api/admin/campaigns` | List campaigns | Super Admin |
| POST | `/api/admin/campaigns` | Create campaign | Super Admin |
| PUT | `/api/admin/campaigns/:id` | Update campaign | Super Admin |
| DELETE | `/api/admin/campaigns/:id` | Delete campaign | Super Admin |
| POST | `/api/admin/campaigns/:id/schedule` | Schedule campaign | Super Admin |
| POST | `/api/admin/campaigns/:id/pause` | Pause campaign | Super Admin |
| POST | `/api/admin/campaigns/:id/resume` | Resume campaign | Super Admin |
| POST | `/api/admin/campaigns/:id/cancel` | Cancel campaign | Super Admin |
| GET | `/api/admin/campaigns/:id/recipients` | Get campaign recipients | Super Admin |

### Admin CMS Routes

**File:** `server/src/routes/admin-cms.js`

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| GET | `/api/admin/cms/settings` | Get website settings | Super Admin |
| PUT | `/api/admin/cms/settings/:key` | Update setting | Super Admin |
| POST | `/api/admin/cms/publish` | Publish draft | Super Admin |
| GET | `/api/admin/cms/versions` | Get version history | Super Admin |
| POST | `/api/admin/cms/restore` | Restore version | Super Admin |
| GET | `/api/admin/cms/media` | List media assets | Super Admin |
| POST | `/api/admin/cms/media` | Upload media | Super Admin |
| DELETE | `/api/admin/cms/media/:id` | Delete media | Super Admin |

### Admin Content Routes

**File:** `server/src/routes/admin-content.js`

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| GET | `/api/admin/content/series` | List content series | Super Admin |
| POST | `/api/admin/content/series` | Create series | Super Admin |
| PUT | `/api/admin/content/series/:id` | Update series | Super Admin |
| DELETE | `/api/admin/content/series/:id` | Delete series | Super Admin |
| GET | `/api/admin/content/videos` | List content videos | Super Admin |
| POST | `/api/admin/content/videos` | Create video | Super Admin |
| PUT | `/api/admin/content/videos/:id` | Update video | Super Admin |
| DELETE | `/api/admin/content/videos/:id` | Delete video | Super Admin |
| POST | `/api/admin/content/videos/:id/publish` | Publish video | Super Admin |
| POST | `/api/admin/content/videos/:id/unpublish` | Unpublish video | Super Admin |

### Admin Ghost AI Routes

**File:** `server/src/routes/admin-ghost-ai.js`

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| GET | `/api/admin/ghost-ai/folders` | List agent folders | Super Admin |
| POST | `/api/admin/ghost-ai/folders` | Create folder | Super Admin |
| PUT | `/api/admin/ghost-ai/folders/:id` | Update folder | Super Admin |
| DELETE | `/api/admin/ghost-ai/folders/:id` | Delete folder | Super Admin |
| GET | `/api/admin/ghost-ai/agents` | List agents | Super Admin |
| POST | `/api/admin/ghost-ai/agents` | Create agent | Super Admin |
| PUT | `/api/admin/ghost-ai/agents/:id` | Update agent | Super Admin |
| DELETE | `/api/admin/ghost-ai/agents/:id` | Delete agent | Super Admin |
| POST | `/api/admin/ghost-ai/agents/:id/publish` | Publish agent | Super Admin |
| POST | `/api/admin/ghost-ai/agents/:id/unpublish` | Unpublish agent | Super Admin |
| GET | `/api/admin/ghost-ai/agents/:id/questionnaire` | Get questionnaire | Super Admin |
| PUT | `/api/admin/ghost-ai/agents/:id/questionnaire` | Update questionnaire | Super Admin |
| POST | `/api/admin/ghost-ai/agents/:id/files` | Upload file | Super Admin |
| DELETE | `/api/admin/ghost-ai/agents/:id/files/:id` | Delete file | Super Admin |

### Admin Live Routes

**File:** `server/src/routes/admin-live.js`

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| GET | `/api/admin/live/rooms` | List live rooms | Super Admin |
| PUT | `/api/admin/live/rooms/:key` | Update live room | Super Admin |

### Admin Video Routes

**File:** `server/src/routes/admin-videos.js`

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| GET | `/api/admin/videos/programs` | List program videos | Super Admin |
| POST | `/api/admin/videos/programs` | Create program video | Super Admin |
| PUT | `/api/admin/videos/programs/:id` | Update program video | Super Admin |
| DELETE | `/api/admin/videos/programs/:id` | Delete program video | Super Admin |

### Admin Studio Routes

**File:** `server/src/routes/AdminStudio.jsx` (frontend) / `server/src/routes/studio.js` (backend)

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| GET | `/api/admin/studio/models` | List AI models | Super Admin |
| POST | `/api/admin/studio/models` | Create model | Super Admin |
| PUT | `/api/admin/studio/models/:id` | Update model | Super Admin |
| DELETE | `/api/admin/studio/models/:id` | Delete model | Super Admin |
| GET | `/api/admin/studio/plans` | List studio plans | Super Admin |
| POST | `/api/admin/studio/plans` | Create plan | Super Admin |
| PUT | `/api/admin/studio/plans/:code` | Update plan | Super Admin |
| DELETE | `/api/admin/studio/plans/:code` | Delete plan | Super Admin |
| GET | `/api/admin/studio/plugins` | List plugins | Super Admin |
| PUT | `/api/admin/studio/plugins/:provider` | Update plugin | Super Admin |
| GET | `/api/admin/studio/feedback` | List feedback | Super Admin |
| GET | `/api/admin/studio/requests` | List requests | Super Admin |
| POST | `/api/admin/studio/requests/:id/reply` | Reply to request | Super Admin |

### Admin System Routes

**File:** `server/src/routes/admin.js` (system section)

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| GET | `/api/admin/notifications` | List notifications | Super Admin |
| POST | `/api/admin/notifications` | Create notification | Super Admin |
| PUT | `/api/admin/notifications/:id` | Update notification | Super Admin |
| DELETE | `/api/admin/notifications/:id` | Delete notification | Super Admin |
| GET | `/api/admin/feature-settings` | List feature settings | Super Admin |
| PUT | `/api/admin/feature-settings/:key` | Update feature setting | Super Admin |
| GET | `/api/admin/audit-logs` | List audit logs | Super Admin |
| GET | `/api/admin/email-logs` | List email logs | Super Admin |

### Admin YouTube Routes

**File:** `server/src/routes/youtube-live.js`

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| GET | `/api/admin/youtube-live` | List YouTube sessions | Super Admin |
| POST | `/api/admin/youtube-live` | Create YouTube session | Super Admin |
| PUT | `/api/admin/youtube-live/:id` | Update YouTube session | Super Admin |
| DELETE | `/api/admin/youtube-live/:id` | Delete YouTube session | Super Admin |

## PAYMENT ROUTES

**File:** `server/src/routes/payments.js`

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| POST | `/api/payments/initialize` | Initialize payment | JWT |
| POST | `/api/payments/verify` | Verify payment | JWT |
| POST | `/api/payments/webhook` | Paystack webhook | None (signature verified) |

## MCP OAUTH ROUTES

**File:** `server/src/routes/oauth-mcp.js`

### OAuth 2.0 with PKCE Flow

**RFC 9728 Compliant**

#### Metadata Endpoints

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| GET | `/mcp/.well-known/oauth-authorization-server` | OAuth metadata | None |
| GET | `/mcp/.well-known/openid-configuration` | OpenID configuration | None |

#### Authorization Endpoint

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| GET | `/mcp/authorize` | Authorization page | None (session via cookie) |
| POST | `/mcp/authorize` | Process authorization | None (session via cookie) |

#### Token Endpoint

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| POST | `/mcp/token` | Exchange code for token | None (client authentication) |

#### Revocation Endpoint

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| POST | `/mcp/revoke` | Revoke token | None (client authentication) |

#### API Endpoints

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| GET | `/api/mcp/openai` | OpenAI MCP endpoint | Bearer token |
| GET | `/api/mcp/claude` | Claude MCP endpoint | Bearer token |

### OAuth Scopes

| Scope | Description |
|-------|-------------|
| `brain:read` | Read Business Brain documents |
| `brain:write` | Write to Business Brain (add documents, update memory) |
| `tools:read` | List available tools |
| `tools:execute` | Execute tools |

### Token Types

**Access Token:**
- Resource-bound to MCP endpoint
- Lifetime: 900 seconds (configurable via MCP_ACCESS_TOKEN_SECONDS)
- Used for API calls

**Refresh Token:**
- Lifetime: 30 days (configurable via MCP_REFRESH_TOKEN_DAYS)
- Used to obtain new access tokens
- Can be rotated

### Token Security

**Features:**
- PKCE S256 for authorization code flow
- Resource-bound tokens (cannot be used across endpoints)
- Token version tracking
- Account version tracking
- Revocation support

### MCP Connection Management

**Storage:** `mcp_connections` table

**Columns:**
- `id` (UUID) - Primary key
- `user_id` (UUID) - Foreign key to users
- `provider` (TEXT) - 'chatgpt', 'claude', 'mcp'
- `oauth_client_id` (TEXT) - OAuth client ID
- `scopes` (TEXT[]) - Granted scopes
- `status` (TEXT) - 'active', 'revoked'
- `created_at` (TIMESTAMPTZ) - Creation timestamp
- `last_seen_at` (TIMESTAMPTZ) - Last seen timestamp
- `revoked_at` (TIMESTAMPTZ) - Revocation timestamp
- `account_version` (INTEGER) - Account version

**OAuth Clients:** `oauth_clients` table

**Authorization Codes:** `oauth_authorization_codes` table

**Refresh Tokens:** `oauth_refresh_tokens` table

## REQUEST/RESPONSE FORMATS

### Success Response

```json
{
  "success": true,
  "data": { ... }
}
```

### Error Response

```json
{
  "error": "Error message",
  "details": { ... }
}
```

### HTTP Status Codes

| Code | Description |
|------|-------------|
| 200 | Success |
| 201 | Created |
| 204 | No Content |
| 400 | Bad Request |
| 401 | Unauthorized |
| 403 | Forbidden |
| 404 | Not Found |
| 409 | Conflict |
| 422 | Validation Error |
| 429 | Rate Limit Exceeded |
| 500 | Internal Server Error |

### Validation Errors

```json
{
  "error": "Validation failed",
  "details": {
    "field": "error message"
  }
}
```

## RATE LIMITING

### Default Limits

- API: 300 requests per minute
- Upload: 20 uploads per minute
- MCP: 120 requests per minute

### Rate Limit Headers

```
X-RateLimit-Limit: 300
X-RateLimit-Remaining: 299
X-RateLimit-Reset: 1234567890
```

### Rate Limit Error

```json
{
  "error": "Rate limit exceeded",
  "details": {
    "limit": 300,
    "remaining": 0,
    "reset": 1234567890
  }
}
```

## CUSTOMER IDENTITY VERIFICATION

### JWT Verification

**Middleware:** `requireAuth` in `server/src/middleware/auth.js`

**Process:**
1. Extract token from Authorization header
2. Verify JWT signature with JWT_SECRET
3. Check token version against user's current token_version
4. Check session validity (if session_id present)
5. Load user from database
6. Attach user to request object

### API Token Verification

**Middleware:** `requireApiToken` in `server/src/routes/api-tokens.js`

**Process:**
1. Extract token from Authorization header
2. Hash token with bcrypt
3. Compare against stored hashes
4. Check token status (active, not expired, not revoked)
5. Check permissions
6. Check resource authorization
7. Attach customer to request object

### MCP Token Verification

**Middleware:** In `server/src/routes/oauth-mcp.js`

**Process:**
1. Extract token from Authorization header
2. Verify JWT signature with MCP_TOKEN_SECRET
3. Check resource binding (endpoint match)
4. Check account version
5. Load connection from database
6. Load user from connection
7. Attach user to request object

## SUBSCRIPTION VERIFICATION

### Membership Verification

**Middleware:** In various route handlers

**Process:**
1. Load user's membership from database
2. Check membership status (active)
3. Check membership tier
4. Verify required permissions for operation

### Workspace Pass Verification

**Service:** `server/src/services/studio-billing.js`

**Functions:**
- `getActivePass(userId, kind)` - Get active pass
- `checkPassLimits(pass, operation)` - Check if operation allowed
- `meterUsage(pass, operation)` - Meter usage

### Agent Subscription Verification

**Function:** `ai_direct_access(subscription UUID)` in database

**Returns:**
- 'grant' - Admin-granted access
- 'purchase' - Direct payment
- 'membership' - Included in membership tier
- 'trial' -Free trial
- 'free' - Completely free
- NULL - No access

## ERROR RESPONSES

### Authentication Errors

```json
{
  "error": "Your session has expired. Please log in again.",
  "details": {
    "code": "SESSION_EXPIRED"
  }
}
```

### Authorization Errors

```json
{
  "error": "You do not have permission to perform this action.",
  "details": {
    "required_role": "super_admin",
    "your_role": "member"
  }
}
```

### Validation Errors

```json
{
  "error": "Validation failed",
  "details": {
    "email": "Invalid email format",
    "password": "Password must be at least 8 characters"
  }
}
```

### Rate Limit Errors

```json
{
  "error": "Rate limit exceeded. Please try again later.",
  "details": {
    "limit": 300,
    "reset": 1234567890
  }
}
```

### Not Found Errors

```json
{
  "error": "Resource not found",
  "details": {
    "resource": "user",
    "id": "123e4567-e89b-12d3-a456-426614174000"
  }
}
```

## WEBHOOKS

### Paystack Webhook

**Endpoint:** `POST /api/payments/webhook`

**Verification:**
- HMAC-SHA512 signature verification
- Signature in `x-paystack-signature` header
- Secret: `PAYSTACK_SECRET_KEY`

**Payload:**
```json
{
  "event": "charge.success",
  "data": {
    "reference": "payment_reference",
    "amount": 50000,
    "currency": "NGN",
    "status": "success",
    ...
  }
}
```

### Resend Webhook

**Endpoint:** `POST /api/webhooks/resend`

**Verification:**
- Svix signature verification
- Secret: `RESEND_WEBHOOK_SECRET`

**Events:**
- email.sent
- email.delivered
- email.delivery_delayed
- email.bounced
- email.complained
- email.failed
- email.opened
- email.clicked

## API CLIENT

**File:** `client/src/lib/api.js`

**Usage:**
```javascript
import { api } from './lib/api';

// GET request
const data = await api('/endpoint');

// POST request
const data = await api('/endpoint', {
  method: 'POST',
  body: { key: 'value' }
});

// With error handling
try {
  const data = await api('/endpoint');
} catch (err) {
  console.error(err.status, err.message, err.details);
}
```

**Features:**
- Automatic token inclusion
- Automatic error handling
- 401 auto-logout
- Network error handling
