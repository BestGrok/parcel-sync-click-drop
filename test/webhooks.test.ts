import { describe, expect, it } from "vitest";
import { handleWebhook, normaliseTopic } from "../app/lib/webhooks/handler";
import { MemoryStore } from "../app/lib/sync/memoryStore";

const SHOP = "w.myshopify.com";

async function setup(connected = true) {
  const store = new MemoryStore(() => new Date("2026-12-14T12:00:00Z"));
  await store.ensureShop(SHOP);
  if (connected) await store.setClickDropKey(SHOP, "key-abcd");
  const deleted: string[] = [];
  return { store, deleted, deps: { store, deleteSessions: async (s: string) => void deleted.push(s) } };
}

const order = (o: Record<string, unknown> = {}) => ({
  id: 820982911946154500,
  admin_graphql_api_id: "gid://shopify/Order/820982911946154500",
  name: "#1001",
  financial_status: "paid",
  fulfillment_status: null,
  cancelled_at: null,
  updated_at: "2026-12-14T11:00:00Z",
  ...o,
});

describe("webhooks", () => {
  it("normalises topics", () => {
    expect(normaliseTopic("orders/paid")).toBe("ORDERS_PAID");
    expect(normaliseTopic("ORDERS_PAID")).toBe("ORDERS_PAID");
  });

  it("orders/paid queues once even if delivered twice", async () => {
    const { store, deps } = await setup();
    expect((await handleWebhook({ topic: "ORDERS_PAID", shop: SHOP, payload: order() }, deps)).action).toBe("created");
    expect((await handleWebhook({ topic: "orders/paid", shop: SHOP, payload: order() }, deps)).action).toBe("unchanged");
    expect(store.orders.size).toBe(1);
    expect([...store.orders.values()][0]).toMatchObject({ shopifyOrderName: "#1001", state: "PENDING" });
  });

  it("orders/create for an unpaid order is ignored; orders/updated after payment queues it", async () => {
    const { store, deps } = await setup();
    expect((await handleWebhook({ topic: "ORDERS_CREATE", shop: SHOP, payload: order({ financial_status: "pending" }) }, deps)).action).toBe("ignored");
    expect((await handleWebhook({ topic: "ORDERS_UPDATED", shop: SHOP, payload: order({ updated_at: "2026-12-14T11:05:00Z" }) }, deps)).action).toBe("created");
    expect(store.orders.size).toBe(1);
  });

  it("falls back to numeric id when admin_graphql_api_id is missing", async () => {
    const { store, deps } = await setup();
    await handleWebhook({ topic: "ORDERS_PAID", shop: SHOP, payload: order({ admin_graphql_api_id: undefined, id: 42 }) }, deps);
    expect([...store.orders.values()][0].shopifyOrderId).toBe("gid://shopify/Order/42");
  });

  it("ignores order webhooks for shops that haven't connected Click & Drop", async () => {
    const { store, deps } = await setup(false);
    expect((await handleWebhook({ topic: "ORDERS_PAID", shop: SHOP, payload: order() }, deps)).action).toBe("ignored: not connected");
    expect(store.orders.size).toBe(0);
  });

  it("orders/cancelled cancels pending orders and flags sent ones", async () => {
    const { store, deps } = await setup();
    await handleWebhook({ topic: "ORDERS_PAID", shop: SHOP, payload: order() }, deps);
    expect((await handleWebhook({ topic: "ORDERS_CANCELLED", shop: SHOP, payload: order({ cancelled_at: "x" }) }, deps)).action).toBe("cancelled");
    await handleWebhook({ topic: "ORDERS_PAID", shop: SHOP, payload: order({ id: 2, admin_graphql_api_id: "gid://shopify/Order/2", name: "#1002" }) }, deps);
    const rec = (await store.getOrder(SHOP, "gid://shopify/Order/2"))!;
    await store.updateOrder(rec.id, { state: "SENT", clickDropId: 77 });
    expect((await handleWebhook({ topic: "ORDERS_UPDATED", shop: SHOP, payload: order({ id: 2, admin_graphql_api_id: "gid://shopify/Order/2", cancelled_at: "x" }) }, deps)).action).toBe("cancel_requested");
  });

  it("app/uninstalled deletes sessions and forgets the Click & Drop key immediately", async () => {
    const { store, deps, deleted } = await setup();
    await handleWebhook({ topic: "APP_UNINSTALLED", shop: SHOP, payload: {} }, deps);
    const s = (await store.getShop(SHOP))!;
    expect(deleted).toEqual([SHOP]);
    expect(s.clickDropKey).toBeNull();
    expect(s.uninstalledAt).not.toBeNull();
    // Running twice (Shopify retries) is harmless
    await handleWebhook({ topic: "APP_UNINSTALLED", shop: SHOP, payload: {} }, deps);
  });

  it("customers/data_request is logged (we hold no customer PII)", async () => {
    const { store, deps } = await setup();
    const r = await handleWebhook({ topic: "customers/data_request", shop: SHOP, payload: { shop_domain: SHOP, customer: { id: 1 }, orders_requested: [1, 2] } }, deps);
    expect(r).toEqual({ status: 200, action: "data_request_logged" });
    expect(store.events.at(-1)?.type).toBe("gdpr_data_request");
  });

  it("customers/redact deletes the listed orders' records", async () => {
    const { store, deps } = await setup();
    await handleWebhook({ topic: "ORDERS_PAID", shop: SHOP, payload: order({ id: 1, admin_graphql_api_id: "gid://shopify/Order/1" }) }, deps);
    await handleWebhook({ topic: "ORDERS_PAID", shop: SHOP, payload: order({ id: 2, admin_graphql_api_id: "gid://shopify/Order/2", name: "#2" }) }, deps);
    const r = await handleWebhook({ topic: "CUSTOMERS_REDACT", shop: SHOP, payload: { customer: { id: 9 }, orders_to_redact: [1] } }, deps);
    expect(r.action).toBe("redacted 1");
    expect(store.orders.size).toBe(1);
  });

  it("shop/redact deletes everything for the shop", async () => {
    const { store, deps, deleted } = await setup();
    await handleWebhook({ topic: "ORDERS_PAID", shop: SHOP, payload: order() }, deps);
    await handleWebhook({ topic: "SHOP_REDACT", shop: SHOP, payload: { shop_domain: SHOP } }, deps);
    expect(await store.getShop(SHOP)).toBeNull();
    expect(store.orders.size).toBe(0);
    expect(deleted).toContain(SHOP);
  });

  it("returns 200 for unknown topics", async () => {
    const { deps } = await setup();
    expect((await handleWebhook({ topic: "PRODUCTS_UPDATE", shop: SHOP, payload: {} }, deps)).status).toBe(200);
  });
});
