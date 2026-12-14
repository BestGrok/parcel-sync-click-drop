import { describe, expect, it } from "vitest";
import { isAuthorisedJobRequest, runAllShops } from "../app/lib/sync/runner";
import { MemoryStore } from "../app/lib/sync/memoryStore";
import { FakeClickDrop, FakeGateway, detail } from "./fakes";

const SECRET = "s".repeat(40);

describe("job auth", () => {
  it("accepts only the exact bearer secret", () => {
    expect(isAuthorisedJobRequest("Bearer " + SECRET, SECRET)).toBe(true);
    expect(isAuthorisedJobRequest("Bearer " + SECRET + "x", SECRET)).toBe(false);
    expect(isAuthorisedJobRequest("Bearer wrong", SECRET)).toBe(false);
    expect(isAuthorisedJobRequest(null, SECRET)).toBe(false);
    expect(isAuthorisedJobRequest("Bearer short", "short")).toBe(false); // refuses weak secrets
    expect(isAuthorisedJobRequest("Bearer ", undefined)).toBe(false);
  });
});

describe("runAllShops", () => {
  async function world() {
    const store = new MemoryStore();
    const gws = new Map<string, FakeGateway>();
    const cds = new Map<string, FakeClickDrop>();
    for (const s of ["a.myshopify.com", "b.myshopify.com", "c.myshopify.com"]) {
      await store.ensureShop(s);
      await store.setClickDropKey(s, "key-" + s);
      const g = new FakeGateway();
      g.add(detail(1));
      gws.set(s, g);
      cds.set(s, new FakeClickDrop());
    }
    await store.ensureShop("nokey.myshopify.com");
    return { store, gws, cds, depsFor: async (s: string) => ({ store, gateway: gws.get(s)!, clickDrop: cds.get(s)! }) };
  }

  it("ticks every connected shop and skips shops without keys", async () => {
    const w = await world();
    const sum = await runAllShops({ store: w.store, depsFor: w.depsFor });
    expect(sum.shops).toBe(3);
    expect(sum.ran).toBe(3);
    expect(sum.results.every((r) => r.sent === 1)).toBe(true);
    expect(w.store.locks.size).toBe(0); // locks released
  });

  it("skips a shop already being ticked elsewhere", async () => {
    const w = await world();
    await w.store.tryLock("tick:b.myshopify.com");
    const sum = await runAllShops({ store: w.store, depsFor: w.depsFor });
    expect(sum.lockedElsewhere).toEqual(["b.myshopify.com"]);
    expect(sum.ran).toBe(2);
  });

  it("stops starting shops when the time budget is used, and isolates per-shop errors", async () => {
    const w = await world();
    let t = 0;
    const sum = await runAllShops({
      store: w.store,
      concurrency: 1,
      budgetMs: 100,
      now: () => t,
      depsFor: async (s) => {
        t += 80;
        if (s === "a.myshopify.com") throw new Error("offline session missing");
        return w.depsFor(s);
      },
    });
    expect(sum.errors).toEqual([{ shop: "a.myshopify.com", error: "offline session missing" }]);
    expect(sum.ran).toBe(1);
    expect(sum.outOfTime).toEqual(["c.myshopify.com"]);
  });
});
