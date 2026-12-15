import type { AdminGraphql } from "../shopify/fulfil.server";
import { fulfilWithTracking } from "../shopify/fulfil.server";
import type { OrderDetail, OrderSummary, ShopifyGateway } from "./gateway";

// Admin GraphQL 2026-10. Queries are tagged #graphql so "npm run graphql-codegen" validates them.

export const ORDER_FOR_SYNC_QUERY = `#graphql
  query OrderForSync($id: ID!) {
    order(id: $id) {
      id
      name
      createdAt
      cancelledAt
      displayFinancialStatus
      displayFulfillmentStatus
      currencyCode
      taxesIncluded
      email
      phone
      note
      tags
      currentSubtotalPriceSet { shopMoney { amount } }
      currentShippingPriceSet { shopMoney { amount } }
      currentTotalTaxSet { shopMoney { amount } }
      currentTotalPriceSet { shopMoney { amount } }
      shippingAddress { name company address1 address2 city province zip countryCodeV2 phone }
      billingAddress { name company address1 address2 city province zip countryCodeV2 phone }
      shippingLine { title }
      fulfillmentOrders(first: 10, query: "status:OPEN OR status:IN_PROGRESS") {
        nodes {
          assignedLocation { location { id } }
          lineItems(first: 100) {
            nodes {
              remainingQuantity
              weight { unit value }
              lineItem {
                id
                sku
                name
                requiresShipping
                discountedUnitPriceAfterAllDiscountsSet { shopMoney { amount } }
                product { id }
                variant { inventoryItem { harmonizedSystemCode countryCodeOfOrigin } }
              }
            }
          }
        }
      }
    }
  }`;

export const OPEN_ORDERS_QUERY = `#graphql
  query OpenOrders($query: String!, $after: String) {
    orders(first: 100, after: $after, sortKey: UPDATED_AT, query: $query) {
      nodes { id name updatedAt cancelledAt displayFinancialStatus displayFulfillmentStatus }
      pageInfo { hasNextPage endCursor }
    }
  }`;

export const ACTIVE_PLAN_QUERY = `#graphql
  query ActivePlan {
    currentAppInstallation { activeSubscriptions { name status } }
  }`;

export const LOCATIONS_QUERY = `#graphql
  query Locations {
    locations(first: 50) { nodes { id name isActive } }
  }`;

const num = (m: any) => Number(m?.shopMoney?.amount ?? 0);

export function toGrams(w: { unit?: string; value?: number } | null | undefined): number {
  if (!w || !w.value) return 0;
  switch (w.unit) {
    case "KILOGRAMS":
      return w.value * 1000;
    case "OUNCES":
      return w.value * 28.349523125;
    case "POUNDS":
      return w.value * 453.59237;
    default:
      return w.value;
  }
}

/** Search query for open (paid, not fully fulfilled) orders. Needs read_all_orders for orders older than 60 days. */
export function openOrdersSearch(opts: { updatedSince?: Date; createdSince?: Date }): string {
  const parts = ["(financial_status:paid OR financial_status:partially_refunded)", "(fulfillment_status:unshipped OR fulfillment_status:partial)"];
  if (opts.updatedSince) parts.unshift("updated_at:>='" + opts.updatedSince.toISOString() + "'");
  if (opts.createdSince) parts.unshift("created_at:>='" + opts.createdSince.toISOString() + "'");
  return parts.join(" ");
}

export function parseOrder(o: any): OrderDetail | null {
  if (!o) return null;
  const fos: any[] = o.fulfillmentOrders?.nodes ?? [];
  const lineItems = fos.flatMap((fo) =>
    (fo.lineItems?.nodes ?? []).map((n: any) => ({
      id: n.lineItem.id,
      productId: n.lineItem.product?.id ?? null,
      sku: n.lineItem.sku,
      name: n.lineItem.name,
      quantity: n.remainingQuantity,
      unitPrice: num(n.lineItem.discountedUnitPriceAfterAllDiscountsSet),
      weightGrams: toGrams(n.weight),
      requiresShipping: !!n.lineItem.requiresShipping,
      harmonizedSystemCode: n.lineItem.variant?.inventoryItem?.harmonizedSystemCode ?? null,
      countryCodeOfOrigin: n.lineItem.variant?.inventoryItem?.countryCodeOfOrigin ?? null,
    })),
  );
  const tax = num(o.currentTotalTaxSet);
  const subtotalRaw = num(o.currentSubtotalPriceSet);
  return {
    id: o.id,
    name: o.name,
    createdAt: o.createdAt,
    currencyCode: o.currencyCode,
    // Click & Drop wants goods ex-tax; UK shops usually price tax-inclusive.
    subtotal: o.taxesIncluded ? Math.max(0, subtotalRaw - tax) : subtotalRaw,
    shippingCharged: num(o.currentShippingPriceSet),
    totalTax: tax,
    total: num(o.currentTotalPriceSet),
    email: o.email,
    phone: o.phone,
    note: o.note,
    tags: o.tags ?? [],
    shippingAddress: o.shippingAddress,
    billingAddress: o.billingAddress ?? null,
    shippingLineTitle: o.shippingLine?.title ?? null,
    lineItems,
    locationIds: [...new Set(fos.map((fo) => fo.assignedLocation?.location?.id).filter(Boolean))] as string[],
    cancelled: !!o.cancelledAt,
    financialStatus: String(o.displayFinancialStatus ?? "").toLowerCase(),
    fulfillmentStatus: String(o.displayFulfillmentStatus ?? "").toLowerCase(),
  };
}

async function run(graphql: AdminGraphql, query: string, variables?: Record<string, unknown>) {
  const res = await graphql(query, variables ? { variables } : undefined);
  const json = await res.json();
  if (json?.errors?.length) throw new Error("Shopify GraphQL error: " + json.errors.map((e: any) => e.message).join("; "));
  return json?.data;
}

export function shopifyGateway(graphql: AdminGraphql): ShopifyGateway {
  return {
    async getOrderForSync(id) {
      const data = await run(graphql, ORDER_FOR_SYNC_QUERY, { id });
      return parseOrder(data?.order);
    },
    async listOpenOrders(opts) {
      const query = openOrdersSearch(opts);
      const out: OrderSummary[] = [];
      let after: string | null = null;
      for (let page = 0; page < (opts.maxPages ?? 20); page++) {
        const data: any = await run(graphql, OPEN_ORDERS_QUERY, { query, after });
        for (const n of data?.orders?.nodes ?? []) {
          out.push({
            id: n.id,
            name: n.name,
            updatedAt: n.updatedAt,
            financialStatus: String(n.displayFinancialStatus).toLowerCase(),
            fulfillmentStatus: String(n.displayFulfillmentStatus).toLowerCase(),
            cancelled: !!n.cancelledAt,
          });
        }
        if (!data?.orders?.pageInfo?.hasNextPage) break;
        after = data.orders.pageInfo.endCursor;
      }
      return out;
    },
    fulfil: (input) => fulfilWithTracking(graphql, input),
    async getActivePlanName() {
      const data = await run(graphql, ACTIVE_PLAN_QUERY);
      const active = (data?.currentAppInstallation?.activeSubscriptions ?? []).find((s: any) => s.status === "ACTIVE");
      return active?.name ?? null;
    },
  };
}

export async function listLocations(graphql: AdminGraphql): Promise<{ id: string; name: string }[]> {
  const data = await run(graphql, LOCATIONS_QUERY);
  return (data?.locations?.nodes ?? []).filter((l: any) => l.isActive).map((l: any) => ({ id: l.id, name: l.name }));
}
