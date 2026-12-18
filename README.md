# Ghost Offers Studio, powered by EasySalesExport

See [Agent Studio operations](AGENT-STUDIO.md) for agent imports, the example campaign planner, model consent, MCP connections, retention and recovery.

AI business empowerment and practical training platform: registration, onboarding videos, Paystack memberships (Free, VIP ₦10,000, VVIP ₦325,000), four-day programs, live sessions, recordings, resources, assignments, notifications, WhatsApp communities, a full website content manager and a Super Admin control centre.

```
ghost-offers-partner/
├── server/   Node.js + Express API, PostgreSQL (Supabase), Paystack, Cloudinary, email   → Render
├── client/   React + Vite + Tailwind CSS website and dashboards                            → Vercel
└── render.yaml
```

All content, prices, links, videos and settings live in PostgreSQL and are edited from the Super Admin dashboard. Nothing the owner manages is hard-coded.

## Go live in 7 steps

### 1. Database (Supabase)
1. Create a project at supabase.com.
2. **Project Settings → Database → Connection string → URI**, choose **Session pooler**, copy it and insert your database password. This is `DATABASE_URL`.
3. Tables are created automatically when the API starts. Nothing to run by hand.

### 2. Paystack
1. Paystack Dashboard → **Settings → API Keys & Webhooks**. Copy the secret and public keys (start with the **test** keys).
2. After the API is deployed (step 4), set the **Webhook URL** to `https://YOUR-API.onrender.com/api/payments/webhook`. The exact value is also shown in Admin → Paystack & integrations.

### 3. Cloudinary (images, videos, documents)
Cloudinary Dashboard → copy **Cloud name, API key, API secret**. Files upload directly from the browser to Cloudinary, so large videos never pass through the API server. Check your Cloudinary plan's maximum video size and set `MAX_VIDEO_MB` to match.

### 4. API on Render
1. Push this folder to a GitHub repository.
2. Render → **New → Blueprint** → choose the repository. Render reads `render.yaml`.
3. Fill in the values. See `server/.env.example` for what each one is. `JWT_SECRET` and `CRON_SECRET` are generated for you.
4. When it is live, open `https://YOUR-API.onrender.com/api/health`. You should see `"ok":true`.

### 5. Create the Super Admin
In the Render service, open **Shell** and run:
```
ADMIN_EMAIL=you@yourcompany.com ADMIN_PASSWORD='a-long-password' ADMIN_NAME='Your Name' npm run create-admin
```
Running it again for the same email resets that admin's password.

### 6. Website on Vercel
1. Vercel → **Add New Project** → same repository → **Root Directory: `client`**. Vite is detected automatically.
2. Environment variable: `VITE_API_URL=https://YOUR-API.onrender.com`
3. Deploy, then put the Vercel address into the API's `FRONTEND_URL` on Render and redeploy the API (needed for CORS, emails and the Paystack return page).

### 7. Set up the content
Log in with the Super Admin account. You are taken to `/admin`:
- **Video centre:** add the 2 welcome videos, the program introduction and the VIP/VVIP welcome videos.
- **Website content (CMS):** logo, headlines, background images, benefits, FAQ, footer, onboarding texts. Save draft → Preview → Publish.
- **Programs & schedule:** a draft four-day program is already created. Set dates, sessions and meeting links, then **Save & publish**.
- **WhatsApp communities**, **Website content → Highfield registration link**.
- **Memberships & VVIP:** VVIP starts **INACTIVE**. Activate it when you are ready to sell it.
- **Paystack & integrations:** confirm everything shows green, then send yourself a test email from **Email delivery log**.
- Switch Paystack to your **live** keys on Render before taking real payments.

## Push notifications (OneSignal)

Push is an extra channel next to the dashboard inbox and email. Without the settings below it stays off
and everything else works as before.

1. In OneSignal, create a **Web** app. Site URL: your live address (for example `https://ghostofferstudio.com`).
   Choose **Custom Code** setup (the site shows its own invitation, so turn off OneSignal's automatic prompts),
   upload a default notification icon (256×256 PNG; `client/public/icons/icon-512.png` works).
2. Under *Advanced* (service worker), set path `/push/onesignal/`, file `OneSignalSDKWorker.js`, scope `/push/onesignal/`.
3. The live site's App ID is built in. To use another OneSignal app, set `VITE_ONESIGNAL_APP_ID` (while building)
   and `ONESIGNAL_APP_ID` (server) to its App ID.
4. **Render** → Environment: `ONESIGNAL_REST_API_KEY` = the REST API key (secret: only here, never in the client).
5. Super Admin → Notifications: the card shows **Ready**. Enable notifications on your device and press
   **Send a test push to my devices**.

What sends a push: verified payments (and payments held for review), membership activation, the welcome
push two minutes after sign-up, password changes, replies to questions and assignments, program and session
reminders, video releases and reminders, announcements with "Also send a push notification", and anything
sent from Super Admin → Notifications. Members choose categories in Profile settings; the server applies them.
iPhone/iPad: web push works on iOS/iPadOS 16.4+ only after "Add to Home Screen".

## Security

- Every membership check happens on the server. Session links, recording and resource URLs, community links and the VIP/VVIP welcome are left out of the response unless the member's verified tier and the permission matrix allow them. Locked items are sent as previews with no link.
- Paystack: amounts are set by the server, each payment has a unique reference, every payment is verified with Paystack's API, webhooks are checked with HMAC-SHA512 and then re-verified, and the payment row is locked so it can never be applied twice. Wrong amounts, and VVIP payments made after VVIP was switched off, are held for admin review and do not upgrade anyone.
- Passwords are hashed with bcrypt. Changing a password or deactivating an account signs out every device. Login and registration are rate-limited.
- CMS rich text is sanitized on the server. `javascript:` and other unsafe links are rejected. Cloudinary uploads are only recorded if Cloudinary's signature checks out.
- Secret keys stay in Render's environment settings and are never sent to the browser or shown in the admin.
- Every admin action is written to the audit log.

**Known limit:** recordings and resources use Cloudinary or video-host URLs. The platform only gives those URLs to eligible members, but a member who copies a URL could share it. For stronger protection, host recordings as unlisted or domain-restricted videos (Vimeo, YouTube unlisted), or enable Cloudinary's token-based authentication.

## Reminders and the scheduler

The API checks every minute and creates the 7-day, 3-day and 1-day program reminders, the 1-hour session reminders and the "session starting" announcements. Each is sent once per scheduled date, both on the website and by email. Rules and wording are in Admin → Notifications.

Render's **free** plan puts the API to sleep after 15 minutes without traffic, and reminders pause while it sleeps. Either use a paid instance, or add a free cron job (for example cron-job.org) that calls every 5 minutes:
```
POST https://YOUR-API.onrender.com/api/cron/tick
Header: x-cron-secret: <your CRON_SECRET>
```

## Run it on your own computer

You need Node.js 22.13 or newer.

```
cd server && npm install
npm run local-db            # terminal 1: real PostgreSQL saved in server/.localdb
```
In terminal 2:
```
cd server
set DATABASE_URL=postgres://postgres:postgres@127.0.0.1:54322/postgres
set DATABASE_POOL_MAX=1
set DATABASE_SSL=false
set JWT_SECRET=any-long-local-secret-value-1234567890
npm run dev
```
(On macOS or Linux use `export` instead of `set`, or copy `.env.example` to `.env`.) Then run `npm run create-admin` as in step 5, and in terminal 3:
```
cd client && npm install && npm run dev     # http://localhost:5173
```

## Tests

```
cd server && npm test
```
Runs 74 end-to-end API tests against a real PostgreSQL engine, with local stand-ins for Paystack and Cloudinary. They cover registration, login, onboarding, the Highfield link, every payment path (success, duplicate, bad signature, webhook-only, wrong amount, failure), VIP and VVIP access, VVIP activation and deactivation, community links, recordings, resources, assignments, questions, countdown phases, reminders, email logs, the CMS (draft, preview, publish, restore, unpublish, sanitizing), the media library and admin controls. No real accounts are touched.
