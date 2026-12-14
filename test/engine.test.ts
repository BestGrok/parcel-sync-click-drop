import { describe, expect, it } from "vitest";
import { queueOrder, requestCancel, retryOrder, runTick, skipOrder, backoffMs, MAX_ATTEMPTS } from "../app/lib/sync/engine";
import { ClickDropError, ClickDropUncertainWriteError } from "../app/lib/clickdrop/errors";
import { SHOP, detail, setup } from "./fakes";
import { computeHealth } from "../app/lib/sync/health";

const q = (n: number, o: Partial<Parameters<typeof queueOrder>[2]> = {}) => ({
  orderGid: "gid://shopify/Order/" + n,
  name: "#" + n,
  updatedAt: "2026-12-14T11:00:00Z",
  financialStatus: "paid",
  fulfillmentStatus: "unfulfilled",
  cancelled: false,
  ...o,
});

async function states(store: any) {
  return Object.fromEntries([...store.orders.values()].map((o: any) => [o.shopifyOrderName, o.state]));
}

describe("queueOrder", () => {
  it("creates paid orders once (webhook retries are idempotent)", async () => {
    const { store } = await setup();
    expect(await queueOrder(store, SHOP, q(1))).toBe("created");
    expect(await queueOrder(store, SHOP, q(1))).toBe("unchanged");
    expect(store.orders.size).toBe(1);
  });
  it("ignores unpaid and already-fulfilled orders", async () => {
    const { store } = await setup();
    expect(await queueOrder(store, SHOP, q(1, { financialStatus: "pending" }))).toBe("ignored");
    expect(await queueOrder(store, SHOP, q(2, { fulfillmentStatus: "fulfilled" }))).toBe("ignored");
    expect(store.orders.size).toBe(0);
  });
  it("re-queues a data hold when the order is edited", async () => {
    const { store } = await setup();
    await queueOrder(store, SHOP, q(1));
    const rec = (await store.getOrder(SHOP, "gid://shopify/Order/1"))!;
    await store.updateOrder(rec.id, { state: "HELD", holdCode: "DATA", holdReasons: ["UK postcode is missing"] });
    expect(await queueOrder(store, SHOP, q(1, { updatedAt: "2026-12-14T11:30:00Z" }))).toBe("requeued");
    expect((await store.getOrder(SHOP, rec.shopifyOrderId))!.state).toBe("PENDING");
  });
  it("logs edits made after sending", async () => {
    const { store } = await setup();
    await queueOrder(store, SHOP, q(1));
    const rec = (await store.getOrder(SHOP, "gid://shopify/Order/1"))!;
    await store.updateOrder(rec.id, { state: "SENT", clickDropId: 5 });
    await queueOrder(store, SHOP, q(1, { updatedAt: "2026-12-14T11:30:00Z" }));
    expect(store.events.at(-1)?.type).toBe("edited_after_send");
  });
  it("cancellation: unsent orders cancel immediately, sent ones are flagged for the tick", async () => {
    const { store } = await setup();
    await queueOrder(store, SHOP, q(1));
    await queueOrder(store, SHOP, q(2));
    const r2 = (await store.getOrder(SHOP, "gid://shopify/Order/2"))!;
    await store.updateOrder(r2.id, { state: "SENT", clickDropId: 9 });
    expect(await requestCancel(store, SHOP, "gid://shopify/Order/1")).toBe("cancelled");
    expect(await queueOrder(store, SHOP, q(2, { cancelled: true }))).toBe("cancel_requested");
    expect(await requestCancel(store, SHOP, "gid://shopify/Order/404")).toBe("ignored");
  });
});

describe("runTick", () => {
  it("skips shops without a key", async () => {
    const { deps } = await setup({ key: null });
    expect((await runTick(deps, SHOP)).skipped).toBe("no API key");
  });

  it("sweeps missed orders, pushes them, then fulfils with tracking once the label is printed", async () => {
    const { deps, gateway, clickDrop, store, c } = await setup();
    gateway.add(detail(1001));
    gateway.add(detail(1002));
    const r1 = await runTick(deps, SHOP);
    expect(r1).toMatchObject({ swept: 2, sent: 2, failed: 0, fulfilled: 0 });
    expect(clickDrop.createCalls).toHaveLength(1);
    expect(clickDrop.createCalls[0].map((x) => x.orderReference)).toEqual(["1001", "1002"]);
    expect(await states(store)).toEqual({ "#1001": "SENT", "#1002": "SENT" });

    // Next tick: nothing new to send (idempotent), no labels yet
    c.advance(10 * 60_000);
    const r2 = await runTick(deps, SHOP);
    expect(r2).toMatchObject({ sent: 0, fulfilled: 0 });
    expect(clickDrop.createCalls).toHaveLength(1);

    const [id1] = [...clickDrop.orders.keys()];
    const tn = clickDrop.printLabel(id1);
    c.advance(10 * 60_000);
    const r3 = await runTick(deps, SHOP);
    expect(r3.fulfilled).toBe(1);
    expect(gateway.fulfilments[0]).toMatchObject({ orderGid: "gid://shopify/Order/1001", trackingNumbers: [tn], company: "Royal Mail", notifyCustomer: true });
    const rec = (await store.getOrder(SHOP, "gid://shopify/Order/1001"))!;
    expect(rec).toMatchObject({ state: "FULFILLED", trackingNumbers: [tn] });
    expect((await store.getShop(SHOP))!.monthOrderCount).toBe(2);
  });

  it("first sweep looks back 7 days, later sweeps overlap 15 minutes; Standard backfill has no age limit", async () => {
    const { deps, gateway, store, c } = await setup();
    gateway.plan = "Standard";
    await runTick(deps, SHOP);
    expect(gateway.listCalls[0].updatedSince!.toISOString()).toBe("2026-12-07T12:00:00.000Z");
    c.advance(10 * 60_000);
    await runTick(deps, SHOP);
    expect(gateway.listCalls[1].updatedSince!.toISOString()).toBe("2026-12-14T11:45:00.000Z");
    await store.updateShop(SHOP, { backfillFrom: new Date("2025-01-01T00:00:00Z") });
    await runTick(deps, SHOP);
    expect(gateway.listCalls[2].createdSince!.toISOString()).toBe("2025-01-01T00:00:00.000Z");
    expect((await store.getShop(SHOP))!.backfillFrom).toBeNull();
  });

  it("holds orders with missing data, with fix links, and doesn't send them", async () => {
    const { deps, gateway, clickDrop, store } = await setup();
    gateway.add(detail(1, { lineItems: [{ id: "a", productId: "gid://shopify/Product/9", name: "Card", quantity: 1, unitPrice: 2, weightGrams: 0, requiresShipping: true }] }));
    gateway.add(detail(2));
    const r = await runTick(deps, SHOP);
    expect(r).toMatchObject({ sent: 1, held: 1 });
    const held = (await store.getOrder(SHOP, "gid://shopify/Order/1"))!;
    expect(held).toMatchObject({ state: "HELD", holdCode: "DATA", holdReasons: ["'Card' has no weight in Shopify"] });
    expect(held.fixes).toEqual([{ kind: "product", id: "gid://shopify/Product/9", label: "Edit product: Card" }]);
    expect(clickDrop.createCalls[0]).toHaveLength(1);
  });

  it("records Royal Mail's own error text for rejected orders", async () => {
    const { deps, gateway, clickDrop, store } = await setup();
    gateway.add(detail(1));
    gateway.add(detail(2, { shippingAddress: { name: "X", address1: "1 St", city: "Ruthin", zip: "ZZ99", countryCodeV2: "GB" } }));
    clickDrop.reject = (r) => (r.recipient.address.postcode === "ZZ99" ? "Postcode is invalid" : null);
    const res = await runTick(deps, SHOP);
    expect(res).toMatchObject({ sent: 1, failed: 1 });
    const f = (await store.getOrder(SHOP, "gid://shopify/Order/2"))!;
    expect(f.state).toBe("FAILED");
    expect(f.errorMessage).toBe("Postcode is invalid (postcode = 'ZZ99')");
  });

  it("uncertain write (network drop after C&D stored the order) reconciles by reference: no duplicate", async () => {
    const { deps, gateway, clickDrop, store } = await setup();
    gateway.add(detail(1));
    clickDrop.afterCreate = () => {
      throw new ClickDropUncertainWriteError("socket hang up", null);
    };
    const r = await runTick(deps, SHOP);
    expect(r.sent).toBe(1);
    expect(clickDrop.orders.size).toBe(1);
    expect((await store.getOrder(SHOP, "gid://shopify/Order/1"))!.state).toBe("SENT");
    clickDrop.afterCreate = undefined;
    await runTick(deps, SHOP);
    expect(clickDrop.createCalls).toHaveLength(1); // never re-posted
  });

  it("uncertain write where C&D did NOT store it: back to PENDING with backoff, then sent", async () => {
    const { deps, gateway, clickDrop, store, c } = await setup();
    gateway.add(detail(1));
    clickDrop.beforeCreate = () => {
      throw new ClickDropUncertainWriteError("500", 500);
    };
    await runTick(deps, SHOP);
    const rec = (await store.getOrder(SHOP, "gid://shopify/Order/1"))!;
    expect(rec.state).toBe("PENDING");
    expect(rec.nextAttemptAt!.getTime()).toBe(c.now().getTime() + backoffMs(1));
    clickDrop.beforeCreate = undefined;
    c.advance(4 * 60_000);
    await runTick(deps, SHOP); // not due yet
    expect(clickDrop.orders.size).toBe(0);
    c.advance(2 * 60_000);
    await runTick(deps, SHOP);
    expect(clickDrop.orders.size).toBe(1);
  });

  it("crash recovery: an order left SENDING is reconciled, not re-sent", async () => {
    const { deps, gateway, clickDrop, store } = await setup();
    gateway.add(detail(1));
    await queueOrder(store, SHOP, q(1));
    const rec = (await store.getOrder(SHOP, "gid://shopify/Order/1"))!;
    await clickDrop.createOrders([{ orderReference: "1", recipient: { address: { addressLine1: "x", city: "y", countryCode: "GB" } }, orderDate: "x", subtotal: 1, shippingCostCharged: 0, total: 1 }]);
    clickDrop.createCalls = [];
    await store.updateOrder(rec.id, { state: "SENDING", reference: "1" });
    await runTick(deps, SHOP);
    expect(clickDrop.createCalls).toHaveLength(0);
    expect((await store.getOrder(SHOP, rec.shopifyOrderId))!.state).toBe("SENT");
  });

  it("gives up after MAX_ATTEMPTS retryable failures", async () => {
    const { deps, gateway, clickDrop, store, c } = await setup();
    gateway.add(detail(1));
    clickDrop.beforeCreate = () => {
      throw new ClickDropError("Too many requests", 429);
    };
    for (let i = 0; i < MAX_ATTEMPTS + 1; i++) {
      await runTick(deps, SHOP);
      c.advance(7 * 3600_000);
    }
    const rec = (await store.getOrder(SHOP, "gid://shopify/Order/1"))!;
    expect(rec.state).toBe("FAILED");
    expect(rec.errorMessage).toContain("Couldn't reach Click & Drop");
  });

  it("a batch-level 400 falls back to one-by-one so one bad order can't block others", async () => {
    const { deps, gateway, clickDrop, store } = await setup();
    gateway.add(detail(1));
    gateway.add(detail(2));
    let calls = 0;
    clickDrop.beforeCreate = (items) => {
      calls++;
      if (items.length > 1) throw new ClickDropError("Bad Request", 400);
      if (items[0].orderReference === "2") throw new ClickDropError("Bad Request: total invalid", 400);
    };
    const r = await runTick(deps, SHOP);
    expect(calls).toBe(3);
    expect(r.sent).toBe(1);
    expect(await states(store)).toEqual({ "#1": "SENT", "#2": "FAILED" });
  });

  it("401 pauses the shop and raises a critical alert email once a day", async () => {
    const { deps, gateway, clickDrop, store, sent, c } = await setup();
    gateway.plan = "Standard";
    await store.updateShop(SHOP, { alertEmail: "owner@example.com" });
    gateway.add(detail(1));
    clickDrop.beforeCreate = () => {
      throw new ClickDropError("Unauthorized", 401);
    };
    const r = await runTick(deps, SHOP);
    expect(r.error).toBe("API key invalid");
    expect((await store.getShop(SHOP))!.keyInvalidSince).not.toBeNull();
    expect(sent).toHaveLength(1);
    expect(sent[0].subject).toContain("rejected your API key");
    c.advance(3600_000);
    expect((await runTick(deps, SHOP)).skipped).toBe("API key invalid");
    expect(sent).toHaveLength(1); // deduped
    // New key clears the pause
    await store.setClickDropKey(SHOP, "new-key-9999");
    clickDrop.beforeCreate = undefined;
    expect((await runTick(deps, SHOP)).sent).toBe(1);
  });

  it("enforces the plan's monthly limit and releases holds after an upgrade", async () => {
    const { deps, gateway, store } = await setup();
    await store.updateShop(SHOP, { monthOrderCount: 49 });
    gateway.add(detail(1));
    gateway.add(detail(2));
    const r = await runTick(deps, SHOP);
    expect(r).toMatchObject({ sent: 1, held: 1 });
    const held = (await store.getOrder(SHOP, "gid://shopify/Order/2"))!;
    expect(held).toMatchObject({ state: "HELD", holdCode: "QUOTA" });
    gateway.plan = "Standard";
    expect((await runTick(deps, SHOP)).sent).toBe(1);
    expect((await store.getShop(SHOP))!.planName).toBe("Standard");
  });

  it("resets the monthly counter in a new month", async () => {
    const { deps, store, c } = await setup();
    await store.updateShop(SHOP, { monthOrderCount: 50 });
    c.advance(20 * 86400_000); // into January
    await runTick(deps, SHOP);
    expect((await store.getShop(SHOP))!.monthOrderCount).toBe(0);
  });

  it("autoSync off: orders queue but aren't sent; tracking still syncs", async () => {
    const { deps, gateway, clickDrop, store } = await setup();
    await store.updateShop(SHOP, { autoSync: false });
    gateway.add(detail(1));
    await runTick(deps, SHOP);
    expect(clickDrop.createCalls).toHaveLength(0);
    expect((await runTick(deps, SHOP, { pushNew: true })).sent).toBe(1);
  });

  it("skips orders cancelled or fulfilled in Shopify before sending, and mapper skips", async () => {
    const { deps, gateway, store } = await setup();
    await store.updateShop(SHOP, { settings: { ...(await store.getShop(SHOP))!.settings, skipTags: ["collect"] } });
    gateway.add(detail(1, { tags: ["collect"] }));
    await queueOrder(store, SHOP, q(2));
    gateway.orders.set("gid://shopify/Order/2", detail(2, { cancelled: true }));
    await queueOrder(store, SHOP, q(3));
    gateway.orders.set("gid://shopify/Order/3", detail(3, { fulfillmentStatus: "fulfilled" }));
    await queueOrder(store, SHOP, q(4)); // deleted in Shopify
    await runTick(deps, SHOP);
    expect(await states(store)).toEqual({ "#1": "SKIPPED", "#2": "CANCELLED", "#3": "SKIPPED", "#4": "CANCELLED" });
  });

  it("cancel after send: deletes unprinted C&D orders, warns when the label was printed", async () => {
    const { deps, gateway, clickDrop, store } = await setup();
    gateway.add(detail(1));
    gateway.add(detail(2));
    await runTick(deps, SHOP);
    const [id1, id2] = [...clickDrop.orders.keys()];
    clickDrop.printLabel(id2);
    await requestCancel(store, SHOP, "gid://shopify/Order/1");
    await requestCancel(store, SHOP, "gid://shopify/Order/2");
    const r = await runTick(deps, SHOP);
    expect(r.cancelled).toBe(2);
    expect(clickDrop.deleted).toEqual([id1]);
    const o2 = (await store.getOrder(SHOP, "gid://shopify/Order/2"))!;
    expect(o2.state).toBe("CANCELLED");
    expect(o2.errorMessage).toContain("label was already printed");
    expect(gateway.fulfilments).toHaveLength(0); // never fulfil a cancelled order
  });

  it("marks sent orders deleted in Click & Drop as FAILED with a Resend fix", async () => {
    const { deps, gateway, clickDrop, store, c } = await setup();
    gateway.add(detail(1));
    gateway.add(detail(2));
    await runTick(deps, SHOP);
    const [id1] = [...clickDrop.orders.keys()];
    clickDrop.orders.delete(id1);
    c.advance(15 * 60_000);
    await runTick(deps, SHOP);
    const o = (await store.getOrder(SHOP, "gid://shopify/Order/1"))!;
    expect(o.state).toBe("FAILED");
    expect(o.fixes[0].kind).toBe("resend");
    expect(await retryOrder(store, SHOP, o.id)).toBe(true);
    await runTick(deps, SHOP);
    expect((await store.getOrder(SHOP, "gid://shopify/Order/1"))!.state).toBe("SENT");
  });

  it("Shopify fulfilment errors keep the order SENT and record the message", async () => {
    const { deps, gateway, clickDrop, store } = await setup();
    gateway.add(detail(1));
    await runTick(deps, SHOP);
    clickDrop.printLabel([...clickDrop.orders.keys()][0]);
    gateway.fulfilResult = () => ({ kind: "error", message: "Fulfillment order is on hold" });
    await runTick(deps, SHOP);
    const o = (await store.getOrder(SHOP, "gid://shopify/Order/1"))!;
    expect(o.state).toBe("SENT");
    expect(o.errorMessage).toContain("on hold");
    gateway.fulfilResult = () => ({ kind: "already_fulfilled" });
    await runTick(deps, SHOP);
    expect((await store.getOrder(SHOP, "gid://shopify/Order/1"))!.state).toBe("FULFILLED");
  });

  it("a C&D outage during polling records a tick error but loses nothing", async () => {
    const { deps, gateway, clickDrop, store } = await setup();
    gateway.add(detail(1));
    await runTick(deps, SHOP);
    clickDrop.getError = () => new ClickDropError("Service Unavailable", 503);
    const r = await runTick(deps, SHOP);
    expect(r.error).toContain("Service Unavailable");
    expect((await store.getShop(SHOP))!.lastTickError).toContain("Service Unavailable");
    expect((await store.getOrder(SHOP, "gid://shopify/Order/1"))!.state).toBe("SENT");
    clickDrop.getError = undefined;
    await runTick(deps, SHOP);
    expect((await store.getShop(SHOP))!.lastTickError).toBeNull();
  });

  it("merchant actions: skip and retry", async () => {
    const { store } = await setup();
    await queueOrder(store, SHOP, q(1));
    const rec = (await store.getOrder(SHOP, "gid://shopify/Order/1"))!;
    expect(await skipOrder(store, SHOP, rec.id)).toBe(true);
    expect(await retryOrder(store, SHOP, rec.id)).toBe(true);
    expect((await store.getOrderById(SHOP, rec.id))!.state).toBe("PENDING");
    expect(await retryOrder(store, "other-shop", rec.id)).toBe(false);
  });
});

describe("plan feature gates", () => {
  it("Free clamps a backfill to the last 30 days and says so in the activity log", async () => {
    const { deps, gateway, store } = await setup();
    await store.updateShop(SHOP, { backfillFrom: new Date("2025-01-01T00:00:00Z") });
    await runTick(deps, SHOP);
    const call = gateway.listCalls.find((x) => x.createdSince)!;
    expect(call.createdSince!.toISOString()).toBe("2026-11-14T12:00:00.000Z");
    expect((await store.getShop(SHOP))!.backfillFrom).toBeNull();
    const ev = store.events.find((x) => x.type === "backfill")!;
    expect(ev.message).toContain("Free plan reaches back 30 days");
    expect(ev.message).toContain("2025-01-01");
  });

  it("Free leaves a backfill inside 30 days untouched", async () => {
    const { deps, gateway, store } = await setup();
    await store.updateShop(SHOP, { backfillFrom: new Date("2026-12-01T00:00:00Z") });
    await runTick(deps, SHOP);
    expect(gateway.listCalls.find((x) => x.createdSince)!.createdSince!.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(store.events.find((x) => x.type === "backfill")!.message).not.toContain("upgrade");
  });

  it("Pro backfills any age", async () => {
    const { deps, gateway, store } = await setup();
    gateway.plan = "Pro";
    await store.updateShop(SHOP, { backfillFrom: new Date("2020-06-01T00:00:00Z") });
    await runTick(deps, SHOP);
    expect(gateway.listCalls.find((x) => x.createdSince)!.createdSince!.toISOString()).toBe("2020-06-01T00:00:00.000Z");
  });

  it("Free gets no alert emails (alerts still show in health); upgrading turns them on", async () => {
    const { deps, gateway, clickDrop, store, sent } = await setup();
    await store.updateShop(SHOP, { alertEmail: "owner@example.com" });
    gateway.add(detail(1));
    clickDrop.beforeCreate = () => {
      throw new ClickDropError("Unauthorized", 401);
    };
    await runTick(deps, SHOP);
    expect(sent).toHaveLength(0);
    const shop = (await store.getShop(SHOP))!;
    expect(computeHealth(shop, await store.countByState(SHOP), new Date()).alerts.map((a) => a.key)).toContain("key_invalid");
    expect(shop.alertState).toEqual({}); // not marked as sent, so the email goes out after an upgrade
    gateway.plan = "Standard";
    await runTick(deps, SHOP);
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe("owner@example.com");
  });
});
