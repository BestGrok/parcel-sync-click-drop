import type { CustomsCategory, PackageFormat } from "../clickdrop/types";
import { DEFAULT_SETTINGS, type ServiceRule, type SyncSettings } from "./settings";

export const PACKAGE_FORMATS: { value: PackageFormat; label: string }[] = [
  { value: "letter", label: "Letter" },
  { value: "largeLetter", label: "Large letter" },
  { value: "smallParcel", label: "Small parcel" },
  { value: "mediumParcel", label: "Medium parcel" },
  { value: "largeParcel", label: "Large parcel" },
  { value: "parcel", label: "Parcel (Parcelforce)" },
  { value: "documents", label: "Documents" },
];

export const CUSTOMS_CATEGORIES: { value: Exclude<CustomsCategory, "none">; label: string }[] = [
  { value: "eCommerceSaleOfGoods", label: "Sale of goods (online)" },
  { value: "commercialSaleOfGoods", label: "Sale of goods (B2B)" },
  { value: "gift", label: "Gift" },
  { value: "commercialSample", label: "Commercial sample" },
  { value: "documents", label: "Documents" },
  { value: "returnedGoods", label: "Returned goods" },
  { value: "other", label: "Other" },
];

/** "tracked 24 => TPN24 smallParcel" one rule per line. */
export function parseServiceRules(text: string): { rules: ServiceRule[]; errors: string[] } {
  const rules: ServiceRule[] = [];
  const errors: string[] = [];
  text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"))
    .forEach((line, i) => {
      const m = line.match(/^(.+?)\s*=>\s*([A-Za-z0-9]{1,10})(?:\s+([A-Za-z]+))?$/);
      if (!m) {
        errors.push("Line " + (i + 1) + ": use the format 'shipping rate name => SERVICECODE [package format]'");
        return;
      }
      const fmt = m[3] as PackageFormat | undefined;
      if (fmt && !PACKAGE_FORMATS.some((p) => p.value === fmt)) {
        errors.push("Line " + (i + 1) + ": unknown package format '" + fmt + "'");
        return;
      }
      rules.push({ match: m[1].trim(), serviceCode: m[2].toUpperCase(), ...(fmt ? { packageFormat: fmt } : {}) });
    });
  return { rules, errors };
}

export function formatServiceRules(rules: ServiceRule[]): string {
  return rules.map((r) => r.match + " => " + r.serviceCode + (r.packageFormat ? " " + r.packageFormat : "")).join("\n");
}

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const bool = (fd: FormData, k: string) => {
  const v = fd.get(k);
  return v !== null && v !== "" && v !== "false" && v !== "off";
};
const int = (fd: FormData, k: string, errors: string[], label: string, max = 30000) => {
  const raw = str(fd, k);
  if (!raw) return 0;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0 || n > max) {
    errors.push(label + " must be a number between 0 and " + max);
    return 0;
  }
  return Math.round(n);
};

export interface ParsedSettingsForm {
  settings: SyncSettings;
  autoSync: boolean;
  alertEmail: string | null;
  backfillFrom: Date | null;
  errors: string[];
}

export function parseSettingsForm(fd: FormData, current: SyncSettings = DEFAULT_SETTINGS, now = new Date()): ParsedSettingsForm {
  const errors: string[] = [];
  const { rules, errors: ruleErrors } = parseServiceRules(str(fd, "serviceRules"));
  errors.push(...ruleErrors);

  const prefix = str(fd, "referencePrefix");
  if (prefix.length > 8 || /[^A-Za-z0-9_-]/.test(prefix)) errors.push("Order reference prefix: up to 8 letters, numbers, - or _");

  const fmt = str(fd, "defaultPackageFormat") as PackageFormat;
  const customs = str(fd, "customsCategory") as SyncSettings["customsCategory"];
  const origin = str(fd, "defaultOriginCountry").toUpperCase() || "GB";
  if (!/^[A-Z]{2,3}$/.test(origin)) errors.push("Default country of origin: use a 2-letter code like GB");

  const alertEmail = str(fd, "alertEmail");
  if (alertEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(alertEmail)) errors.push("Alert email doesn't look right");

  const defaultService = str(fd, "defaultServiceCode").toUpperCase();
  if (defaultService && !/^[A-Z0-9]{1,10}$/.test(defaultService)) errors.push("Default service code: up to 10 letters/numbers, e.g. CRL48");

  const ioss = str(fd, "iossNumber").toUpperCase();
  if (ioss && !/^IM\d{10}$/.test(ioss)) errors.push("IOSS number should look like IM1234567890");

  const customsDescription = str(fd, "defaultCustomsDescription");
  if (customsDescription.length > 255) errors.push("Customs description: 255 characters max");

  let backfillFrom: Date | null = null;
  const bf = str(fd, "backfillFrom");
  if (bf) {
    const d = new Date(bf + "T00:00:00Z");
    if (Number.isNaN(d.getTime()) || d > now) errors.push("Backfill date must be a past date");
    else backfillFrom = d;
  }

  const settings: SyncSettings = {
    ...current,
    referencePrefix: prefix,
    defaultPackageFormat: PACKAGE_FORMATS.some((p) => p.value === fmt) ? fmt : current.defaultPackageFormat,
    fallbackItemWeightGrams: int(fd, "fallbackItemWeightGrams", errors, "Fallback weight"),
    packagingWeightGrams: int(fd, "packagingWeightGrams", errors, "Packaging weight"),
    serviceRules: rules,
    defaultServiceCode: defaultService || undefined,
    useClickDropProductLibrary: bool(fd, "useClickDropProductLibrary"),
    customsCategory: CUSTOMS_CATEGORIES.some((c) => c.value === customs) ? customs : current.customsCategory,
    defaultCustomsDescription: customsDescription || undefined,
    defaultOriginCountry: origin,
    sendRecipientEmail: bool(fd, "sendRecipientEmail"),
    sendRecipientPhone: bool(fd, "sendRecipientPhone"),
    locationIds: fd.getAll("locationIds").map(String).filter(Boolean),
    skipTags: str(fd, "skipTags").split(",").map((t) => t.trim()).filter(Boolean),
    notifyCustomerOnFulfil: bool(fd, "notifyCustomerOnFulfil"),
    fulfilWithoutTracking: bool(fd, "fulfilWithoutTracking"),
    iossNumber: ioss || undefined,
  };
  return { settings, autoSync: bool(fd, "autoSync"), alertEmail: alertEmail || null, backfillFrom, errors };
}

/** Basic shape check before we spend a call on Click & Drop. Keys are GUID-like. */
export function looksLikeApiKey(key: string): boolean {
  return /^[A-Za-z0-9-]{16,100}$/.test(key.trim());
}
