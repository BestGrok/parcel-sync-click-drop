# App Store listing — Parcel Sync for Click & Drop

Draft copy within Shopify's limits (checked with character counts below). UK English for the listing, prices in USD as Shopify requires.

## App name (≤30)
**Parcel Sync for Click & Drop** (28)

## App card subtitle (≤62)
**Royal Mail orders out, tracking back. Never miss an order.** (58)

## App introduction (≤100)
Send paid Shopify orders to Royal Mail Click & Drop and get tracking back automatically, reliably. (98)

## App details (≤500)
Built for UK shops that ship with Royal Mail and Parcelforce through Click & Drop. Paid orders are sent every 10 minutes, and a safety sweep catches any webhook Shopify misses, so orders don't go missing. When you print a label, the tracking number comes back and the order is fulfilled. If Royal Mail rejects an order, you see its exact error and a one-click link to fix it. Your saved Click & Drop product details are never overwritten. Not made by or affiliated with Royal Mail. (481)

## Feature list (≤80 each; counts 77, 75, 74, 64, 72)
1. Paid orders sent to Click & Drop automatically, with a 10-minute safety sweep
2. Tracking numbers sync back and fulfil orders, with customer emails optional
3. Royal Mail's exact error text on every failed order, plus a link to fix it
4. Keeps your Click & Drop product details: we never overwrite them
5. Multi-location filter, service rules, customs and IOSS for international

## Search terms (5)
1. click and drop
2. royal mail
3. royal mail tracking
4. shipping labels uk
5. parcelforce

## Category
Store management → Shipping & delivery → Order fulfilment / Shipping labels (pick the closest the dashboard offers).

## Pricing (mirrors App Pricing plans)
Feature wording is identical to the in-app plan page (`app/lib/billing/plans.ts`) and the App Pricing plan descriptions in DEPLOY.md.

- **Free** — $0: 50 orders a month · Orders to Click & Drop, tracking back · Order board with Royal Mail's error text · In-app health alerts · Backfill orders from the last 30 days
- **Standard** — $7.99/month, 14-day free trial: 750 orders a month · Everything in Free · Email alerts · Backfill orders of any age
- **Pro** — $14.99/month, 14-day free trial: 5,000 orders a month · Everything in Standard · Several stores on one Click & Drop account · Priority support

## Key benefits blocks (title ≤ 35 / text ≤ 140)
- **No more missing orders** — Webhooks plus a sweep every 10 minutes. Orders Shopify forgets to send still reach Click & Drop.
- **Errors you can actually fix** — See Royal Mail's own message (bad postcode, missing weight) and jump straight to the order or product to fix it.
- **Your C&D setup stays put** — Use your Click & Drop product library and rules. We send only what's needed and never overwrite saved products.

## Screenshot plan (1600×900, 3–6 images, no prices/reviews/PII)
Use the dev store with fake customer data ("Test Customer", 1 Example Road).
1. **Dashboard** — health banner "All good, last sync 2 min ago", counters (Sent today, Awaiting label, Fulfilled). Caption: "See sync health at a glance."
2. **Order board** — mix of Sent/Fulfilled/Held rows, one Failed row showing Royal Mail's error text and "Fix address" link. Caption: "Royal Mail's error, and the fix, in one place."
3. **Onboarding** — API key step with "Connected ✓" and backfill date. Caption: "Connect in under 2 minutes."
4. **Settings** — "Use my Click & Drop product library" toggle on, location checkboxes, service rules box. Caption: "Your rules, your product library."
5. **Tracking in Shopify** — Shopify order page with the fulfilment showing the Royal Mail tracking number. Caption: "Tracking back in Shopify automatically."
6. (Optional) **Plans page** in app. Caption: "Free for small shops."

Feature image / app icon: simple parcel + sync arrows in a neutral colour. **Avoid Royal Mail red/yellow, the crown or their logo** (trademark; reviewers reject implied affiliation).

## URLs and contacts
- Privacy policy: `https://<app-url>/privacy`
- Support / FAQ: `https://<app-url>/support`
- Support email: buisnessemail+parcelsync@mail.grokbot.com
- Demo store: dev store URL with password, added at submission

## Reviewer testing instructions (submission form)
1. Install on the review store. The app opens on onboarding.
2. Without a Click & Drop key you can view all screens. To test syncing, use the test key we provide privately in the submission notes (we'll create a dedicated Click & Drop test account).
3. Place a paid test order, then press "Sync now" on the dashboard; it appears under Orders as Sent.
4. Compliance webhooks: /webhooks/compliance (HMAC-verified, 401 on bad HMAC).
