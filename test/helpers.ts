import type { Clock } from "../app/lib/clickdrop/rateLimiter";

export function fakeClock(start = 0): Clock & { sleeps: number[]; t: number } {
  const c = {
    t: start,
    sleeps: [] as number[],
    now: () => c.t,
    sleep: async (ms: number) => {
      c.sleeps.push(ms);
      c.t += ms;
    },
  };
  return c;
}

export interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: any;
}

type Reply = { status: number; body?: unknown; headers?: Record<string, string> } | Error;

/** fetch mock that replays queued replies and records calls. */
export function mockFetch(replies: Reply[]) {
  const calls: Call[] = [];
  const fn = (async (input: any, init: any = {}) => {
    calls.push({
      url: String(input),
      method: init.method ?? "GET",
      headers: init.headers ?? {},
      body: init.body ? JSON.parse(init.body) : undefined,
    });
    const r = replies.shift();
    if (!r) throw new Error("mockFetch: no reply queued for " + init.method + " " + input);
    if (r instanceof Error) throw r;
    const text = r.body === undefined ? "" : typeof r.body === "string" ? r.body : JSON.stringify(r.body);
    return new Response(text, { status: r.status, headers: r.headers });
  }) as unknown as typeof fetch;
  return { fn, calls };
}
