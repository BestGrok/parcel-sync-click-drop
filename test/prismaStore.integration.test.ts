// Runs the real Postgres store against a database. Skipped unless TEST_DATABASE_URL is set, e.g.
//   TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:55433/postgres?sslmode=disable&connection_limit=1 npx vitest run
// (any Postgres with prisma/migrations applied; locally we used @electric-sql/pglite-socket).
import { beforeAll, beforeEach, afterAll, describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { PrismaStore } from "../app/lib/sync/prismaStore.server";
import { runTick, queueOrder } from "../app/lib/sync/engine";
import { FakeClickDrop, FakeGateway, detail } from "./fakes";

const url = process.env.TEST_DATABASE_URL;
const SHOP = "int.myshopify.com";

describe.skipIf(!url)("PrismaStore (integration)", () => {
  let db: PrismaClient;
  let store: PrismaStore;

  beforeAll(() => {
    process.env.ENCRYPTION_KEY = randomBytes(32).toString("base64");
    db = new PrismaClient({ datasources: { db: { url } } });
    store = new PrismaStore(db);
  });
  afterAll(async () => db?.$disconnect());
  beforeEach(async () => {
    await db.$executeRawUnsafe('TRUNCATE "SyncEvent", "SyncedOrder", "Shop", "Session", "JobLock" CASCADE');
  });

  it("encrypts the key at rest and decrypts on read", async () => {
    await store.ensureShop(SHOP);
    await store.setClickDropKey(SHOP, "aaaaaa-bbbb-cccc-dddd-eeeeeeee");
    const raw = await db.shop.findUnique({ where: { shop: SHOP } });
    expect(raw!.clickDropKeyEnc).toMatch(/^v1:/);
    expect(raw!.clickDropKeyEnc).not.toContain("aaaaaa");
    expect((await store.getShop(SHOP))!.clickDropKey).toBe("aaaaaa-bbbb-cccc-dddd-eeeeeeee");
    expect(await store.listActiveShops()).toEqual([SHOP]);
  });

  it("runs a full sync cycle on Postgres", async () => {
    await store.ensureShop(SHOP);
    await store.setClickDropKey(SHOP, "key-1234567890abcdef");
    const gateway = new FakeGateway();
    const clickDrop = new FakeClickDrop();
    gateway.add(detail(1));
    gateway.add(detail(2, { lineItems: [{ id: "x", productId: "gid://shopify/Product/2", name: "No weight", quantity: 1, unitPrice: 1, weightGrams: 0, requiresShipping: true }] }));
    const deps = { store, gateway, clickDrop };
    const r1 = await runTick(deps, SHOP);
    expect(r1).toMatchObject({ sent: 1, held: 1 });
    const held = (await store.getOrder(SHOP, "gid://shopify/Order/2"))!;
    expect(held.fixes).toEqual([{ kind: "product", id: "gid://shopify/Product/2", label: "Edit product: No weight" }]);
    clickDrop.printLabel([...clickDrop.orders.keys()][0]);
    const r2 = await runTick(deps, SHOP);
    expect(r2.fulfilled).toBe(1);
    const counts = await store.countByState(SHOP);
    expect(counts).toMatchObject({ FULFILLED: 1, HELD: 1 });
    expect((await store.listRecent(SHOP, undefined, 10)).map((o) => o.shopifyOrderName)).toEqual(["#2", "#1"]);
    expect((await store.recentEvents(SHOP)).length).toBeGreaterThan(0);
  });

  it("createOrder is idempotent and references are unique per shop", async () => {
    await store.ensureShop(SHOP);
    const a = await store.createOrder({ shop: SHOP, shopifyOrderId: "gid://shopify/Order/9", shopifyOrderName: "#9", sourceUpdatedAt: null });
    const b = await store.createOrder({ shop: SHOP, shopifyOrderId: "gid://shopify/Order/9", shopifyOrderName: "#9", sourceUpdatedAt: null });
    expect(a.id).toBe(b.id);
    const c = await store.createOrder({ shop: SHOP, shopifyOrderId: "gid://shopify/Order/10", shopifyOrderName: "#10", sourceUpdatedAt: null });
    await store.updateOrder(a.id, { reference: "9" });
    await expect(store.updateOrder(c.id, { reference: "9" })).rejects.toThrow();
  });

  it("lease lock excludes a second holder until released", async () => {
    const release = await store.tryLock("tick:x");
    expect(release).not.toBeNull();
    expect(await store.tryLock("tick:x")).toBeNull();
    await release!();
    expect(await store.tryLock("tick:x")).not.toBeNull();
  });

  it("filters due orders and quota holds; deletes on shop redact", async () => {
    await store.ensureShop(SHOP);
    await queueOrder(store, SHOP, { orderGid: "gid://shopify/Order/1", name: "#1", updatedAt: null, financialStatus: "paid", fulfillmentStatus: null, cancelled: false });
    const o = (await store.getOrder(SHOP, "gid://shopify/Order/1"))!;
    await store.updateOrder(o.id, { nextAttemptAt: new Date(Date.now() + 3600_000) });
    expect(await store.listOrders(SHOP, { states: ["PENDING"], dueBefore: new Date(), limit: 10 })).toHaveLength(0);
    expect(await store.listOrders(SHOP, { states: ["PENDING"], limit: 10 })).toHaveLength(1);
    await store.deleteShop(SHOP);
    expect(await db.syncedOrder.count()).toBe(0);
  });
});
