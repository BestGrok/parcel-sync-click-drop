import { describe, expect, it } from "vitest";
import { mapOrder, orderReference, pickService } from "../app/lib/sync/mapOrder";
import { DEFAULT_SETTINGS, type SyncSettings } from "../app/lib/sync/settings";
import type { ShopifyOrderForSync } from "../app/lib/sync/shopifyOrder";

const settings = (o: Partial<SyncSettings> = {}): SyncSettings => ({ ...DEFAULT_SETTINGS, ...o });

const order = (o: Partial<ShopifyOrderForSync> = {}): ShopifyOrderForSync => ({
  id: "gid://shopify/Order/1",
  name: "#1001",
  createdAt: "2026-12-14T10:00:00Z",
  currencyCode: "GBP",
  subtotal: 20,
  shippingCharged: 3.99,
  totalTax: 4,
  total: 27.99,
  email: "buyer@example.com",
  shippingAddress: { name: "Jo Bloggs", address1: "1 Well St", city: "Ruthin", province: "Denbighshire", zip: "LL15 1AF", countryCodeV2: "GB", phone: "07700900000" },
  shippingLineTitle: "Royal Mail Tracked 48",
  lineItems: [
    { id: "li1", sku: "MUG-01", name: "Mug", quantity: 2, unitPrice: 10, weightGrams: 350, requiresShipping: true },
  ],
  ...o,
});

describe("orderReference", () => {
  it("strips # and applies prefix, max 40", () => {
    expect(orderReference(order(), { referencePrefix: "" })).toBe("1001");
    expect(orderReference(order(), { referencePrefix: "SHOPA-" })).toBe("SHOPA-1001");
    expect(orderReference(order({ name: "#" + "9".repeat(50) }), { referencePrefix: "" })).toHaveLength(40);
  });
});

describe("mapOrder", () => {
  it("maps a domestic order", () => {
    const r = mapOrder(order(), settings({ packagingWeightGrams: 50, serviceRules: [{ match: "tracked 48", serviceCode: "TPS48" }] }));
    expect(r.kind).toBe("ok");
    if (r.kind !== "ok") return;
    const q = r.request;
    expect(q.orderReference).toBe("1001");
    expect(q.recipient.address).toMatchObject({ fullName: "Jo Bloggs", postcode: "LL15 1AF", countryCode: "GB" });
    expect(q.packages?.[0].weightInGrams).toBe(750);
    expect(q.postageDetails?.serviceCode).toBe("TPS48");
    expect(q.total).toBe(27.99);
    // Domestic: no customs fields, and no SKU so we don't overwrite the merchant's C&D product library
    expect(q.packages?.[0].contents?.[0]).toEqual({ name: "Mug", quantity: 2, unitValue: 10, unitWeightInGrams: 350 });
    expect(q.customsDeclarationCategory).toBeUndefined();
  });

  it("product-library mode sends SKU + quantity only", () => {
    const r = mapOrder(order(), settings({ useClickDropProductLibrary: true }));
    if (r.kind !== "ok") throw new Error(r.kind);
    expect(r.request.packages?.[0].contents?.[0]).toEqual({ SKU: "MUG-01", quantity: 2 });
  });

  it("holds an international order without an HS code, with a clear reason", () => {
    const r = mapOrder(order({ shippingAddress: { ...order().shippingAddress!, countryCodeV2: "DE", zip: "10115", city: "Berlin" } }), settings());
    expect(r).toEqual({ kind: "hold", reasons: ["'Mug' has no HS tariff code (needed outside the UK)"], fixes: [] });
    const withProduct = mapOrder(
      order({ shippingAddress: { ...order().shippingAddress!, countryCodeV2: "DE", zip: "10115", city: "Berlin" }, lineItems: [{ ...order().lineItems[0], productId: "gid://shopify/Product/7" }] }),
      settings(),
    );
    expect(withProduct.kind === "hold" && withProduct.fixes).toEqual([{ kind: "product", id: "gid://shopify/Product/7", label: "Edit product: Mug" }]);
  });

  it("maps international customs data", () => {
    const r = mapOrder(
      order({
        shippingAddress: { ...order().shippingAddress!, countryCodeV2: "US", zip: "10001", city: "New York" },
        lineItems: [{ id: "li1", sku: "MUG-01", name: "Mug", quantity: 1, unitPrice: 10, weightGrams: 350, requiresShipping: true, harmonizedSystemCode: "6912.00", countryCodeOfOrigin: "GB" }],
      }),
      settings({ iossNumber: "IM1234567890" }),
    );
    if (r.kind !== "ok") throw new Error(JSON.stringify(r));
    const item = r.request.packages![0].contents![0];
    expect(item).toMatchObject({ customsCode: "691200", originCountryCode: "GB", customsDeclarationCategory: "eCommerceSaleOfGoods" });
    expect(r.request.customsDeclarationCategory).toBe("eCommerceSaleOfGoods");
    expect(r.request.postageDetails?.IOSSNumber).toBe("IM1234567890");
  });

  it("holds when weight missing and no fallback; uses fallback with a warning otherwise", () => {
    const noWeight = order({ lineItems: [{ id: "li1", name: "Card", quantity: 1, unitPrice: 3, weightGrams: 0, requiresShipping: true }] });
    expect(mapOrder(noWeight, settings()).kind).toBe("hold");
    const r = mapOrder(noWeight, settings({ fallbackItemWeightGrams: 100 }));
    if (r.kind !== "ok") throw new Error(r.kind);
    expect(r.request.packages![0].weightInGrams).toBe(100);
    expect(r.warnings[0]).toContain("fallback");
  });

  it("holds on missing address bits", () => {
    const r = mapOrder(order({ shippingAddress: { name: "X", countryCodeV2: "GB" } }), settings());
    expect(r.kind).toBe("hold");
    if (r.kind === "hold") expect(r.reasons).toEqual(["Shipping address line 1 is missing", "Shipping town/city is missing", "UK postcode is missing"]);
    expect(mapOrder(order({ shippingAddress: null }), settings())).toEqual({
      kind: "hold",
      reasons: ["Order has no shipping address"],
      fixes: [{ kind: "order", id: "gid://shopify/Order/1", label: "Edit order #1001" }],
    });
  });

  it("skips digital-only, skip-tagged and other-location orders", () => {
    expect(mapOrder(order({ lineItems: [{ id: "d", name: "E-book", quantity: 1, unitPrice: 5, requiresShipping: false }] }), settings()).kind).toBe("skip");
    expect(mapOrder(order({ tags: ["Collection"] }), settings({ skipTags: ["collection"] })).kind).toBe("skip");
    expect(mapOrder(order({ locationIds: ["gid://shopify/Location/2"] }), settings({ locationIds: ["gid://shopify/Location/1"] })).kind).toBe("skip");
    expect(mapOrder(order({ locationIds: ["gid://shopify/Location/1"] }), settings({ locationIds: ["gid://shopify/Location/1"] })).kind).toBe("ok");
  });

  it("respects field length limits", () => {
    const long = "x".repeat(300);
    const r = mapOrder(order({ note: long + long, shippingAddress: { ...order().shippingAddress!, address1: long, company: long } }), settings());
    if (r.kind !== "ok") throw new Error(r.kind);
    expect(r.request.recipient.address.addressLine1).toHaveLength(100);
    expect(r.request.recipient.address.companyName).toHaveLength(100);
    expect(r.request.specialInstructions).toHaveLength(500);
  });

  it("can omit email/phone (data minimisation)", () => {
    const r = mapOrder(order(), settings({ sendRecipientEmail: false, sendRecipientPhone: false }));
    if (r.kind !== "ok") throw new Error(r.kind);
    expect(r.request.recipient.emailAddress).toBeUndefined();
    expect(r.request.recipient.phoneNumber).toBeUndefined();
  });
});

describe("pickService", () => {
  it("matches rules case-insensitively, falls back to default", () => {
    const s = settings({ serviceRules: [{ match: "Special Delivery", serviceCode: "SD1", packageFormat: "parcel" }], defaultServiceCode: "CRL48" });
    expect(pickService("Royal Mail SPECIAL DELIVERY by 1pm", s)).toEqual({ serviceCode: "SD1", packageFormat: "parcel" });
    expect(pickService("Standard", s)).toEqual({ serviceCode: "CRL48", packageFormat: undefined });
  });
});

describe("billing address", () => {
  it("falls back to the shipping address when Shopify has no billing address", () => {
    const r = mapOrder(order({ billingAddress: null, shippingLineTitle: "Standard" }), settings());
    if (r.kind !== "ok") throw new Error(r.kind);
    expect(r.request.billing?.address).toMatchObject({
      fullName: "Jo Bloggs",
      addressLine1: "1 Well St",
      city: "Ruthin",
      postcode: "LL15 1AF",
      countryCode: "GB",
    });
  });

  it("falls back to shipping when the billing address is incomplete", () => {
    const r = mapOrder(order({ billingAddress: { name: "Jo Bloggs", city: "Ruthin", countryCodeV2: "GB" } }), settings());
    if (r.kind !== "ok") throw new Error(r.kind);
    expect(r.request.billing?.address?.addressLine1).toBe("1 Well St");
    expect(r.request.billing?.address?.postcode).toBe("LL15 1AF");
  });

  it("uses a complete Shopify billing address when there is one", () => {
    const r = mapOrder(
      order({ billingAddress: { name: "Ann Pay", address1: "9 Bill Rd", city: "Denbigh", zip: "LL16 3AA", countryCodeV2: "GB" } }),
      settings(),
    );
    if (r.kind !== "ok") throw new Error(r.kind);
    expect(r.request.billing?.address).toMatchObject({ fullName: "Ann Pay", addressLine1: "9 Bill Rd", city: "Denbigh", postcode: "LL16 3AA" });
  });

  it("borrows the billing name when the shipping address has no name", () => {
    const r = mapOrder(
      order({ shippingAddress: { ...order().shippingAddress!, name: null }, billingAddress: { name: "Ann Pay" } }),
      settings(),
    );
    if (r.kind !== "ok") throw new Error(r.kind);
    expect(r.request.billing?.address?.fullName).toBe("Ann Pay");
  });
});

describe("unmatched shipping method", () => {
  it("still sends the order without a serviceCode and only warns", () => {
    const r = mapOrder(order({ shippingLineTitle: "Standard" }), settings());
    expect(r.kind).toBe("ok");
    if (r.kind !== "ok") return;
    expect(r.request.postageDetails?.serviceCode).toBeUndefined();
    expect(r.warnings.join(" ")).toContain("No Royal Mail service matched 'Standard'");
  });
});
