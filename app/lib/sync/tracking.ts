import type { OrderInfo } from "../clickdrop/types";

export interface FulfilAction {
  orderIdentifier: number;
  orderReference?: string;
  trackingNumbers: string[];
  company: "Royal Mail" | "Parcelforce";
  urls: string[];
  shippedOn?: string;
}

/**
 * Tracking numbers for an order. C&D returns a consignment number with a "_CON"
 * suffix for multi-package Parcelforce shipments; the per-package numbers are what
 * customers can track, so prefer those.
 */
export function trackingNumbersFor(o: OrderInfo): string[] {
  const pkgs = (o.packages ?? []).map((p) => p.trackingNumber).filter((t): t is string => !!t);
  if (pkgs.length) return [...new Set(pkgs)];
  if (o.trackingNumber) return [o.trackingNumber.replace(/_CON$/, "")];
  return [];
}

// Royal Mail: 2 letters + 9 digits + "GB" (S10). Parcelforce: 2 letters + 7 digits, or 2 letters + 9 digits + "GB" starting P/C/E.
const PARCELFORCE = /^[A-Z]{2}\d{7}$/;

export function carrierFor(tracking: string): "Royal Mail" | "Parcelforce" {
  return PARCELFORCE.test(tracking) ? "Parcelforce" : "Royal Mail";
}

export function trackingUrl(tracking: string): string {
  return carrierFor(tracking) === "Parcelforce"
    ? "https://www.parcelforce.com/track-trace?trackNumber=" + encodeURIComponent(tracking)
    : "https://www.royalmail.com/track-your-item#/tracking-results/" + encodeURIComponent(tracking);
}

/**
 * Decide which C&D orders are ready to be fulfilled in Shopify.
 * Ready = label printed (printedOn) or despatched (shippedOn) AND has a tracking number,
 * or despatched without tracking when the merchant allows untracked fulfilment.
 */
export function decideFulfilments(orders: OrderInfo[], opts: { fulfilWithoutTracking: boolean }): FulfilAction[] {
  const out: FulfilAction[] = [];
  for (const o of orders) {
    const nums = trackingNumbersFor(o);
    const ready = nums.length > 0 ? !!(o.printedOn || o.shippedOn) : opts.fulfilWithoutTracking && !!o.shippedOn;
    if (!ready) continue;
    out.push({
      orderIdentifier: o.orderIdentifier,
      orderReference: o.orderReference,
      trackingNumbers: nums,
      company: nums[0] ? carrierFor(nums[0]) : "Royal Mail",
      urls: nums.map(trackingUrl),
      shippedOn: o.shippedOn ?? o.printedOn,
    });
  }
  return out;
}
