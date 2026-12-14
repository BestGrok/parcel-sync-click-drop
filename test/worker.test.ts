import { describe, expect, it, vi } from "vitest";
import worker, { triggerTick } from "../workers/cron/src/index";

const env = { APP_URL: "https://app.example.com/", JOB_SECRET: "x".repeat(40) };
const noSleep = async () => {};

function res(status: number, body = "") {
  return new Response(body, { status });
}

describe("cron worker", () => {
  it("POSTs to /jobs/tick with the bearer secret", async () => {
    const fetchImpl = vi.fn(async () => res(200, '{"ran":1}'));
    const r = await triggerTick(env, { fetchImpl, sleep: noSleep });
    expect(r).toMatchObject({ ok: true, status: 200, attempts: 1, body: '{"ran":1}' });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://app.example.com/jobs/tick");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer " + env.JOB_SECRET);
  });

  it("retries after a cold-start failure, waking the app with a GET", async () => {
    const calls: string[] = [];
    const fetchImpl = vi.fn(async (_u: string, init?: RequestInit) => {
      calls.push(init?.method ?? "GET");
      if (calls.length === 1) throw new Error("timeout");
      if (calls.length === 3) return res(502);
      return res(200, "ok");
    });
    const sleep = vi.fn(noSleep);
    const r = await triggerTick(env, { fetchImpl, sleep });
    expect(r).toMatchObject({ ok: true, attempts: 3 });
    expect(calls).toEqual(["POST", "GET", "POST", "GET", "POST"]);
    expect(sleep).toHaveBeenCalledTimes(2);
  });

  it("does not retry on 401 (wrong secret)", async () => {
    const fetchImpl = vi.fn(async () => res(401));
    const r = await triggerTick(env, { fetchImpl, sleep: noSleep });
    expect(r).toMatchObject({ ok: false, status: 401, attempts: 1 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("gives up after the configured attempts", async () => {
    const fetchImpl = vi.fn(async () => res(503));
    const r = await triggerTick(env, { fetchImpl, sleep: noSleep, attempts: 2 });
    expect(r).toMatchObject({ ok: false, status: 503, attempts: 2 });
  });

  it("refuses to run without config", async () => {
    const fetchImpl = vi.fn();
    expect(await triggerTick({ APP_URL: "", JOB_SECRET: "" }, { fetchImpl })).toMatchObject({ ok: false, attempts: 0 });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("scheduled() hands the work to waitUntil; fetch() is a harmless health check", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(res(200, "ok"));
    const pending: Promise<unknown>[] = [];
    await worker.scheduled({}, env, { waitUntil: (p) => pending.push(p) });
    await Promise.all(pending);
    expect(spy).toHaveBeenCalledWith("https://app.example.com/jobs/tick", expect.objectContaining({ method: "POST" }));
    spy.mockRestore();
    expect(await (await worker.fetch()).text()).toContain("ok");
  });
});
