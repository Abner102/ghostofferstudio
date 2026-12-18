# DEPLOYMENT_GUIDE.md - Complete Installation and Deployment Documentation

## OVERVIEW

Ghost Offers Studio is deployed using:
- **Backend:** Render (Node.js)
- **Frontend:** Vercel (React + Vite)
- **Database:** Supabase (PostgreSQL)

This guide covers installation, deployment, and troubleshooting.

## PREREQUISITES

### Development Environment

**Required Software:**
- Node.js 22.13+
- npm or yarn
- Git
- PostgreSQL client (optional, for local development)

**Required Accounts:**
- GitHub (for code hosting)
- Render (for backend deployment)
- Vercel (for frontend deployment)
- Supabase (for database)
- Paystack (for payments)
- Resend (for email)
- OneSignal (for push notifications)
- Cloudinary (for file storage)

## LOCAL DEVELOPMENT SETUP

### Clone Repository

```bash
git clone https://github.com/yourusername/ghost-offers-partner.git
cd ghost-offers-partner
```

### Backend Setup

```bash
cd server
npm install
cp .env.example .env
```

**Configure `.env`:**
```bash
# Database (use local PostgreSQL or Supabase)
DATABASE_URL=postgresql://user:password@localhost:5432/ghost_offers
DATABASE_SSL=false

# JWT
JWT_SECRET=your-secret-key-minimum-32-characters

# Frontend URL (for CORS)
FRONTEND_URL=http://localhost:5173

# Paystack (test mode)
PAYSTACK_SECRET_KEY=sk_test_xxx
PAYSTACK_PUBLIC_KEY=pk_test_xxx

# Email (Resend - optional for local dev)
RESEND_API_KEY=re_xxx
EMAIL_FROM="Ghost Offers Studio <hello@yourdomain.com>"

# Cloudinary (optional for local dev)
CLOUDINARY_CLOUD_NAME=your-cloud-name
CLOUDINARY_API_KEY=your-api-key
CLOUDINARY_API_SECRET=your-api-secret

# AI providers (optional)
STUDIO_OPENAI_KEY=sk-xxx
STUDIO_ANTHROPIC_KEY=sk-ant-xxx
```

**Run Migrations:**
```bash
npm run migrate
```

**Start Server:**
```bash
npm start
```

Server runs on `http://localhost:3000`

### Frontend Setup

```bash
cd client
npm install
cp .env.example .env
```

**Configure `.env`:**
```bash
VITE_API_URL=http://localhost:3000
VITE_ONESIGNAL_APP_ID=your-app-id
```

**Start Dev Server:**
```bash
npm run dev
```

Frontend runs on `http://localhost:5173`

## DATABASE SETUP

### Supabase Setup

1. **Create Project**
   - Go to https://supabase.com
   - Create new project
   - Choose region (closest to users)
   - Set database password

2. **Get Connection String**
   - Go to Project Settings > Database
   - Copy "Session pooler" connection string
   - Replace `[YOUR-PASSWORD]` with actual password

3. **Configure Environment**
   - Set `DATABASE_URL` to connection string
   - Set `DATABASE_SSL=true`

4. **Run Migrations**
   - Migrations run automatically on server start
   - Or run manually: `cd server && npm run migrate`

### Local PostgreSQL (Optional)

**Install PostgreSQL:**
- Windows: Download from postgresql.org
- macOS: `brew install postgresql`
- Linux: `sudo apt-get install postgresql`

**Create Database:**
```bash
createdb ghost_offers
```

**Configure `.env`:**
```bash
DATABASE_URL=postgresql://postgres@localhost:5432/ghost_offers
DATABASE_SSL=false
```

## BACKEND DEPLOYMENT (RENDER)

### Create Render Account

1. Go to https://render.com
2. Sign up with GitHub
3. Authorize Render to access your repository

### Create Web Service

1. **New Web Service**
   - Click "New +" > "Web Service"
   - Connect GitHub repository
   - Select `ghost-offers-partner/server` directory

2. **Configure Build**
   - Root directory: `server`
   - Build command: `npm install`
   - Start command: `npm start`

3. **Configure Environment**
   - Add all environment variables from `.env.example`
   - Use production values (not test keys)
   - Set `NODE_ENV=production`

4. **Deploy**
   - Click "Create Web Service"
   - Render builds and deploys
   - Get public URL from dashboard

### Environment Variables (Render)

**Required:**
- `DATABASE_URL` - Supabase connection string (Session pooler)
- `DATABASE_SSL=true`
- `JWT_SECRET` - Generate with: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`
- `FRONTEND_URL` - Your Vercel site URL
- `PUBLIC_API_URL` - Your Render service URL

**Integrations:**
- `PAYSTACK_SECRET_KEY` - Live key
- `PAYSTACK_PUBLIC_KEY` - Live key
- `RESEND_API_KEY` - Resend API key
- `EMAIL_FROM` - Verified email address
- `ONESIGNAL_APP_ID` - OneSignal App ID
- `ONESIGNAL_REST_API_KEY` - OneSignal REST API key
- `CLOUDINARY_CLOUD_NAME` - Cloudinary cloud name
- `CLOUDINARY_API_KEY` - Cloudinary API key
- `CLOUDINARY_API_SECRET` - Cloudinary API secret
- `MCP_ISSUER_URL` - Your Render service URL
- `MCP_TOKEN_SECRET` - Generate random secret
- `AI_CREDENTIAL_ENCRYPTION_KEY` - Generate random secret
- AI provider keys (STUDIO_OPENAI_KEY, etc.)
- OAuth client secrets (STUDIO_GOOGLE_CLIENT_SECRET, etc.)

### Configure Paystack Webhook

1. Go to Paystack Dashboard > Settings > Webhooks
2. Add webhook URL: `https://your-api.onrender.com/api/payments/webhook`
3. Select events: charge.success, charge.failed
4. Copy webhook signing secret
5. Add to Render as `RESEND_WEBHOOK_SECRET` (note: this is for Paystack, not Resend)

### Configure Resend Webhook

1. Go to Resend Dashboard > Webhooks
2. Add endpoint: `https://your-api.onrender.com/api/webhooks/resend`
3. Select events: email.sent, email.delivered, email.bounced
4. Copy webhook signing secret
5. Add to Render as `RESEND_WEBHOOK_SECRET`

### Health Check

Render automatically checks health at `/`. Server responds with status.

## FRONTEND DEPLOYMENT (VERCEL)

### Create Vercel Account

1. Go to https://vercel.com
2. Sign up with GitHub
3. Authorize Vercel to access your repository

### Deploy Project

1. **Import Project**
   - Click "Add New Project"
   - Select `ghost-offers-partner` repository
   - Select `client` directory as root

2. **Configure Build**
   - Framework Preset: Vite
   - Build Command: `npm run build`
   - Output Directory: `dist`

3. **Configure Environment**
   - Add `VITE_API_URL` - Your Render service URL
   - Add `VITE_ONESIGNAL_APP_ID` - OneSignal App ID

4. **Deploy**
   - Click "Deploy"
   - Vercel builds and deploys
   - Get public URL from dashboard

### Update Backend CORS

Update `FRONTEND_URL` on Render to match your Vercel URL.

### Update Paystack Redirect

Update Paystack dashboard to use your Vercel URL for redirects.

## PRODUCTION CHECKLIST

### Before Going Live

- [ ] All environment variables set in Render
- [ ] All environment variables set in Vercel
- [ ] Database migrations run successfully
- [ ] Paystack webhook configured
- [ ] Resend webhook configured
- [ ] Cloudinary folder created
- [ ] Email domain verified in Resend
- [ ] OneSignal app configured
- [ ] OAuth redirect URIs configured
- [ ] SSL/TLS enabled (automatic on Render/Vercel)
- [ ] Test payment flow with small amount
- [ ] Test email sending
- [ ] Test push notifications
- [ ] Test file uploads
- [ ] Test agent execution
- [ ] Test MCP integration

### After Going Live

- [ ] Monitor error logs
- [ ] Monitor payment webhooks
- [ ] Monitor email delivery
- [ ] Monitor database performance
- [ ] Set up alerts (if available)
- [ ] Review audit logs
- [ ] Test backup restoration

## TROUBLESHOOTING

### Backend Issues

#### Server Won't Start

**Symptoms:** Server fails to start or crashes immediately

**Possible Causes:**
- Missing environment variables
- Database connection failure
- Port already in use
- Migration failure

**Solutions:**
1. Check Render logs for errors
2. Verify all environment variables are set
3. Test database connection string
4. Check migration status: `npm run migrate`
5. Verify port availability

#### Database Connection Failed

**Symptoms:** "Connection refused" or "Connection timeout"

**Possible Causes:**
- Wrong connection string
- Database not accessible
- SSL required but not enabled
- Firewall blocking connection

**Solutions:**
1. Verify `DATABASE_URL` is correct
2. Use Session pooler string (not Transaction pooler)
3. Set `DATABASE_SSL=true`
4. Check Supabase status page
5. Verify firewall allows connection

#### Migration Failed

**Symptoms:** Migration errors on startup

**Possible Causes:**
- Schema already applied
- A live application query holds locks while the rolling deploy applies DDL
- Migration syntax error
- Database permissions issue
- Advisory lock stuck

**Solutions:**
1. Check migration logs
2. Verify SQL syntax
3. Check database user permissions
4. Clear advisory lock if stuck
5. Manually run migration: `npm run migrate`

During rolling deploys, migrations wait no more than 750 ms for an individual table lock, then roll back and retry deadlocks (`40P01`) or lock timeouts (`55P03`) up to ten times with capped backoff. Other migration errors still stop startup and require investigation.

### Frontend Issues

#### Build Failed

**Symptoms:** Vercel build fails

**Possible Causes:**
- Dependency installation failed
- Build error in code
- Environment variable missing
- TypeScript error

**Solutions:**
1. Check Vercel build logs
2. Verify `package.json` is correct
3. Check for TypeScript errors
4. Verify environment variables
5. Test locally: `npm run build`

#### API Calls Failing

**Symptoms:** Frontend can't connect to backend

**Possible Causes:**
- Wrong `VITE_API_URL`
- CORS misconfiguration
- Backend not running
- Network issue

**Solutions:**
1. Verify `VITE_API_URL` is correct
2. Check `FRONTEND_URL` on Render
3. Verify backend is running
4. Check browser console for CORS errors
5. Test API endpoint directly

### Payment Issues

#### Payment Webhook Not Received

**Symptoms:** Paystack webhook not triggering

**Possible Causes:**
- Wrong webhook URL
- Webhook not enabled in Paystack
- Signature verification failing
- Server not responding

**Solutions:**
1. Verify webhook URL in Paystack
2. Check webhook is enabled
3. Verify `PAYSTACK_SECRET_KEY` matches
4. Check server logs for webhook attempts
5. Test webhook with Paystack webhook tester

#### Payment Verification Failed

**Symptoms:** Payment successful but not verified

**Possible Causes:**
- Webhook not received
- Signature verification failed
- Duplicate reference check
- Database error

**Solutions:**
1. Check webhook logs
2. Verify signature verification
3. Check payment reference is unique
4. Check database connection
5. Manually verify via admin panel

### Email Issues

#### Email Not Sending

**Symptoms:** Emails not delivered

**Possible Causes:**
- Wrong `RESEND_API_KEY`
- Domain not verified
- Email address invalid
- Rate limit exceeded

**Solutions:**
1. Verify `RESEND_API_KEY` is correct
2. Check domain is verified in Resend
3. Verify email address format
4. Check Resend dashboard for errors
5. Check rate limits

#### Webhook Not Received

**Symptoms:** Resend webhook not triggering

**Possible Causes:**
- Wrong webhook URL
- Webhook not enabled
- Signature verification failing

**Solutions:**
1. Verify webhook URL in Resend
2. Check webhook is enabled
3. Verify `RESEND_WEBHOOK_SECRET` matches
4. Check server logs for webhook attempts

### File Upload Issues

#### Upload Failed

**Symptoms:** File upload fails

**Possible Causes:**
- Wrong Cloudinary credentials
- File too large
- File type not allowed
- Signature verification failed

**Solutions:**
1. Verify Cloudinary credentials
2. Check file size limits
3. Check file type is allowed
4. Check Cloudinary signature
5. Check Cloudinary dashboard for errors

### AI Provider Issues

#### Model Invocation Failed

**Symptoms:** Agent execution fails

**Possible Causes:**
- API key invalid
- Model not available
- Rate limit exceeded
- Network error

**Solutions:**
1. Verify API key is correct
2. Check model is enabled in `studio_models`
3. Check rate limits
4. Check provider status
5. Check network connectivity

#### BYOK Not Working

**Symptoms:** Customer API key not working

**Possible Causes:**
- Encryption key mismatch
- Key not decrypted correctly
- API key invalid

**Solutions:**
1. Verify `AI_CREDENTIAL_ENCRYPTION_KEY` matches
2. Check encryption/decryption logic
3. Verify customer API key is valid
4. Check provider API status

## MONITORING

### Render Monitoring

**Available Metrics:**
- CPU usage
- Memory usage
- Response time
- Error rate
- Request count

**Logs:**
- Real-time logs
- Log search
- Log retention (7 days free)

### Vercel Monitoring

**Available Metrics:**
- Build time
- Edge function execution
- Error rate
- Request count

**Logs:**
- Build logs
- Function logs
- Log retention (7 days free)

### Supabase Monitoring

**Available Metrics:**
- Database connections
- Query performance
- Storage usage
- Backup status

**Logs:**
- Query logs
- Database logs
- Backup logs

## SCALING

### Backend Scaling (Render)

**Free Tier:**
- 512 MB RAM
- 0.1 CPU
- Sleeps after inactivity

**Starter Tier:**
- 512 MB RAM
- 0.5 CPU
- Always on

**Standard Tier:**
- 2-8 GB RAM
- 1-4 CPU
- Auto-scaling

**Scaling Strategy:**
- Monitor CPU and memory usage
- Scale up when consistently >70%
- Use load balancing for high traffic
- Consider Redis for caching

### Frontend Scaling (Vercel)

**Automatic Scaling:**
- Edge network
- Global CDN
- Automatic scaling
- No configuration needed

### Database Scaling (Supabase)

**Free Tier:**
- 500 MB storage
- 1 GB database
- 2 concurrent connections

**Pro Tier:**
- 8 GB storage
- 8 GB database
- 60 concurrent connections
- Point-in-time recovery

**Scaling Strategy:**
- Monitor storage usage
- Monitor connection count
- Upgrade when limits approached
- Use connection pooling

## BACKUP AND RESTORE

### Database Backup

**Automatic:**
- Supabase provides automatic daily backups
- Point-in-time recovery (PITR)
- 7-day retention (free tier)
- 30-day retention (pro tier)

**Manual Backup:**
```bash
pg_dump $DATABASE_URL > backup.sql
```

**Restore:**
```bash
psql $DATABASE_URL < backup.sql
```

### Code Backup

**Git:**
- All code in GitHub
- Branch protection
- Tag releases

**External Backup:**
- Consider backup to external storage
- Automate with scripts

## ROLLBACK PROCEDURES

### Backend Rollback

**Git Rollback:**
```bash
git revert <commit>
git push
```

Render automatically deploys the reverted commit.

**Database Rollback:**
- Use Supabase point-in-time recovery
- Restore from manual backup
- Manual SQL changes if needed

### Frontend Rollback

**Git Rollback:**
```bash
git revert <commit>
git push
```

Vercel automatically deploys the reverted commit.

## MAINTENANCE

### Dependency Updates

**Backend:**
```bash
cd server
npm update
npm audit fix
```

**Frontend:**
```bash
cd client
npm update
npm audit fix
```

### Database Maintenance

**Vacuum:**
```sql
VACUuum ANALYZE;
```

**Reindex:**
```sql
REINDEX DATABASE ghost_offers;
```

### Log Rotation

**Render:** Automatic log rotation (7 days)
**Vercel:** Automatic log rotation (7 days)
**Supabase:** Automatic log rotation

## SECURITY HARDENING

### Production Checklist

- [ ] Use strong secrets (minimum 32 characters)
- [ ] Enable SSL/TLS (automatic on Render/Vercel)
- [ ] Use environment variables for secrets
- [ ] Enable rate limiting
- [ ] Enable CORS with specific origins
- [ ] Enable RLS on all private tables
- [ ] Enable audit logging
- [ ] Monitor security logs
- [ ] Regular dependency updates
- [ ] Regular security audits

## SUPPORT

### Documentation

- AGENTS.md - For AI assistants
- PROJECT_CONTEXT.md - Technical and business context
- WORKSPACE_MAP.md - Project structure
- DATABASE_ARCHITECTURE.md - Database documentation
- API_AND_MCP_DOCUMENTATION.md - API documentation
- INTEGRATIONS.md - Integration documentation

### External Support

- Render: https://render.com/docs
- Vercel: https://vercel.com/docs
- Supabase: https://supabase.com/docs
- Paystack: https://paystack.com/docs
- Resend: https://resend.com/docs
- OneSignal: https://documentation.onesignal.com
- Cloudinary: https://cloudinary.com/documentation

### Debugging Tips

1. **Check logs first** - Render, Vercel, Supabase
2. **Test locally** - Reproduce issue locally
3. **Check environment variables** - Verify all are set
4. **Check database** - Verify migrations applied
5. **Check integrations** - Verify API keys are valid
6. **Check network** - Verify connectivity
7. **Check permissions** - Verify RLS policies
8. **Check rate limits** - Verify not exceeded
