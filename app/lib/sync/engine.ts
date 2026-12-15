import { ClickDropError, ClickDropUncertainWriteError } from "../clickdrop/errors";
import type { ClickDropClient } from "../clickdrop/client";
import type { CreateOrderRequest, FailedOrder } from "../clickdrop/types";
import { clampBackfillFrom, planByName } from "../billing/plans";
import type { Notifier } from "../alerts/notifier";
import { mapOrder, orderReference } from "./mapOrder";
import { decideFulfilments } from "./tracking";
import { alertsToEmail, computeHealth } from "./health";
import { isPaid, type ShopifyGateway } from "./gateway";
import type { OrderRecord, ShopRecord, SyncStore } from "./store";

export type ClickDropLike = Pick<ClickDropClient, "createOrders" | "getOrders" | "findByReference" | "deleteOrders">;

export interface EngineDeps {
  store: SyncStore;
  gateway: ShopifyGateway;
  clickDrop: ClickDropLike;
  now?: () => Date;
  notifier?: Notifier;
}

export const BATCH_SIZE = 25;
export const MAX_ATTEMPTS = 6;
export const SWEEP_OVERLAP_MS = 15 * 60_000;
export const PUSH_LIMIT = 100;
export const POLL_LIMIT = 500;

export function backoffMs(attempts: number): number {
  return Math.min(6 * 3600_000, 5 * 60_000 * 2 ** Math.max(0, attempts - 1));
}

// ---------------------------------------------------------------------------
// Queueing (called by webhooks and by the sweep). No network calls: must be fast.
// ---------------------------------------------------------------------------

export interface QueueInput {
  orderGid: string;
  name: string;
  updatedAt: string | null;
  financialStatus: string;
  fulfillmentStatus: string | null;
  cancelled: boolean;
}

export type QueueOutcome = "created" | "requeued" | "unchanged" | "ignored" | "cancel_requested" | "cancelled" | "skipped";

export async function queueOrder(store: SyncStore, shop: string, input: QueueInput): Promise<QueueOutcome> {
  if (input.cancelled) return requestCancel(store, shop, input.orderGid);
  const existing = await store.getOrder(shop, input.orderGid);
  const fulfilled = (input.fulfillmentStatus ?? "").toLowerCase() === "fulfilled";
  const updatedAt = input.updatedAt ? new Date(input.updatedAt) : null;

  if (!existing) {
    if (!isPaid(input.financialStatus) || fulfilled) return "ignored";
    await store.createOrder({ shop, shopifyOrderId: input.orderGid, shopifyOrderName: input.name, sourceUpdatedAt: updatedAt });
    return "created";
  }

  if (fulfilled && ["PENDING", "HELD", "FAILED"].includes(existing.state)) {
    await store.updateOrder(existing.id, { state: "SKIPPED", errorMessage: "Fulfilled in Shopify before it was sent", holdReasons: [], fixes: [], holdCode: null });
    return "skipped";
  }

  const newer = !existing.sourceUpdatedAt || (updatedAt && updatedAt > existing.sourceUpdatedAt);
  if (!newer) return "unchanged";

  if (existing.state === "HELD" && existing.holdCode === "DATA") {
    // Merchant probably fixed the problem (address, weight...): re-evaluate.
    await store.updateOrder(existing.id, { state: "PENDING", holdCode: null, holdReasons: [], fixes: [], sourceUpdatedAt: updatedAt, attempts: 0, nextAttemptAt: null });
    return "requeued";
  }
  if (existing.state === "PENDING" || existing.state === "HELD") {
    await store.updateOrder(existing.id, { sourceUpdatedAt: updatedAt });
    return "unchanged";
  }
  if (existing.state === "SENT" && !fulfilled) {
    await store.updateOrder(existing.id, { sourceUpdatedAt: updatedAt });
    await store.addEvent(shop, "edited_after_send", existing.shopifyOrderName + " was edited in Shopify after it was sent. Check the order in Click & Drop.", existing.id);
    return "unchanged";
  }
  await store.updateOrder(existing.id, { sourceUpdatedAt: updatedAt });
  return "unchanged";
}

export async function requestCancel(store: SyncStore, shop: string, orderGid: string): Promise<QueueOutcome> {
  const existing = await store.getOrder(shop, orderGid);
  if (!existing) return "ignored";
  if (["PENDING", "HELD", "FAILED"].includes(existing.state)) {
    await store.updateOrder(existing.id, { state: "CANCELLED", holdReasons: [], fixes: [], holdCode: null, errorMessage: null });
    return "cancelled";
  }
  if (existing.state === "SENT" || existing.state === "SENDING") {
    await store.updateOrder(existing.id, { cancelRequested: true });
    return "cancel_requested";
  }
  return "unchanged";
}

// ---------------------------------------------------------------------------
// The tick: sweep -> push -> cancels -> tracking poll -> health/alerts
// ---------------------------------------------------------------------------

export interface TickResult {
  shop: string;
  skipped?: string;
  swept: number;
  sent: number;
  failed: number;
  held: number;
  fulfilled: number;
  cancelled: number;
  error?: string;
}

class AuthFailure extends Error {}

export async function runTick(deps: EngineDeps, shopDomain: string, opts: { pushNew?: boolean } = {}): Promise<TickResult> {
  const { store } = deps;
  const now = deps.now ?? (() => new Date());
  const start = now();
  const result: TickResult = { shop: shopDomain, swept: 0, sent: 0, failed: 0, held: 0, fulfilled: 0, cancelled: 0 };

  let shop = await store.getShop(shopDomain);
  if (!shop || shop.uninstalledAt) return { ...result, skipped: "not installed" };
  if (!shop.clickDropKey) return { ...result, skipped: "no API key" };
  // Refresh the plan first: it sets quotas and feature gates (email alerts, backfill reach).
  const planName = await deps.gateway.getActivePlanName().catch(() => shop!.planName);
  if (planName !== shop.planName) {
    await store.updateShop(shopDomain, { planName });
    shop = { ...shop, planName };
  }
  if (shop.keyInvalidSince) {
    await store.updateShop(shopDomain, { lastTickAt: start });
    // Keep reminding (deduped to once a day per alert), and email after an upgrade from Free.
    await sendAlerts(deps, shopDomain, start);
    return { ...result, skipped: "API key invalid" };
  }

  // Monthly counter rollover (calendar month, UTC).
  if (shop.monthStartedAt.getUTCFullYear() !== start.getUTCFullYear() || shop.monthStartedAt.getUTCMonth() !== start.getUTCMonth()) {
    await store.updateShop(shopDomain, { monthOrderCount: 0, monthStartedAt: start });
    shop = { ...shop, monthOrderCount: 0, monthStartedAt: start };
  }

  try {
    result.swept = await sweep(deps, shop, start);
    if (shop.autoSync || opts.pushNew) {
      const pushed = await push(deps, shop, start);
      result.sent = pushed.sent;
      result.failed = pushed.failed;
      result.held = pushed.held;
    }
    result.cancelled = await processCancels(deps, shop);
    result.fulfilled = await pollTracking(deps, shop, start);
    await store.updateShop(shopDomain, { lastTickAt: start, lastTickError: null, lastPollAt: start });
  } catch (e) {
    if (e instanceof AuthFailure || (e instanceof ClickDropError && e.isAuthError)) {
      await store.updateShop(shopDomain, { keyInvalidSince: start, lastTickAt: start });
      await store.addEvent(shopDomain, "key_invalid", "Click & Drop rejected the API key (401). Sending paused.");
      result.error = "API key invalid";
    } else {
      const msg = e instanceof Error ? e.message : String(e);
      await store.updateShop(shopDomain, { lastTickAt: start, lastTickError: msg.slice(0, 500) });
      await store.addEvent(shopDomain, "tick_error", msg.slice(0, 500));
      result.error = msg;
    }
  }

  await sendAlerts(deps, shopDomain, start);
  return result;
}

/**
 * Finds paid, unfulfilled orders we haven't seen (missed webhooks, backfill). The rolling sweep has no
 * age limit on what it picks up; a one-off backfill reaches as far back as the plan allows
 * (Free: 30 days, Standard/Pro: any age).
 */
async function sweep(deps: EngineDeps, shop: ShopRecord, start: Date): Promise<number> {
  const { store, gateway } = deps;
  let count = 0;
  const handle = async (list: Awaited<ReturnType<ShopifyGateway["listOpenOrders"]>>) => {
    for (const o of list) {
      const out = await queueOrder(store, shop.shop, {
        orderGid: o.id,
        name: o.name,
        updatedAt: o.updatedAt,
        financialStatus: o.financialStatus,
        fulfillmentStatus: o.fulfillmentStatus,
        cancelled: o.cancelled,
      });
      if (out === "created" || out === "requeued") count++;
    }
  };
  if (shop.backfillFrom) {
    const plan = planByName(shop.planName);
    const { from, clamped } = clampBackfillFrom(plan, shop.backfillFrom, start);
    await handle(await gateway.listOpenOrders({ createdSince: from, maxPages: 40 }));
    await store.updateShop(shop.shop, { backfillFrom: null });
    await store.addEvent(
      shop.shop,
      "backfill",
      "Backfill from " + from.toISOString().slice(0, 10) + " checked" +
        (clamped ? " (the " + plan.name + " plan reaches back " + plan.backfillDays + " days; upgrade to Standard to backfill from " + shop.backfillFrom.toISOString().slice(0, 10) + ")" : ""),
    );
  }
  const since = shop.lastSweepAt ? new Date(shop.lastSweepAt.getTime() - SWEEP_OVERLAP_MS) : new Date(start.getTime() - 7 * 86400_000);
  await handle(await gateway.listOpenOrders({ updatedSince: since, maxPages: 20 }));
  await store.updateShop(shop.shop, { lastSweepAt: start });
  return count;
}

interface Prepared {
  rec: OrderRecord;
  reference: string;
  request: CreateOrderRequest;
  warnings: string[];
}

async function push(deps: EngineDeps, shop: ShopRecord, start: Date) {
  const { store, gateway, clickDrop } = deps;
  const out = { sent: 0, failed: 0, held: 0 };
  const plan = planByName(shop.planName);
  let used = shop.monthOrderCount;

  // 1. Crash recovery: anything left SENDING was in flight when a previous tick died.
  for (const rec of await store.listOrders(shop.shop, { states: ["SENDING"], limit: PUSH_LIMIT })) {
    await reconcile(deps, shop, rec);
  }

  // 2. Release quota holds if there's room again (upgrade or new month).
  if (used < plan.monthlyOrders) {
    for (const rec of await store.listOrders(shop.shop, { states: ["HELD"], holdCode: "QUOTA", limit: plan.monthlyOrders - used })) {
      await store.updateOrder(rec.id, { state: "PENDING", holdCode: null, holdReasons: [], fixes: [] });
    }
  }

  // 2b. Orders rejected only because Click & Drop wanted a billing address: re-send once with the fixed mapping.
  for (const rec of await store.listOrders(shop.shop, { states: ["FAILED"], limit: PUSH_LIMIT })) {
    if (rec.errorMessage && /Billing\.Address|billing address/i.test(rec.errorMessage) && rec.attempts < MAX_ATTEMPTS) {
      await store.updateOrder(rec.id, { state: "PENDING", errorMessage: null, fixes: [], nextAttemptAt: null });
    }
  }

  // 3. Prepare pending orders.
  const pending = await store.listOrders(shop.shop, { states: ["PENDING"], dueBefore: start, limit: PUSH_LIMIT });
  const ready: Prepared[] = [];
  for (const rec of pending) {
    if (used + ready.length >= plan.monthlyOrders) {
      await store.updateOrder(rec.id, {
        state: "HELD",
        holdCode: "QUOTA",
        holdReasons: ["Monthly limit of " + plan.monthlyOrders + " orders reached on the " + plan.name + " plan"],
        fixes: [{ kind: "plan", label: "Change plan" }],
      });
      out.held++;
      continue;
    }
    const detail = await gateway.getOrderForSync(rec.shopifyOrderId);
    if (!detail) {
      await store.updateOrder(rec.id, { state: "CANCELLED", errorMessage: "Order no longer exists in Shopify" });
      continue;
    }
    if (detail.cancelled) {
      await store.updateOrder(rec.id, { state: "CANCELLED", errorMessage: null });
      continue;
    }
    if (detail.fulfillmentStatus.toLowerCase() === "fulfilled") {
      await store.updateOrder(rec.id, { state: "SKIPPED", errorMessage: "Fulfilled in Shopify before it was sent" });
      continue;
    }
    const mapped = mapOrder(detail, shop.settings);
    if (mapped.kind === "skip") {
      await store.updateOrder(rec.id, { state: "SKIPPED", errorMessage: mapped.reason });
      continue;
    }
    if (mapped.kind === "hold") {
      await store.updateOrder(rec.id, { state: "HELD", holdCode: "DATA", holdReasons: mapped.reasons, fixes: mapped.fixes });
      await store.addEvent(shop.shop, "held", rec.shopifyOrderName + ": " + mapped.reasons.join("; "), rec.id);
      out.held++;
      continue;
    }
    ready.push({ rec, reference: orderReference(detail, shop.settings), request: mapped.request, warnings: mapped.warnings });
  }

  // 4. Send in batches. Mark SENDING first so a crash mid-request is reconciled, never re-sent blindly.
  for (let i = 0; i < ready.length; i += BATCH_SIZE) {
    const batch = ready.slice(i, i + BATCH_SIZE);
    for (const p of batch) await store.updateOrder(p.rec.id, { state: "SENDING", reference: p.reference, warnings: p.warnings, attempts: p.rec.attempts + 1 });
    try {
      const res = await clickDrop.createOrders(batch.map((p) => p.request));
      const created = new Map((res.createdOrders ?? []).map((c) => [c.orderReference ?? "", c]));
      const failed = new Map<string, FailedOrder>((res.failedOrders ?? []).map((f) => [f.order?.orderReference ?? "", f]));
      for (const p of batch) {
        const c = created.get(p.reference);
        const f = failed.get(p.reference);
        if (c) {
          await store.updateOrder(p.rec.id, { state: "SENT", clickDropId: c.orderIdentifier, errorMessage: null, holdReasons: [], fixes: [], holdCode: null, nextAttemptAt: null });
          await store.addEvent(shop.shop, "sent", p.rec.shopifyOrderName + " sent to Click & Drop (#" + c.orderIdentifier + ")", p.rec.id);
          used++;
          out.sent++;
        } else if (f) {
          await store.updateOrder(p.rec.id, { state: "FAILED", errorMessage: describeFailure(f), fixes: [{ kind: "order", id: p.rec.shopifyOrderId, label: "Edit order " + p.rec.shopifyOrderName }] });
          await store.addEvent(shop.shop, "failed", p.rec.shopifyOrderName + ": " + describeFailure(f), p.rec.id);
          out.failed++;
        } else {
          // Not in either list: unknown outcome. Reconcile by reference.
          if (await reconcile(deps, shop, { ...p.rec, reference: p.reference, state: "SENDING" })) {
            used++;
            out.sent++;
          }
        }
      }
    } catch (e) {
      if (e instanceof ClickDropError && e.isAuthError) {
        // 401 = certainly not processed: put the batch straight back, no backoff.
        for (const p of batch) await store.updateOrder(p.rec.id, { state: "PENDING", attempts: p.rec.attempts });
        throw new AuthFailure();
      }
      if (e instanceof ClickDropUncertainWriteError) {
        for (const p of batch) {
          if (await reconcile(deps, shop, { ...p.rec, reference: p.reference, state: "SENDING", attempts: p.rec.attempts + 1 })) {
            used++;
            out.sent++;
          }
        }
        continue;
      }
      if (e instanceof ClickDropError && e.status !== null && e.status >= 400 && e.status < 500 && e.status !== 429) {
        // Whole batch rejected as malformed. Send one by one next tick so one bad order can't block the rest.
        const msg = "Click & Drop rejected the request: " + e.message;
        for (const p of batch) {
          if (batch.length === 1) {
            await store.updateOrder(p.rec.id, { state: "FAILED", errorMessage: msg });
            out.failed++;
          } else {
            await store.updateOrder(p.rec.id, { state: "PENDING", nextAttemptAt: null });
          }
        }
        if (batch.length > 1) await sendIndividually(deps, shop, batch, out);
        continue;
      }
      // Retryable (429/5xx exhausted, network): back off per order.
      for (const p of batch) await scheduleRetry(store, p.rec.id, p.rec.attempts + 1, start, e);
    }
  }
  await store.updateShop(shop.shop, { monthOrderCount: used });
  return out;
}

async function sendIndividually(deps: EngineDeps, shop: ShopRecord, batch: Prepared[], out: { sent: number; failed: number }) {
  for (const p of batch) {
    await deps.store.updateOrder(p.rec.id, { state: "SENDING", reference: p.reference });
    try {
      const res = await deps.clickDrop.createOrders([p.request]);
      const c = res.createdOrders?.[0];
      if (c) {
        await deps.store.updateOrder(p.rec.id, { state: "SENT", clickDropId: c.orderIdentifier, errorMessage: null });
        out.sent++;
      } else {
        const f = res.failedOrders?.[0];
        await deps.store.updateOrder(p.rec.id, { state: "FAILED", errorMessage: f ? describeFailure(f) : "Click & Drop did not accept the order" });
        out.failed++;
      }
    } catch (e) {
      if (e instanceof ClickDropError && e.isAuthError) {
        await deps.store.updateOrder(p.rec.id, { state: "PENDING" });
        throw new AuthFailure();
      }
      if (e instanceof ClickDropUncertainWriteError) {
        await reconcile(deps, shop, { ...p.rec, reference: p.reference, state: "SENDING" });
        continue;
      }
      await deps.store.updateOrder(p.rec.id, { state: "FAILED", errorMessage: "Click & Drop rejected the order: " + (e instanceof Error ? e.message : String(e)) });
      out.failed++;
    }
  }
}

/** Looks the order up by reference: SENT if Click & Drop has it, back to PENDING (with backoff) if not. */
async function reconcile(deps: EngineDeps, shop: ShopRecord, rec: OrderRecord): Promise<boolean> {
  const now = (deps.now ?? (() => new Date()))();
  if (!rec.reference) {
    await deps.store.updateOrder(rec.id, { state: "PENDING" });
    return false;
  }
  try {
    const found = await deps.clickDrop.findByReference(rec.reference);
    if (found) {
      await deps.store.updateOrder(rec.id, { state: "SENT", clickDropId: found.orderIdentifier, errorMessage: null, nextAttemptAt: null });
      await deps.store.addEvent(shop.shop, "sent", rec.shopifyOrderName + " confirmed in Click & Drop (#" + found.orderIdentifier + ")", rec.id);
      return true;
    }
    await scheduleRetry(deps.store, rec.id, rec.attempts, now, new Error("Not found in Click & Drop after an interrupted send"));
    return false;
  } catch (e) {
    if (e instanceof ClickDropError && e.isAuthError) throw new AuthFailure();
    // Can't tell yet: stay SENDING and try reconciling next tick (never re-POST while unsure).
    return false;
  }
}

async function scheduleRetry(store: SyncStore, id: string, attempts: number, now: Date, err: unknown) {
  const msg = err instanceof Error ? err.message : String(err);
  if (attempts >= MAX_ATTEMPTS) {
    await store.updateOrder(id, { state: "FAILED", attempts, errorMessage: "Couldn't reach Click & Drop after " + attempts + " tries: " + msg, fixes: [{ kind: "resend", label: "Retry" }] });
  } else {
    await store.updateOrder(id, { state: "PENDING", attempts, nextAttemptAt: new Date(now.getTime() + backoffMs(attempts)), errorMessage: msg.slice(0, 300) });
  }
}

export function describeFailure(f: FailedOrder): string {
  const parts = (f.errors ?? []).map((e) => {
    const fields = (e.fields ?? []).map((x) => x.fieldName + (x.value ? " = '" + x.value + "'" : "")).join(", ");
    return (e.errorMessage ?? "Unknown error") + (fields ? " (" + fields + ")" : "");
  });
  return parts.join("; ") || "Click & Drop rejected the order without a reason";
}

async function processCancels(deps: EngineDeps, shop: ShopRecord): Promise<number> {
  const { store, clickDrop } = deps;
  let n = 0;
  for (const rec of await store.listOrders(shop.shop, { states: ["SENT", "SENDING"], cancelRequested: true, limit: 100 })) {
    if (!rec.clickDropId) {
      if (rec.state === "SENDING") continue; // reconcile first
      await store.updateOrder(rec.id, { state: "CANCELLED", cancelRequested: false });
      n++;
      continue;
    }
    try {
      const [info] = await clickDrop.getOrders([rec.clickDropId]);
      if (info && (info.printedOn || info.shippedOn)) {
        await store.updateOrder(rec.id, { state: "CANCELLED", cancelRequested: false, errorMessage: "Cancelled in Shopify, but the label was already printed. Cancel it in Click & Drop to get a refund." });
        await store.addEvent(shop.shop, "cancel_printed", rec.shopifyOrderName + " cancelled after the label was printed", rec.id);
      } else {
        if (info) await clickDrop.deleteOrders([rec.clickDropId]);
        await store.updateOrder(rec.id, { state: "CANCELLED", cancelRequested: false, errorMessage: null });
        await store.addEvent(shop.shop, "cancelled", rec.shopifyOrderName + " removed from Click & Drop", rec.id);
      }
      n++;
    } catch (e) {
      if (e instanceof ClickDropError && e.isAuthError) throw new AuthFailure();
      // try again next tick
    }
  }
  return n;
}

async function pollTracking(deps: EngineDeps, shop: ShopRecord, start: Date): Promise<number> {
  const { store, clickDrop, gateway } = deps;
  const sent = (await store.listOrders(shop.shop, { states: ["SENT"], cancelRequested: false, limit: POLL_LIMIT })).filter((r) => r.clickDropId);
  if (sent.length === 0) return 0;
  const infos = await clickDrop.getOrders(sent.map((r) => r.clickDropId!));
  const byId = new Map(sent.map((r) => [r.clickDropId!, r]));
  const seen = new Set(infos.map((i) => i.orderIdentifier));
  let n = 0;

  for (const action of decideFulfilments(infos, { fulfilWithoutTracking: shop.settings.fulfilWithoutTracking })) {
    const rec = byId.get(action.orderIdentifier);
    if (!rec) continue;
    const outcome = await gateway.fulfil({
      orderGid: rec.shopifyOrderId,
      trackingNumbers: action.trackingNumbers,
      urls: action.urls,
      company: action.company,
      notifyCustomer: shop.settings.notifyCustomerOnFulfil,
      locationIds: shop.settings.locationIds.length ? shop.settings.locationIds : undefined,
    });
    if (outcome.kind === "error") {
      await store.updateOrder(rec.id, { errorMessage: "Couldn't mark as fulfilled in Shopify: " + outcome.message });
      await store.addEvent(shop.shop, "fulfil_error", rec.shopifyOrderName + ": " + outcome.message, rec.id);
      continue;
    }
    await store.updateOrder(rec.id, {
      state: "FULFILLED",
      trackingNumbers: action.trackingNumbers,
      shopifyFulfillmentId: outcome.kind === "fulfilled" ? outcome.fulfillmentId : null,
      errorMessage: null,
    });
    await store.addEvent(shop.shop, "fulfilled", rec.shopifyOrderName + " fulfilled" + (action.trackingNumbers.length ? " with tracking " + action.trackingNumbers.join(", ") : ""), rec.id);
    n++;
  }

  // Sent orders Click & Drop no longer knows about were deleted there by the merchant.
  // Only judge when the API returned something, so an outage isn't mistaken for deletions.
  if (infos.length > 0) {
    for (const rec of sent) {
      if (!seen.has(rec.clickDropId!) && start.getTime() - rec.updatedAt.getTime() > 10 * 60_000) {
        await store.updateOrder(rec.id, {
          state: "FAILED",
          errorMessage: "This order is no longer in Click & Drop (deleted there?). Press Resend to send it again.",
          fixes: [{ kind: "resend", label: "Resend" }],
        });
      }
    }
  }
  return n;
}

async function sendAlerts(deps: EngineDeps, shopDomain: string, now: Date) {
  if (!deps.notifier) return;
  const shop = await deps.store.getShop(shopDomain);
  if (!shop?.alertEmail) return;
  // Email alerts are a Standard/Pro feature; Free shops see the same alerts in the app only.
  if (!planByName(shop.planName).emailAlerts) return;
  const health = computeHealth(shop, await deps.store.countByState(shopDomain), now);
  const { send, alertState } = alertsToEmail(health, shop.alertState, now);
  if (send.length) {
    const text = send.map((a) => "• " + a.title + "\n  " + a.message).join("\n\n") + "\n\nOpen the app in your Shopify admin to fix these.";
    try {
      await deps.notifier.send(shop.alertEmail, "Parcel Sync: " + send[0].title + (send.length > 1 ? " (+" + (send.length - 1) + " more)" : ""), text);
    } catch (e) {
      console.error("alert email failed", e);
      return;
    }
  }
  if (JSON.stringify(alertState) !== JSON.stringify(shop.alertState)) await deps.store.updateShop(shopDomain, { alertState });
}

// ---------------------------------------------------------------------------
// Merchant actions from the order board
// ---------------------------------------------------------------------------

export async function retryOrder(store: SyncStore, shop: string, id: string): Promise<boolean> {
  const rec = await store.getOrderById(shop, id);
  if (!rec || !["FAILED", "HELD", "SKIPPED"].includes(rec.state)) return false;
  await store.updateOrder(id, { state: "PENDING", holdCode: null, holdReasons: [], fixes: [], errorMessage: null, attempts: 0, nextAttemptAt: null, clickDropId: rec.state === "FAILED" ? null : rec.clickDropId });
  return true;
}

export async function skipOrder(store: SyncStore, shop: string, id: string): Promise<boolean> {
  const rec = await store.getOrderById(shop, id);
  if (!rec || !["FAILED", "HELD", "PENDING"].includes(rec.state)) return false;
  await store.updateOrder(id, { state: "SKIPPED", errorMessage: "Skipped by you", holdReasons: [], fixes: [], holdCode: null });
  return true;
}
