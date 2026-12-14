import { queueOrder, requestCancel } from "../sync/engine";
import type { SyncStore } from "../sync/store";

export interface WebhookContext {
  topic: string; // e.g. "ORDERS_PAID" or "orders/paid"
  shop: string;
  payload: any;
}

export interface WebhookDeps {
  store: SyncStore;
  deleteSessions: (shop: string) => Promise<void>;
}

export type WebhookResult = { status: number; action: string };

export function normaliseTopic(topic: string): string {
  return topic.trim().toUpperCase().replace(/[/.]/g, "_");
}

const orderGid = (p: any) => p?.admin_graphql_api_id ?? (p?.id ? "gid://shopify/Order/" + p.id : null);

/**
 * All webhook topics in one place. Must be fast (Shopify times out at 5s) and idempotent
 * (Shopify retries and may deliver twice). No Click & Drop calls here: the tick does the work.
 */
export async function handleWebhook(ctx: WebhookContext, deps: WebhookDeps): Promise<WebhookResult> {
  const topic = normaliseTopic(ctx.topic);
  const { store } = deps;
  const p = ctx.payload ?? {};

  switch (topic) {
    case "ORDERS_CREATE":
    case "ORDERS_PAID":
    case "ORDERS_UPDATED": {
      const shop = await store.getShop(ctx.shop);
      if (!shop || shop.uninstalledAt || !shop.clickDropKey) return { status: 200, action: "ignored: not connected" };
      const gid = orderGid(p);
      if (!gid) return { status: 200, action: "ignored: no id" };
      const out = await queueOrder(store, ctx.shop, {
        orderGid: gid,
        name: p.name ?? "#" + (p.order_number ?? p.id),
        updatedAt: p.updated_at ?? null,
        financialStatus: String(p.financial_status ?? ""),
        fulfillmentStatus: p.fulfillment_status ?? null,
        cancelled: !!p.cancelled_at,
      });
      return { status: 200, action: out };
    }

    case "ORDERS_CANCELLED": {
      const gid = orderGid(p);
      if (!gid) return { status: 200, action: "ignored: no id" };
      return { status: 200, action: await requestCancel(store, ctx.shop, gid) };
    }

    case "APP_UNINSTALLED": {
      await deps.deleteSessions(ctx.shop);
      const shop = await store.getShop(ctx.shop);
      if (shop) {
        // Forget the Click & Drop key straight away; order history is removed on shop/redact (48h later).
        await store.setClickDropKey(ctx.shop, null);
        await store.updateShop(ctx.shop, { uninstalledAt: new Date() });
      }
      return { status: 200, action: "uninstalled" };
    }

    case "CUSTOMERS_DATA_REQUEST": {
      // We store no customer personal data (only order ids/names and Click & Drop ids).
      // Log the request so support can confirm this to the merchant within 30 days.
      const ids: string[] = (p.orders_requested ?? []).map((id: number) => "gid://shopify/Order/" + id);
      if (await store.getShop(ctx.shop)) {
        await store.addEvent(ctx.shop, "gdpr_data_request", "Customer data request for " + ids.length + " order(s). We hold no customer personal data; order references only.");
      }
      return { status: 200, action: "data_request_logged" };
    }

    case "CUSTOMERS_REDACT": {
      const ids: string[] = (p.orders_to_redact ?? []).map((id: number) => "gid://shopify/Order/" + id);
      const n = ids.length ? await store.deleteOrdersByShopifyIds(ctx.shop, ids) : 0;
      return { status: 200, action: "redacted " + n };
    }

    case "SHOP_REDACT": {
      await store.deleteShop(ctx.shop);
      await deps.deleteSessions(ctx.shop);
      return { status: 200, action: "shop_deleted" };
    }

    default:
      return { status: 200, action: "ignored: unhandled topic " + topic };
  }
}
