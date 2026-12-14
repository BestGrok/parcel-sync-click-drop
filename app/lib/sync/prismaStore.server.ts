import type { Prisma, PrismaClient } from "@prisma/client";
import { decryptSecret, encryptSecret } from "../crypto.server";
import { DEFAULT_SETTINGS, type SyncSettings } from "./settings";
import { ALL_STATES, type Fix, type OrderFilter, type OrderPatch, type OrderRecord, type ShopPatch, type ShopRecord, type SyncState, type SyncStore } from "./store";

const LOCK_LEASE_MS = 5 * 60_000;

/** Postgres-backed SyncStore. Click & Drop keys are encrypted at rest. */
export class PrismaStore implements SyncStore {
  constructor(private readonly db: PrismaClient) {}

  private toShop(row: any): ShopRecord {
    let key: string | null = null;
    if (row.clickDropKeyEnc) {
      try {
        key = decryptSecret(row.clickDropKeyEnc);
      } catch {
        key = null; // wrong ENCRYPTION_KEY: treat as not connected rather than crash
      }
    }
    return {
      shop: row.shop,
      clickDropKey: key,
      clickDropKeyLast4: row.clickDropKeyLast4,
      accountType: row.accountType,
      settings: { ...DEFAULT_SETTINGS, ...((row.settings ?? {}) as Partial<SyncSettings>) },
      autoSync: row.autoSync,
      alertEmail: row.alertEmail,
      keyInvalidSince: row.keyInvalidSince,
      lastSweepAt: row.lastSweepAt,
      lastPollAt: row.lastPollAt,
      lastTickAt: row.lastTickAt,
      lastTickError: row.lastTickError,
      backfillFrom: row.backfillFrom,
      planName: row.planName,
      monthOrderCount: row.monthOrderCount,
      monthStartedAt: row.monthStartedAt,
      installedAt: row.installedAt,
      uninstalledAt: row.uninstalledAt,
      alertState: (row.alertState ?? {}) as Record<string, string>,
    };
  }

  private toOrder(row: any): OrderRecord {
    return { ...row, fixes: (row.fixes ?? []) as Fix[], holdCode: row.holdCode as OrderRecord["holdCode"] };
  }

  async getShop(shop: string) {
    const row = await this.db.shop.findUnique({ where: { shop } });
    return row ? this.toShop(row) : null;
  }
  async ensureShop(shop: string) {
    const row = await this.db.shop.upsert({ where: { shop }, create: { shop }, update: {} });
    if (row.uninstalledAt) {
      // Reinstall
      const r2 = await this.db.shop.update({ where: { shop }, data: { uninstalledAt: null, installedAt: new Date() } });
      return this.toShop(r2);
    }
    return this.toShop(row);
  }
  async listActiveShops() {
    const rows = await this.db.shop.findMany({ where: { uninstalledAt: null, clickDropKeyEnc: { not: null } }, select: { shop: true } });
    return rows.map((r) => r.shop);
  }
  async updateShop(shop: string, patch: ShopPatch) {
    const data: Prisma.ShopUpdateInput = { ...(patch as any) };
    if (patch.settings) data.settings = patch.settings as unknown as Prisma.InputJsonValue;
    if (patch.alertState) data.alertState = patch.alertState as Prisma.InputJsonValue;
    await this.db.shop.update({ where: { shop }, data });
  }
  async setClickDropKey(shop: string, key: string | null) {
    await this.db.shop.upsert({
      where: { shop },
      create: { shop, clickDropKeyEnc: key ? encryptSecret(key) : null, clickDropKeyLast4: key ? key.slice(-4) : null },
      update: { clickDropKeyEnc: key ? encryptSecret(key) : null, clickDropKeyLast4: key ? key.slice(-4) : null, keyInvalidSince: null },
    });
  }
  async deleteShop(shop: string) {
    await this.db.shop.deleteMany({ where: { shop } }); // cascades orders + events
    await this.db.session.deleteMany({ where: { shop } });
  }

  async getOrder(shop: string, shopifyOrderId: string) {
    const row = await this.db.syncedOrder.findUnique({ where: { shop_shopifyOrderId: { shop, shopifyOrderId } } });
    return row ? this.toOrder(row) : null;
  }
  async getOrderById(shop: string, id: string) {
    const row = await this.db.syncedOrder.findFirst({ where: { id, shop } });
    return row ? this.toOrder(row) : null;
  }
  async createOrder(d: { shop: string; shopifyOrderId: string; shopifyOrderName: string; sourceUpdatedAt: Date | null }) {
    const row = await this.db.syncedOrder.upsert({
      where: { shop_shopifyOrderId: { shop: d.shop, shopifyOrderId: d.shopifyOrderId } },
      create: { ...d },
      update: {},
    });
    return this.toOrder(row);
  }
  async updateOrder(id: string, patch: OrderPatch) {
    const data: Prisma.SyncedOrderUpdateInput = { ...(patch as any) };
    if (patch.fixes) data.fixes = patch.fixes as unknown as Prisma.InputJsonValue;
    await this.db.syncedOrder.update({ where: { id }, data });
  }
  async listOrders(shop: string, f: OrderFilter) {
    const where: Prisma.SyncedOrderWhereInput = { shop };
    if (f.states) where.state = { in: f.states };
    if (f.holdCode) where.holdCode = f.holdCode;
    if (f.cancelRequested !== undefined) where.cancelRequested = f.cancelRequested;
    if (f.dueBefore) where.OR = [{ nextAttemptAt: null }, { nextAttemptAt: { lte: f.dueBefore } }];
    const rows = await this.db.syncedOrder.findMany({ where, orderBy: { createdAt: "asc" }, take: f.limit, skip: f.offset ?? 0 });
    return rows.map((r) => this.toOrder(r));
  }
  /** Newest first, for the order board. */
  async listRecent(shop: string, states: SyncState[] | undefined, take: number, skip = 0) {
    const rows = await this.db.syncedOrder.findMany({
      where: { shop, ...(states ? { state: { in: states } } : {}) },
      orderBy: { createdAt: "desc" },
      take,
      skip,
    });
    return rows.map((r) => this.toOrder(r));
  }
  async countByState(shop: string) {
    const counts = Object.fromEntries(ALL_STATES.map((s) => [s, 0])) as Record<SyncState, number>;
    const rows = await this.db.syncedOrder.groupBy({ by: ["state"], where: { shop }, _count: { _all: true } });
    for (const r of rows) counts[r.state as SyncState] = r._count._all;
    return counts;
  }
  async deleteOrdersByShopifyIds(shop: string, ids: string[]) {
    const r = await this.db.syncedOrder.deleteMany({ where: { shop, shopifyOrderId: { in: ids } } });
    return r.count;
  }
  async addEvent(shop: string, type: string, message: string, orderId?: string) {
    await this.db.syncEvent.create({ data: { shop, type, message: message.slice(0, 1000), orderId } });
  }
  async recentEvents(shop: string, take = 20) {
    return this.db.syncEvent.findMany({ where: { shop }, orderBy: { createdAt: "desc" }, take });
  }
  async pruneEvents(olderThan: Date) {
    await this.db.syncEvent.deleteMany({ where: { createdAt: { lt: olderThan } } });
  }
  async tryLock(key: string) {
    const now = new Date();
    const until = new Date(now.getTime() + LOCK_LEASE_MS);
    await this.db.jobLock.upsert({ where: { key }, create: { key, lockedUntil: new Date(0) }, update: {} });
    const got = await this.db.jobLock.updateMany({ where: { key, lockedUntil: { lt: now } }, data: { lockedUntil: until } });
    if (got.count !== 1) return null;
    return async () => {
      await this.db.jobLock.update({ where: { key }, data: { lockedUntil: new Date(0) } });
    };
  }
}
