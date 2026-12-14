import { unauthenticated } from "../../shopify.server";
import { ClickDropClient } from "../clickdrop/client";
import { notifierFromEnv } from "../alerts/notifier";
import { shopifyGateway } from "../sync/shopifyGateway.server";
import { runAllShops } from "../sync/runner";
import { runTick, type EngineDeps } from "../sync/engine";
import { store } from "./store.server";

const notifier = notifierFromEnv();

export async function depsForShop(shop: string): Promise<EngineDeps | null> {
  const record = await store.getShop(shop);
  if (!record?.clickDropKey) return null;
  const { admin } = await unauthenticated.admin(shop); // offline token from session storage
  return {
    store,
    gateway: shopifyGateway((q, o) => admin.graphql(q, o)),
    clickDrop: new ClickDropClient({ apiKey: record.clickDropKey, authScheme: (process.env.CLICKDROP_AUTH_SCHEME as "bearer" | "raw") || "bearer" }),
    notifier,
  };
}

export async function runScheduledTick() {
  const summary = await runAllShops({ store, depsFor: depsForShop, budgetMs: Number(process.env.TICK_BUDGET_MS ?? 240_000) });
  await store.pruneEvents(new Date(Date.now() - 90 * 86400_000));
  return summary;
}

/** "Sync now" button: one shop, sends new orders even if auto-send is off. */
export async function runShopNow(shop: string) {
  const release = await store.tryLock("tick:" + shop);
  if (!release) return { busy: true as const };
  try {
    const deps = await depsForShop(shop);
    if (!deps) return { busy: false as const, result: null };
    return { busy: false as const, result: await runTick(deps, shop, { pushNew: true }) };
  } finally {
    await release();
  }
}
