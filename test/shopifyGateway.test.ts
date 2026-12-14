import { describe, expect, it } from "vitest";
import { openOrdersSearch, parseOrder, shopifyGateway, toGrams } from "../app/lib/sync/shopifyGateway.server";

const rawOrder = {
  id: "gid://shopify/Order/1",
  name: "#1001",
  createdAt: "2026-12-14T10:00:00Z",
  cancelledAt: null,
  displayFinancialStatus: "PAID",
  displayFulfillmentStatus: "PARTIALLY_FULFILLED",
  currencyCode: "GBP",
  taxesIncluded: true,
  email: "b@example.com",
  phone: null,
  note: "Leave in porch",
  tags: ["vip"],
  currentSubtotalPriceSet: { shopMoney: { amount: "24.00" } },
  currentShippingPriceSet: { shopMoney: { amount: "3.99" } },
  currentTotalTaxSet: { shopMoney: { amount: "4.00" } },
  currentTotalPriceSet: { shopMoney: { amount: "27.99" } },
  shippingAddress: { name: "Jo", address1: "1 St", city: "Ruthin", zip: "LL15 1AA", countryCodeV2: "GB" },
  shippingLine: { title: "Royal Mail Tracked 48" },
  fulfillmentOrders: {
    nodes: [
      {
        assignedLocation: { location: { id: "gid://shopify/Location/1" } },
        lineItems: {
          nodes: [
            {
              remainingQuantity: 1,
              weight: { unit: "KILOGRAMS", value: 0.35 },
              lineItem: {
                id: "gid://shopify/LineItem/1",
                sku: "MUG",
                name: "Mug",
                requiresShipping: true,
                discountedUnitPriceAfterAllDiscountsSet: { shopMoney: { amount: "12.00" } },
                product: { id: "gid://shopify/Product/5" },
                variant: { inventoryItem: { harmonizedSystemCode: "691200", countryCodeOfOrigin: "GB" } },
              },
            },
          ],
        },
      },
    ],
  },
};

describe("shopify gateway", () => {
  it("converts weights to grams", () => {
    expect(toGrams({ unit: "KILOGRAMS", value: 1.2 })).toBe(1200);
    expect(toGrams({ unit: "GRAMS", value: 50 })).toBe(50);
    expect(Math.round(toGrams({ unit: "POUNDS", value: 1 }))).toBe(454);
    expect(Math.round(toGrams({ unit: "OUNCES", value: 1 }))).toBe(28);
    expect(toGrams(null)).toBe(0);
  });

  it("parses an order, using only remaining (unfulfilled) quantities and ex-tax subtotal", () => {
    const o = parseOrder(rawOrder)!;
    expect(o).toMatchObject({
      name: "#1001",
      subtotal: 20,
      shippingCharged: 3.99,
      totalTax: 4,
      total: 27.99,
      financialStatus: "paid",
      fulfillmentStatus: "partially_fulfilled",
      cancelled: false,
      shippingLineTitle: "Royal Mail Tracked 48",
      locationIds: ["gid://shopify/Location/1"],
    });
    expect(o.lineItems[0]).toMatchObject({ productId: "gid://shopify/Product/5", quantity: 1, unitPrice: 12, weightGrams: 350, harmonizedSystemCode: "691200" });
    expect(parseOrder(null)).toBeNull();
  });

  it("builds the open-orders search with no age limit", () => {
    expect(openOrdersSearch({ updatedSince: new Date("2026-12-14T11:45:00Z") })).toBe(
      "updated_at:>='2026-12-14T11:45:00.000Z' (financial_status:paid OR financial_status:partially_refunded) (fulfillment_status:unshipped OR fulfillment_status:partial)",
    );
    expect(openOrdersSearch({ createdSince: new Date("2020-01-01T00:00:00Z") })).toContain("created_at:>='2020-01-01");
  });

  it("paginates open orders and reads the active plan", async () => {
    const pages = [
      { data: { orders: { nodes: [{ id: "a", name: "#1", updatedAt: "x", cancelledAt: null, displayFinancialStatus: "PAID", displayFulfillmentStatus: "UNFULFILLED" }], pageInfo: { hasNextPage: true, endCursor: "c1" } } } },
      { data: { orders: { nodes: [{ id: "b", name: "#2", updatedAt: "y", cancelledAt: "z", displayFinancialStatus: "PAID", displayFulfillmentStatus: "UNFULFILLED" }], pageInfo: { hasNextPage: false } } } },
      { data: { currentAppInstallation: { activeSubscriptions: [{ name: "Standard", status: "ACTIVE" }] } } },
    ];
    const vars: any[] = [];
    const gw = shopifyGateway(async (_q, opts) => {
      vars.push(opts?.variables);
      const p = pages.shift();
      return { json: async () => p };
    });
    const list = await gw.listOpenOrders({ updatedSince: new Date(0) });
    expect(list.map((o) => [o.id, o.cancelled, o.financialStatus])).toEqual([["a", false, "paid"], ["b", true, "paid"]]);
    expect(vars[1].after).toBe("c1");
    expect(await gw.getActivePlanName()).toBe("Standard");
  });

  it("throws on GraphQL errors", async () => {
    const gw = shopifyGateway(async () => ({ json: async () => ({ errors: [{ message: "Access denied for orders field" }] }) }));
    await expect(gw.getOrderForSync("x")).rejects.toThrow("Access denied");
  });
});
