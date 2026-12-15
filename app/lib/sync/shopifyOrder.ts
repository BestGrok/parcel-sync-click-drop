// The slice of a Shopify order (Admin GraphQL 2026-10) that the sync needs.
// Filled by app/lib/shopify/orders.server.ts from ORDER_FOR_SYNC_QUERY.

export interface ShopifyAddress {
  name?: string | null;
  company?: string | null;
  address1?: string | null;
  address2?: string | null;
  city?: string | null;
  province?: string | null;
  zip?: string | null;
  countryCodeV2?: string | null; // ISO-3166 alpha-2
  phone?: string | null;
}

export interface ShopifyLineItem {
  id: string;
  productId?: string | null; // gid, for "fix" links
  sku?: string | null;
  name: string;
  quantity: number; // unfulfilled quantity to ship
  unitPrice: number; // ex-tax, shop currency
  weightGrams?: number | null;
  requiresShipping: boolean;
  harmonizedSystemCode?: string | null;
  countryCodeOfOrigin?: string | null;
}

export interface ShopifyOrderForSync {
  id: string; // gid://shopify/Order/123
  name: string; // "#1001"
  createdAt: string;
  currencyCode: string;
  subtotal: number; // ex-tax goods total
  shippingCharged: number;
  totalTax: number;
  total: number;
  email?: string | null;
  phone?: string | null;
  note?: string | null;
  shippingAddress?: ShopifyAddress | null;
  billingAddress?: ShopifyAddress | null;
  shippingLineTitle?: string | null; // e.g. "Royal Mail Tracked 48"
  lineItems: ShopifyLineItem[];
  /** Fulfilment location id, so multi-location shops only send their own orders. */
  locationIds?: string[];
  tags?: string[];
}
