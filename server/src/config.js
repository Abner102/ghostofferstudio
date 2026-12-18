import 'dotenv/config';

function required(name, fallback) {
  const value = process.env[name] ?? fallback;
  if (value === undefined || value === '') {
    throw new Error(`Missing required environment variable ${name}`);
  }
  return value;
}

/**
 * EMAIL_FROM as Resend expects it. Hosting dashboards keep quote marks typed around a value (copied from .env),
 * which Resend rejects, so surrounding quotes (straight or curly) and stray spaces are removed.
 */
function cleanSender(value) {
  let s = String(value ?? '').trim();
  while (/^["'“”‘’].*["'“”‘’]$/s.test(s) && s.length >= 2) s = s.slice(1, -1).trim();
  s = s.replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').trim(); // a quote on one side only
  return s.replace(/\s+/g, ' ').replace(/<\s*([^>]*?)\s*>/, '<$1>');
}

const isProduction = process.env.NODE_ENV === 'production';

// The live site. On Render, a missing or "localhost" address (copied from a computer's .env) would send members
// back to their own machine after paying, so the live address is used instead.
const LIVE_SITE = 'https://ghostofferstudio.com';
const LIVE_ONESIGNAL_APP_ID = '9d40a781-5564-44e4-b377-a4ab8dc6dd10'; // public; it works only on LIVE_SITE
const onRender = process.env.RENDER === 'true';
function siteUrl(value, local) {
  const url = String(value || '').trim().replace(/\/+$/, '');
  if (onRender && (!url || /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(url))) return LIVE_SITE;
  return url || local;
}
const frontendUrl = siteUrl(process.env.FRONTEND_URL, 'http://localhost:5173');

export const config = {
  isProduction,
  port: Number(process.env.PORT || 4000),
  databaseUrl: required('DATABASE_URL'),
  databaseSsl: process.env.DATABASE_SSL
    ? process.env.DATABASE_SSL === 'true'
    : isProduction,
  jwtSecret: (() => {
    const secret = required('JWT_SECRET');
    if (isProduction && secret.length < 32) {
      throw new Error('JWT_SECRET must be at least 32 characters in production');
    }
    return secret;
  })(),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  onRender,
  frontendUrl,
  // Comma separated list of allowed browser origins (default: the website's own address).
  corsOrigins: (process.env.CORS_ORIGINS || frontendUrl)
    .split(',')
    .map((o) => o.trim().replace(/\/$/, ''))
    .filter(Boolean),
  publicApiUrl: siteUrl(process.env.PUBLIC_API_URL, `http://localhost:${process.env.PORT || 4000}`),
  paystack: {
    secretKey: process.env.PAYSTACK_SECRET_KEY || '',
    publicKey: process.env.PAYSTACK_PUBLIC_KEY || '',
    baseUrl: (process.env.PAYSTACK_BASE_URL || 'https://api.paystack.co').replace(/\/$/, ''),
  },
  ghostAi: {
    providerType: process.env.AI_PROVIDER_TYPE || 'openai_compatible',
    providerBaseUrl: (process.env.AI_PROVIDER_BASE_URL || '').replace(/\/+$/, ''),
    providerApiKey: process.env.AI_PROVIDER_API_KEY || '',
    providerModel: process.env.AI_PROVIDER_MODEL || '',
    credentialEncryptionKey: process.env.AI_CREDENTIAL_ENCRYPTION_KEY || '',
    maxOutputTokens: Math.max(128, Math.min(16000, Number(process.env.AI_MAX_OUTPUT_TOKENS || 4000))),
    timeoutMs: Math.max(5000, Number(process.env.AI_TIMEOUT_MS || 90000)),
    maxConcurrentJobs: Math.max(1, Math.min(8, Number(process.env.AI_MAX_CONCURRENT_JOBS || 2))),
    inputCostPerMillionMicrousd: Math.max(0, Number(process.env.AI_INPUT_COST_PER_MILLION_MICROUSD || 0)),
    outputCostPerMillionMicrousd: Math.max(0, Number(process.env.AI_OUTPUT_COST_PER_MILLION_MICROUSD || 0)),
    // Three-tier model gateway configuration
    providers: {
      openrouter: {
        apiKey: process.env.STUDIO_OPENROUTER_KEY || '',
      },
      anthropic: {
        apiKey: process.env.STUDIO_ANTHROPIC_KEY || '',
      },
    },
    // Model assignments by tier
    models: {
      basic: {
        provider: 'openrouter',
        modelId: process.env.BASIC_MODEL_ID || 'qwen/qwen3-235b-a22b-2507',
      },
      pro: {
        provider: 'openrouter',
        modelId: process.env.PRO_MODEL_ID || 'deepseek/deepseek-v3.2',
      },
      premium: {
        provider: 'anthropic',
        modelId: process.env.PREMIUM_MODEL_ID || 'claude-sonnet-5-5',
      },
    },
  },
  mcp: {
    issuerUrl: new URL(siteUrl(process.env.MCP_ISSUER_URL || process.env.PUBLIC_API_URL, 'http://localhost:4000')).origin,
    tokenSecret: (() => {
      const secret = process.env.MCP_TOKEN_SECRET || (isProduction ? '' : process.env.JWT_SECRET) || '';
      if (!secret) throw new Error('MCP_TOKEN_SECRET is required in production (use a unique random value).');
      if (isProduction && secret.length < 32) throw new Error('MCP_TOKEN_SECRET must be at least 32 characters in production.');
      return secret;
    })(),
    accessTokenSeconds: Math.max(300, Number(process.env.MCP_ACCESS_TOKEN_SECONDS || 900)),
    refreshTokenDays: Math.max(1, Number(process.env.MCP_REFRESH_TOKEN_DAYS || 30)),
  },
  cloudinary: {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME || '',
    apiKey: process.env.CLOUDINARY_API_KEY || '',
    apiSecret: process.env.CLOUDINARY_API_SECRET || '',
    folder: process.env.CLOUDINARY_FOLDER || 'ghost-offers-partner',
  },
  email: {
    // resend | json (json writes nothing externally; used by the automated tests)
    transport: process.env.EMAIL_TRANSPORT || 'resend',
    // The sender, on a domain verified in Resend (Resend -> Domains), e.g. "Ghost Offers Studio <hello@yourdomain.com>".
    from: cleanSender(process.env.EMAIL_FROM),
  },
  // Every email (account, notifications, announcements, video releases, campaigns) is sent through the Resend API.
  resend: {
    apiKey: process.env.RESEND_API_KEY || '',
    apiUrl: (process.env.RESEND_API_URL || 'https://api.resend.com').replace(/\/+$/, ''),
    // The signing secret of the Resend webhook (starts with whsec_), used to verify delivery events.
    webhookSecret: process.env.RESEND_WEBHOOK_SECRET || '',
    // Resend accepts a limited number of API requests per second (2 by default). Sends are spaced to stay under it.
    requestsPerSecond: Math.max(1, Number(process.env.RESEND_REQUESTS_PER_SECOND || 2)),
  },
  // Web push through OneSignal. The App ID is public (the browser gets the same value as VITE_ONESIGNAL_APP_ID);
  // the REST API key is private and is only ever used here, on the server.
  onesignal: {
    appId: (process.env.ONESIGNAL_APP_ID || (onRender ? LIVE_ONESIGNAL_APP_ID : '')).trim(),
    restApiKey: (process.env.ONESIGNAL_REST_API_KEY || '').trim(),
    apiUrl: (process.env.ONESIGNAL_API_URL || 'https://api.onesignal.com').replace(/\/+$/, ''),
  },
  campaigns: {
    // The limits of your Resend plan (free plan: 100 a day, 3,000 a month). 0 means no limit of our own.
    // Every email counts toward them: campaigns, announcements, account emails and video-release notifications.
    dailyLimit: Number(process.env.CAMPAIGN_DAILY_LIMIT ?? 100),
    monthlyLimit: Number(process.env.CAMPAIGN_MONTHLY_LIMIT ?? 3000),
    // Emails kept free each day for registration, payment and reminder emails.
    transactionalReserve: Number(process.env.CAMPAIGN_TRANSACTIONAL_RESERVE ?? 20),
    // Emails sent per scheduler run (once a minute), and how many at the same time.
    batchSize: Math.max(1, Number(process.env.CAMPAIGN_BATCH_SIZE || 50)),
    concurrency: Math.max(1, Math.min(10, Number(process.env.CAMPAIGN_CONCURRENCY || 4))),
  },
  scheduler: {
    enabled: process.env.SCHEDULER_ENABLED !== 'false',
    intervalMs: Number(process.env.SCHEDULER_INTERVAL_MS || 60_000),
    cronSecret: process.env.CRON_SECRET || '',
  },
};

// Fixed by business rule: VVIP costs exactly ₦325,000.
export const VVIP_PRICE_KOBO = 325_000 * 100;
export const DEFAULT_VIP_PRICE_KOBO = 10_000 * 100;
