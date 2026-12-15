# Deploy checklist: Render free web service

App: **Parcel Sync for Click & Drop**. Repo: https://github.com/BestGrok/parcel-sync-click-drop (public).
This file lists **names only**. Never commit secret values.

## 1. Create the service

Render dashboard → **New → Web Service → Public Git Repository** → paste
`https://github.com/BestGrok/parcel-sync-click-drop` (branch `master`).

| Setting | Value |
|---|---|
| Language / Runtime | **Node** |
| Region | Frankfurt (EU) |
| Instance type | **Free** |
| Build command | `npm ci --include=dev && npx prisma generate && npm run build` |
| Start command | `npm run setup && npm run start` (= `prisma generate && prisma migrate deploy`, then `react-router-serve ./build/server/index.js`) |
| Health check path | `/jobs/tick` (GET returns `{"ok":true}`, no side effects) |
| Auto-deploy | On commit |

Notes:
- `--include=dev` is required: Render sets `NODE_ENV=production`, which would otherwise skip vite/typescript needed for the build. `prisma` and `@react-router/serve` are runtime dependencies, so they survive.
- Node version: `.node-version` = 22 (engines `>=22.12`). Optionally set env `NODE_VERSION=22`.
- `package-lock.json` is committed so `npm ci` works.
- Alternative: Docker runtime (uses the `Dockerfile`, which does the same build and starts with `npm run docker-start`).
- Alternative: Blueprint from `render.yaml` (same commands; secrets prompted).
- The start command runs `prisma migrate deploy`, which uses `DIRECT_DATABASE_URL`.

## 2. Environment variables

| Name | Required | Where the value comes from |
|---|---|---|
| `NODE_ENV` | yes | `production` |
| `NODE_VERSION` | optional | `22` |
| `SHOPIFY_API_KEY` | yes | Shopify Dev Dashboard → app → Client ID (stored on the box at `/home/box/.secrets/shopify_app.env`) |
| `SHOPIFY_API_SECRET` | yes | Shopify Dev Dashboard → app → Client secret (same file). Never paste into chat or git |
| `SHOPIFY_APP_URL` | yes | `https://parcel-sync-click-drop.onrender.com` (no trailing slash) |
| `SCOPES` | yes | `read_orders,read_all_orders,read_products,read_locations,read_merchant_managed_fulfillment_orders,write_merchant_managed_fulfillment_orders` |
| `APP_HANDLE` | yes | `parcel-sync-click-drop` (must equal the app handle in the Dev Dashboard) |
| `DATABASE_URL` | yes | Neon console → project `parcel-sync` → Connect → **pooled** string (host has `-pooler`), append `&pgbouncer=true&connection_limit=5` |
| `DIRECT_DATABASE_URL` | yes | Neon console → Connect → **direct** string (pooling off). Used by `prisma migrate deploy` |
| `ENCRYPTION_KEY` | yes | Generate once: `openssl rand -base64 32`. Never change after Click & Drop keys are stored |
| `JOB_SECRET` | yes | Generate once: `openssl rand -hex 32` (>= 32 chars). Same value goes into the Cloudflare cron worker |
| `CLICKDROP_AUTH_SCHEME` | optional | `bearer` (default). Switch to `raw` only if a known-good Click & Drop key gets 401 |
| `TICK_BUDGET_MS` | optional | `240000` (default) |
| `RESEND_API_KEY` | optional | Resend dashboard (email alerts; in-app alerts otherwise) |
| `ALERT_FROM` | optional | e.g. `Parcel Sync <alerts@verified-domain>` |
| `SHOP_CUSTOM_DOMAIN` | optional | leave unset |

## 3. Shopify app settings (Dev Dashboard)

- App URL: `https://parcel-sync-click-drop.onrender.com`
- Redirect URL: `https://parcel-sync-click-drop.onrender.com/auth/callback` (matches the code: `authPathPrefix: "/auth"` + library callback `/callback`, served by `app/routes/auth.$.tsx`)
- Scopes (currently empty in the dashboard; set these):
  - `read_orders`: read orders and shipping address
  - `read_all_orders`: backfill/reconcile orders older than 60 days (paid plans; needs Shopify approval. Without it Shopify limits reads to 60 days)
  - `read_products`: `product`/`variant` access and InventoryItem customs fields (HS code, country of origin)
  - `read_locations`: list locations for the per-location filter in Settings
  - `read_merchant_managed_fulfillment_orders`: read open fulfilment orders
  - `write_merchant_managed_fulfillment_orders`: create fulfilments with tracking
- Webhooks: see `shopify.app.toml` (pushed with `shopify app deploy`, or set in the dashboard).

## 4. After deploy, check

- `GET /`, `/privacy`, `/support` → 200
- `GET /jobs/tick` → 200 `{"ok":true}`
- `POST /jobs/tick` without the bearer secret → 401
- Install on a development store → OAuth returns to `/auth/callback`
