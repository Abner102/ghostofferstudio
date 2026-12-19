import { remoteGate } from './services/platform-features.js';
import {verifiedCount} from './services/ai-provider.js';
import {visit,affiliates,manageAffiliates} from './routes/affiliates.js';
import {operations} from './routes/main-admin.js';
import { scopes as mcpScopes } from './services/brain-tools.js';
import { requireAuth,requireSuperAdmin } from './middleware/auth.js';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import rateLimit from 'express-rate-limit';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { query } from './db/pool.js';
import { errorHandler, notFound } from './utils/http.js';
import authRoutes from './routes/auth.js';
import publicRoutes from './routes/public.js';
import onboardingRoutes from './routes/onboarding.js';
import memberRoutes from './routes/member.js';
import paymentRoutes, { webhookHandler } from './routes/payments.js';
import adminRoutes from './routes/admin.js';
import pushRoutes from './routes/push.js';
import apiTokensRoutes from './routes/api-tokens.js';
import subscriptionRenewalRoutes from './routes/subscription-renewal.js';
import adminModelsRoutes from './routes/admin-models.js';
import { runSchedulerTick } from './services/scheduler.js';
import { handleDeliveryEvent } from './services/campaigns.js';
import { verifyWebhookSignature } from './services/email.js';
import oauthMcpRoutes from './routes/oauth-mcp.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1); // Render sits behind a proxy
  app.disable('x-powered-by');

  // No CSP: the website loads Cloudinary media, OneSignal and Paystack from other domains (as it did on Vercel).
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' }, contentSecurityPolicy: false }));
  // Gzip JSON responses (the site payload shrinks to a fraction of its size on slow phone networks).
  app.use(compression({ threshold: 1024 }));
  app.use(cors({
    origin(origin, cb) {
      if (!origin || config.corsOrigins.includes(origin.replace(/\/$/, ''))) return cb(null, true);
      return cb(null, false);
    },
    credentials: false,
    maxAge: 600,
  }));

  // The webhook needs the raw body for signature verification, so it comes before express.json().
  app.post('/api/payments/webhook', ...webhookHandler);

  // Resend delivery events (delivered, bounced, complained, failed...). Signed with Svix, so the raw body
  // is needed: this route comes before express.json() and before the rate limiter.
  app.post('/api/webhooks/resend', express.raw({ type: '*/*', limit: '1mb' }), async (req, res, next) => {
    if (!config.resend.webhookSecret) return res.status(503).json({ error: 'Resend webhook is not configured.' });
    const raw = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
    if (!verifyWebhookSignature(raw, req.headers)) return res.status(401).json({ error: 'Invalid signature' });
    let evt;
    try { evt = JSON.parse(raw); } catch { return res.status(400).json({ error: 'Invalid JSON' }); }
    try {
      const result = await handleDeliveryEvent(evt, String(req.headers['svix-id']));
      res.json({ ok: true, ...result });
    } catch (err) {
      next(err);
    }
  });

  app.use(['/mcp','/api/mcp','/api/oauth'],rateLimit({windowMs:60000,limit:120}), (req,res,next)=>{
    if (req.headers.origin && !config.corsOrigins.includes(req.headers.origin)) return res.sendStatus(403);
    res.set('Cache-Control','no-store');
    next();
  });
  const uploadBody=express.json({limit:'8mb',inflate:false});
  const uploadLimit=rateLimit({windowMs:60000,limit:20});
  app.post('/api/admin/ghost-ai/brain/import',uploadLimit,requireAuth,requireSuperAdmin,uploadBody);
  app.post('/api/admin/ghost-ai/brain/setup/analyze',uploadLimit,requireAuth,requireSuperAdmin,uploadBody);
  app.post('/api/admin/ghost-ai/brain/setup/analyze-batch',uploadLimit,requireAuth,requireSuperAdmin,uploadBody);
  app.post('/api/admin/ghost-ai/brain/setup/approve-batch',uploadLimit,requireAuth,requireSuperAdmin,uploadBody);
  app.post('/api/admin/ghost-ai/brain/versions/:id/edit',uploadLimit,requireAuth,requireSuperAdmin,uploadBody);
  app.post('/api/member/brain/tools/upload_business_document',uploadLimit,requireAuth,uploadBody);
  app.post('/api/member/studio/chat/media',uploadLimit,requireAuth,uploadBody);
  app.post(['/mcp','/api/mcp/openai','/api/mcp/claude','/api/mcp/client'],uploadBody);
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '10kb' }));
  app.use('/api', rateLimit({
    windowMs: 60_000,
    limit: Number(process.env.API_RATE_LIMIT || 300),
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: 'Too many requests. Please slow down.' },
  }));

  app.get('/api/health', async (_req, res) => {
    try {
      await query('SELECT 1');
      res.json({ ok: true, database: 'up', intelligenceChecksPassed: await verifiedCount().catch(()=>null), revision: process.env.RENDER_GIT_COMMIT || null, time: new Date().toISOString() });
    } catch {
      res.status(503).json({ ok: false, database: 'down' });
    }
  });

  // For an external cron service (useful when the host sleeps between requests).
  app.post('/api/cron/tick', async (req, res, next) => {
    const secret = config.scheduler.cronSecret;
    const given = String(req.headers['x-cron-secret'] || '');
    const ok = secret && given.length === secret.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(secret));
    if (!ok) return res.status(401).json({ error: 'Unauthorized' });
    try {
      res.json(await runSchedulerTick());
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/referrals',rateLimit({windowMs:60000,limit:30}),visit);
  app.use('/api/admin/affiliates',requireAuth,requireSuperAdmin,manageAffiliates);
  app.use('/api/member/affiliates',requireAuth,affiliates);
  app.use('/api/auth', authRoutes);
  app.use(['/api/oauth','/api/mcp','/mcp','/.well-known/oauth-authorization-server','/.well-known/oauth-protected-resource'],remoteGate);
  app.use('/api/oauth', oauthMcpRoutes);
  app.use('/api/mcp', oauthMcpRoutes);
  app.use('/mcp', oauthMcpRoutes);
  app.get(['/mcp', '/api/mcp', '/api/mcp/openai', '/api/mcp/claude','/api/mcp/client'], (_req, res) => res.set('Allow', 'POST').status(405).end());
  app.get('/.well-known/oauth-authorization-server', (_req, res) => res.json({
    issuer: config.mcp.issuerUrl.replace(/\/$/, ''),
    authorization_endpoint: `${config.mcp.issuerUrl.replace(/\/$/, '')}/api/oauth/authorize`,
    token_endpoint: `${config.mcp.issuerUrl.replace(/\/$/, '')}/api/oauth/token`,
    registration_endpoint: `${config.mcp.issuerUrl.replace(/\/$/, '')}/api/oauth/register`,
    authorization_response_iss_parameter_supported: true,
    response_types_supported: ['code'], response_modes_supported: ['query'], grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'], scopes_supported: mcpScopes, client_id_metadata_document_supported: true,
  }));
  const resourceMetadata = (resource) => ({
    resource,
    authorization_servers: [config.mcp.issuerUrl.replace(/\/$/, '')], bearer_methods_supported: ['header'], scopes_supported: mcpScopes,
  });
  // RFC 9728 path-aware metadata for https://api.ghostofferstudio.com/mcp,
  // plus metadata URLs retained for integrations using the earlier /api/mcp/* routes.
  app.get('/.well-known/oauth-protected-resource/mcp', (_req, res) => res.json(resourceMetadata(`${config.mcp.issuerUrl.replace(/\/$/, '')}/mcp`)));
  app.get('/.well-known/oauth-protected-resource/api/mcp/openai', (_req, res) => res.json(resourceMetadata(`${config.mcp.issuerUrl.replace(/\/$/, '')}/api/mcp/openai`)));
  app.get('/.well-known/oauth-protected-resource/api/mcp/client',(_req,res)=>res.json(resourceMetadata(config.mcp.issuerUrl+'/api/mcp/client')));
  app.get('/.well-known/oauth-protected-resource/api/mcp/claude', (_req, res) => res.json(resourceMetadata(`${config.mcp.issuerUrl.replace(/\/$/, '')}/api/mcp/claude`)));
  app.use('/api/public', publicRoutes);
  app.use('/api/onboarding', onboardingRoutes);
  app.use('/api/member', memberRoutes);
  app.use('/api/payments', paymentRoutes);
  app.use('/api/operations',operations);
  app.use('/api/admin', adminRoutes);
  app.use('/api/admin/models', adminModelsRoutes);
  app.use('/api/push', pushRoutes);
  app.use('/api/member/api-tokens', apiTokensRoutes);
  app.use('/api/subscription', subscriptionRenewalRoutes);

  app.use('/api', (_req, _res, next) => next(notFound('API route not found.')));
  serveWebsite(app);
  app.use(errorHandler);
  return app;
}

// The built website (client/dist). When it exists, this one service hosts both the website and the API.
const webDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../client/dist');

function serveWebsite(app) {
  const indexFile = path.join(webDist, 'index.html');
  if (!fs.existsSync(indexFile)) {
    app.get('/', (_req, res) => res.json({ name: 'Ghost Offers Studio API', status: 'ok' }));
    return;
  }
  // One address for everyone: pages opened on the *.onrender.com address move to the real domain. Push
  // notifications work only there, and a login or installed app belongs to one address.
  app.use((req, res, next) => {
    const isPage = req.method === 'GET' && !path.extname(req.path);
    if (!config.onRender || !isPage || !req.hostname.endsWith('.onrender.com')) return next();
    const target = new URL(config.frontendUrl);
    if (target.hostname.endsWith('.onrender.com')) return next();
    res.setHeader('Cache-Control', 'no-cache');
    return res.redirect(302, `${target.origin}/${req.originalUrl.replace(/^\/+/, '')}`);
  });
  app.use(express.static(webDist, {
    index: false,
    setHeaders(res, filePath) {
      const rel = path.relative(webDist, filePath).split(path.sep).join('/');
      if (rel.startsWith('assets/')) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      else if (rel.startsWith('push/onesignal/') || rel === 'sw.js') res.setHeader('Cache-Control', 'no-cache');
      else if (rel === 'manifest.webmanifest') {
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Content-Type', 'application/manifest+json');
      }
    },
  }));
  // Every other page is handled by the React router.
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/assets/')) return next();
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(indexFile);
  });
}
