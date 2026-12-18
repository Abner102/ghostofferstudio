# ENVIRONMENT_VARIABLES.md - Complete Environment Variables Documentation

## Workspace release configuration

Configure secrets in the Render environment. The required provider credentials for the three hosted plans are `STUDIO_OPENROUTER_KEY` for Basic and Pro, and `STUDIO_ANTHROPIC_KEY` for Premium. An absent key leaves the model unavailable. `BASIC_MODEL_ID`, `PRO_MODEL_ID` and `PREMIUM_MODEL_ID` are optional first-migration defaults. Later changes use AI Model Management so a deployment preserves custom assignments. Model costs are editable estimates in micro USD per million tokens.

`MCP_ISSUER_URL` and `PUBLIC_API_URL` should identify the public API origin. The issuer is normalized to the origin. `SCHEDULER_ENABLED` and `SCHEDULER_INTERVAL_MS` control background processing. Leave `AUTO_MIGRATE` enabled unless a deployment runs migrations separately. Keep encryption keys stable across releases.

Vercel uses `VITE_API_URL` and optionally `VITE_ONESIGNAL_APP_ID`. Build and health revision markers use the host-supplied `VERCEL_GIT_COMMIT_SHA` and `RENDER_GIT_COMMIT`. Keep private settings out of Vite. See the tracked environment examples for the complete variable names and public URLs. The optional `NAV_TEST` flag exercises the two sidebars in local browser tests.

## OVERVIEW

This document lists all environment variables used by Ghost Offers Studio. Values are not included for security reasons. Use the `.env.example` file as a template for configuration.

**IMPORTANT:** Never commit actual values to version control. Keep secrets secure in your deployment environment.

## REQUIRED VARIABLES

### Database

**DATABASE_URL**
- **Description:** PostgreSQL connection string (Session pooler for Render)
- **Format:** `postgresql://user:password@host:port/database`
- **Example:** `postgresql://postgres.xxxx:YOUR-PASSWORD@aws-0-eu-central-1.pooler.supabase.com:5432/postgres`
- **Source:** Supabase Project Settings > Database > Connection string
- **Security:** SECRET - Never expose in frontend

**DATABASE_SSL**
- **Description:** Enable SSL for database connections
- **Values:** `true` (default), `false`
- **Recommendation:** Always `true` in production

### Authentication

**JWT_SECRET**
- **Description:** Secret key for JWT token signing
- **Requirements:** Minimum 32 characters, random string
- **Generation:** `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`
- **Security:** SECRET - Never expose in frontend
- **Rotation:** Rotate periodically for security

### Frontend Configuration

**FRONTEND_URL**
- **Description:** Frontend application URL (Vercel site)
- **Format:** `https://your-site.vercel.app` (no trailing slash)
- **Purpose:** CORS configuration, email links, Paystack callbacks
- **Security:** Public

**PUBLIC_API_URL**
- **Description:** Backend API public URL (Render service)
- **Format:** `https://your-api.onrender.com`
- **Purpose:** Display webhook URL in admin, OAuth redirects
- **Security:** Public

## PAYMENT VARIABLES

### Paystack

**PAYSTACK_SECRET_KEY**
- **Description:** Paystack secret key for API calls
- **Format:** `sk_live_xxx` (production) or `sk_test_xxx` (test)
- **Source:** Paystack Dashboard > Settings > API Keys & Webhooks
- **Security:** SECRET - Never expose in frontend

**PAYSTACK_PUBLIC_KEY**
- **Description:** Paystack public key for frontend
- **Format:** `pk_live_xxx` (production) or `pk_test_xxx` (test)
- **Source:** Paystack Dashboard > Settings > API Keys & Webhooks
- **Security:** Public (frontend only)

## AI PROVIDER VARIABLES

### Legacy Ghost AI Provider

**AI_PROVIDER_TYPE**
- **Description:** Legacy AI provider type (deprecated, use studio model gateway)
- **Values:** `openai_compatible`, `anthropic`
- **Status:** Legacy - Use STUDIO_* variables instead

**AI_PROVIDER_BASE_URL**
- **Description:** Legacy provider base URL
- **Format:** `https://api.openai.com/v1`
- **Status:** Legacy - Use STUDIO_* variables instead

**AI_PROVIDER_API_KEY**
- **Description:** Legacy provider API key
- **Status:** Legacy - Use STUDIO_* variables instead

**AI_PROVIDER_MODEL**
- **Description:** Legacy model identifier
- **Status:** Legacy - Use STUDIO_* variables instead

### Studio Model Gateway

**STUDIO_OPENAI_KEY**
- **Description:** OpenAI API key for studio model gateway
- **Source:** OpenAI Dashboard > API Keys
- **Security:** SECRET - Never expose in frontend

**STUDIO_ANTHROPIC_KEY**
- **Description:** Anthropic API key for studio model gateway
- **Source:** Anthropic Dashboard > API Keys
- **Security:** SECRET - Never expose in frontend

**STUDIO_GEMINI_KEY**
- **Description:** Google Gemini API key for studio model gateway
- **Source:** Google Cloud Console > API Keys
- **Security:** SECRET - Never expose in frontend

**STUDIO_OPENROUTER_KEY**
- **Description:** OpenRouter API key for studio model gateway
- **Source:** OpenRouter Dashboard > Keys
- **Security:** SECRET - Never expose in frontend

**STUDIO_GROQ_KEY**
- **Description:** Groq API key for studio model gateway
- **Source:** Groq Dashboard > API Keys
- **Security:** SECRET - Never expose in frontend

**STUDIO_TOGETHER_KEY**
- **Description:** Together AI API key for studio model gateway
- **Source:** Together AI Dashboard > API Keys
- **Security:** SECRET - Never expose in frontend

**STUDIO_OLLAMA_URL**
- **Description:** Ollama server URL for self-hosted models
- **Format:** `http://localhost:11434` or remote URL
- **Security:** Public (if local) or SECRET (if remote)

**STUDIO_OLLAMA_KEY**
- **Description:** Optional Ollama API key
- **Security:** SECRET - Never expose in frontend

**STUDIO_COMPATIBLE_URL**
- **Description:** OpenAI-compatible endpoint URL
- **Format:** `https://api.example.com/v1`
- **Security:** Public

**STUDIO_OPENAI_COMPATIBLE_KEY**
- **Description:** OpenAI-compatible endpoint API key
- **Security:** SECRET - Never expose in frontend

### AI Execution Configuration

**AI_CREDENTIAL_ENCRYPTION_KEY**
- **Description:** Encryption key for customer BYOK credentials
- **Requirements:** Random string, minimum 32 characters
- **Purpose:** AES-256-GCM encryption
- **Security:** SECRET - Never expose in frontend
- **Rotation:** Requires re-encryption of all BYOK credentials

**AI_MAX_OUTPUT_TOKENS**
- **Description:** Maximum output tokens per execution
- **Default:** `2000`
- **Purpose:** Prevent excessive token usage

**AI_TIMEOUT_MS**
- **Description:** Execution timeout in milliseconds
- **Default:** `90000` (90 seconds)
- **Purpose:** Prevent hanging executions

**AI_MAX_CONCURRENT_JOBS**
- **Description:** Maximum concurrent agent executions
- **Default:** `2`
- **Purpose:** Resource management

**AI_INPUT_COST_PER_MILLION_MICROUSD**
- **Description:** Input token cost in micro-USD per million tokens
- **Default:** `0` (use model-specific costs)
- **Purpose:** Cost accounting override

**AI_OUTPUT_COST_PER_MILLION_MICROUSD**
- **Description:** Output token cost in micro-USD per million tokens
- **Default:** `0` (use model-specific costs)
- **Purpose:** Cost accounting override

## MCP OAUTH VARIABLES

**MCP_ISSUER_URL**
- **Description:** MCP OAuth issuer URL
- **Format:** `https://api.ghostofferstudio.com`
- **Purpose:** OAuth metadata endpoint base URL
- **Security:** Public

**MCP_TOKEN_SECRET**
- **Description:** Secret key for MCP token signing
- **Requirements:** Random string, minimum 32 characters
- **Purpose:** HMAC-SHA256 token signing
- **Security:** SECRET - Never expose in frontend

**MCP_ACCESS_TOKEN_SECONDS**
- **Description:** MCP access token lifetime in seconds
- **Default:** `900` (15 minutes)
- **Purpose:** Token expiration

**MCP_REFRESH_TOKEN_DAYS**
- **Description:** MCP refresh token lifetime in days
- **Default:** `30`
- **Purpose:** Token refresh window

## FILE STORAGE VARIABLES

### Cloudinary

**CLOUDINARY_CLOUD_NAME**
- **Description:** Cloudinary cloud name
- **Source:** Cloudinary Dashboard > Settings > Cloud name
- **Security:** Public

**CLOUDINARY_API_KEY**
- **Description:** Cloudinary API key
- **Source:** Cloudinary Dashboard > Settings > API Keys
- **Security:** SECRET - Never expose in frontend

**CLOUDINARY_API_SECRET**
- **Description:** Cloudinary API secret
- **Source:** Cloudinary Dashboard > Settings > API Keys
- **Security:** SECRET - Never expose in frontend

**CLOUDINARY_FOLDER**
- **Description:** Cloudinary folder for uploads
- **Default:** `ghost-offers-partner`
- **Security:** Public

### File Size Limits

**MAX_VIDEO_MB**
- **Description:** Maximum video upload size in MB
- **Default:** `2048` (2 GB)
- **Purpose:** Prevent large uploads

**MAX_IMAGE_MB**
- **Description:** Maximum image upload size in MB
- **Default:** `10`
- **Purpose:** Prevent large uploads

**MAX_DOCUMENT_MB**
- **Description:** Maximum document upload size in MB
- **Default:** `100`
- **Purpose:** Prevent large uploads

## EMAIL VARIABLES

### Resend

**RESEND_API_KEY**
- **Description:** Resend API key for email sending
- **Source:** Resend Dashboard > API Keys
- **Security:** SECRET - Never expose in frontend

**EMAIL_FROM**
- **Description:** From email address for all emails
- **Format:** `"Display Name <email@domain.com>"`
- **Requirements:** Domain must be verified in Resend
- **Example:** `"Ghost Offers Partner <hello@yourdomain.com>"`
- **Security:** Public

### Email Delivery Tracking

**RESEND_WEBHOOK_SECRET**
- **Description:** Resend webhook signing secret
- **Source:** Resend Dashboard > Webhooks > Signing secret
- **Purpose:** Verify webhook authenticity
- **Security:** SECRET - Never expose in frontend

### Email Limits

**CAMPAIGN_DAILY_LIMIT**
- **Description:** Daily campaign email limit
- **Default:** `100` (matches Resend free plan)
- **Purpose:** Prevent exceeding Resend limits
- **Value:** `0` for no limit

**CAMPAIGN_MONTHLY_LIMIT**
- **Description:** Monthly campaign email limit
- **Default:** `3000` (matches Resend free plan)
- **Purpose:** Prevent exceeding Resend limits
- **Value:** `0` for no limit

**CAMPAIGN_TRANSACTIONAL_RESERVE**
- **Description:** Daily reserve for transactional emails
- **Default:** `20`
- **Purpose:** Reserve capacity for critical emails

**CAMPAIGN_BATCH_SIZE**
- **Description:** Emails sent per batch
- **Default:** `50`
- **Purpose:** Batch processing efficiency

**CAMPAIGN_CONCURRENCY**
- **Description:** Concurrent batch processing
- **Default:** `4`
- **Purpose:** Parallel processing

## PUSH NOTIFICATION VARIABLES

### OneSignal

**ONESIGNAL_APP_ID**
- **Description:** OneSignal application ID
- **Source:** OneSignal Dashboard > Settings > Keys & IDs
- **Security:** Public (frontend and backend)

**ONESIGNAL_REST_API_KEY**
- **Description:** OneSignal REST API key
- **Source:** OneSignal Dashboard > Settings > Keys & IDs
- **Security:** SECRET - Never expose in frontend

## OAUTH PROVIDER VARIABLES

### Google OAuth

**STUDIO_GOOGLE_CLIENT_ID**
- **Description:** Google OAuth client ID
- **Source:** Google Cloud Console > OAuth 2.0 Client IDs
- **Security:** Public (frontend)

**STUDIO_GOOGLE_CLIENT_SECRET**
- **Description:** Google OAuth client secret
- **Source:** Google Cloud Console > OAuth 2.0 Client IDs
- **Security:** SECRET - Never expose in frontend
- **Redirect URI:** `FRONTEND_URL/dashboard/ai/plugins`

### GitHub OAuth

**STUDIO_GITHUB_CLIENT_ID**
- **Description:** GitHub OAuth client ID
- **Source:** GitHub Developer Settings > OAuth Apps
- **Security:** Public (frontend)

**STUDIO_GITHUB_CLIENT_SECRET**
- **Description:** GitHub OAuth client secret
- **Source:** GitHub Developer Settings > OAuth Apps
- **Security:** SECRET - Never expose in frontend
- **Redirect URI:** `FRONTEND_URL/dashboard/ai/plugins`

### Slack OAuth

**STUDIO_SLACK_CLIENT_ID**
- **Description:** Slack OAuth client ID
- **Source:** Slack API > Your Apps > OAuth & Permissions
- **Security:** Public (frontend)

**STUDIO_SLACK_CLIENT_SECRET**
- **Description:** Slack OAuth client secret
- **Source:** Slack API > Your Apps > OAuth & Permissions
- **Security:** SECRET - Never expose in frontend
- **Redirect URI:** `FRONTEND_URL/dashboard/ai/plugins`

### Notion OAuth

**STUDIO_NOTION_CLIENT_ID**
- **Description:** Notion OAuth client ID
- **Source:** Notion My Integrations
- **Security:** Public (frontend)

**STUDIO_NOTION_CLIENT_SECRET**
- **Description:** Notion OAuth client secret
- **Source:** Notion My Integrations
- **Security:** SECRET - Never expose in frontend
- **Redirect URI:** `FRONTEND_URL/dashboard/ai/plugins`

## OPTIONAL VARIABLES

**CORS_ORIGINS**
- **Description:** Additional allowed CORS origins (comma separated)
- **Format:** `https://custom-domain.com,https://another-domain.com`
- **Purpose:** Allow custom domains
- **Security:** Public

**CRON_SECRET**
- **Description:** Secret for POST /api/cron/tick endpoint
- **Purpose:** External cron service authentication
- **Security:** SECRET - Never expose in frontend

**DISPLAY_TIMEZONE**
- **Description:** Timezone for display purposes
- **Default:** `Africa/Lagos`
- **Format:** IANA timezone identifier
- **Purpose:** Consistent time display

**NODE_ENV**
- **Description:** Node environment
- **Values:** `production`, `development`, `test`
- **Default:** `production`
- **Purpose:** Environment-specific behavior

## FRONTEND VARIABLES

### Vite Environment Variables

**VITE_API_URL**
- **Description:** Backend API URL for frontend
- **Format:** `http://localhost:3000` (development) or `https://your-api.onrender.com` (production)
- **Security:** Public
- **File:** `client/.env`

**VITE_ONESIGNAL_APP_ID**
- **Description:** OneSignal App ID for frontend
- **Source:** OneSignal Dashboard > Settings > Keys & IDs
- **Security:** Public
- **File:** `client/.env`

## SECURITY BEST PRACTICES

### Secret Management

1. **Never commit secrets to git** - Use `.env.example` for templates
2. **Use different secrets per environment** - Dev, staging, production
3. **Rotate secrets regularly** - Every 90 days recommended
4. **Use strong random values** - Minimum 32 characters
5. **Limit secret access** - Only necessary team members
6. **Audit secret usage** - Monitor for unauthorized access

### Environment-Specific Configuration

**Development:**
- Use test API keys where possible
- Use local database
- Enable debug logging
- Lower security settings acceptable

**Staging:**
- Use production-like configuration
- Use test payment mode
- Enable monitoring
- Production security settings

**Production:**
- Use production API keys
- Use production database
- Disable debug logging
- Maximum security settings

### Secret Generation

**JWT Secret:**
```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

**MCP Token Secret:**
```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

**AI Credential Encryption Key:**
```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

### Secret Rotation

**When to rotate:**
- Every 90 days (recommended)
- After security incident
- When team member leaves
- When secret is suspected compromised

**Rotation process:**
1. Generate new secret
2. Update environment variable
3. Restart services
4. Monitor for errors
5. Revoke old secret if applicable

## DEPLOYMENT CONFIGURATION

### Render (Backend)

**Environment Variables:**
- Add all required variables to Render dashboard
- Use production values for secrets
- Set `NODE_ENV=production`

**Environment Groups:**
- Consider using environment groups for staging/production

### Vercel (Frontend)

**Environment Variables:**
- Add `VITE_API_URL` to Vercel dashboard
- Add `VITE_ONESIGNAL_APP_ID` to Vercel dashboard
- Use production URLs

### Supabase (Database)

**Connection String:**
- Use Session pooler string for Render
- Use Transaction pooler for serverless functions
- Enable SSL (`DATABASE_SSL=true`)

## TROUBLESHOOTING

### Common Issues

**Database Connection Failed:**
- Verify `DATABASE_URL` is correct
- Use Session pooler string
- Verify `DATABASE_SSL=true`
- Check Supabase status

**JWT Verification Failed:**
- Verify `JWT_SECRET` matches between services
- Ensure secret is at least 32 characters
- Check for whitespace in secret

**Paystack Webhook Failed:**
- Verify `PAYSTACK_SECRET_KEY` is correct
- Check webhook URL is accessible
- Verify signature verification

**Email Not Sending:**
- Verify `RESEND_API_KEY` is correct
- Check domain is verified in Resend
- Verify `EMAIL_FROM` format

**Push Notifications Not Working:**
- Verify `ONESIGNAL_APP_ID` matches between frontend and backend
- Verify `ONESIGNAL_REST_API_KEY` is correct
- Check OneSignal dashboard for errors

**AI Provider Not Working:**
- Verify provider API key is correct
- Check provider status page
- Verify model is enabled in database
- Check rate limits

## VALIDATION CHECKLIST

Before deploying to production:

- [ ] All required variables set
- [ ] All secrets are strong (32+ characters)
- [ ] No test keys in production
- [ ] Database connection string uses Session pooler
- [ ] SSL enabled for database
- [ ] Frontend URL is correct
- [ ] Public API URL is correct
- [ ] Paystack keys are live (not test)
- [ ] Email domain is verified
- [ ] OneSignal App ID matches
- [ ] OAuth redirect URIs configured
- [ ] MCP issuer URL is correct
- [ ] File size limits are appropriate
- [ ] Email limits match provider plan
- [ ] CORS origins configured
- [ ] Timezone is correct
- [ ] NODE_ENV is production

## REFERENCES

- AGENTS.md - For AI assistants working on the project
- DEPLOYMENT_GUIDE.md - For deployment instructions
- SECURITY_AND_BACKUPS.md - For security best practices
- INTEGRATIONS.md - For integration-specific configuration
