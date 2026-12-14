import { describe, expect, it } from "vitest";
import {
  ClickDropClient,
  ClickDropError,
  ClickDropUncertainWriteError,
  RateLimiter,
  encodeIdentifiers,
  chunked,
} from "../app/lib/clickdrop";
import { fakeClock, mockFetch } from "./helpers";

const BASE = "https://api.parcel.royalmail.com/api/v1";

function client(replies: Parameters<typeof mockFetch>[0], extra: Record<string, unknown> = {}) {
  const clock = fakeClock(1_000_000);
  const m = mockFetch(replies);
  const c = new ClickDropClient({ apiKey: "test-key", fetchImpl: m.fn, clock, limiter: new RateLimiter(4, clock), ...extra });
  return { c, calls: m.calls, clock };
}

const sampleOrder = {
  orderReference: "1001",
  recipient: { address: { fullName: "A Person", addressLine1: "1 High St", city: "Ruthin", postcode: "LL15 1AA", countryCode: "GB" } },
  orderDate: "2026-12-14T10:00:00Z",
  subtotal: 10,
  shippingCostCharged: 3.5,
  total: 13.5,
};

describe("encodeIdentifiers", () => {
  it("passes numbers through and quotes + percent-encodes references", () => {
    expect(encodeIdentifiers([1001, "ref", "Reference;With;Special;Symbols!", 2345])).toBe(
      '1001;"ref";"Reference%3BWith%3BSpecial%3BSymbols!";2345',
    );
  });
  it("rejects empty and >100 lists", () => {
    expect(() => encodeIdentifiers([])).toThrow();
    expect(() => encodeIdentifiers(Array.from({ length: 101 }, (_, i) => i))).toThrow();
  });
  it("chunks", () => {
    expect(chunked([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
  });
});

describe("ClickDropClient", () => {
  it("sends the Authorization header (Bearer by default, raw optional)", async () => {
    const a = client([{ status: 200, body: { orders: [] } }]);
    await a.c.listOrders();
    expect(a.calls[0].headers.Authorization).toBe("Bearer test-key");

    const b = client([{ status: 200, body: { orders: [] } }], { authScheme: "raw" });
    await b.c.listOrders();
    expect(b.calls[0].headers.Authorization).toBe("test-key");
  });

  it("getVersion is unauthenticated", async () => {
    const { c, calls } = client([{ status: 200, body: { release: "Release-20261211.4" } }]);
    expect((await c.getVersion()).release).toBe("Release-20261211.4");
    expect(calls[0].url).toBe(BASE + "/version");
    expect(calls[0].headers.Authorization).toBeUndefined();
  });

  it("createOrders posts {items} and returns partial success", async () => {
    const { c, calls } = client([
      {
        status: 200,
        body: {
          successCount: 1,
          errorsCount: 1,
          createdOrders: [{ orderIdentifier: 55, orderReference: "1001", createdOn: "2026-12-14T10:01:00Z" }],
          failedOrders: [{ order: { orderReference: "1002" }, errors: [{ errorCode: 21, errorMessage: "Postcode is invalid", fields: [{ fieldName: "postcode", value: "XX" }] }] }],
        },
      },
    ]);
    const res = await c.createOrders([sampleOrder, { ...sampleOrder, orderReference: "1002" }]);
    expect(calls[0].method).toBe("POST");
    expect(calls[0].url).toBe(BASE + "/orders");
    expect(calls[0].body.items).toHaveLength(2);
    expect(res.createdOrders?.[0].orderIdentifier).toBe(55);
    expect(res.failedOrders?.[0].errors?.[0].errorMessage).toBe("Postcode is invalid");
  });

  it("createOrders with no items makes no call", async () => {
    const { c, calls } = client([]);
    expect((await c.createOrders([])).successCount).toBe(0);
    expect(calls).toHaveLength(0);
  });

  it("retries a 429 on POST (safe: not processed) honouring Retry-After", async () => {
    const { c, calls, clock } = client([
      { status: 429, body: { message: "Too many requests" }, headers: { "retry-after": "2" } },
      { status: 200, body: { successCount: 1, createdOrders: [] } },
    ]);
    await c.createOrders([sampleOrder]);
    expect(calls).toHaveLength(2);
    expect(clock.sleeps).toContain(2000);
  });

  it("does NOT retry a 500 on POST; throws ClickDropUncertainWriteError", async () => {
    const { c, calls } = client([{ status: 500, body: { message: "boom" } }]);
    const err = await c.createOrders([sampleOrder]).catch((e) => e);
    expect(err).toBeInstanceOf(ClickDropUncertainWriteError);
    expect(calls).toHaveLength(1);
  });

  it("does NOT retry a network error on POST", async () => {
    const { c } = client([new TypeError("fetch failed")]);
    await expect(c.createOrders([sampleOrder])).rejects.toBeInstanceOf(ClickDropUncertainWriteError);
  });

  it("retries 5xx and network errors on GET, then succeeds", async () => {
    const { c, calls } = client([
      { status: 503 },
      new TypeError("socket hang up"),
      { status: 200, body: [{ orderIdentifier: 1, createdOn: "x", trackingNumber: "AB123456789GB" }] },
    ]);
    const res = await c.getOrders([1]);
    expect(res[0].trackingNumber).toBe("AB123456789GB");
    expect(calls).toHaveLength(3);
  });

  it("gives up after maxRetries", async () => {
    const { c, calls } = client(
      [{ status: 502 }, { status: 502 }, { status: 502 }],
      { maxRetries: 2 },
    );
    const err = await c.getOrders([1]).catch((e) => e);
    expect(err).toBeInstanceOf(ClickDropError);
    expect((err as ClickDropError).status).toBe(502);
    expect(calls).toHaveLength(3);
  });

  it("401 surfaces as an auth error without retry", async () => {
    const { c, calls } = client([{ status: 401 }]);
    const err = (await c.getOrders([1]).catch((e) => e)) as ClickDropError;
    expect(err.isAuthError).toBe(true);
    expect(calls).toHaveLength(1);
  });

  it("verifyKey returns false on 401 and true on 200", async () => {
    expect(await client([{ status: 401 }]).c.verifyKey()).toBe(false);
    expect(await client([{ status: 200, body: { orders: [] } }]).c.verifyKey()).toBe(true);
  });

  it("getOrders chunks >100 ids and treats 404 as empty", async () => {
    const ids = Array.from({ length: 150 }, (_, i) => i + 1);
    const { c, calls } = client([
      { status: 200, body: [{ orderIdentifier: 1, createdOn: "x" }] },
      { status: 404 },
    ]);
    const res = await c.getOrders(ids);
    expect(calls).toHaveLength(2);
    expect(calls[0].url.split("/orders/")[1].split(";")).toHaveLength(100);
    expect(res).toHaveLength(1);
  });

  it("findByReference quotes the reference and returns null when missing", async () => {
    const { c, calls } = client([{ status: 200, body: [{ orderIdentifier: 9, orderReference: "SHOPA-1001", createdOn: "x" }] }, { status: 404 }]);
    expect((await c.findByReference("SHOPA-1001"))?.orderIdentifier).toBe(9);
    expect(calls[0].url).toBe(BASE + '/orders/"SHOPA-1001"');
    expect(await c.findByReference("nope")).toBeNull();
  });

  it("listOrders follows continuationToken", async () => {
    const { c, calls } = client([
      { status: 200, body: { orders: [{ orderIdentifier: 1, createdOn: "x" }], continuationToken: "abc" } },
      { status: 200, body: { orders: [{ orderIdentifier: 2, createdOn: "y" }] } },
    ]);
    const res = await c.listOrders({ startDateTime: "2026-12-01T00:00:00Z" });
    expect(res.map((o) => o.orderIdentifier)).toEqual([1, 2]);
    expect(calls[1].url).toContain("continuationToken=abc");
    expect(calls[0].url).toContain("startDateTime=2026-12-01T00%3A00%3A00Z");
  });

  it("setOrderStatus chunks by 100 and merges results", async () => {
    const items = Array.from({ length: 120 }, (_, i) => ({ orderIdentifier: i, status: "despatched" as const }));
    const { c, calls } = client([
      { status: 200, body: { updatedOrders: [{ orderIdentifier: 0, status: "despatched" }], errors: [] } },
      { status: 200, body: { updatedOrders: [], errors: [{ orderIdentifier: 119, code: "X", message: "nope" }] } },
    ]);
    const res = await c.setOrderStatus(items);
    expect(calls.map((x) => x.body.items.length)).toEqual([100, 20]);
    expect(res.updatedOrders).toHaveLength(1);
    expect(res.errors?.[0].message).toBe("nope");
  });

  it("getLabel on a non-OBA account surfaces 403 as forbidden", async () => {
    const { c } = client([{ status: 403, body: "Forbidden (Feature available for OBA accounts only)" }]);
    const err = (await c.getLabel([1]).catch((e) => e)) as ClickDropError;
    expect(err.isForbidden).toBe(true);
  });

  it("getLabel returns base64 PDF for OBA", async () => {
    const { c, calls } = client([{ status: 200, body: "%PDF-1.4" }]);
    expect(atob(await c.getLabel([1, 2]))).toBe("%PDF-1.4");
    expect(calls[0].url).toContain("/orders/1;2/label?documentType=postageLabel&includeReturnsLabel=false");
  });
});

describe("RateLimiter", () => {
  it("spaces calls to the configured rate", async () => {
    const clock = fakeClock(0);
    const rl = new RateLimiter(5, clock);
    for (let i = 0; i < 6; i++) await rl.acquire();
    // 6 calls at 5/s: first immediate, then 200ms apart
    expect(clock.t).toBe(1000);
  });
  it("client never exceeds 5 calls/second", async () => {
    const replies = Array.from({ length: 12 }, () => ({ status: 200, body: { orders: [] } }));
    const { c, clock } = client(replies);
    const start = clock.t;
    for (let i = 0; i < 12; i++) await c.listOrders();
    expect((clock.t - start) / 1000).toBeGreaterThanOrEqual(11 / 5);
  });
});
