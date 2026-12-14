/**
 * Cron trigger for Parcel Sync. Every 10 minutes it POSTs to APP_URL/jobs/tick with the
 * shared JOB_SECRET. Render's free tier sleeps after 15 idle minutes, so the first attempt
 * may hit a cold start: we wake it with GET /jobs/tick, then retry the POST a few times.
 * Minimal inline types so the worker needs no @cloudflare/workers-types dependency.
 */
export interface Env {
  APP_URL: string;
  JOB_SECRET: string;
}

interface ExecutionCtx {
  waitUntil(promise: Promise<unknown>): void;
}

export interface TickOutcome {
  ok: boolean;
  status?: number;
  attempts: number;
  body?: string;
  error?: string;
}

export const DEFAULTS = {
  attempts: 3,
  retryDelayMs: 20_000,
  timeoutMs: 290_000,
};

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;
type Sleep = (ms: number) => Promise<void>;

const realSleep: Sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function triggerTick(
  env: Env,
  opts: Partial<typeof DEFAULTS> & { fetchImpl?: Fetch; sleep?: Sleep } = {},
): Promise<TickOutcome> {
  const { attempts, retryDelayMs, timeoutMs } = { ...DEFAULTS, ...opts };
  const doFetch: Fetch = opts.fetchImpl ?? ((i, init) => fetch(i, init));
  const sleep = opts.sleep ?? realSleep;
  if (!env.APP_URL || !env.JOB_SECRET) return { ok: false, attempts: 0, error: "APP_URL or JOB_SECRET not configured" };
  const base = env.APP_URL.replace(/\/+$/, "");

  let last: TickOutcome = { ok: false, attempts: 0 };
  for (let i = 1; i <= attempts; i++) {
    try {
      const res = await doFetch(base + "/jobs/tick", {
        method: "POST",
        headers: { Authorization: "Bearer " + env.JOB_SECRET, "User-Agent": "parcel-sync-cron" },
        signal: AbortSignal.timeout(timeoutMs),
      });
      const body = (await res.text()).slice(0, 500);
      last = { ok: res.ok, status: res.status, attempts: i, body };
      // 401/403: wrong secret - retrying won't help. 409/423: another tick holds the lock.
      if (res.ok || res.status === 401 || res.status === 403) return last;
    } catch (err) {
      last = { ok: false, attempts: i, error: err instanceof Error ? err.message : String(err) };
    }
    if (i < attempts) {
      // Wake a sleeping Render instance (cheap GET), then wait before retrying.
      await doFetch(base + "/jobs/tick", { method: "GET" }).catch(() => undefined);
      await sleep(retryDelayMs);
    }
  }
  return last;
}

export default {
  async scheduled(_event: unknown, env: Env, ctx: ExecutionCtx): Promise<void> {
    ctx.waitUntil(
      triggerTick(env).then((r) => {
        const line = JSON.stringify({ at: new Date().toISOString(), ...r });
        if (r.ok) console.log(line);
        else console.error(line);
      }),
    );
  },

  // Health check for the worker itself; never triggers a sync (that needs the secret server-side).
  async fetch(): Promise<Response> {
    return new Response("parcel-sync-cron: ok\n", { headers: { "content-type": "text/plain" } });
  },
};
