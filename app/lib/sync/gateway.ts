import type { FulfilInput, FulfilOutcome } from "../shopify/fulfil.server";
import type { ShopifyOrderForSync } from "./shopifyOrder";

export interface OrderSummary {
  id: string; // gid
  name: string;
  updatedAt: string;
  financialStatus: string; // lower-case, e.g. "paid"
  fulfillmentStatus: string; // lower-case, e.g. "unfulfilled", "partially_fulfilled", "fulfilled"
  cancelled: boolean;
}

export interface OrderDetail extends ShopifyOrderForSync {
  cancelled: boolean;
  financialStatus: string;
  fulfillmentStatus: string;
}

/** Everything the sync engine needs from Shopify (implemented over Admin GraphQL in shopifyGateway.server.ts). */
export interface ShopifyGateway {
  getOrderForSync(orderGid: string): Promise<OrderDetail | null>;
  /** Paid, not cancelled, not fully fulfilled orders, updated (or created) since the given time. Any age. */
  listOpenOrders(opts: { updatedSince?: Date; createdSince?: Date; maxPages?: number }): Promise<OrderSummary[]>;
  fulfil(input: FulfilInput): Promise<FulfilOutcome>;
  getActivePlanName(): Promise<string | null>;
}

const PAID = new Set(["paid", "partially_refunded"]);
export const isPaid = (financialStatus: string) => PAID.has(financialStatus.toLowerCase());
