import type { ClickDropLike } from "../app/lib/sync/engine";
import type { OrderDetail, OrderSummary, ShopifyGateway } from "../app/lib/sync/gateway";
import type { CreateOrderRequest, CreateOrdersResponse, OrderInfo } from "../app/lib/clickdrop/types";
import type { FulfilInput, FulfilOutcome } from "../app/lib/shopify/fulfil.server";
import { MemoryStore } from "../app/lib/sync/memoryStore";

export const SHOP = "test-shop.myshopify.com";

export function clock(start = "2026-12-14T12:00:00Z") {
  const c = { t: new Date(start), now: () => new Date(c.t), advance: (ms: number) => (c.t = new Date(c.t.getTime() + ms)) };
  return c;
}

export function detail(n: number, o: Partial<OrderDetail> = {}): OrderDetail {
  return {
    id: "gid://shopify/Order/" + n,
    name: "#" + n,
    createdAt: "2026-12-14T10:00:00Z",
    currencyCode: "GBP",
    subtotal: 10,
    shippingCharged: 3,
    totalTax: 2,
    total: 15,
    email: "b@example.com",
    shippingAddress: { name: "Jo", address1: "1 St", city: "Ruthin", zip: "LL15 1AA", countryCodeV2: "GB" },
    shippingLineTitle: "Tracked 48",
    lineItems: [{ id: "li" + n, productId: "gid://shopify/Product/" + n, sku: "S" + n, name: "Thing " + n, quantity: 1, unitPrice: 10, weightGrams: 200, requiresShipping: true }],
    cancelled: false,
    financialStatus: "paid",
    fulfillmentStatus: "unfulfilled",
    ...o,
  };
}

export class FakeGateway implements ShopifyGateway {
  orders = new Map<string, OrderDetail>();
  open: OrderSummary[] = [];
  fulfilments: FulfilInput[] = [];
  fulfilResult: (i: FulfilInput) => FulfilOutcome = () => ({ kind: "fulfilled", fulfillmentId: "gid://shopify/Fulfillment/1" });
  plan: string | null = null;
  listCalls: { updatedSince?: Date; createdSince?: Date }[] = [];

  add(d: OrderDetail, updatedAt = "2026-12-14T11:00:00Z") {
    this.orders.set(d.id, d);
    this.open.push({ id: d.id, name: d.name, updatedAt, financialStatus: d.financialStatus, fulfillmentStatus: d.fulfillmentStatus, cancelled: d.cancelled });
    return d;
  }
  async getOrderForSync(id: string) {
    return this.orders.get(id) ?? null;
  }
  async listOpenOrders(opts: { updatedSince?: Date; createdSince?: Date }) {
    this.listCalls.push(opts);
    return this.open.filter((o) => !opts.updatedSince || new Date(o.updatedAt) >= opts.updatedSince);
  }
  async fulfil(i: FulfilInput) {
    this.fulfilments.push(i);
    return this.fulfilResult(i);
  }
  async getActivePlanName() {
    return this.plan;
  }
}

/** Behaves like Click & Drop: stores orders by reference, assigns ids. Hooks let tests inject failures. */
export class FakeClickDrop implements ClickDropLike {
  orders = new Map<number, OrderInfo & { request: CreateOrderRequest }>();
  nextId = 1000;
  createCalls: CreateOrderRequest[][] = [];
  deleted: number[] = [];
  beforeCreate?: (items: CreateOrderRequest[]) => void; // throw to simulate errors
  afterCreate?: (items: CreateOrderRequest[]) => void; // throw AFTER storing = uncertain write
  reject: (r: CreateOrderRequest) => string | null = () => null;
  getError?: () => Error | null;

  async createOrders(items: CreateOrderRequest[]): Promise<CreateOrdersResponse> {
    this.createCalls.push(items);
    this.beforeCreate?.(items);
    const res: CreateOrdersResponse = { createdOrders: [], failedOrders: [], successCount: 0, errorsCount: 0 };
    for (const r of items) {
      const why = this.reject(r);
      if (why) {
        res.failedOrders!.push({ order: r, errors: [{ errorCode: 1, errorMessage: why, fields: [{ fieldName: "postcode", value: r.recipient.address.postcode }] }] });
        continue;
      }
      const id = this.nextId++;
      const info = { orderIdentifier: id, orderReference: r.orderReference, createdOn: "2026-12-14T12:00:00Z", request: r };
      this.orders.set(id, info);
      res.createdOrders!.push({ orderIdentifier: id, orderReference: r.orderReference, createdOn: info.createdOn });
    }
    this.afterCreate?.(items);
    return res;
  }
  async getOrders(ids: Array<number | string>) {
    const e = this.getError?.();
    if (e) throw e;
    return ids
      .map((id) => (typeof id === "number" ? this.orders.get(id) : [...this.orders.values()].find((o) => o.orderReference === id)))
      .filter((o): o is NonNullable<typeof o> => !!o)
      .map(({ request: _r, ...info }) => info);
  }
  async findByReference(ref: string) {
    return (await this.getOrders([ref]))[0] ?? null;
  }
  async deleteOrders(ids: Array<number | string>) {
    for (const id of ids) {
      this.orders.delete(id as number);
      this.deleted.push(id as number);
    }
    return { deletedOrders: ids.map((id) => ({ orderIdentifier: id as number })), errors: [] };
  }
  printLabel(id: number, tracking = "TT" + String(id).padStart(9, "0") + "GB") {
    const o = this.orders.get(id)!;
    o.printedOn = "2026-12-14T15:00:00Z";
    o.trackingNumber = tracking;
    return tracking;
  }
}

export async function setup(opts: { key?: string | null } = {}) {
  const c = clock();
  const store = new MemoryStore(c.now);
  await store.ensureShop(SHOP);
  if (opts.key !== null) await store.setClickDropKey(SHOP, opts.key ?? "key-1234");
  const gateway = new FakeGateway();
  const clickDrop = new FakeClickDrop();
  const sent: { to: string; subject: string; text: string }[] = [];
  const notifier = { send: async (to: string, subject: string, text: string) => void sent.push({ to, subject, text }) };
  return { c, store, gateway, clickDrop, notifier, sent, deps: { store, gateway, clickDrop, now: c.now, notifier } };
}
