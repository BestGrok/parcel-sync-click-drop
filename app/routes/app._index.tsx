import type { ActionFunctionArgs, HeadersFunction, LoaderFunctionArgs } from "react-router";
import { Form, useActionData, useLoaderData, useNavigation } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import { store } from "../lib/server/store.server";
import { runShopNow } from "../lib/server/tick.server";
import { computeHealth } from "../lib/sync/health";
import { backfillLabel, planByName } from "../lib/billing/plans";
import { verifyAndSaveKey } from "../lib/server/keys.server";
import { CLICK_DROP_URL } from "../lib/ui/links";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const shop = await store.ensureShop(session.shop);
  const counts = await store.countByState(session.shop);
  const health = computeHealth(shop, counts, new Date());
  const plan = planByName(shop.planName);
  const events = shop.clickDropKey ? await store.recentEvents(session.shop, 15) : [];
  return {
    connected: !!shop.clickDropKey,
    keyLast4: shop.clickDropKeyLast4,
    health,
    counts,
    plan: { name: plan.name, limit: plan.monthlyOrders, emailAlerts: plan.emailAlerts, backfillLabel: backfillLabel(plan) },
    used: shop.monthOrderCount,
    lastTickAt: shop.lastTickAt?.toISOString() ?? null,
    events: events.map((e) => ({ id: e.id, type: e.type, message: e.message, at: e.createdAt.toISOString() })),
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const fd = await request.formData();
  const intent = String(fd.get("intent"));

  if (intent === "connect") {
    const error = await verifyAndSaveKey(session.shop, String(fd.get("apiKey") ?? ""));
    if (error) return { ok: false, message: error };
    const email = String(fd.get("alertEmail") ?? "").trim();
    const backfill = String(fd.get("backfillFrom") ?? "").trim();
    await store.updateShop(session.shop, {
      alertEmail: email || null,
      backfillFrom: backfill ? new Date(backfill + "T00:00:00Z") : null,
    });
    await store.addEvent(session.shop, "connected", "Click & Drop connected");
    return { ok: true, message: "Connected. Your first sync is running now." + (await syncMessage(session.shop)) };
  }

  if (intent === "sync") {
    return { ok: true, message: await syncMessage(session.shop) };
  }
  return { ok: false, message: "Unknown action" };
};

async function syncMessage(shop: string): Promise<string> {
  const r = await runShopNow(shop);
  if (r.busy) return " A sync is already running; check back in a minute.";
  if (!r.result) return "";
  const x = r.result;
  if (x.error) return " Sync problem: " + x.error;
  return " Sent " + x.sent + ", fulfilled " + x.fulfilled + ", needs attention " + (x.failed + x.held) + ".";
}

const toneFor = (level: string) => (level === "critical" ? "critical" : level === "warning" ? "warning" : "info");

export default function Index() {
  const data = useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  const nav = useNavigation();
  const busy = nav.state !== "idle";

  if (!data.connected) {
    return (
      <s-page heading="Connect Royal Mail Click & Drop">
        {result && !result.ok && <s-banner tone="critical" heading="Not connected">{result.message}</s-banner>}
        <s-section heading="1. Create your Click & Drop API key (2 minutes)">
          <s-ordered-list>
            <s-list-item>
              Sign in to <s-link href={CLICK_DROP_URL} target="_blank">Click & Drop</s-link>.
            </s-list-item>
            <s-list-item>Go to Settings, then Integrations, then Add a new integration and choose "Click & Drop API".</s-list-item>
            <s-list-item>Give it a name (for example "Shopify"), pick your trading name and press Update.</s-list-item>
            <s-list-item>Click the new row to expand it and copy the "Auth key".</s-list-item>
          </s-ordered-list>
          <s-paragraph>
            Any Click & Drop account works, including free pay-as-you-go accounts. If you already use Royal Mail's own Shopify integration, turn it off once this is working so orders aren't imported twice.
          </s-paragraph>
        </s-section>
        <s-section heading="2. Paste it here">
          <Form method="post">
            <input type="hidden" name="intent" value="connect" />
            <s-stack direction="block" gap="base">
              <s-password-field name="apiKey" label="Click & Drop API key" required></s-password-field>
              <s-email-field
                name="alertEmail"
                label={data.plan.emailAlerts ? "Email me if orders need attention (optional)" : "Email me if orders need attention (optional; Standard and Pro; Free shows alerts in the app only)"}
              ></s-email-field>
              <s-date-field name="backfillFrom" label={data.plan.backfillLabel}></s-date-field>
              <s-button type="submit" variant="primary" {...(busy ? { loading: true } : {})}>
                Connect and run first sync
              </s-button>
            </s-stack>
          </Form>
        </s-section>
        <s-section slot="aside" heading="What happens next">
          <s-paragraph>New paid orders go to Click & Drop within about a minute. We double-check every 10 minutes so none go missing.</s-paragraph>
          <s-paragraph>When you print the label in Click & Drop, the tracking number comes back here and the order is marked fulfilled.</s-paragraph>
          <s-paragraph>We never buy postage or log in to your Click & Drop account.</s-paragraph>
        </s-section>
      </s-page>
    );
  }

  const c = data.counts;
  return (
    <s-page heading="Parcel Sync for Click & Drop">
      <Form method="post" slot="primary-action">
        <input type="hidden" name="intent" value="sync" />
        <s-button type="submit" {...(busy ? { loading: true } : {})}>
          Sync now
        </s-button>
      </Form>
      {result && <s-banner tone={result.ok ? "success" : "critical"}>{result.message}</s-banner>}
      {data.health.alerts.map((a) => (
        <s-banner key={a.key} tone={toneFor(a.level)} heading={a.title}>
          {a.message} {a.action && <s-link href={a.action.href}>{a.action.label}</s-link>}
        </s-banner>
      ))}
      {data.health.status === "ok" && (
        <s-banner tone="success" heading="Everything is syncing">
          Last checked {data.lastTickAt ? new Date(data.lastTickAt).toLocaleString("en-GB") : "just now"}.
        </s-banner>
      )}
      <s-section heading="This month">
        <s-grid gridTemplateColumns="repeat(4, 1fr)" gap="base">
          <Stat label="Sent to Click & Drop" value={data.used + " / " + data.plan.limit} href="/app/orders?state=SENT" />
          <Stat label="Fulfilled with tracking" value={String(c.FULFILLED)} href="/app/orders?state=FULFILLED" />
          <Stat label="Need details" value={String(c.HELD)} href="/app/orders?state=HELD" />
          <Stat label="Rejected" value={String(c.FAILED)} href="/app/orders?state=FAILED" />
        </s-grid>
      </s-section>
      <s-section heading="Recent activity">
        {data.events.length === 0 ? (
          <s-paragraph>No activity yet. New paid orders will appear here.</s-paragraph>
        ) : (
          <s-unordered-list>
            {data.events.map((e) => (
              <s-list-item key={e.id}>
                <s-text color="subdued">{new Date(e.at).toLocaleString("en-GB")}</s-text> {e.message}
              </s-list-item>
            ))}
          </s-unordered-list>
        )}
      </s-section>
      <s-section slot="aside" heading="Connection">
        <s-paragraph>Click & Drop key ending {data.keyLast4}</s-paragraph>
        <s-paragraph>
          Plan: {data.plan.name} ({data.plan.limit} orders a month). <s-link href="/app/plan">Change</s-link>
        </s-paragraph>
      </s-section>
    </s-page>
  );
}

function Stat({ label, value, href }: { label: string; value: string; href: string }) {
  return (
    <s-box padding="base" borderWidth="base" borderRadius="base">
      <s-stack direction="block" gap="small-200">
        <s-text color="subdued">{label}</s-text>
        <s-link href={href}>
          <s-heading>{value}</s-heading>
        </s-link>
      </s-stack>
    </s-box>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
