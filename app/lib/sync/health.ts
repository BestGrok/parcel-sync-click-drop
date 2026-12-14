import { planByName } from "../billing/plans";
import type { ShopRecord, SyncState } from "./store";

export type AlertLevel = "critical" | "warning" | "info";

export interface HealthAlert {
  key: string; // stable id, used to dedupe emails
  level: AlertLevel;
  title: string;
  message: string;
  action?: { label: string; href: string };
  email: boolean; // worth emailing the merchant about
}

export interface Health {
  status: "ok" | "warning" | "critical" | "setup";
  alerts: HealthAlert[];
}

export const STALE_TICK_MINUTES = 30;

export function computeHealth(shop: ShopRecord, counts: Record<SyncState, number>, now: Date): Health {
  const alerts: HealthAlert[] = [];
  if (!shop.clickDropKey) {
    return {
      status: "setup",
      alerts: [
        {
          key: "no_key",
          level: "info",
          title: "Connect Click & Drop",
          message: "Paste your Click & Drop API key to start sending orders.",
          action: { label: "Connect", href: "/app" },
          email: false,
        },
      ],
    };
  }
  if (shop.keyInvalidSince) {
    alerts.push({
      key: "key_invalid",
      level: "critical",
      title: "Click & Drop rejected your API key",
      message:
        "Orders are paused. This happens when the Click & Drop API integration is deleted or recreated. In Click & Drop go to Settings > Integrations > Click & Drop API, copy the key and paste it here.",
      action: { label: "Update API key", href: "/app/settings" },
      email: true,
    });
  }
  const minsSinceTick = shop.lastTickAt ? (now.getTime() - shop.lastTickAt.getTime()) / 60000 : Infinity;
  if (minsSinceTick > STALE_TICK_MINUTES && !shop.keyInvalidSince) {
    alerts.push({
      key: "stale_tick",
      level: "warning",
      title: shop.lastTickAt ? "Sync hasn't run for " + Math.round(minsSinceTick) + " minutes" : "Waiting for the first sync",
      message: shop.lastTickAt
        ? "We've been alerted and are looking at it. You can run a sync now from this page."
        : "The first sync runs within 10 minutes. You can also run it now.",
      email: false,
    });
  }
  if (shop.lastTickError && !shop.keyInvalidSince) {
    alerts.push({ key: "tick_error", level: "warning", title: "Last sync had a problem", message: shop.lastTickError, email: false });
  }
  if (counts.FAILED > 0) {
    alerts.push({
      key: "failed",
      level: "critical",
      title: counts.FAILED + " order" + (counts.FAILED === 1 ? "" : "s") + " rejected by Click & Drop",
      message: "Royal Mail's reason is shown next to each order. Fix it, then press Retry.",
      action: { label: "View failed orders", href: "/app/orders?state=FAILED" },
      email: true,
    });
  }
  if (counts.HELD > 0) {
    alerts.push({
      key: "held",
      level: "warning",
      title: counts.HELD + " order" + (counts.HELD === 1 ? "" : "s") + " need details before sending",
      message: "For example a missing weight, postcode or HS code. Each order shows what's missing and a link to fix it.",
      action: { label: "View held orders", href: "/app/orders?state=HELD" },
      email: true,
    });
  }
  const plan = planByName(shop.planName);
  const used = shop.monthOrderCount;
  if (used >= plan.monthlyOrders) {
    alerts.push({
      key: "quota_full",
      level: "critical",
      title: "Monthly limit reached (" + plan.monthlyOrders + " orders on " + plan.name + ")",
      message: "New orders are waiting and will send automatically once you upgrade or the month resets.",
      action: { label: "Change plan", href: "/app/plan" },
      email: true,
    });
  } else if (used >= plan.monthlyOrders * 0.8) {
    alerts.push({
      key: "quota_near",
      level: "info",
      title: "You've used " + used + " of " + plan.monthlyOrders + " orders this month",
      message: "Upgrade before you hit the limit to avoid orders waiting.",
      action: { label: "Change plan", href: "/app/plan" },
      email: false,
    });
  }
  if (!shop.autoSync) {
    alerts.push({ key: "paused", level: "info", title: "Automatic sending is off", message: "Orders queue up until you turn it back on in Settings. Tracking still syncs.", action: { label: "Settings", href: "/app/settings" }, email: false });
  }
  const status = alerts.some((a) => a.level === "critical") ? "critical" : alerts.some((a) => a.level === "warning") ? "warning" : "ok";
  return { status, alerts };
}

export const ALERT_EMAIL_INTERVAL_HOURS = 24;

/** Which alerts should be emailed now (not emailed in the last 24h). Returns them plus the new alertState. */
export function alertsToEmail(health: Health, alertState: Record<string, string>, now: Date) {
  const next: Record<string, string> = {};
  const send: HealthAlert[] = [];
  for (const a of health.alerts) {
    if (!a.email) continue;
    const last = alertState[a.key] ? new Date(alertState[a.key]).getTime() : 0;
    if (now.getTime() - last >= ALERT_EMAIL_INTERVAL_HOURS * 3600_000) {
      send.push(a);
      next[a.key] = now.toISOString();
    } else {
      next[a.key] = alertState[a.key];
    }
  }
  // Alerts that cleared drop out of state, so they email again if they come back.
  return { send, alertState: next };
}
