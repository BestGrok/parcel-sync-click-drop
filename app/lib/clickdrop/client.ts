import { ClickDropError, ClickDropUncertainWriteError } from "./errors";
import { RateLimiter, realClock, type Clock } from "./rateLimiter";
import type {
  CreateOrderRequest,
  CreateOrdersResponse,
  DeleteOrdersResponse,
  GetOrdersResponse,
  OrderInfo,
  UpdateOrderStatusRequest,
  UpdateOrderStatusResponse,
  VersionInfo,
} from "./types";

export const CLICK_DROP_BASE_URL = "https://api.parcel.royalmail.com/api/v1";
/** Documented per-call maximum for identifier lists and status updates. */
export const MAX_IDENTIFIERS_PER_CALL = 100;

export interface ClickDropClientOptions {
  apiKey: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  limiter?: RateLimiter;
  clock?: Clock;
  maxRetries?: number;
  /**
   * The help centre example sends the bare key; the Swagger security scheme says
   * "Bearer <key>". Default "bearer"; confirm against a live account before launch.
   */
  authScheme?: "bearer" | "raw";
  timeoutMs?: number;
}

type Method = "GET" | "POST" | "PUT" | "DELETE";

export class ClickDropClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly limiter: RateLimiter;
  private readonly clock: Clock;
  private readonly maxRetries: number;
  private readonly authHeader: string;
  private readonly timeoutMs: number;

  constructor(opts: ClickDropClientOptions) {
    if (!opts.apiKey?.trim()) throw new Error("Click & Drop API key is required");
    this.baseUrl = (opts.baseUrl ?? CLICK_DROP_BASE_URL).replace(/\/$/, "");
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.clock = opts.clock ?? realClock;
    this.limiter = opts.limiter ?? new RateLimiter(4, this.clock);
    this.maxRetries = opts.maxRetries ?? 4;
    const key = opts.apiKey.trim();
    this.authHeader = (opts.authScheme ?? "bearer") === "bearer" ? "Bearer " + key : key;
    this.timeoutMs = opts.timeoutMs ?? 30_000;
  }

  // ---------- public API ----------

  getVersion(): Promise<VersionInfo> {
    return this.request<VersionInfo>("GET", "/version", { auth: false });
  }

  /** Cheap authenticated call used to validate a merchant's key on the settings page. */
  async verifyKey(): Promise<boolean> {
    try {
      await this.request("GET", "/orders", { query: { pageSize: "1" } });
      return true;
    } catch (e) {
      if (e instanceof ClickDropError && e.isAuthError) return false;
      throw e;
    }
  }

  /**
   * POST /orders. Partial success is normal: inspect failedOrders.
   * Retries only when the request was certainly not processed (429).
   * Network errors / 5xx throw ClickDropUncertainWriteError so the caller reconciles first.
   */
  createOrders(items: CreateOrderRequest[]): Promise<CreateOrdersResponse> {
    if (items.length === 0) return Promise.resolve({ successCount: 0, errorsCount: 0, createdOrders: [], failedOrders: [] });
    return this.request<CreateOrdersResponse>("POST", "/orders", { body: { items }, idempotent: false });
  }

  /** GET /orders/{ids}: numbers are C&D identifiers, strings are our orderReferences. Auto-chunks by 100. */
  async getOrders(ids: Array<number | string>): Promise<OrderInfo[]> {
    const out: OrderInfo[] = [];
    for (const chunk of chunked(ids, MAX_IDENTIFIERS_PER_CALL)) {
      try {
        const res = await this.request<OrderInfo[]>("GET", "/orders/" + encodeIdentifiers(chunk));
        out.push(...(res ?? []));
      } catch (e) {
        // 404 = none of these exist (e.g. merchant deleted them in C&D)
        if (e instanceof ClickDropError && e.status === 404) continue;
        throw e;
      }
    }
    return out;
  }

  /** Looks up a single order by our reference; null if it does not exist. */
  async findByReference(reference: string): Promise<OrderInfo | null> {
    const res = await this.getOrders([reference]);
    return res.find((o) => o.orderReference === reference) ?? null;
  }

  /** GET /orders paged with continuationToken. */
  async listOrders(params: { startDateTime?: string; endDateTime?: string; pageSize?: number } = {}): Promise<OrderInfo[]> {
    const out: OrderInfo[] = [];
    let token: string | undefined;
    let guard = 0;
    do {
      const query: Record<string, string> = { pageSize: String(params.pageSize ?? 100) };
      if (params.startDateTime) query.startDateTime = params.startDateTime;
      if (params.endDateTime) query.endDateTime = params.endDateTime;
      if (token) query.continuationToken = token;
      const res = await this.request<GetOrdersResponse>("GET", "/orders", { query });
      out.push(...(res.orders ?? []));
      token = res.continuationToken || undefined;
      if (++guard > 1000) throw new Error("listOrders: too many pages");
    } while (token);
    return out;
  }

  /** PUT /orders/status (max 100 per call; auto-chunked). */
  async setOrderStatus(items: UpdateOrderStatusRequest[]): Promise<UpdateOrderStatusResponse> {
    const merged: UpdateOrderStatusResponse = { updatedOrders: [], errors: [] };
    for (const chunk of chunked(items, MAX_IDENTIFIERS_PER_CALL)) {
      const res = await this.request<UpdateOrderStatusResponse>("PUT", "/orders/status", { body: { items: chunk } });
      merged.updatedOrders!.push(...(res.updatedOrders ?? []));
      merged.errors!.push(...(res.errors ?? []));
    }
    return merged;
  }

  /**
   * DELETE /orders/{ids}. Only call for orders WITHOUT a printed label:
   * deleted labels are void and reuse is charged by Royal Mail Revenue Protection.
   */
  async deleteOrders(ids: Array<number | string>): Promise<DeleteOrdersResponse> {
    const merged: DeleteOrdersResponse = { deletedOrders: [], errors: [] };
    for (const chunk of chunked(ids, MAX_IDENTIFIERS_PER_CALL)) {
      const res = await this.request<DeleteOrdersResponse>("DELETE", "/orders/" + encodeIdentifiers(chunk));
      merged.deletedOrders!.push(...(res.deletedOrders ?? []));
      merged.errors!.push(...(res.errors ?? []));
    }
    return merged;
  }

  /** OBA accounts only (403 otherwise). Returns a base64 PDF. */
  async getLabel(ids: Array<number | string>, opts: { includeReturnsLabel?: boolean; includeCN?: boolean } = {}): Promise<string> {
    const query: Record<string, string> = {
      documentType: "postageLabel",
      includeReturnsLabel: String(opts.includeReturnsLabel ?? false),
    };
    if (opts.includeCN !== undefined) query.includeCN = String(opts.includeCN);
    return this.request<string>("GET", "/orders/" + encodeIdentifiers(ids) + "/label", { query, accept: "application/pdf" });
  }

  // ---------- transport ----------

  private async request<T>(
    method: Method,
    path: string,
    opts: { query?: Record<string, string>; body?: unknown; auth?: boolean; idempotent?: boolean; accept?: string } = {},
  ): Promise<T> {
    const url = this.baseUrl + path + (opts.query ? "?" + new URLSearchParams(opts.query).toString() : "");
    const idempotent = opts.idempotent ?? method !== "POST";
    let attempt = 0;

    for (;;) {
      await this.limiter.acquire();
      let res: Response;
      try {
        const headers: Record<string, string> = { Accept: opts.accept ?? "application/json" };
        if (opts.auth !== false) headers.Authorization = this.authHeader;
        if (opts.body !== undefined) headers["Content-Type"] = "application/json";
        res = await this.fetchImpl(url, {
          method,
          headers,
          body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
          signal: AbortSignal.timeout(this.timeoutMs),
        });
      } catch (err) {
        const msg = "Network error calling Click & Drop " + method + " " + path + ": " + String(err);
        if (!idempotent) throw new ClickDropUncertainWriteError(msg, null);
        if (attempt++ < this.maxRetries) {
          await this.clock.sleep(this.backoff(attempt));
          continue;
        }
        throw new ClickDropError(msg, null);
      }

      if (res.ok) {
        if (opts.accept === "application/pdf") {
          const buf = new Uint8Array(await res.arrayBuffer());
          return toBase64(buf) as T;
        }
        const text = await res.text();
        return (text ? JSON.parse(text) : undefined) as T;
      }

      const body = await safeBody(res);
      const status = res.status;
      // 429 means the request was rejected before processing: always safe to retry.
      const retryable = status === 429 || (idempotent && status >= 500);
      if (retryable && attempt++ < this.maxRetries) {
        const ra = Number(res.headers.get("retry-after"));
        await this.clock.sleep(Number.isFinite(ra) && ra > 0 ? ra * 1000 : this.backoff(attempt));
        continue;
      }
      const message = "Click & Drop " + method + " " + path + " failed with " + status + ": " + describe(body);
      if (!idempotent && status >= 500) throw new ClickDropUncertainWriteError(message, status, body);
      throw new ClickDropError(message, status, body);
    }
  }

  private backoff(attempt: number): number {
    const base = Math.min(30_000, 500 * 2 ** (attempt - 1));
    return base + Math.floor(Math.random() * 250);
  }
}

// ---------- helpers (exported for tests) ----------

/** Numbers pass through; references are percent-encoded and double-quoted, joined by ';' (per API docs). */
export function encodeIdentifiers(ids: Array<number | string>): string {
  if (ids.length === 0) throw new Error("At least one identifier is required");
  if (ids.length > MAX_IDENTIFIERS_PER_CALL) throw new Error("Max " + MAX_IDENTIFIERS_PER_CALL + " identifiers per call");
  return ids
    .map((id) => (typeof id === "number" ? String(id) : '"' + encodeURIComponent(id) + '"'))
    .join(";");
}

export function chunked<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

async function safeBody(res: Response): Promise<unknown> {
  const text = await res.text().catch(() => "");
  try {
    return text ? JSON.parse(text) : undefined;
  } catch {
    return text;
  }
}

function describe(body: unknown): string {
  if (body == null) return "(no body)";
  if (typeof body === "string") return body.slice(0, 300);
  const b = body as Record<string, unknown>;
  if (typeof b.message === "string") return b.message;
  return JSON.stringify(body).slice(0, 300);
}

function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}
