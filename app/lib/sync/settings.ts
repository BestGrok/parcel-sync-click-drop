import type { PackageFormat, CustomsCategory } from "../clickdrop/types";

export interface ServiceRule {
  /** Case-insensitive substring of the Shopify shipping line title, e.g. "tracked 24". */
  match: string;
  serviceCode: string; // C&D service code, e.g. "TPN24" — validated against GET /services at save time
  packageFormat?: PackageFormat;
}

export interface SyncSettings {
  /** Prefix makes references unique across several stores sharing one C&D account. Max 8 chars. */
  referencePrefix: string;
  defaultPackageFormat: PackageFormat;
  /** Used when products have no weight. 0 = hold the order instead of guessing. */
  fallbackItemWeightGrams: number;
  packagingWeightGrams: number;
  serviceRules: ServiceRule[];
  defaultServiceCode?: string;
  /**
   * true: send SKU + quantity only, so C&D uses the merchant's own saved product
   * (weights, customs descriptions) and never overwrites it. Fixes the
   * "Shopify descriptions overwrite my C&D goods description" complaint.
   */
  useClickDropProductLibrary: boolean;
  customsCategory: Exclude<CustomsCategory, "none">;
  defaultCustomsDescription?: string; // max 255, used for international when product has none
  defaultOriginCountry: string; // ISO alpha-2 or alpha-3, e.g. "GB"
  sendRecipientEmail: boolean;
  sendRecipientPhone: boolean;
  /** Only sync orders assigned to these Shopify location ids (empty = all). */
  locationIds: string[];
  /** Orders with any of these tags are skipped (e.g. "no-ship", "collection"). */
  skipTags: string[];
  notifyCustomerOnFulfil: boolean;
  /** Fulfil untracked services (no tracking number) once C&D shows them despatched. */
  fulfilWithoutTracking: boolean;
  iossNumber?: string;
}

export const DEFAULT_SETTINGS: SyncSettings = {
  referencePrefix: "",
  defaultPackageFormat: "smallParcel",
  fallbackItemWeightGrams: 0,
  packagingWeightGrams: 0,
  serviceRules: [],
  useClickDropProductLibrary: false,
  customsCategory: "eCommerceSaleOfGoods",
  defaultOriginCountry: "GB",
  sendRecipientEmail: true,
  sendRecipientPhone: true,
  locationIds: [],
  skipTags: [],
  notifyCustomerOnFulfil: true,
  fulfilWithoutTracking: false,
};
