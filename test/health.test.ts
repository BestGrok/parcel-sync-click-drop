import { describe, expect, it } from "vitest";
import { alertsToEmail, computeHealth } from "../app/lib/sync/health";
import { MemoryStore } from "../app/lib/sync/memoryStore";
import { planByName, planSelectionUrl, PLANS } from "../app/lib/billing/plans";

const now = new Date("2026-12-14T12:00:00Z");
const zero = { PENDING: 0, HELD: 0, SENDING: 0, SENT: 0, FAILED: 0, FULFILLED: 0, SKIPPED: 0, CANCELLED: 0 };

async function shop(patch = {}) {
  const s = new MemoryStore(() => now);
  await s.ensureShop("a.myshopify.com");
  await s.setClickDropKey("a.myshopify.com", "k-1234");
  await s.updateShop("a.myshopify.com", { lastTickAt: now, ...patch });
  return (await s.getShop("a.myshopify.com"))!;
}

describe("health", () => {
  it("setup state without a key", async () => {
    const s = new MemoryStore(() => now);
    const h = computeHealth(await s.ensureShop("x"), zero, now);
    expect(h.status).toBe("setup");
  });
  it("ok when healthy", async () => {
    expect(computeHealth(await shop(), zero, now)).toEqual({ status: "ok", alerts: [] });
  });
  it("flags failed, held, stale tick, invalid key and quota", async () => {
    const h = computeHealth(await shop({ lastTickAt: new Date(now.getTime() - 45 * 60000) }), { ...zero, FAILED: 2, HELD: 1 }, now);
    expect(h.status).toBe("critical");
    expect(h.alerts.map((a) => a.key)).toEqual(["stale_tick", "failed", "held"]);
    expect(h.alerts[1].title).toBe("2 orders rejected by Click & Drop");
    const k = computeHealth(await shop({ keyInvalidSince: now, monthOrderCount: 50 }), zero, now);
    expect(k.alerts.map((a) => a.key)).toEqual(["key_invalid", "quota_full"]);
    const near = computeHealth(await shop({ monthOrderCount: 40 }), zero, now);
    expect(near.alerts[0].key).toBe("quota_near");
  });
  it("emails each alert at most once a day and re-arms when it clears", async () => {
    const h = computeHealth(await shop(), { ...zero, FAILED: 1 }, now);
    const first = alertsToEmail(h, {}, now);
    expect(first.send.map((a) => a.key)).toEqual(["failed"]);
    const again = alertsToEmail(h, first.alertState, new Date(now.getTime() + 3600_000));
    expect(again.send).toHaveLength(0);
    const later = alertsToEmail(h, first.alertState, new Date(now.getTime() + 25 * 3600_000));
    expect(later.send).toHaveLength(1);
    const cleared = alertsToEmail({ status: "ok", alerts: [] }, first.alertState, now);
    expect(cleared.alertState).toEqual({});
  });
});

describe("plans", () => {
  it("matches the agreed pricing", () => {
    expect(PLANS.map((p) => [p.name, p.priceUsd, p.monthlyOrders, p.trialDays])).toEqual([
      ["Free", 0, 50, 0],
      ["Standard", 7.99, 750, 14],
      ["Pro", 14.99, 5000, 14],
    ]);
    expect(planByName(null).name).toBe("Free");
    expect(planByName("pro").monthlyOrders).toBe(5000);
    expect(planByName("Unknown").name).toBe("Free");
    expect(planSelectionUrl("demo.myshopify.com", "parcel-sync")).toBe("https://admin.shopify.com/store/demo/charges/parcel-sync/pricing_plans");
  });
});
