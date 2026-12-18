# Security - Ghost Offers Studio

## Authentication Security

### JWT Tokens

**Signing:** HMAC-SHA256

**Secret:** `JWT_SECRET` (minimum 32 characters)

**Token Structure:**
```json
{
  "sub": "user_id",
  "v": "token_version",
  "sid": "session_id"
}
```

**Security Features:**
- Cryptographic signing prevents tampering
- Token version allows revocation of all tokens
- Session ID enables individual session revocation
- Expiration prevents indefinite access

**Expiration:**
- Main Admin: 8 hours
- Regular users: 7 days

### Password Security

**Hashing:** bcrypt with 12 rounds

**Rules:**
- Never stored in plain text
- Never logged or exposed
- Minimum 8 characters

**Reset Flow:**
1. User requests reset
2. Reset token generated
3. Email sent with reset link
4. Token expires after 1 hour
5. User sets new password

### Session Security

**Storage:** `web_sessions` table

**Features:**
- Session tracking for all logins
- Last seen tracking (every 60 seconds)
- Individual session revocation
- Token version increment revokes all sessions

## Secrets Management

### Environment Variables

**Principle:** All secrets in environment variables, never in code

**Required Secrets:**
- `DATABASE_URL` - PostgreSQL connection string
- `JWT_SECRET` - JWT signing secret
- `PAYSTACK_SECRET_KEY` - Paystack secret key
- `RESEND_API_KEY` - Resend API key
- `ONESIGNAL_REST_API_KEY` - OneSignal REST API key
- `CLOUDINARY_API_SECRET` - Cloudinary API secret
- `MCP_TOKEN_SECRET` - MCP token signing secret
- `AI_CREDENTIAL_ENCRYPTION_KEY` - BYOK encryption key
- AI provider API keys
- OAuth client secrets

**Security Rules:**
- Never commit secrets to git
- Never log secrets
- Never expose secrets in API responses
- Never expose secrets in frontend code
- Rotate secrets regularly
- Use different secrets per environment

### BYOK Encryption

**Algorithm:** AES-256-GCM

**Key:** `AI_CREDENTIAL_ENCRYPTION_KEY`

**Purpose:** Encrypt customer-provided API keys

**Flow:**
1. Customer provides API key
2. Key encrypted with AES-256-GCM
3. Ciphertext stored in database
4. Key only decrypted for that customer's executions

## Tenant Isolation

### Database-Level Isolation

**Implementation:** Row Level Security (RLS)

**Enabled Tables:**
- users
- memberships
- payments
- ai_brains
- ai_documents
- ai_chunks
- ai_memories
- ai_conversations
- ai_agent_subscriptions
- ai_agent_executions
- mcp_connections
- oauth_authorization_codes
- oauth_refresh_tokens
- studio_passes
- studio_connections
- studio_grants
- main_admins
- customer_api_tokens

**Policy Example:**
```sql
CREATE POLICY brain_isolation ON ai_brains
  FOR ALL USING (user_id = current_user_id());
```

### Application-Level Isolation

**Pattern:**
```javascript
async function getDocuments(userId) {
  return await query(
    'SELECT * FROM ai_documents WHERE user_id = $1',
    [userId]
  );
}
```

**Rules:**
- Always include user_id in WHERE clauses
- Never allow cross-tenant data access
- Verify ownership before modifications

## Webhook Security

### Paystack Webhook

**Verification:** HMAC-SHA512

**Secret:** `PAYSTACK_SECRET_KEY`

**Header:** `x-paystack-signature`

**Process:**
1. Extract signature from header
2. Compute HMAC-SHA512 of raw body
3. Compare with signature
4. Reject if mismatch

### Resend Webhook

**Verification:** Svix

**Secret:** `RESEND_WEBHOOK_SECRET`

**Process:**
1. Svix library verifies signature
2. Reject invalid signatures
3. Process valid webhooks

## File Upload Security

### Cloudinary Signature Verification

**Security Measures:**
- File type validation
- File size limits
- Signature verification
- Path traversal prevention

**File Size Limits:**
- Video: 2048 MB
- Image: 10 MB
- Document: 100 MB

## Rate Limiting

### API Rate Limiting

**Default:** 300 requests per minute

**Upload:** 20 uploads per minute

**MCP:** 120 requests per minute

**Headers:**
```
X-RateLimit-Limit: 300
X-RateLimit-Remaining: 299
X-RateLimit-Reset: 1234567890
```

## Input Validation

### Request Validation

**Implementation:** Zod schema validation

**Purpose:** Validate all API inputs

### SQL Injection Prevention

**Rule:** Parameterized queries only

**Example:**
```javascript
// CORRECT
await query('SELECT * FROM users WHERE id = $1', [userId]);

// INCORRECT
await query(`SELECT * FROM users WHERE id = '${userId}'`);
```

### XSS Prevention

**Implementation:** sanitize-html

**Purpose:** Sanitize user-provided HTML

## CORS Configuration

**Allowed Origins:** `FRONTEND_URL` + `CORS_ORIGINS`

**Allowed Methods:** GET, POST, PUT, DELETE, PATCH

**Allowed Headers:** Authorization, Content-Type

**Credentials:** true

## SSL/TLS

### Database SSL

**Configuration:** `DATABASE_SSL=true` (default)

### API SSL

**Deployment:**
- Render provides SSL/TLS termination
- Vercel provides SSL/TLS termination
- HTTPS enforced in production

## Audit Logging

### Audit Trail

**Table:** `audit_logs`

**Audited Actions:**
- User creation/update/deletion
- Payment verification/refund
- Membership changes
- Agent subscription changes
- Platform settings changes
- Main Admin actions

## Data Retention

### Agent Execution Retention

**Policy:** 30 days

**Configuration:** `ai_retention` table

### Email Logs

**Policy:** No automatic deletion

### Audit Logs

**Policy:** No automatic deletion

## Security Best Practices

### For Developers

1. Never commit secrets
2. Use parameterized queries
3. Validate all inputs
4. Sanitize HTML
5. Implement RLS
6. Log sensitive actions
7. Use HTTPS
8. Rate limit
9. Verify webhooks
10. Encrypt sensitive data

### For Administrators

1. Use strong passwords
2. Enable 2FA (when available)
3. Rotate secrets
4. Monitor logs
5. Update dependencies
6. Limit access
7. Back up data
8. Test backups
9. Have a plan
10. Stay informed

## Known Security Gaps

1. No automated code backups
2. No disaster recovery plan documented
3. No penetration testing performed
4. No security monitoring (automated alerts)
5. No intrusion detection
6. No DDoS protection (relies on hosting providers)
7. No email encryption (TLS only)
8. No file encryption at rest (Cloudinary handles this)

## Recommended Security Improvements

### High Priority

1. Implement automated code backups
2. Document disaster recovery procedures
3. Implement security monitoring
4. Add intrusion detection
5. Implement rate limit alerts

### Medium Priority

1. Perform penetration testing
2. Implement 2FA
3. Add email encryption
4. Implement file encryption
5. Add security headers

### Low Priority

1. Implement bug bounty program
2. Add security training
3. Implement SIEM
4. Add compliance certifications
5. Implement zero-trust
