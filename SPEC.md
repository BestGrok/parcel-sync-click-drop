# SPEC — Royal Mail Click & Drop sync for Shopify (working name: "Parcel Sync for Click & Drop")

Status: Phase 1 feasibility done (14 Dec 2026). Phase 2 scaffold in this repo. Nothing deployed and no external accounts created.

## 1. Decision

**GO (technically feasible, no blockers). Commercially AMBER**: four new rivals launched Sep–Nov 2026.

| Question | Finding | Source |
|---|---|---|
| Is there a public API? | Yes. Click & Drop REST API v1, base https://api.parcel.royalmail.com/api/v1, Swagger 2.0 (release 20261211.4, 11 Dec 2026) | https://api.parcel.royalmail.com/ , spec snapshot docs/research/click-and-drop-api-v1.yaml |
| Who can get a key? | Any Click & Drop account holder: Settings → Integrations → "Click & Drop API" → copy the auth key. One API integration per account. Free; there's no API fee | https://help.parcel.royalmail.com/hc/en-gb/articles/360011462338 |
| Auth | Static API key in the Authorization header (help example sends the bare key; Swagger says "Bearer <key>": confirm on a live account). Deleting/recreating the integration issues a new key, so we must handle 401 | same |
| Create orders | POST /orders, batch "items", partial success (createdOrders / failedOrders with Royal Mail's own error text) | spec |
| Tracking back | GET /orders/{ids} (≤100 ids or quoted references per call) returns printedOn / shippedOn / trackingNumber / packages[].trackingNumber. Works for all accounts | spec; help article |
| Labels via API | GET /orders/{ids}/label and inline label on create are **OBA (contract) accounts only**, so pay-as-you-go (OLP) accounts get 403. "Cannot retrieve labels and other documents for OLP accounts" | spec; help article |
| Rate limit | 5 calls/second per account, HTTP 429 above that | spec "Rate Limits" tag |
| Sandbox | **None.** No test environment. Every test order is real (delete unlabelled ones afterwards) | github.com/zVPS/royal-mail-click-drop-rest-api-client/issues/1 (quotes RM support) |
| ChannelShipper-only endpoints | /orders/full, /orders/{ids}/full, status "despatchedByOtherCourier", so we can't read full order details back. Not needed | spec |
| Third-party use / terms | C&D T&Cs forbid letting third parties *use the Services or carry out a Transaction* (reselling postage, sharing access). They don't forbid software that the merchant connects with their own key. Royal Mail itself runs a third-party partner programme, and unofficial integrations (Postly since Jun 2024, 20 five-star reviews) operate openly. We never buy postage or log into the merchant's account. Residual risk: RM could change terms or throttle | https://help.parcel.royalmail.com/hc/en-gb/articles/360004605273 ; https://www.royalmail.com/business/parcels/shipping-solutions/third-party-partners |
| Royal Mail Shipping API v3 (Pro Shipping) | Needs an OBA business contract, approval, in-house IT and ~100+ items/day. Wrong fit for small merchants; ignore for MVP | https://www.royalmail.com/business/parcels/shipping-solutions/api-shipping ; https://developer.royalmail.net/start |
| Platform future | Click & Drop is Royal Mail's single shipping platform. Parcelforce customers have been migrating onto it since 12 Jan 2026, which grows the user base | parcelforce.net login notice; help.parcel.royalmail.com release notes |

**Main business risk:** the market went from 1 credible third-party app (Postly) to 5 in three months. Shipping King launched 17 Sep, Cleatly 19 Oct (developer "DONG HOA AI DATA GENERATION LTD"), AK/Aislekit 30 Oct and ProSync 24 Nov 2026. All four have 0 reviews. That's the same AI-flood pattern seen in compliance apps, but less advanced. Pain is real and chronic (see §2). Reviews and support quality decide ranking, and nobody new has won that yet.

**Kill criterion:** fewer than 10 installs or 0 paying shops by week 8 after listing → stop investing and move on.

## 2. What merchants complain about (official app, 1.7★ from 90 reviews, 60 × 1★ and 15 × 2★)

Source: https://apps.shopify.com/click-drop-app/reviews (1★ filter, pages 1–5; 2★ filter)

1. **Orders silently stop importing / integration drops while showing "connected"**. This is the dominant complaint, roughly 70% of 1★ reviews.
   - "Was working brilliantly, now doesn't pull orders through from my website despite saying it's connected" (Kate Phipps Jewellery, Apr 2026)
   - "imports about 80% of our orders, then misses several!" (SW Coast Refills, Jul 2025)
   - "never upload any order to royal mail at all" (Cedar Umbrella, Sep 2026); also Lovely Eira, Opretty, Ava Loves Rosie, Unze London (Jun 2026), DRYSURE (Feb 2026), Belfast Books (Dec 2025)
2. **Reconnect loops**: "Keeps asking to update and connect but doesn't" (The Village Refill, Jul 2025); "can't reconnect store" (Fabled Cutters, May 2026)
3. **No visibility inside Shopify**: "No app access to review settings or issues" (BOLDCUBE Scooters, Aug 2025); the app page itself errors (Rhoose Point Remedies)
4. **Tracking/fulfilment not written back**: "does not send tracking info back to shopify so we are having to do this manually to 100+ orders per day" (Re:gn Wholesale, Feb 2024); "does not mark orders as dispatched" (Mia Ishaaq, Nov 2023); C&D shows despatched but Shopify isn't fulfilled (Quality Control, Jun 2026)
5. **Support takes weeks**: "taken over 4 weeks" (Hunter and Walker, Jun 2026); "took 1 month to respond" (MagCAD Designs, May 2025)
6. **Data mapping overwrites the merchant's choices**: Shopify descriptions overwrite customs Goods Description, no override (LightStrips, Sep 2026); product weights ignored after an RM change (MagCAD, May 2025); "all parcels pulling through as large letters" (Prof & Doc review of Postly setup)
7. **Multi-location bugs**: pulls orders from all locations / wrong location (Urban Veda Nov 2023; Ayumi Naturals Jan 2024; Jun 2025 review)
8. **Duplicates**: "pulls through 3 duplicate orders every time" (Ayumi Naturals)
9. **Import window limits**: only Paid + Unfulfilled orders ≤7 days old (RM reply, Aug 2025); "only import orders that are 60 days old, no good if you take pre orders" (Marley's Homeware)
10. **International/customs errors**: "Duty amount cannot be zero" on USA orders (The Viking Dragon, Dec 2025)
11. Wants: buy postage from the Shopify order screen at own RM rates; age-verification service (Fountainhall Wines, Oct 2026). Several say "would rather pay and have it work" (Ayumi Naturals; Mia Ishaaq).

What Postly reviewers praise (https://apps.shopify.com/click-and-drop-integration/reviews) is responsive founder support ("Tony"), "just works", and items flowing through with products. Fixes they mention: VAT added twice, letters vs parcels mapping.

## 3. Competitors (App Store, checked 14 Dec 2026)

| App | Launched | Rating | Price | Notes |
|---|---|---|---|---|
| Click & Drop (Royal Mail, official) | Oct 2022 listing | 1.7 (90) | Free | Pull-based, only paid+unfulfilled ≤7 days, no in-app UI |
| Postly: Click and Drop Sync (Far Out Apps) | 7 Jun 2024 | 5.0 (20) | $9.99 ≤500 / $14.99 ≤1,500 / $24.99 ≤3,000 (+$0.01), 14-day trial | Two-way sync, manual "sync" step mentioned; single dev |
| ProSync for RM Click and Drop (LItew8 Ltd) | 24 Nov 2026 | 0 | $9.99 + usage (750 free, then $0.01) / $14.99 (1,500 free); 7-day trial | Cut-off sync, "SyncGuard", health check, split fulfilment, OBA+PAYG, multi-store on Pro |
| AK: Royal Mail Click and Drop (Aislekit) | 30 Oct 2026 | 0 | Free 30/mo; £12 (100); £17.28 (500); £59.99 unlimited; 7-day trial | Edits replace C&D order, missed-order sweep every 15 min, RM error reasons, packing slips, EORI |
| Cleatly: Click and Drop Sync (DONG HOA AI DATA GENERATION LTD) | 19 Oct 2026 | 0 | Free 30; $5 (500); $19 (3,000); $39 unlimited; 3-day trial; external charges possible | Customs holds, 15-min re-check, edits/cancellations |
| Shipping King – Royal Mail (Aspen Consulting) | 17 Sep 2026 | 0 | 15p/label or $13.47 (100 labels) / $26.96 (500) | Label creation (OBA-style), CN22/23, manifesting |
| Zenstores (Mechfeed) | 2015 | 4.9 (102) | Contact sales | Full multi-carrier shipping platform: different, pricier segment |

## 4. Product: MVP scope (ordered by the complaint list)

P0 (launch):
1. **Push paid orders** to C&D within ~1 minute (orders/paid webhook) + **sweep every 10 minutes** (catches missed webhooks), with **no age limit** (pre-orders) and a manual "Send now" / backfill by date. *(Complaints 1, 9)*
2. **Pull tracking back + fulfil in Shopify** with Royal Mail/Parcelforce tracking, optional customer notification, multi-package numbers. *(4)*
3. **Order status board inside Shopify admin**: every order shows Sent / Held / Failed / Fulfilled with **Royal Mail's own error text** and a one-click fix link (edit product weight/HS code, edit address). No "connected but silent" state. *(1, 3)*
4. **Health check + alerts**: key invalid (401), C&D unreachable, held/failed orders, or "no orders sent in 24h while Shopify had orders". Banner plus email (once a day max per issue). *(1, 2, 5)*
5. **Idempotent, duplicate-proof sending**: deterministic orderReference + DB unique key + reference lookup before any retry. *(8)*
6. **Mapping you control**: shipping-rate-title → Royal Mail service code & package format rules; fallback weight; packaging weight; **"use my Click & Drop product library" mode** (send SKU+qty only, so customs descriptions/weights saved in C&D are never overwritten). *(6)*
7. **Location filter** for multi-location shops; skip tags (e.g. collection, digital). *(7)*
8. **International basics**: HS code + origin from Shopify products; hold with a clear reason if missing; IOSS; customs category. *(10)*
9. Cancel in Shopify → delete C&D order **only if no label printed** (never void printed labels: RM Revenue Protection charges).

P1 (after first 10 installs):
- Order edits before label → replace in C&D (delete+recreate when unprinted).
- OBA accounts: print labels from inside Shopify (GET /label). This is the "buy from the order screen" wish, OBA only.
- Multi-store per C&D account (reference prefix is already in the data model).
- Daily digest email; CSV export of sync log.

Not doing: rate shopping, multi-carrier, checkout rates, buying postage for OLP accounts (no API for it, and it would breach "carry out a Transaction" terms).

## 5. Architecture & data model

- Shopify React Router app template (Remix successor; Remix is now legacy), Node 22, Polaris web components, embedded app, session tokens.
- Postgres via Prisma (schema in prisma/schema.prisma): **Shop** (encrypted C&D key, settings JSON, account type OLP/OBA, health fields, monthly counter), **SyncedOrder** (state machine: PENDING → SENDING → SENT → FULFILLED; HELD; FAILED; SKIPPED; CANCELLED; unique on shop+orderId and shop+reference; attempts/nextAttemptAt; tracking numbers), **SyncEvent** (no PII audit trail, 90-day retention), **Session**.
- Modules: app/lib/clickdrop (API client: rate limiter at 4/s, retry/backoff, typed errors), app/lib/sync/mapOrder.ts (Shopify → C&D with holds/skips), app/lib/sync/tracking.ts (fulfil decisions), app/lib/shopify/fulfil.server.ts (fulfillmentCreate with trackingInfo), app/lib/crypto.server.ts (AES-256-GCM for keys).

### Sync flow
1. orders/paid webhook (and the 10-minute sweep of orders updated since the last sweep) → upsert SyncedOrder(PENDING); respond 200 fast.
2. Worker: per shop, batch up to 25 PENDING → mapOrder → HELD (reasons) / SKIPPED / payload. Mark SENDING, POST /orders. created → SENT (store clickDropId); failed → FAILED with RM message (merchant fixes, clicks retry).
3. Uncertain write (network/5xx on POST): look up by reference first; if found → SENT, else back to PENDING with backoff. **Never blind-retry a POST.**
4. Tracking poll every 10 min: GET /orders/{ids} for SENT orders (100 per call) → decideFulfilments → fulfilWithTracking → FULFILLED. Orders older than 30 days with no label → flagged, not polled every cycle.
5. orders/cancelled → if SENT and not printed: DELETE in C&D; else flag "label already printed, cancel it in Click & Drop".

### Error handling / retry
- 429: honour Retry-After, else exponential backoff (0.5 s → 30 s, jitter). Limiter keeps us under 5/s per key.
- 5xx/network on GET/PUT/DELETE: retry up to 4×. On POST: reconcile by reference (above).
- 401: mark keyInvalidSince, pause that shop's jobs, banner + email "Your Click & Drop key changed: paste the new one".
- 403 on label: account is OLP → hide label features.
- Per-order exponential backoff (attempts, nextAttemptAt; max 6, then FAILED + alert).
- Shopify userErrors on fulfil: record, alert, retry next cycle (idempotent: no open fulfilment orders = done).

## 6. Shopify requirements checklist
- Template: Shopify/shopify-app-template-react-router (cloned 30 Oct 2026 commit 81eb98b). Remix template is legacy.
- Scopes: read_orders, read_products, read_merchant_managed_fulfillment_orders, write_merchant_managed_fulfillment_orders.
- **Protected customer data Level 2** (name, address, phone, email). Request in Dev Dashboard with justification; implement L1 (minimisation, purpose disclosure, DPA, retention, encryption at rest and in transit) and L2 (encrypted backups, test/prod isolation, access control/logging, strong passwords, incident-response policy). Phone/email sending can be switched off per shop. https://shopify.dev/docs/apps/launch/protected-customer-data
- Webhooks: app/uninstalled, app/scopes_update, orders/paid, orders/updated, orders/cancelled; **mandatory compliance**: customers/data_request, customers/redact, shop/redact (in shopify.app.toml). https://shopify.dev/docs/apps/build/compliance/privacy-law-compliance
- Fulfilment: Admin GraphQL 2026-10, order.fulfillmentOrders → fulfillmentCreate(fulfillment:{lineItemsByFulfillmentOrder, trackingInfo:{company:"Royal Mail", numbers, urls}, notifyCustomer}). "Royal Mail" is a recognised carrier name.
- Billing: **Shopify App Pricing** (formerly Managed Pricing) is the default for new public apps. Plans are configured in the dashboard, so don't call appSubscriptionCreate. Must allow upgrade/downgrade without contacting support. https://shopify.dev/docs/apps/launch/billing/shopify-app-pricing
- App review: embedded with session tokens, immediate OAuth redirect on install, no broken pages, Lighthouse impact minimal (no storefront code here), test credentials + screencast for reviewers (reviewers need a working C&D API key: supply a test account), listing assets (1600×900 feature image, screenshots), privacy policy URL, support email. Built for Shopify later (needs installs/reviews).
- Fees: one-off $19 App Store developer registration (needs Charlie's approval). Revenue share 0% on first $1M.

## 7. Pricing (Shopify App Pricing, USD, 14-day trial)
Evidence: Postly $9.99/$14.99/$24.99 with real paying users; new rivals undercut (Cleatly $5/500, AK free 30). Undercutting an AI-built rival to $5 is a race to the bottom; reliability, not price, is the pitch.

| Plan | Price | Orders/mo | Includes |
|---|---|---|---|
| Free | $0 | 50 | Everything in P0 (beats rivals' 30) |
| Standard | $7.99 | 750 | + email alerts, backfill any age |
| Pro | $14.99 | 5,000 | + multi-store, OBA label printing (P1), priority support |

Brief's "Free 25" changed to 50 because two rivals give 30 free.

## 8. Listing
- Name (≤30): **Parcel Sync for Click & Drop** (28). Fallback: "Dropline: Click & Drop Sync" (27). Avoid leading with "Royal Mail" (trademark; we're unofficial and say so).
- Subtitle/tagline: "Royal Mail orders out, tracking back. Never miss an order."
- Search terms (listing form takes 5): click and drop, royal mail, royal mail tracking, shipping labels uk, parcelforce. Others for description/SEO: click & drop sync, royal mail integration, order sync, uk shipping, tracking sync.
- Mandatory disclaimer: "Not made by or affiliated with Royal Mail."

## 9. Hosting (no credit card)
Choice: **Render free web service** (Docker or Node) + **Neon free Postgres** + **Cloudflare Workers free cron trigger** that calls POST /jobs/tick every 10 minutes with a shared secret.
- Render free: spins down after 15 min idle, ~1 min cold start, 750 instance-hours/month (one always-warm service = ≤744 h, so it fits), free Render Postgres expires after 30 days (so use Neon instead), "not for production". The 10-min tick keeps it warm so webhooks (5 s timeout, Shopify retries) and admin loads stay fast. https://render.com/docs/free
- Neon free: 100 CU-hours/project/month, 1 GB storage, scale-to-zero after 5 min, no card. https://neon.com/pricing
- Cloudflare Workers free: 5 cron triggers/account, every minute possible.
- Rejected: Vercel Hobby (cron once/day only, and Hobby is non-commercial); Fly.io (card required); Supabase free (pauses after inactivity).
- Upgrade path once paying: Render Starter (~$7/mo), needs Charlie's approval.

Accounts Charlie must open (his name, bot inbox as email, free tiers, no card): GitHub (repo + Render deploy), Render, Neon, Cloudflare. Already have: Shopify Partner (2FA pending), dev store (free, created from the Partner dashboard). For live testing, a **free Click & Drop account** plus **one real label (~£3–4) needs Charlie's approval** because there's no sandbox. Alternatively, recruit a friendly merchant as a beta.

## 10. Build plan
Week 1: routes (settings/key entry with verifyKey, order board), webhooks, worker tick, Prisma migrations on Neon. Week 2: live test against a C&D account, review assets, privacy policy, protected-data request, submission. Review typically takes 1–3 weeks.

## 11. Open items to verify live
- Authorization header format (Bearer vs bare key).
- Address countryCode: ISO-2 accepted? (Spec allows max 3. We send ISO-2.)
- Whether printedOn+trackingNumber appears for OLP labels before "despatched" (expected yes).
- Parcelforce tracking-number pattern (heuristic in tracking.ts).
