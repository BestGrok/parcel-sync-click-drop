import type { AddressRequest, CreateOrderRequest, ProductItemRequest } from "../clickdrop/types";
import type { ShopifyOrderForSync } from "./shopifyOrder";
import type { Fix } from "./store";
import type { SyncSettings } from "./settings";

export type MapResult =
  | { kind: "ok"; request: CreateOrderRequest; warnings: string[] }
  | { kind: "skip"; reason: string }
  | { kind: "hold"; reasons: string[]; fixes: Fix[] }; // needs merchant action; shown in the order board with fix links

const DOMESTIC = new Set(["GB"]);

/** Click & Drop reference (max 40 chars). Stable for a given order, so it doubles as our idempotency key. */
export function orderReference(order: ShopifyOrderForSync, settings: Pick<SyncSettings, "referencePrefix">): string {
  const ref = (settings.referencePrefix ?? "") + order.name.replace(/^#/, "");
  return ref.slice(0, 40);
}

const clip = (s: string | null | undefined, n: number) => (s ? s.trim().slice(0, n) : undefined);
const money = (n: number) => Math.max(0, Math.round(n * 100) / 100);

export function mapOrder(order: ShopifyOrderForSync, settings: SyncSettings): MapResult {
  const tags = (order.tags ?? []).map((t) => t.toLowerCase());
  const skipTag = settings.skipTags.find((t) => tags.includes(t.toLowerCase()));
  if (skipTag) return { kind: "skip", reason: "Order has skip tag '" + skipTag + "'" };

  if (settings.locationIds.length && order.locationIds?.length) {
    if (!order.locationIds.some((l) => settings.locationIds.includes(l)))
      return { kind: "skip", reason: "Order is assigned to a location this store doesn't ship from" };
  }

  const items = order.lineItems.filter((li) => li.requiresShipping && li.quantity > 0);
  if (items.length === 0) return { kind: "skip", reason: "No items that need shipping" };

  const a = order.shippingAddress;
  const reasons: string[] = [];
  const warnings: string[] = [];
  const fixes: Fix[] = [];
  const orderFix: Fix = { kind: "order", id: order.id, label: "Edit order " + order.name };
  const productFix = (li: { productId?: string | null; name: string }) => {
    if (li.productId && !fixes.some((f) => f.id === li.productId)) fixes.push({ kind: "product", id: li.productId, label: "Edit product: " + li.name });
  };
  if (!a) return { kind: "hold", reasons: ["Order has no shipping address"], fixes: [orderFix] };
  if (!a.address1?.trim()) reasons.push("Shipping address line 1 is missing");
  if (!a.city?.trim()) reasons.push("Shipping town/city is missing");
  const country = (a.countryCodeV2 ?? "").toUpperCase();
  if (!country) reasons.push("Shipping country is missing");
  const domestic = DOMESTIC.has(country);
  if (domestic && !a.zip?.trim()) reasons.push("UK postcode is missing");
  if (reasons.length) fixes.push(orderFix);

  // Weight
  let totalWeight = settings.packagingWeightGrams;
  const contents: ProductItemRequest[] = [];
  for (const li of items) {
    let w = li.weightGrams ?? 0;
    if (w <= 0) {
      if (settings.fallbackItemWeightGrams > 0) {
        w = settings.fallbackItemWeightGrams;
        warnings.push("'" + li.name + "' has no weight; used fallback " + w + "g");
      } else if (!settings.useClickDropProductLibrary) {
        reasons.push("'" + li.name + "' has no weight in Shopify");
        productFix(li);
      }
    }
    totalWeight += w * li.quantity;

    const intl = !domestic;
    const customsCode = clip(li.harmonizedSystemCode?.replace(/\D/g, ""), 10);
    const origin = clip(li.countryCodeOfOrigin ?? settings.defaultOriginCountry, 3);
    const customsDescription = clip(settings.defaultCustomsDescription ?? li.name, 255);
    if (intl && !customsCode) {
      reasons.push("'" + li.name + "' has no HS tariff code (needed outside the UK)");
      productFix(li);
    }

    if (settings.useClickDropProductLibrary && li.sku) {
      // SKU + quantity only => C&D uses the merchant's saved product and does NOT overwrite it.
      contents.push({ SKU: clip(li.sku, 100), quantity: li.quantity });
    } else {
      // NB: we deliberately omit SKU here; sending SKU+value+weight would overwrite the merchant's C&D product library.
      contents.push({
        name: clip(li.name, 800),
        quantity: li.quantity,
        unitValue: money(li.unitPrice),
        unitWeightInGrams: Math.max(1, Math.round(w || 1)),
        ...(intl
          ? { customsDescription, customsCode, originCountryCode: origin, customsDeclarationCategory: settings.customsCategory }
          : {}),
      });
    }
  }

  if (reasons.length) return { kind: "hold", reasons, fixes };

  const service = pickService(order.shippingLineTitle, settings);
  if (!service.serviceCode) warnings.push("No Royal Mail service matched '" + (order.shippingLineTitle ?? "") + "'; choose it in Click & Drop");

  const request: CreateOrderRequest = {
    orderReference: orderReference(order, settings),
    recipient: {
      address: {
        fullName: clip(a.name, 210),
        companyName: clip(a.company, 100),
        addressLine1: clip(a.address1, 100)!,
        addressLine2: clip(a.address2, 100),
        city: clip(a.city, 100)!,
        county: clip(a.province, 100),
        postcode: clip(a.zip, 20),
        countryCode: country,
      },
      phoneNumber: settings.sendRecipientPhone ? clip(a.phone ?? order.phone, 25) : undefined,
      emailAddress: settings.sendRecipientEmail ? clip(order.email, 254) : undefined,
    },
    packages: [
      {
        weightInGrams: Math.max(1, Math.round(totalWeight)),
        packageFormatIdentifier: service.packageFormat ?? settings.defaultPackageFormat,
        contents,
      },
    ],
    orderDate: order.createdAt,
    specialInstructions: clip(order.note, 500),
    subtotal: money(order.subtotal),
    shippingCostCharged: money(order.shippingCharged),
    orderTax: money(order.totalTax),
    total: money(order.total),
    currencyCode: order.currencyCode,
    ...(domestic ? {} : { customsDeclarationCategory: settings.customsCategory }),
    postageDetails: {
      ...(service.serviceCode ? { serviceCode: service.serviceCode } : {}),
      ...(!domestic && settings.iossNumber ? { IOSSNumber: settings.iossNumber } : {}),
    },
    tags: [{ key: "source", value: "shopify" }],
  };
  // Click & Drop validates the billing address on some accounts even when it is omitted
  // ("... is required ... (Billing.Address...)"). Always send a complete billing block:
  // the Shopify billing address when it is usable, otherwise the shipping address.
  request.billing = { address: billingAddress(order, a, country) };
  return { kind: "ok", request, warnings };
}

/** True when an address has everything Click & Drop needs for a billing address. */
function usableBilling(b: ShopifyOrderForSync["billingAddress"]): boolean {
  if (!b) return false;
  if (!b.address1?.trim() || !b.city?.trim() || !b.countryCodeV2?.trim()) return false;
  if (!b.name?.trim() && !b.company?.trim()) return false;
  if (b.countryCodeV2.trim().toUpperCase() === "GB" && !b.zip?.trim()) return false;
  return true;
}

function billingAddress(order: ShopifyOrderForSync, ship: NonNullable<ShopifyOrderForSync["shippingAddress"]>, shipCountry: string): AddressRequest {
  const b = order.billingAddress;
  if (usableBilling(b) && b) {
    return {
      fullName: clip(b.name, 210),
      companyName: clip(b.company, 100),
      addressLine1: clip(b.address1, 100)!,
      addressLine2: clip(b.address2, 100),
      city: clip(b.city, 100)!,
      county: clip(b.province, 100),
      postcode: clip(b.zip, 20),
      countryCode: b.countryCodeV2!.trim().toUpperCase(),
    };
  }
  // Fall back to the shipping address; borrow a name from the billing address if shipping has none.
  return {
    fullName: clip(ship.name, 210) ?? clip(b?.name, 210),
    companyName: clip(ship.company, 100) ?? clip(b?.company, 100) ?? (clip(ship.name, 210) || clip(b?.name, 210) ? undefined : "Customer"),
    addressLine1: clip(ship.address1, 100)!,
    addressLine2: clip(ship.address2, 100),
    city: clip(ship.city, 100)!,
    county: clip(ship.province, 100),
    postcode: clip(ship.zip, 20),
    countryCode: shipCountry,
  };
}

export function pickService(title: string | null | undefined, settings: SyncSettings) {
  const t = (title ?? "").toLowerCase();
  const rule = settings.serviceRules.find((r) => r.match && t.includes(r.match.toLowerCase()));
  return { serviceCode: rule?.serviceCode ?? settings.defaultServiceCode, packageFormat: rule?.packageFormat };
}
