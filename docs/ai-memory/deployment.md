# Deployment - Ghost Offers Studio

## Deployment Architecture

**Backend:** Render (Node.js)
**Frontend:** Vercel (React + Vite)
**Database:** Supabase (PostgreSQL)

## Backend Deployment (Render)

### Create Render Account

1. Go to https://render.com
2. Sign up with GitHub
3. Authorize Render to access repository

### Create Web Service

1. Click "New +" > "Web Service"
2. Connect GitHub repository
3. Select `ghost-offers-partner/server` directory

### Configure Build

- Root directory: `server`
- Build command: `npm install`
- Start command: `npm start`

### Configure Environment

Add all environment variables from `.env.example`:

**Required:**
- `DATABASE_URL` - Supabase connection string (Session pooler)
- `DATABASE_SSL=true`
- `JWT_SECRET` - Generate random secret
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
5. Add to Render as `RESEND_WEBHOOK_SECRET` (note: for Paystack, not Resend)

### Configure Resend Webhook

1. Go to Resend Dashboard > Webhooks
2. Add endpoint: `https://your-api.onrender.com/api/webhooks/resend`
3. Select events: email.sent, email.delivered, email.bounced
4. Copy webhook signing secret
5. Add to Render as `RESEND_WEBHOOK_SECRET`

### Deploy

Click "Create Web Service" - Render builds and deploys automatically.

## Frontend Deployment (Vercel)

### Create Vercel Account

1. Go to https://vercel.com
2. Sign up with GitHub
3. Authorize Vercel to access repository

### Deploy Project

1. Click "Add New Project"
2. Select `ghost-offers-partner` repository
3. Select `client` directory as root

### Configure Build

- Framework Preset: Vite
- Build Command: `npm run build`
- Output Directory: `dist`

### Configure Environment

- `VITE_API_URL` - Your Render service URL
- `VITE_ONESIGNAL_APP_ID` - OneSignal App ID

### Deploy

Click "Deploy" - Vercel builds and deploys automatically.

## Database Setup (Supabase)

### Create Project

1. Go to https://supabase.com
2. Create new project
3. Choose region
4. Set database password

### Get Connection String

1. Go to Project Settings > Database
2. Copy "Session pooler" connection string
3. Replace `[YOUR-PASSWORD]` with actual password
4. Set as `DATABASE_URL` in Render

### Run Migrations

Migrations run automatically on server startup.

## Local Development Setup

### Backend

```bash
cd server
npm install
cp .env.example .env
# Configure .env
npm run migrate
npm start
```

### Frontend

```bash
cd client
npm install
cp .env.example .env
# Configure .env
npm run dev
```

## Production Checklist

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
- [ ] SSL/TLS enabled (automatic)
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

## Troubleshooting

### Backend Issues

**Server Won't Start:**
- Check Render logs for errors
- Verify environment variables
- Test database connection
- Check migration status

**Database Connection Failed:**
- Verify `DATABASE_URL` is correct
- Use Session pooler string
- Set `DATABASE_SSL=true`
- Check Supabase status

### Frontend Issues

**Build Failed:**
- Check Vercel build logs
- Verify `package.json` is correct
- Check for TypeScript errors
- Verify environment variables

**API Calls Failing:**
- Verify `VITE_API_URL` is correct
- Check `FRONTEND_URL` on Render
- Verify backend is running
- Check CORS errors

### Payment Issues

**Payment Webhook Not Received:**
- Verify webhook URL in Paystack
- Check webhook is enabled
- Verify signature verification
- Check server logs

## Monitoring

### Render Monitoring

- CPU usage
- Memory usage
- Response time
- Error rate
- Request count

### Vercel Monitoring

- Build time
- Edge function execution
- Error rate
- Request count

### Supabase Monitoring

- Database connections
- Query performance
- Storage usage
- Backup status

## Scaling

### Backend Scaling (Render)

- Free Tier: 512 MB RAM, 0.1 CPU, sleeps after inactivity
- Starter Tier: 512 MB RAM, 0.5 CPU, always on
- Standard Tier: 2-8 GB RAM, 1-4 CPU, auto-scaling

### Frontend Scaling (Vercel)

- Automatic scaling
- Edge network
- Global CDN
- No configuration needed

### Database Scaling (Supabase)

- Free Tier: 500 MB storage, 1 GB database, 2 connections
- Pro Tier: 8 GB storage, 8 GB database, 60 connections, PITR

## Rollback Procedures

### Backend Rollback

```bash
git revert <commit>
git push
```

Render automatically deploys the reverted commit.

### Frontend Rollback

```bash
git revert <commit>
git push
```

Vercel automatically deploys the reverted commit.

### Database Rollback

- Use Supabase point-in-time recovery
- Restore from manual backup
- Manual SQL changes if needed
