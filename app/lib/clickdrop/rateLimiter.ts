// Spaces calls so we never exceed Click & Drop's documented limit of
// 5 calls per second per account (HTTP 429 above that). We default to 4/s for headroom.
// One limiter instance per merchant API key.

export interface Clock {
  now(): number;
  sleep(ms: number): Promise<void>;
}

export const realClock: Clock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

export class RateLimiter {
  private nextSlot = 0;
  private readonly intervalMs: number;

  constructor(
    callsPerSecond = 4,
    private readonly clock: Clock = realClock,
  ) {
    if (callsPerSecond <= 0) throw new Error("callsPerSecond must be > 0");
    this.intervalMs = 1000 / callsPerSecond;
  }

  /** Resolves when the caller may make its request. */
  async acquire(): Promise<void> {
    const now = this.clock.now();
    const slot = Math.max(now, this.nextSlot);
    this.nextSlot = slot + this.intervalMs;
    const wait = slot - now;
    if (wait > 0) await this.clock.sleep(wait);
  }
}
