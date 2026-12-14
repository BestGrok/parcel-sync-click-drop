import { describe, expect, it } from "vitest";
import { fulfilWithTracking, type AdminGraphql } from "../app/lib/shopify/fulfil.server";

function gql(replies: any[]) {
  const calls: { query: string; variables?: any }[] = [];
  const fn: AdminGraphql = async (query, opts) => {
    calls.push({ query, variables: opts?.variables });
    const r = replies.shift();
    return { json: async () => r };
  };
  return { fn, calls };
}

const fos = (ids: Array<[string, string]>) => ({
  data: { order: { id: "gid://shopify/Order/1", fulfillmentOrders: { nodes: ids.map(([id, loc]) => ({ id, status: "OPEN", assignedLocation: { location: { id: loc } } })) } } },
});

describe("fulfilWithTracking", () => {
  it("fulfils open fulfilment orders with Royal Mail tracking", async () => {
    const g = gql([fos([["gid://shopify/FulfillmentOrder/10", "L1"]]), { data: { fulfillmentCreate: { fulfillment: { id: "gid://shopify/Fulfillment/99" }, userErrors: [] } } }]);
    const r = await fulfilWithTracking(g.fn, { orderGid: "gid://shopify/Order/1", trackingNumbers: ["TT123456789GB"], urls: ["u"], company: "Royal Mail", notifyCustomer: true });
    expect(r).toEqual({ kind: "fulfilled", fulfillmentId: "gid://shopify/Fulfillment/99" });
    expect(g.calls[1].variables.fulfillment).toEqual({
      lineItemsByFulfillmentOrder: [{ fulfillmentOrderId: "gid://shopify/FulfillmentOrder/10" }],
      notifyCustomer: true,
      trackingInfo: { company: "Royal Mail", numbers: ["TT123456789GB"], urls: ["u"] },
    });
  });
  it("is idempotent when nothing is open", async () => {
    const g = gql([fos([])]);
    expect(await fulfilWithTracking(g.fn, { orderGid: "x", trackingNumbers: [], urls: [], company: "Royal Mail", notifyCustomer: false })).toEqual({ kind: "already_fulfilled" });
    expect(g.calls).toHaveLength(1);
  });
  it("filters by location and reports userErrors", async () => {
    const g = gql([fos([["FO1", "L1"], ["FO2", "L2"]]), { data: { fulfillmentCreate: { fulfillment: null, userErrors: [{ field: ["x"], message: "Invalid tracking" }] } } }]);
    const r = await fulfilWithTracking(g.fn, { orderGid: "x", trackingNumbers: ["1"], urls: ["u"], company: "Royal Mail", notifyCustomer: false, locationIds: ["L2"] });
    expect(r).toEqual({ kind: "error", message: "Invalid tracking" });
    expect(g.calls[1].variables.fulfillment.lineItemsByFulfillmentOrder).toEqual([{ fulfillmentOrderId: "FO2" }]);
  });
});
