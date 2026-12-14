import type { Fix } from "../sync/store";

export const gidNumber = (gid: string) => gid.split("/").pop() ?? gid;

/** Admin deep links that work inside the embedded app (App Bridge resolves shopify://admin). */
export function adminOrderUrl(gid: string) {
  return "shopify://admin/orders/" + gidNumber(gid);
}
export function adminProductUrl(gid: string) {
  return "shopify://admin/products/" + gidNumber(gid);
}

export function fixHref(fix: Fix): string | null {
  switch (fix.kind) {
    case "product":
      return fix.id ? adminProductUrl(fix.id) : null;
    case "order":
      return fix.id ? adminOrderUrl(fix.id) : null;
    case "settings":
      return "/app/settings";
    case "plan":
      return "/app/plan";
    default:
      return null; // "resend" is a button, not a link
  }
}

export const CLICK_DROP_URL = "https://business.parcel.royalmail.com/";
export const SUPPORT_EMAIL = "buisnessemail+parcelsync@mail.grokbot.com";
