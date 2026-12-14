import { DEFAULT_SETTINGS } from "./settings";
import { ALL_STATES, type OrderFilter, type OrderPatch, type OrderRecord, type ShopPatch, type ShopRecord, type SyncState, type SyncStore } from "./store";

/** In-memory SyncStore for tests and local experiments. Mirrors the Prisma store's semantics. */
export class MemoryStore implements SyncStore {
  shops = new Map<string, ShopRecord>();
  orders = new Map<string, OrderRecord>();
  events: { shop: string; type: string; message: string; orderId?: string }[] = [];
  locks = new Set<string>();
  private seq = 0;
  constructor(private readonly clock: () => Date = () => new Date()) {}

  async getShop(shop: string) {
    const s = this.shops.get(shop);
    return s ? structuredClone(s) : null;
  }
  async ensureShop(shop: string) {
    if (!this.shops.has(shop)) {
      const now = this.clock();
      this.shops.set(shop, {
        shop,
        clickDropKey: null,
        clickDropKeyLast4: null,
        accountType: null,
        settings: structuredClone(DEFAULT_SETTINGS),
        autoSync: true,
        alertEmail: null,
        keyInvalidSince: null,
        lastSweepAt: null,
        lastPollAt: null,
        lastTickAt: null,
        lastTickError: null,
        backfillFrom: null,
        planName: null,
        monthOrderCount: 0,
        monthStartedAt: now,
        installedAt: now,
        uninstalledAt: null,
        alertState: {},
      });
    }
    return structuredClone(this.shops.get(shop)!);
  }
  async listActiveShops() {
    return [...this.shops.values()].filter((s) => !s.uninstalledAt && s.clickDropKey).map((s) => s.shop);
  }
  async updateShop(shop: string, patch: ShopPatch) {
    const s = this.shops.get(shop);
    if (s) Object.assign(s, structuredClone(patch));
  }
  async setClickDropKey(shop: string, key: string | null) {
    const s = this.shops.get(shop) ?? (await this.ensureShop(shop), this.shops.get(shop)!);
    s.clickDropKey = key;
    s.clickDropKeyLast4 = key ? key.slice(-4) : null;
    s.keyInvalidSince = null;
  }
  async deleteShop(shop: string) {
    this.shops.delete(shop);
    for (const [id, o] of this.orders) if (o.shop === shop) this.orders.delete(id);
    this.events = this.events.filter((e) => e.shop !== shop);
  }
  async getOrder(shop: string, shopifyOrderId: string) {
    const o = [...this.orders.values()].find((x) => x.shop === shop && x.shopifyOrderId === shopifyOrderId);
    return o ? structuredClone(o) : null;
  }
  async getOrderById(shop: string, id: string) {
    const o = this.orders.get(id);
    return o && o.shop === shop ? structuredClone(o) : null;
  }
  async createOrder(d: { shop: string; shopifyOrderId: string; shopifyOrderName: string; sourceUpdatedAt: Date | null }) {
    const existing = await this.getOrder(d.shop, d.shopifyOrderId);
    if (existing) return existing;
    const now = this.clock();
    const rec: OrderRecord = {
      id: "o" + ++this.seq,
      shop: d.shop,
      shopifyOrderId: d.shopifyOrderId,
      shopifyOrderName: d.shopifyOrderName,
      reference: null,
      clickDropId: null,
      state: "PENDING",
      holdCode: null,
      holdReasons: [],
      fixes: [],
      warnings: [],
      errorMessage: null,
      attempts: 0,
      nextAttemptAt: null,
      trackingNumbers: [],
      shopifyFulfillmentId: null,
      cancelRequested: false,
      sourceUpdatedAt: d.sourceUpdatedAt,
      createdAt: now,
      updatedAt: now,
    };
    this.orders.set(rec.id, rec);
    return structuredClone(rec);
  }
  async updateOrder(id: string, patch: OrderPatch) {
    const o = this.orders.get(id);
    if (!o) return;
    if (patch.reference) {
      const clash = [...this.orders.values()].find((x) => x.id !== id && x.shop === o.shop && x.reference === patch.reference);
      if (clash) throw new Error("Unique constraint failed on (shop, reference)");
    }
    Object.assign(o, structuredClone(patch), { updatedAt: this.clock() });
  }
  async listOrders(shop: string, f: OrderFilter) {
    let list = [...this.orders.values()].filter((o) => o.shop === shop);
    if (f.states) list = list.filter((o) => f.states!.includes(o.state));
    if (f.dueBefore) list = list.filter((o) => !o.nextAttemptAt || o.nextAttemptAt <= f.dueBefore!);
    if (f.holdCode) list = list.filter((o) => o.holdCode === f.holdCode);
    if (f.cancelRequested !== undefined) list = list.filter((o) => o.cancelRequested === f.cancelRequested);
    list.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id, undefined, { numeric: true }));
    return structuredClone(list.slice(f.offset ?? 0, (f.offset ?? 0) + f.limit));
  }
  async countByState(shop: string) {
    const counts = Object.fromEntries(ALL_STATES.map((s) => [s, 0])) as Record<SyncState, number>;
    for (const o of this.orders.values()) if (o.shop === shop) counts[o.state]++;
    return counts;
  }
  async deleteOrdersByShopifyIds(shop: string, ids: string[]) {
    let n = 0;
    for (const [id, o] of this.orders) if (o.shop === shop && ids.includes(o.shopifyOrderId)) {
      this.orders.delete(id);
      n++;
    }
    return n;
  }
  async addEvent(shop: string, type: string, message: string, orderId?: string) {
    this.events.push({ shop, type, message, orderId });
  }
  async tryLock(key: string) {
    if (this.locks.has(key)) return null;
    this.locks.add(key);
    return async () => {
      this.locks.delete(key);
    };
  }
}
