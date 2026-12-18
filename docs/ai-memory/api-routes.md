# API Routes - Ghost Offers Studio

## Base URL

**Production:** `https://your-api.onrender.com`
**Development:** `http://localhost:3000`

## Authentication

All protected endpoints require JWT token in Authorization header:

```
Authorization: Bearer {token}
```

## Public Routes

### Authentication

**POST /api/auth/register**
- Register new user
- Body: `{ email, password, full_name, whatsapp }`

**POST /api/auth/login**
- Login with email/password
- Body: `{ email, password }`

**POST /api/auth/logout**
- Logout current session
- Auth: JWT

**GET /api/auth/me**
- Get current user
- Auth: JWT

**POST /api/auth/password**
- Request password reset
- Body: `{ email }`

### Public Content

**GET /api/public/features**
- Get feature cards
- Auth: None

**GET /api/public/programs**
- Get published programs
- Auth: None

**GET /api/public/agents**
- Get published agents
- Auth: None

## Member Routes

**GET /api/member**
- Get member profile
- Auth: JWT

**PUT /api/member**
- Update member profile
- Auth: JWT

**GET /api/member/membership**
- Get membership status
- Auth: JWT

**POST /api/member/upgrade**
- Initiate membership upgrade
- Auth: JWT

**GET /api/member/programs**
- Get enrolled programs
- Auth: JWT

**POST /api/member/programs/:id/enroll**
- Enroll in program
- Auth: JWT

**GET /api/member/progress**
- Get learning progress
- Auth: JWT

**PUT /api/member/progress**
- Update learning progress
- Auth: JWT

**GET /api/member/questions**
- Get member questions
- Auth: JWT

**POST /api/member/questions**
- Submit question
- Auth: JWT

**GET /api/member/assignments**
- Get assignments
- Auth: JWT

**POST /api/member/assignments/:id/submit**
- Submit assignment
- Auth: JWT

**GET /api/member/notifications**
- Get notifications
- Auth: JWT

**PUT /api/member/notifications/:id/read**
- Mark notification read
- Auth: JWT

## Business Brain Routes

**GET /api/brains**
- Get brain profile
- Auth: JWT

**PUT /api/brains**
- Update brain profile
- Auth: JWT

**POST /api/brains/documents**
- Upload document
- Auth: JWT

**GET /api/brains/documents**
- List documents
- Auth: JWT

**GET /api/brains/documents/:id**
- Get document
- Auth: JWT

**DELETE /api/brains/documents/:id**
- Delete document
- Auth: JWT

**GET /api/brains/search**
- Search brain
- Auth: JWT

**GET /api/brains/memory**
- List memory
- Auth: JWT

**PUT /api/brains/memory/:key**
- Set memory
- Auth: JWT

**DELETE /api/brains/memory/:key**
- Delete memory
- Auth: JWT

## AI Workspace Routes

**GET /api/studio/agents**
- Get available agents
- Auth: JWT

**GET /api/studio/agents/:slug**
- Get agent details
- Auth: JWT

**POST /api/studio/agents/:slug/subscribe**
- Subscribe to agent
- Auth: JWT

**GET /api/studio/subscriptions**
- Get subscriptions
- Auth: JWT

**GET /api/studio/subscriptions/:id**
- Get subscription details
- Auth: JWT

**DELETE /api/studio/subscriptions/:id**
- Cancel subscription
- Auth: JWT

**POST /api/studio/subscriptions/:id/setup**
- Complete agent setup
- Auth: JWT

**GET /api/studio/subscriptions/:id/credentials**
- Get BYOK credentials
- Auth: JWT

**PUT /api/studio/subscriptions/:id/credentials**
- Set BYOK credentials
- Auth: JWT

**POST /api/studio/subscriptions/:id/execute**
- Execute agent
- Auth: JWT

**GET /api/studio/subscriptions/:id/executions**
- Get execution history
- Auth: JWT

**GET /api/studio/subscriptions/:id/executions/:id**
- Get execution details
- Auth: JWT

**DELETE /api/studio/subscriptions/:id/executions/:id**
- Cancel execution
- Auth: JWT

**GET /api/studio/subscriptions/:id/conversations**
- Get conversations
- Auth: JWT

**GET /api/studio/plugins**
- Get available plugins
- Auth: JWT

**GET /api/studio/connections**
- Get plugin connections
- Auth: JWT

**POST /api/studio/connections/:provider/authorize**
- Initiate OAuth
- Auth: JWT

**GET /api/studio/connections/:provider/callback**
- OAuth callback
- Auth: JWT

**DELETE /api/studio/connections/:id**
- Revoke connection
- Auth: JWT

**GET /api/studio/grants**
- Get agent grants
- Auth: JWT

**POST /api/studio/grants**
- Create grant
- Auth: JWT

**DELETE /api/studio/grants/:id**
- Revoke grant
- Auth: JWT

**GET /api/studio/plans**
- Get available plans
- Auth: JWT

**POST /api/studio/plans/:code/purchase**
- Purchase plan
- Auth: JWT

**GET /api/studio/passes**
- Get active passes
- Auth: JWT

**GET /api/studio/ledger**
- Get ledger entries
- Auth: JWT

## API Token Routes

**GET /api/member/api-tokens**
- List API tokens
- Auth: JWT

**GET /api/member/api-tokens/:id**
- Get token details
- Auth: JWT

**POST /api/member/api-tokens**
- Create API token
- Auth: JWT

**POST /api/member/api-tokens/:id/revoke**
- Revoke API token
- Auth: JWT

## Admin Routes (Super Admin)

**GET /api/admin/people**
- List users
- Auth: Super Admin

**GET /api/admin/people/:id**
- Get user details
- Auth: Super Admin

**PUT /api/admin/people/:id**
- Update user
- Auth: Super Admin

**DELETE /api/admin/people/:id**
- Delete user
- Auth: Super Admin

**POST /api/admin/people/:id/activate**
- Activate user
- Auth: Super Admin

**POST /api/admin/people/:id/deactivate**
- Deactivate user
- Auth: Super Admin

**POST /api/admin/people/:id/reset-password**
- Reset password
- Auth: Super Admin

**GET /api/admin/payments**
- List payments
- Auth: Super Admin

**GET /api/admin/payments/:id**
- Get payment details
- Auth: Super Admin

**POST /api/admin/payments/:id/verify**
- Verify payment
- Auth: Super Admin

**POST /api/admin/payments/:id/refund**
- Refund payment
- Auth: Super Admin

**GET /api/admin/memberships**
- List memberships
- Auth: Super Admin

**PUT /api/admin/memberships/:id**
- Update membership
- Auth: Super Admin

**GET /api/admin/programs**
- List programs
- Auth: Super Admin

**POST /api/admin/programs**
- Create program
- Auth: Super Admin

**PUT /api/admin/programs/:id**
- Update program
- Auth: Super Admin

**DELETE /api/admin/programs/:id**
- Delete program
- Auth: Super Admin

**GET /api/admin/sessions**
- List live sessions
- Auth: Super Admin

**POST /api/admin/sessions**
- Create session
- Auth: Super Admin

**PUT /api/admin/sessions/:id**
- Update session
- Auth: Super Admin

**DELETE /api/admin/sessions/:id**
- Delete session
- Auth: Super Admin

**GET /api/admin/videos**
- List videos
- Auth: Super Admin

**POST /api/admin/videos**
- Upload video
- Auth: Super Admin

**PUT /api/admin/videos/:id**
- Update video
- Auth: Super Admin

**DELETE /api/admin/videos/:id**
- Delete video
- Auth: Super Admin

**GET /api/admin/resources**
- List resources
- Auth: Super Admin

**POST /api/admin/resources**
- Upload resource
- Auth: Super Admin

**PUT /api/admin/resources/:id**
- Update resource
- Auth: Super Admin

**DELETE /api/admin/resources/:id**
- Delete resource
- Auth: Super Admin

**GET /api/admin/assignments**
- List assignments
- Auth: Super Admin

**POST /api/admin/assignments**
- Create assignment
- Auth: Super Admin

**PUT /api/admin/assignments/:id**
- Update assignment
- Auth: Super Admin

**DELETE /api/admin/assignments/:id**
- Delete assignment
- Auth: Super Admin

**GET /api/admin/questions**
- List questions
- Auth: Super Admin

**POST /api/admin/questions/:id/answer**
- Answer question
- Auth: Super Admin

## Main Admin Routes

**GET /api/main-admin/team**
- List team members
- Auth: Main Admin

**POST /api/main-admin/team/invite**
- Invite team member
- Auth: Main Admin

**PUT /api/main-admin/team/:id**
- Update team member
- Auth: Main Admin

**DELETE /api/main-admin/team/:id**
- Remove team member
- Auth: Main Admin

**POST /api/main-admin/team/:id/suspend**
- Suspend team member
- Auth: Main Admin

**POST /api/main-admin/team/:id/activate**
- Activate team member
- Auth: Main Admin

## Payment Routes

**POST /api/payments/initialize**
- Initialize payment
- Auth: JWT

**POST /api/payments/verify**
- Verify payment
- Auth: JWT

**POST /api/payments/webhook**
- Paystack webhook
- Auth: None (signature verified)

## MCP OAuth Routes

**GET /mcp/.well-known/oauth-authorization-server**
- OAuth metadata
- Auth: None

**GET /mcp/.well-known/openid-configuration**
- OpenID configuration
- Auth: None

**GET /mcp/authorize**
- Authorization page
- Auth: None (session via cookie)

**POST /mcp/authorize**
- Process authorization
- Auth: None (session via cookie)

**POST /mcp/token**
- Exchange code for token
- Auth: None (client authentication)

**POST /mcp/revoke**
- Revoke token
- Auth: None (client authentication)

**GET /api/mcp/openai**
- OpenAI MCP endpoint
- Auth: Bearer token

**GET /api/mcp/claude**
- Claude MCP endpoint
- Auth: Bearer token

## Response Format

**Success:**
```json
{
  "success": true,
  "data": { ... }
}
```

**Error:**
```json
{
  "error": "Error message",
  "details": { ... }
}
```

## HTTP Status Codes

- 200 - Success
- 201 - Created
- 204 - No Content
- 400 - Bad Request
- 401 - Unauthorized
- 403 - Forbidden
- 404 - Not Found
- 409 - Conflict
- 422 - Validation Error
- 429 - Rate Limit Exceeded
- 500 - Internal Server Error

## Rate Limiting

- API: 300 requests per minute
- Upload: 20 uploads per minute
- MCP: 120 requests per minute

Headers:
```
X-RateLimit-Limit: 300
X-RateLimit-Remaining: 299
X-RateLimit-Reset: 1234567890
```
