# Deploying Parcel Sync for Click & Drop

Stack (all free tiers): **Render** (web service, Docker) · **Neon** (Postgres) · **Cloudflare Workers** (10-minute cron) · **Shopify Partner/Dev Dashboard** (app config, App Pricing).
Nothing here has been deployed yet. Steps marked 💷 cost money and need Charlie's explicit yes first.

## 0. Accounts Charlie needs (identity steps — in his own name)

| Account | Why | Cost |
|---|---|---|
| GitHub | Render deploys from a repo (private is fine) | Free |
| Shopify Partner (Dev Dashboard) | Create the app, dev store, App Store listing | 💷 one-off **$19** registration before the first App Store submission |
| Render | Web service | Free (sleeps after 15 min idle; the cron keeps it warm) |
| Neon | Postgres | Free (0.5 GB) |
| Cloudflare | Cron worker | Free (100k requests/day; we use 144) |
| Royal Mail Click & Drop | Real API key for testing | Free account; 💷 one real test label ≈ £3–4 |
| Resend (optional) | Email alerts | Free (3,000/month); needs a domain you can add DNS records to |

Support email used everywhere: **buisnessemail+parcelsync@mail.grokbot.com**.

## 1. Generate secrets (once, keep them in a password manager)

    openssl rand -base64 32   # -> ENCRYPTION_KEY  (never rotate casually: stored API keys are encrypted with it)
    openssl rand -hex 32      # -> JOB_SECRET      (must be >= 32 characters; shared with the Cloudflare worker)

## 2. Neon (database)

1. Neon console → **New project** → name `parcel-sync`, Postgres 17, region **AWS Europe West 2 (London)** (closest to Render Frankfurt and UK merchants).
2. Dashboard → **Connect** → copy two strings:
   - **Pooled** (host contains `-pooler`) → `DATABASE_URL`, append `&pgbouncer=true&connection_limit=5`
   - **Direct** (toggle "Connection pooling" off) → `DIRECT_DATABASE_URL`
3. No manual SQL: the container runs `prisma migrate deploy` on start (migration `prisma/migrations/20261214180000_init`).

## 3. GitHub

    cd /workspace/rm-shopify-app
    git remote add origin git@github.com:<charlie>/parcel-sync-click-drop.git
    git push -u origin master

## 4. Render (web service)

1. Render → **New → Web Service** → connect the GitHub repo.
2. Settings:
   - **Language/Runtime:** Docker (uses `Dockerfile`; it builds, prunes dev deps, and on start runs `npm run setup && npm run start` = `prisma generate && prisma migrate deploy`, then the server)
   - **Region:** Frankfurt (EU)
   - **Instance type:** Free
   - **Health check path:** `/jobs/tick` (GET returns `{ ok: true }` without doing work)
   - **Auto-deploy:** On commit
3. **Environment variables:**

| Key | Value |
|---|---|
| `NODE_ENV` | `production` |
| `PORT` | `3000` |
| `SHOPIFY_API_KEY` | Client ID from the Dev Dashboard (step 6) |
| `SHOPIFY_API_SECRET` | Client secret from the Dev Dashboard |
| `SHOPIFY_APP_URL` | `https://<service-name>.onrender.com` (no trailing slash) |
| `SCOPES` | `read_orders,read_all_orders,read_products,read_merchant_managed_fulfillment_orders,write_merchant_managed_fulfillment_orders` |
| `APP_HANDLE` | `parcel-sync-click-drop` (must equal the app handle in the Dev Dashboard) |
| `DATABASE_URL` | Neon pooled string + `&pgbouncer=true&connection_limit=5` |
| `DIRECT_DATABASE_URL` | Neon direct string |
| `ENCRYPTION_KEY` | from step 1 |
| `JOB_SECRET` | from step 1 |
| `CLICKDROP_AUTH_SCHEME` | `bearer` (switch to `raw` only if a live key returns 401 with bearer — see "Live checks") |
| `TICK_BUDGET_MS` | `240000` |
| `RESEND_API_KEY` | optional |
| `ALERT_FROM` | optional, e.g. `Parcel Sync <alerts@yourdomain>` (verified in Resend) |

4. Deploy, then check: `https://<service>.onrender.com/` (landing), `/privacy`, `/support` return 200; `curl -X POST https://<service>.onrender.com/jobs/tick` returns **401**.

> Free-tier caveat: Render free instances spin down after 15 min without traffic and take ~30–60 s to wake. The 10-minute cron prevents that in practice. If Shopify webhooks start failing (5 s timeout) or Render changes its free hours (750 h/month = one always-on service), move to Render Starter (💷 $7/month — needs Charlie's yes).

## 5. Cloudflare Worker (cron)

    cd workers/cron
    npm install
    npx wrangler login                       # Charlie's Cloudflare account
    # edit wrangler.toml: APP_URL = "https://<service>.onrender.com"
    npx wrangler secret put JOB_SECRET       # paste the same JOB_SECRET as Render
    npx wrangler deploy
    npx wrangler tail                        # within 10 minutes you should see {"ok":true,"status":200,...}

Cron: `*/10 * * * *` (UTC). The worker retries 3× with 20 s gaps to ride out cold starts; it never retries a 401 (wrong secret).

## 6. Shopify app config (Dev Dashboard + CLI)

1. Partner account → **Apps → Create app → Create app manually**, name **Parcel Sync for Click & Drop**. Copy Client ID / secret into Render.
2. Link and push config from the repo (needs Charlie's Shopify login once):

       npm install
       npx shopify app config link            # pick the app; fills client_id in shopify.app.toml
       # in shopify.app.toml set application_url and redirect_urls to the Render URL
       npx shopify app deploy                 # pushes scopes, webhooks, URLs; creates an app version

   This registers: `app/uninstalled`, `app/scopes_update`, `orders/paid`, `orders/updated`, `orders/cancelled` and the three compliance topics (`customers/data_request`, `customers/redact`, `shop/redact` → `/webhooks/compliance`).
3. **API access → Protected customer data:** request access, select **Name, Email, Phone, Address** (Level 2). Justification text:
   > The app creates Royal Mail Click & Drop shipping orders from the merchant's paid Shopify orders. Recipient name, address, phone and email are required by Royal Mail to produce a shipping label and send delivery notifications. Data is sent only to the merchant's own Click & Drop account using their API key, stored minimally (order IDs, references, tracking numbers, error messages — no addresses are stored by the app), encrypted in transit and at rest, and deleted on uninstall/redact requests. Retention: sync records 90 days for events, deleted 48 h after uninstall via shop/redact.
   Also complete the data-protection questionnaire (encryption at rest: yes — AES-256-GCM for API keys, Neon encrypts storage; staff access: sole developer; incident response: email the merchant within 72 h).
4. **read_all_orders:** in **API access → Access requests → Read all orders**, request with:
   > Merchants connect their Click & Drop account after they have been trading for a while and need older unfulfilled orders (and missed webhooks) reconciled into Click & Drop. The app only reads unfulfilled, paid orders the merchant chooses to backfill.
   Until approved, installs still work: Shopify silently limits order reads to the last 60 days, so backfill/reconcile beyond 60 days won't return older orders.
5. **App Pricing (managed pricing):** Partner Dashboard → app → **Distribution / Pricing → Manage pricing → Shopify App Pricing**. Create exactly these public plans (names must match `app/lib/billing/plans.ts`):

| Plan name | Price | Billing | Free trial | Plan description / features shown |
|---|---|---|---|---|
| `Free` | $0 | Monthly | — | 50 orders a month · Orders to Click & Drop, tracking back · Order board with Royal Mail's error text · In-app health alerts · Backfill orders from the last 30 days |
| `Standard` | $7.99 | Monthly | 14 days | 750 orders a month · Everything in Free · Email alerts · Backfill orders of any age |
| `Pro` | $14.99 | Monthly | 14 days | 5,000 orders a month · Everything in Standard · Several stores on one Click & Drop account · Priority support |

   Gates enforced in code (`emailAlerts`, `backfillDays` in plans.ts): Free = in-app alerts only and backfill clamped to the last 30 days; Standard/Pro = alert emails and backfill of any age. Leave annual off for launch. The app links merchants to `https://admin.shopify.com/store/<store>/charges/parcel-sync-click-drop/pricing_plans` and reads the active plan via `currentAppInstallation.activeSubscriptions` on every sync. If the handle differs, set `APP_HANDLE` in Render.
6. **App Store listing:** paste from `LISTING.md`. Privacy policy URL: `https://<service>.onrender.com/privacy`; support URL `/support`; support email above.
7. Install on a **development store**, run the live checks below, then 💷 pay the $19 and submit for review.

## 7. Live checks (can only be verified with real accounts)

Use a real Click & Drop key on the dev store:
1. Key validation: paste key → "Connected". If 401 with a known-good key, set `CLICKDROP_AUTH_SCHEME=raw` and redeploy.
2. Place a paid test order (Bogus Gateway) → within 10 min it appears in Click & Drop with reference = order number, correct ISO-2 country code, weights, ex-tax values, service from rules.
3. With "Use my Click & Drop product library" on, confirm saved C&D product details are not overwritten.
4. 💷 Print one real label (≈ £3–4) → next tick creates a Shopify fulfilment with the right carrier/URL and the customer gets the shipping email (if enabled). Check Parcelforce numbers if available.
5. Re-run a tick by hand twice → no duplicate C&D orders (idempotency by reference).
6. Cancel an order in Shopify → C&D order deleted (if unprinted) or flagged.
7. Uninstall → key wiped; reinstall works. Trigger compliance webhooks from the Partner Dashboard → 200.
8. Leave the app idle 20 min → cron log shows ticks; webhooks still under 5 s.
