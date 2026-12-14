// Shopify App Pricing (formerly Managed Pricing) plans.
// These are configured in the Partner/Dev Dashboard, NOT in code (Shopify hosts the plan page and
// creates the subscription). Names here MUST match the dashboard plan names exactly; the app reads
// currentAppInstallation.activeSubscriptions[].name to find the merchant's plan.

export interface Plan {
  name: "Free" | "Standard" | "Pro";
  priceUsd: number;
  monthlyOrders: number;
  trialDays: number;
  /** Alert emails (Resend). Plans without it get in-app alerts only. */
  emailAlerts: boolean;
  /** How far back a backfill may reach, in days. null = any age. */
  backfillDays: number | null;
  features: string[];
}

export const PLANS: Plan[] = [
  {
    name: "Free",
    priceUsd: 0,
    monthlyOrders: 50,
    trialDays: 0,
    emailAlerts: false,
    backfillDays: 30,
    features: ["50 orders a month", "Orders to Click & Drop, tracking back", "Order board with Royal Mail's error text", "In-app health alerts", "Backfill orders from the last 30 days"],
  },
  {
    name: "Standard",
    priceUsd: 7.99,
    monthlyOrders: 750,
    trialDays: 14,
    emailAlerts: true,
    backfillDays: null,
    features: ["750 orders a month", "Everything in Free", "Email alerts", "Backfill orders of any age"],
  },
  {
    name: "Pro",
    priceUsd: 14.99,
    monthlyOrders: 5000,
    trialDays: 14,
    emailAlerts: true,
    backfillDays: null,
    features: ["5,000 orders a month", "Everything in Standard", "Several stores on one Click & Drop account", "Priority support"],
  },
];

export const FREE_PLAN = PLANS[0];

export function planByName(name: string | null | undefined): Plan {
  if (!name) return FREE_PLAN;
  return PLANS.find((p) => p.name.toLowerCase() === name.trim().toLowerCase()) ?? FREE_PLAN;
}

/**
 * The earliest date a backfill may start on this plan. Returns the requested date unchanged when the
 * plan allows any age, otherwise clamps it to (now - backfillDays).
 */
export function clampBackfillFrom(plan: Plan, requested: Date, now: Date): { from: Date; clamped: boolean } {
  if (plan.backfillDays === null) return { from: requested, clamped: false };
  const earliest = new Date(now.getTime() - plan.backfillDays * 86400_000);
  return requested < earliest ? { from: earliest, clamped: true } : { from: requested, clamped: false };
}

/** Label for the backfill date field, matching the plan's limit. */
export function backfillLabel(plan: Plan): string {
  return plan.backfillDays === null
    ? "Send unfulfilled paid orders placed since (one-off, any age)"
    : "Send unfulfilled paid orders placed since (one-off, last " + plan.backfillDays + " days on " + plan.name + "; any age on Standard and Pro)";
}

/** Shopify-hosted plan selection page. appHandle = the app's handle in the Partner Dashboard. */
export function planSelectionUrl(shopDomain: string, appHandle: string): string {
  const store = shopDomain.replace(/\.myshopify\.com$/, "");
  return "https://admin.shopify.com/store/" + store + "/charges/" + appHandle + "/pricing_plans";
}
