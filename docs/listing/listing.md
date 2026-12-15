# App Store listing: Parcel Sync for Click & Drop

Draft for the Shopify App Store submission form. Checked against Shopify's current App Store requirements (section 4) and listing best practices, read on 15 Dec 2026:
- https://shopify.dev/docs/apps/launch/shopify-app-store/app-store-requirements
- https://shopify.dev/docs/apps/launch/shopify-app-store/best-practices

Rules applied: no statistics or data, no superlatives ("best", "first", "only"), no guarantees, no reviews or testimonials, no competitor names, no pricing outside the pricing section, and no implied Royal Mail or Shopify affiliation. Character counts are in brackets.

## App name (max 30)
**Parcel Sync for Click & Drop** (28)

Leads with our own brand, "Parcel Sync", and names the integration after it. This matches the name in `shopify.app.toml`.

## App card subtitle (max 62)
**Paid orders to Click & Drop, tracking back to Shopify** (53)

## App introduction (max 100)
**Send paid Shopify orders to Royal Mail Click & Drop and bring tracking numbers back to fulfil them.** (97)

## App details (max 500)
For UK shops that post with Royal Mail or Parcelforce through Click & Drop. Paid orders go to your Click & Drop account automatically, and a 10-minute check picks up anything missed. After you print a label, tracking comes back and fulfils the order. If an order is rejected or needs details, the Orders page shows Royal Mail's reason and a link to fix it. Keep your saved Click & Drop product details, map shipping rates to services, and set customs and IOSS details. Not affiliated with Royal Mail.

(Check the count with the script in this folder: `python3 docs/listing/count.py`.)

## Feature list (max 80 characters each)
1. Paid orders sent to Click & Drop automatically, checked every 10 minutes
2. Tracking numbers written back to Shopify, with optional customer emails
3. Royal Mail's own error message on each problem order, with a link to fix it
4. Keep your saved Click & Drop product details instead of overwriting them
5. Shipping-rate to service mapping, location filters, customs and IOSS

## Integrations (max 6)
- Royal Mail Click & Drop
- Parcelforce (through Click & Drop)

Don't list Shopify itself.

## Category
- Primary: **Orders and shipping → Shipping solutions → Shipping** (apps for shipping out products, including labelling)
- Secondary tag (optional): **Orders and shipping → Orders → Order tracking**

Pick the structured category features that apply: order sync, tracking sync, shipping labels (created in Click & Drop, not by the app), international shipping / customs.

## Search terms (max 5, complete words, one idea each)
1. click and drop
2. royal mail
3. parcelforce
4. order tracking
5. shipping labels

## Languages
English only.

## Pricing details (pricing section only)
Billing method: **Recurring charge**, with one plan marked **Free** (so search results show "Free plan available").

| Plan | Price | Trial | Features |
|---|---|---|---|
| Free | $0 / month | none | 50 orders a month · Orders to Click & Drop, tracking back · Order board with Royal Mail's error text · In-app health alerts · Backfill orders from the last 30 days |
| Standard | $7.99 / month | 14-day free trial | 750 orders a month · Everything in Free · Email alerts · Backfill orders of any age |
| Pro | $14.99 / month | 14-day free trial | 5,000 orders a month · Everything in Standard · Several stores on one Click & Drop account · Priority support |

No charges outside Shopify. Orders over the monthly limit wait and are sent when the merchant upgrades or the month resets.

## URLs
- Privacy policy (required): https://parcel-sync-click-drop.onrender.com/privacy
- FAQ / support: https://parcel-sync-click-drop.onrender.com/support
- Support email: buisnessemail+parcelsync@mail.grokbot.com
- Demo store URL (optional): leave blank unless a development store is set up for merchants to view. Not needed.

## Install requirements / eligibility
- Sales channel requirement: none. The app doesn't embed anything in the Online Store.
- Geography (requirement 4.3.8): the merchant needs a Royal Mail Click & Drop account, which is mainly for UK businesses. Mention this in the details ("Requires a Royal Mail Click & Drop account with API access"). If the form offers a country filter, choose United Kingdom plus other countries where Click & Drop accounts exist.

## Images
| File | Size | Use | Alt text |
|---|---|---|---|
| `app-icon-1200.png` | 1200×1200 | App icon | Parcel with sync arrows |
| `feature-media-1600x900.png` | 1600×900 | Feature image | Parcel Sync for Click & Drop: Shopify orders to Click & Drop, tracking back to Shopify |
| `screenshot-1-connect-1600x900.png` | 1600×900 | Screenshot 1 | Setup page showing the steps to create a Click & Drop API key and connect it |
| `screenshot-2-dashboard-1600x900.png` | 1600×900 | Screenshot 2 | Dashboard showing the connection status, sync health and monthly order counts |

The icon and feature image were drawn as SVG and rendered to PNG. They use no Royal Mail or Shopify marks or colours, and have no pricing.
The screenshots have no browser chrome and no personal data. Plan names and limits were painted out because pricing isn't allowed in images (4.2.2).
