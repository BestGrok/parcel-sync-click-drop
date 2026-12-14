import type { SyncSettings } from "./settings";

export type SyncState = "PENDING" | "HELD" | "SENDING" | "SENT" | "FAILED" | "FULFILLED" | "SKIPPED" | "CANCELLED";
export const ALL_STATES: SyncState[] = ["PENDING", "HELD", "SENDING", "SENT", "FAILED", "FULFILLED", "SKIPPED", "CANCELLED"];

export interface Fix {
  kind: "product" | "order" | "settings" | "plan" | "resend";
  /** Shopify GID for product/order fixes. */
  id?: string;
  label: string;
}

export interface OrderRecord {
  id: string;
  shop: string;
  shopifyOrderId: string; // gid
  shopifyOrderName: string;
  reference: string | null;
  clickDropId: number | null;
  state: SyncState;
  holdCode: "DATA" | "QUOTA" | null;
  holdReasons: string[];
  fixes: Fix[];
  warnings: string[];
  errorMessage: string | null;
  attempts: number;
  nextAttemptAt: Date | null;
  trackingNumbers: string[];
  shopifyFulfillmentId: string | null;
  cancelRequested: boolean;
  sourceUpdatedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ShopRecord {
  shop: string;
  /** Decrypted by the store implementation; never sent to the browser. */
  clickDropKey: string | null;
  clickDropKeyLast4: string | null;
  accountType: string | null;
  settings: SyncSettings;
  autoSync: boolean;
  alertEmail: string | null;
  keyInvalidSince: Date | null;
  lastSweepAt: Date | null;
  lastPollAt: Date | null;
  lastTickAt: Date | null;
  lastTickError: string | null;
  backfillFrom: Date | null;
  planName: string | null;
  monthOrderCount: number;
  monthStartedAt: Date;
  installedAt: Date;
  uninstalledAt: Date | null;
  /** alert key -> ISO time last emailed (dedupe). */
  alertState: Record<string, string>;
}

export type ShopPatch = Partial<Omit<ShopRecord, "shop" | "clickDropKey" | "clickDropKeyLast4">>;
export type OrderPatch = Partial<Omit<OrderRecord, "id" | "shop" | "shopifyOrderId" | "createdAt" | "updatedAt">>;

export interface OrderFilter {
  states?: SyncState[];
  dueBefore?: Date; // nextAttemptAt null or <= dueBefore
  holdCode?: "DATA" | "QUOTA";
  cancelRequested?: boolean;
  limit: number;
  offset?: number;
}

export interface SyncStore {
  getShop(shop: string): Promise<ShopRecord | null>;
  /** Creates the shop row with defaults if missing (on first admin load). */
  ensureShop(shop: string): Promise<ShopRecord>;
  listActiveShops(): Promise<string[]>;
  updateShop(shop: string, patch: ShopPatch): Promise<void>;
  setClickDropKey(shop: string, key: string | null): Promise<void>;
  deleteShop(shop: string): Promise<void>;

  getOrder(shop: string, shopifyOrderId: string): Promise<OrderRecord | null>;
  getOrderById(shop: string, id: string): Promise<OrderRecord | null>;
  /** Idempotent: returns the existing row if (shop, shopifyOrderId) already exists. */
  createOrder(data: { shop: string; shopifyOrderId: string; shopifyOrderName: string; sourceUpdatedAt: Date | null }): Promise<OrderRecord>;
  updateOrder(id: string, patch: OrderPatch): Promise<void>;
  listOrders(shop: string, filter: OrderFilter): Promise<OrderRecord[]>;
  countByState(shop: string): Promise<Record<SyncState, number>>;
  deleteOrdersByShopifyIds(shop: string, shopifyOrderIds: string[]): Promise<number>;

  addEvent(shop: string, type: string, message: string, orderId?: string): Promise<void>;
  /** Cross-process lock (Postgres advisory lock in prod). Returns a release fn, or null if held elsewhere. */
  tryLock(key: string): Promise<(() => Promise<void>) | null>;
}
