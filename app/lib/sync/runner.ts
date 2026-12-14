import { runTick, type EngineDeps, type TickResult } from "./engine";
import type { SyncStore } from "./store";

export interface RunnerOptions {
  store: SyncStore;
  /** Builds per-shop dependencies (Shopify offline admin client + Click & Drop client for that shop's key). */
  depsFor: (shop: string) => Promise<EngineDeps | null>;
  budgetMs?: number; // stop starting new shops after this (cron fires again in 10 min)
  now?: () => number;
  concurrency?: number;
}

export interface RunSummary {
  shops: number;
  ran: number;
  lockedElsewhere: string[];
  outOfTime: string[];
  results: TickResult[];
  errors: { shop: string; error: string }[];
}

/** Runs one tick for every connected shop. Per-shop lease lock prevents overlapping cron runs. */
export async function runAllShops(opts: RunnerOptions): Promise<RunSummary> {
  const now = opts.now ?? (() => Date.now());
  const started = now();
  const budget = opts.budgetMs ?? 240_000;
  const shops = await opts.store.listActiveShops();
  const summary: RunSummary = { shops: shops.length, ran: 0, lockedElsewhere: [], outOfTime: [], results: [], errors: [] };
  const queue = [...shops];

  const worker = async () => {
    for (;;) {
      const shop = queue.shift();
      if (!shop) return;
      if (now() - started > budget) {
        summary.outOfTime.push(shop);
        continue;
      }
      const release = await opts.store.tryLock("tick:" + shop);
      if (!release) {
        summary.lockedElsewhere.push(shop);
        continue;
      }
      try {
        const deps = await opts.depsFor(shop);
        if (!deps) continue;
        summary.results.push(await runTick(deps, shop));
        summary.ran++;
      } catch (e) {
        summary.errors.push({ shop, error: e instanceof Error ? e.message : String(e) });
      } finally {
        await release();
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, opts.concurrency ?? 3) }, worker));
  return summary;
}

/** Constant-time check of "Authorization: Bearer <JOB_SECRET>". */
export function isAuthorisedJobRequest(authHeader: string | null, secret: string | undefined): boolean {
  if (!secret || secret.length < 32 || !authHeader) return false;
  const expected = "Bearer " + secret;
  if (authHeader.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ authHeader.charCodeAt(i);
  return diff === 0;
}
