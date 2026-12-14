import type { ActionFunctionArgs, HeadersFunction, LoaderFunctionArgs } from "react-router";
import { Form, useLoaderData, useSearchParams } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import { store } from "../lib/server/store.server";
import { retryOrder, skipOrder } from "../lib/sync/engine";
import { ALL_STATES, type SyncState } from "../lib/sync/store";
import { adminOrderUrl, fixHref } from "../lib/ui/links";
import { trackingUrl } from "../lib/sync/tracking";

const PAGE = 50;

export const STATE_LABEL: Record<SyncState, { label: string; tone: "info" | "success" | "warning" | "critical" | "neutral" }> = {
  PENDING: { label: "Waiting to send", tone: "info" },
  SENDING: { label: "Sending", tone: "info" },
  SENT: { label: "In Click & Drop", tone: "info" },
  HELD: { label: "Needs details", tone: "warning" },
  FAILED: { label: "Rejected", tone: "critical" },
  FULFILLED: { label: "Fulfilled", tone: "success" },
  SKIPPED: { label: "Skipped", tone: "neutral" },
  CANCELLED: { label: "Cancelled", tone: "neutral" },
};

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const url = new URL(request.url);
  const stateParam = url.searchParams.get("state") as SyncState | null;
  const state = stateParam && ALL_STATES.includes(stateParam) ? stateParam : null;
  const page = Math.max(1, Number(url.searchParams.get("page") ?? 1) || 1);
  const [orders, counts] = await Promise.all([
    store.listRecent(session.shop, state ? [state] : undefined, PAGE + 1, (page - 1) * PAGE),
    store.countByState(session.shop),
  ]);
  return {
    state,
    page,
    hasMore: orders.length > PAGE,
    counts,
    orders: orders.slice(0, PAGE).map((o) => ({
      id: o.id,
      name: o.shopifyOrderName,
      orderUrl: adminOrderUrl(o.shopifyOrderId),
      state: o.state,
      clickDropId: o.clickDropId,
      message: o.holdReasons.length ? o.holdReasons.join("; ") : o.errorMessage,
      warnings: o.warnings,
      fixes: o.fixes.map((f) => ({ label: f.label, href: fixHref(f), kind: f.kind })),
      tracking: o.trackingNumbers.map((t) => ({ number: t, url: trackingUrl(t) })),
      updatedAt: o.updatedAt.toISOString(),
    })),
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const fd = await request.formData();
  const id = String(fd.get("id") ?? "");
  const intent = String(fd.get("intent"));
  if (intent === "retry") await retryOrder(store, session.shop, id);
  if (intent === "skip") await skipOrder(store, session.shop, id);
  return null;
};

export default function Orders() {
  const d = useLoaderData<typeof loader>();
  const [params] = useSearchParams();
  const filterHref = (s: SyncState | null) => {
    const p = new URLSearchParams(params);
    if (s) p.set("state", s);
    else p.delete("state");
    p.delete("page");
    return "/app/orders?" + p.toString();
  };
  const pageHref = (n: number) => {
    const p = new URLSearchParams(params);
    p.set("page", String(n));
    return "/app/orders?" + p.toString();
  };

  return (
    <s-page heading="Orders">
      <s-section>
        <s-stack direction="inline" gap="small-200">
          <s-button href={filterHref(null)} variant={d.state ? "tertiary" : "secondary"}>All</s-button>
          {(["HELD", "FAILED", "PENDING", "SENT", "FULFILLED", "SKIPPED", "CANCELLED"] as SyncState[]).map((s) => (
            <s-button key={s} href={filterHref(s)} variant={d.state === s ? "secondary" : "tertiary"}>
              {STATE_LABEL[s].label} ({d.counts[s]})
            </s-button>
          ))}
        </s-stack>
      </s-section>
      <s-section padding="none">
        {d.orders.length === 0 ? (
          <s-box padding="base">
            <s-paragraph>No orders here yet.</s-paragraph>
          </s-box>
        ) : (
          <s-table>
            <s-table-header-row>
              <s-table-header>Order</s-table-header>
              <s-table-header>Status</s-table-header>
              <s-table-header>Details</s-table-header>
              <s-table-header>Tracking</s-table-header>
              <s-table-header>Actions</s-table-header>
            </s-table-header-row>
            <s-table-body>
              {d.orders.map((o) => (
                <s-table-row key={o.id}>
                  <s-table-cell>
                    <s-link href={o.orderUrl}>{o.name}</s-link>
                    {o.clickDropId ? <s-text color="subdued"> C&D #{o.clickDropId}</s-text> : null}
                  </s-table-cell>
                  <s-table-cell>
                    <s-badge tone={STATE_LABEL[o.state].tone}>{STATE_LABEL[o.state].label}</s-badge>
                  </s-table-cell>
                  <s-table-cell>
                    <s-stack direction="block" gap="small-300">
                      {o.message && <s-text>{o.message}</s-text>}
                      {o.warnings.map((w) => (
                        <s-text key={w} color="subdued">{w}</s-text>
                      ))}
                      {o.fixes
                        .filter((f) => f.href)
                        .map((f) => (
                          <s-link key={f.label} href={f.href!}>{f.label}</s-link>
                        ))}
                    </s-stack>
                  </s-table-cell>
                  <s-table-cell>
                    {o.tracking.map((t) => (
                      <s-link key={t.number} href={t.url} target="_blank">{t.number}</s-link>
                    ))}
                  </s-table-cell>
                  <s-table-cell>
                    <s-stack direction="inline" gap="small-200">
                      {["FAILED", "HELD", "SKIPPED"].includes(o.state) && (
                        <Form method="post">
                          <input type="hidden" name="id" value={o.id} />
                          <input type="hidden" name="intent" value="retry" />
                          <s-button type="submit" variant="secondary">{o.fixes.some((f) => f.kind === "resend") ? "Resend" : "Retry"}</s-button>
                        </Form>
                      )}
                      {["FAILED", "HELD", "PENDING"].includes(o.state) && (
                        <Form method="post">
                          <input type="hidden" name="id" value={o.id} />
                          <input type="hidden" name="intent" value="skip" />
                          <s-button type="submit" variant="tertiary">Skip</s-button>
                        </Form>
                      )}
                    </s-stack>
                  </s-table-cell>
                </s-table-row>
              ))}
            </s-table-body>
          </s-table>
        )}
      </s-section>
      <s-section>
        <s-stack direction="inline" gap="base">
          {d.page > 1 && <s-button href={pageHref(d.page - 1)}>Previous</s-button>}
          {d.hasMore && <s-button href={pageHref(d.page + 1)}>Next</s-button>}
        </s-stack>
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
