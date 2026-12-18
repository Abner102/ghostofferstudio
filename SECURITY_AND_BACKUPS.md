# SECURITY_AND_BACKUPS.md - Complete Security and Backups Documentation

## OVERVIEW

Ghost Offers Studio implements multiple layers of security to protect customer data, prevent unauthorized access, and ensure system integrity. This document covers all security measures, secrets management, and backup procedures.

## AUTHENTICATION SECURITY

### JWT Token Security

**Implementation:** HMAC-SHA256 signing

**Configuration:**
- Secret: `JWT_SECRET` environment variable
- Minimum length: 32 characters in production
- Token includes: user_id, token_version, session_id

**Token Structure:**
```json
{
  "sub": "user_id",
  "v": "token_version",
  "sid": "session_id",
  "iat": 1234567890,
  "exp": 1234567890 + expires_in
}
```

**Security Features:**
- Cryptographic signing prevents tampering
- Token version allows revocation of all tokens
- Session ID enables individual session revocation
- Expiration prevents indefinite access

**Token Expiration:**
- Main Admin: 8 hours
- Regular users: 7 days (configurable via JWT_EXPIRES_IN)

**Backend File:** `server/src/middleware/auth.js`

### Password Security

**Implementation:** bcrypt hashing

**Configuration:**
- Rounds: 12
- Never stored in plain text
- Never logged or exposed

**Password Reset Flow:**
1. User requests reset
2. Reset token generated
3. Email sent with reset link
4. Token expires after 1 hour
5. User sets new password
6. Token invalidated

**Backend File:** `server/src/routes/auth.js`

### Session Security

**Implementation:** `web_sessions` table

**Features:**
- Session tracking for all logins
- Last seen tracking (updated every 60 seconds)
- Individual session revocation
- Token version increment revokes all sessions
- Session expiration enforcement

**Session Expiration:**
- Main Admin: 8 hours
- Regular users: 7 days

**Backend File:** `server/src/middleware/auth.js`

## SECRETS MANAGEMENT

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
- AI provider API keys (STUDIO_OPENAI_KEY, etc.)
- OAuth client secrets (STUDIO_GOOGLE_CLIENT_SECRET, etc.)

**Security Rules:**
- Never commit secrets to git
- Never log secrets
- Never expose secrets in API responses
- Never expose secrets in frontend code
- Rotate secrets regularly
- Use different secrets for dev/staging/prod

**Backend File:** `server/src/config.js`

### BYOK Encryption

**Implementation:** AES-256-GCM

**Purpose:** Encrypt customer-provided API keys

**Configuration:**
- Key: `AI_CREDENTIAL_ENCRYPTION_KEY` environment variable
- Algorithm: AES-256-GCM
- Keys never exposed in API responses

**Encryption Flow:**
1. Customer provides API key
2. Key encrypted with AES-256-GCM
3. Ciphertext stored in database
4. Key only decrypted for that customer's executions

**Backend File:** `server/src/services/ai-provider.js`

## TENANT ISOLATION

### Database-Level Isolation

**Implementation:** Row Level Security (RLS)

**Enabled Tables:**
- `users`
- `memberships`
- `payments`
- `ai_brains`
- `ai_documents`
- `ai_chunks`
- `ai_memories`
- `ai_conversations`
- `ai_agent_subscriptions`
- `ai_agent_executions`
- `mcp_connections`
- `oauth_authorization_codes`
- `oauth_refresh_tokens`
- `studio_passes`
- `studio_connections`
- `studio_grants`
- `studio_ideas`
- `studio_feedback`
- `studio_requests`
- `main_admins`
- `customer_api_tokens`

**RLS Policy Example:**
```sql
CREATE POLICY brain_isolation ON ai_brains
  FOR ALL USING (user_id = current_user_id());
```

**Backend File:** `server/src/db/schema.sql`, `platform.sql`, `management.sql`, `tokens.sql`

### Application-Level Isolation

**Implementation:** Backend checks on all queries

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
- Use parameterized queries only

**Backend Files:** All service files

## WEBHOOK SECURITY

### Paystack Webhook Verification

**Implementation:** HMAC-SHA512 signature verification

**Configuration:**
- Secret: `PAYSTACK_SECRET_KEY`
- Header: `x-paystack-signature`

**Verification Process:**
1. Extract signature from header
2. Compute HMAC-SHA512 of raw body
3. Compare with signature
4. Reject if mismatch

**Backend File:** `server/src/routes/payments.js`

### Resend Webhook Verification

**Implementation:** Svix signature verification

**Configuration:**
- Secret: `RESEND_WEBHOOK_SECRET`

**Verification Process:**
1. Svix library verifies signature
2. Reject invalid signatures
3. Process valid webhooks

**Backend File:** `server/src/routes/payments.js` (webhook handler)

## FILE UPLOAD SECURITY

### Cloudinary Signature Verification

**Implementation:** Cloudinary signature verification

**Configuration:**
- Cloud name: `CLOUDINARY_CLOUD_NAME`
- API key: `CLOUDINARY_API_KEY`
- API secret: `CLOUDINARY_API_SECRET`

**Security Measures:**
- File type validation
- File size limits
- Signature verification
- Path traversal prevention

**File Size Limits:**
- Video: `MAX_VIDEO_MB` (default: 2048 MB)
- Image: `MAX_IMAGE_MB` (default: 10 MB)
- Document: `MAX_DOCUMENT_MB` (default: 100 MB)

**Backend File:** `server/src/services/cloudinary.js`

### File Type Validation

**Implementation:** MIME type checking

**Allowed Types:**
- Images: jpeg, png, gif, webp
- Videos: mp4, webm, mov
- Documents: pdf, docx, xlsx, csv, txt, md, json

**Validation:**
- Check file extension
- Check MIME type
- Reject disallowed types

## RATE LIMITING

### API Rate Limiting

**Implementation:** Express rate limiting middleware

**Configuration:**
- Default: 300 requests per minute
- Upload: 20 uploads per minute
- MCP: 120 requests per minute

**Rate Limit Headers:**
```
X-RateLimit-Limit: 300
X-RateLimit-Remaining: 299
X-RateLimit-Reset: 1234567890
```

**Backend File:** `server/src/app.js`

### Model-Level Rate Limiting

**Implementation:** Per-model RPM limits

**Storage:** `studio_models.rpm` column

**Enforcement:**
- Track requests per model
- Reject when limit exceeded
- Per-customer tracking

**Backend File:** `server/src/services/ai-provider.js`

### Plan-Level Rate Limiting

**Implementation:** Per-plan RPM limits

**Storage:** `studio_plans.rpm` column

**Enforcement:**
- Track requests per pass
- Reject when limit exceeded
- Window-based rate limiting

**Backend File:** `server/src/services/studio-billing.js`

## INPUT VALIDATION

### Request Validation

**Implementation:** Zod schema validation

**Purpose:** Validate all API inputs

**Example:**
```javascript
const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  full_name: z.string().min(2)
});
```

**Backend Files:** All route files

### SQL Injection Prevention

**Implementation:** Parameterized queries only

**Rule:** Never use string concatenation for SQL

**Example:**
```javascript
// CORRECT
await query('SELECT * FROM users WHERE id = $1', [userId]);

// INCORRECT
await query(`SELECT * FROM users WHERE id = '${userId}'`);
```

**Backend File:** `server/src/db/pool.js`

### XSS Prevention

**Implementation:** HTML sanitization

**Library:** sanitize-html

**Purpose:** Sanitize user-provided HTML

**Backend File:** `server/src/utils/http.js`

## CORS CONFIGURATION

**Implementation:** Express CORS middleware

**Configuration:**
- Allowed origins: `FRONTEND_URL` + `CORS_ORIGINS`
- Allowed methods: GET, POST, PUT, DELETE, PATCH
- Allowed headers: Authorization, Content-Type
- Credentials: true

**Backend File:** `server/src/app.js`

## SSL/TLS

### Database SSL

**Configuration:**
- `DATABASE_SSL=true` (default)
- Required for production
- Supabase enforces SSL

### API SSL

**Deployment:**
- Render provides SSL/TLS termination
- Vercel provides SSL/TLS termination
- HTTPS enforced in production

## AUDIT LOGGING

### Audit Trail

**Table:** `audit_logs`

**Columns:**
- `id` (UUID) - Primary key
- `actor_id` (UUID) - Foreign key to users
- `actor_email` (TEXT) - Actor email
- `action` (TEXT) - Action performed
- `entity_type` (TEXT) - Type of entity affected
- `entity_id` (TEXT) - ID of entity affected
- `details` (JSONB) - Additional details
- `ip_address` (TEXT) - IP address
- `created_at` (TIMESTAMPTZ) - Timestamp

**Audited Actions:**
- User creation/update/deletion
- Payment verification/refund
- Membership changes
- Agent subscription changes
- Platform settings changes
- Main Admin actions

**Backend File:** `server/src/services/audit.js`

### AI Event Logging

**Table:** `ai_events`

**Columns:**
- `id` (BIGSERIAL) - Primary key
- `user_id` (UUID) - Foreign key to users
- `connection_id` (UUID) - Foreign key to mcp_connections
- `operation` (TEXT) - Operation name
- `outcome` (TEXT) - Operation outcome
- `created_at` (TIMESTAMPTZ) - Timestamp

**Backend File:** `server/src/services/ai-provider.js`

## DATA RETENTION

### Agent Execution Retention

**Policy:** 30-day retention

**Configuration:** `ai_retention` table

**Columns:**
- `singleton` (BOOLEAN) - Singleton flag
- `days` (INTEGER) - Retention days (minimum 30)

**Cleanup:**
- Automatic deletion after retention period
- Configurable via database

### Email Logs

**Policy:** No automatic deletion

**Purpose:** Delivery tracking and compliance

### Audit Logs

**Policy:** No automatic deletion

**Purpose:** Security audit trail

## BACKUP STRATEGY

### Database Backups

**Provider:** Supabase

**Backup Features:**
- Automatic daily backups
- Point-in-time recovery (PITR)
- 7-day retention (free tier)
- 30-day retention (pro tier)

**Backup Types:**
- Physical backups
- WAL (Write-Ahead Log) backups
- Transaction logs

**Backup Restoration:**
- Point-in-time recovery
- Database restoration
- Table restoration

### File Storage Backups

**Provider:** Cloudinary

**Backup Features:**
- Automatic redundancy
- Multi-region storage
- Version history (optional)

**Backup Restoration:**
- File restoration from Cloudinary
- No additional backup needed

### Code Backups

**Provider:** Git

**Backup Features:**
- Version control
- Remote repository (GitHub)
- Branch protection

**Backup Restoration:**
- Git clone from remote
- Rollback to previous commit

**Missing:**
- Automated code backups to external storage
- Disaster recovery procedures

## SECURITY INCIDENT RESPONSE

### Incident Types

1. **Data Breach** - Unauthorized access to customer data
2. **Credential Compromise** - Exposed API keys or secrets
3. **DDoS Attack** - Denial of service
4. **Malware Infection** - System compromise
5. **Insider Threat** - Malicious employee action

### Response Procedure

**Detection:**
- Monitor audit logs
- Monitor rate limit violations
- Monitor error rates
- Monitor failed login attempts

**Containment:**
- Disable affected accounts
- Revoke compromised tokens
- Block malicious IPs
- Shut down affected services

**Eradication:**
- Identify root cause
- Patch vulnerabilities
- Remove malware
- Update credentials

**Recovery:**
- Restore from backups
- Re-enable services
- Notify affected users
- Implement additional safeguards

**Post-Incident:**
- Conduct post-mortem
- Update security procedures
- Train staff
- Document lessons learned

## COMPLIANCE

### Data Protection

**Principles:**
- Data minimization
- Purpose limitation
- Storage limitation
- Integrity and confidentiality
- Accountability

**Implementation:**
- RLS for tenant isolation
- Encryption for sensitive data
- Audit logging
- Data retention policies

### Privacy

**User Rights:**
- Right to access personal data
- Right to rectification
- Right to erasure (GDPR)
- Right to data portability

**Implementation:**
- Profile export (not implemented)
- Account deletion (implemented)
- Data export (not implemented)

## SECURITY BEST PRACTICES

### For Developers

1. **Never commit secrets** - Use environment variables
2. **Use parameterized queries** - Prevent SQL injection
3. **Validate all inputs** - Use Zod schemas
4. **Sanitize HTML** - Prevent XSS
5. **Implement RLS** - Enforce tenant isolation
6. **Log sensitive actions** - Audit trail
7. **Use HTTPS** - SSL/TLS required
8. **Rate limit** - Prevent abuse
9. **Verify webhooks** - Signature verification
10. **Encrypt sensitive data** - AES-256-GCM

### For Administrators

1. **Use strong passwords** - Minimum 12 characters
2. **Enable 2FA** - When available
3. **Rotate secrets** - Regularly
4. **Monitor logs** - Review audit logs
5. **Update dependencies** - Security patches
6. **Limit access** - Principle of least privilege
7. **Back up data** - Regular backups
8. **Test backups** - Verify restoration
9. **Have a plan** - Incident response
10. **Stay informed** - Security updates

## KNOWN SECURITY LIMITATIONS

1. **No automated code backups** - Only Git
2. **No disaster recovery plan** - Not documented
3. **No penetration testing** - Not performed
4. **No security monitoring** - No automated alerts
5. **No intrusion detection** - Not implemented
6. **No DDoS protection** - Relies on hosting providers
7. **No email encryption** - TLS only
8. **No file encryption at rest** - Cloudinary handles this

## RECOMMENDED SECURITY IMPROVEMENTS

### High Priority

1. **Implement automated code backups** - External storage
2. **Document disaster recovery procedures** - Step-by-step guide
3. **Implement security monitoring** - Automated alerts
4. **Add intrusion detection** - Anomaly detection
5. **Implement rate limit alerts** - Notify on abuse

### Medium Priority

1. **Perform penetration testing** - Third-party audit
2. **Implement 2FA** - For admin accounts
3. **Add email encryption** - PGP or S/MIME
4. **Implement file encryption** - Customer-controlled keys
5. **Add security headers** - CSP, HSTS, etc.

### Low Priority

1. **Implement bug bounty program** - Community testing
2. **Add security training** - Staff awareness
3. **Implement SIEM** - Security information management
4. **Add compliance certifications** - SOC 2, ISO 27001
5. **Implement zero-trust** - Network security
