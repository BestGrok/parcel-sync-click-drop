// Shopify side of the tracking sync: create a fulfilment with Royal Mail tracking
// for the order's open fulfilment orders. Admin GraphQL API 2026-10.
// Scopes: read_orders, read_merchant_managed_fulfillment_orders, write_merchant_managed_fulfillment_orders.

export type AdminGraphql = (query: string, opts?: { variables?: Record<string, unknown> }) => Promise<{ json(): Promise<any> }>;

export const OPEN_FULFILLMENT_ORDERS_QUERY = `#graphql
  query OpenFulfillmentOrders($id: ID!) {
    order(id: $id) {
      id
      displayFulfillmentStatus
      fulfillmentOrders(first: 20, query: "status:OPEN OR status:IN_PROGRESS") {
        nodes { id status assignedLocation { location { id } } }
      }
    }
  }`;

export const FULFILLMENT_CREATE_MUTATION = `#graphql
  mutation FulfilWithTracking($fulfillment: FulfillmentInput!) {
    fulfillmentCreate(fulfillment: $fulfillment) {
      fulfillment { id status trackingInfo { company number url } }
      userErrors { field message }
    }
  }`;

export interface FulfilInput {
  orderGid: string;
  trackingNumbers: string[];
  urls: string[];
  company: string;
  notifyCustomer: boolean;
  /** Only fulfil fulfilment orders at these locations (multi-location shops). */
  locationIds?: string[];
}

export type FulfilOutcome =
  | { kind: "fulfilled"; fulfillmentId: string }
  | { kind: "already_fulfilled" }
  | { kind: "error"; message: string };

export async function fulfilWithTracking(graphql: AdminGraphql, input: FulfilInput): Promise<FulfilOutcome> {
  const q = await (await graphql(OPEN_FULFILLMENT_ORDERS_QUERY, { variables: { id: input.orderGid } })).json();
  const order = q?.data?.order;
  if (!order) return { kind: "error", message: "Order not found in Shopify (deleted?)" };
  let fos: any[] = order.fulfillmentOrders?.nodes ?? [];
  if (input.locationIds?.length) fos = fos.filter((f) => input.locationIds!.includes(f.assignedLocation?.location?.id));
  if (fos.length === 0) return { kind: "already_fulfilled" };

  const trackingInfo =
    input.trackingNumbers.length > 0
      ? { company: input.company, numbers: input.trackingNumbers, urls: input.urls }
      : undefined;

  const m = await (
    await graphql(FULFILLMENT_CREATE_MUTATION, {
      variables: {
        fulfillment: {
          lineItemsByFulfillmentOrder: fos.map((f) => ({ fulfillmentOrderId: f.id })),
          notifyCustomer: input.notifyCustomer,
          ...(trackingInfo ? { trackingInfo } : {}),
        },
      },
    })
  ).json();
  const res = m?.data?.fulfillmentCreate;
  const errs = res?.userErrors ?? m?.errors ?? [];
  if (errs.length) return { kind: "error", message: errs.map((e: any) => e.message).join("; ") };
  return { kind: "fulfilled", fulfillmentId: res.fulfillment.id };
}
