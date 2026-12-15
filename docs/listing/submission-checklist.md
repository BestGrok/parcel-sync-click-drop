# App Store submission checklist: Parcel Sync for Click & Drop

Status as of 15 Dec 2026, 20:00 UK time. ✅ done · ⚠️ needs action before submitting · 👤 needs the Partner/Dev Dashboard (done by the bot in a browser, not by Charlie)

## Listing assets
- ✅ App icon 1200×1200: `docs/listing/app-icon-1200.png`
- ✅ Feature image 1600×900: `docs/listing/feature-media-1600x900.png`
- ✅ Listing copy within limits: `docs/listing/listing.md`
- ⚠️ Screenshots: 2 of the 3–6 required are ready (`screenshot-1-connect`, `screenshot-2-dashboard`). Still to capture, on the dev store after the successful sync:
  1. **Orders page showing #1001 as "In Click & Drop"** (or "Fulfilled" with tracking). The existing `connected-orders.png` is empty and `test-order.png` shows the old billing-address rejection, so neither can be used.
  2. **Settings page** (sending options, service mapping, international/IOSS).
  3. **Dashboard after the successful sync**, showing "Sent to Click & Drop" at 1 or more. Optional but better than the current 0/50 capture.
  4. Optional: the **Shopify order page for #1001** showing the fulfilment and tracking, once a label is printed in Click & Drop.
  5. Optional: **Plan page**. It shows prices, so it can't go in the listing (4.2.2). Skip it for the listing.
  Capture at 1600×900 or larger, with no browser chrome. Then frame them the same way (scale to 1600 wide and pad to 900 tall).

## App requirements (code)
- ✅ Privacy policy URL: the app serves https://parcel-sync-click-drop.onrender.com/privacy (HTTP 200). Updated today: the operator's name and business address were added, and the out-of-date "Cloudflare (scheduler)" sub-processor was replaced with cron-job.org, which receives no data.
- ✅ Support page: https://parcel-sync-click-drop.onrender.com/support (HTTP 200)
- ✅ Mandatory compliance webhooks: `customers/data_request`, `customers/redact` and `shop/redact` go to `/webhooks/compliance`, set in `shopify.app.toml`. Live check: a bad HMAC gets **401** on all three.
- ✅ `app/uninstalled` webhook: a bad HMAC gets 401. `orders/*` webhooks: a bad HMAC gets 401.
- ✅ Billing through Shopify (requirement 1.2): uses **Shopify App Pricing** (managed pricing). The app reads `currentAppInstallation.activeSubscriptions` and sends merchants to Shopify's hosted plan page (`/charges/<handle>/pricing_plans`). Upgrades and downgrades happen there. 👤 The three plans (Free $0 / 50, Standard $7.99 / 750 with a 14-day trial, Pro $14.99 / 5,000 with a 14-day trial) must be created in the dashboard with exactly these names.
- ✅ Embedded app with session tokens (App Bridge), GraphQL Admin API only, expiring offline tokens (`future.expiringOfflineAccessTokens: true`).
- ✅ OAuth right after install, with no manual shop-domain entry in the embedded flow.
- ⚠️ `read_all_orders` is still listed in `shopify.app.toml`, `render.yaml`, `.env.example` and the deploy docs, but Shopify rejected it and the live app runs without it (60-day limit). Remove it from the TOML before `shopify app deploy`, or reviewers may ask why it's there. Also change the listing and plan text "Backfill orders of any age" if orders older than 60 days can't be read.
- ⚠️ Protected customer data: the app reads customer name, address, phone and email (level 2). 👤 Request protected customer data access and fill in the data protection questionnaire in the dashboard before review.

## Submission form
- 👤 Distribution: choose **Shopify App Store** as the distribution method.
- 👤 Emergency developer contact (4.5.6): set it to buisnessemail+parcelsync@mail.grokbot.com in the partner organisation settings.
- ⚠️ Demo screencast (4.5.3): required. An English video, or one with English subtitles, showing step-by-step setup: install, create the Click & Drop API key, connect, a paid test order arriving in Click & Drop, and tracking coming back. Not recorded yet. It can be recorded from the dev store.
- ⚠️ Reviewer test credentials (4.5.4–4.5.5): reviewers need a **Click & Drop API key for a test account** that works without 2FA, plus step-by-step instructions. The draft instructions are in `LISTING.md`. A dedicated Click & Drop test account or key hasn't been set up for reviewers yet. Never put the key in the repo.
- 👤 App icon upload, listing fields, privacy URL, category and pricing: entered from `listing.md`.
- 👤 **$19 one-off Shopify App Store registration fee**: this is the only item expected to need Charlie, because it spends his money.

## Done in this pass
- Privacy page fix (see above). Tests: 117 passed, 5 skipped. Build and typecheck run before commit.
