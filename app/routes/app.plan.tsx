import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import { store } from "../lib/server/store.server";
import { PLANS, planByName, planSelectionUrl } from "../lib/billing/plans";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const shop = await store.ensureShop(session.shop);
  return {
    current: planByName(shop.planName).name,
    used: shop.monthOrderCount,
    plans: PLANS,
    // Shopify App Pricing: Shopify hosts the plan page; we just link to it.
    selectUrl: planSelectionUrl(session.shop, process.env.APP_HANDLE || "parcel-sync-click-drop"),
  };
};

export default function Plan() {
  const d = useLoaderData<typeof loader>();
  return (
    <s-page heading="Plan">
      <s-section>
        <s-paragraph>
          You're on <s-text type="strong">{d.current}</s-text> and have sent {d.used} orders this month. Paid plans start with a 14-day free trial, and you can change or cancel any time from Shopify.
        </s-paragraph>
        <s-button variant="primary" href={d.selectUrl} target="_top">Change plan</s-button>
      </s-section>
      <s-section heading="Plans">
        <s-grid gridTemplateColumns="repeat(3, 1fr)" gap="base">
          {d.plans.map((p) => (
            <s-box key={p.name} padding="base" borderWidth="base" borderRadius="base">
              <s-stack direction="block" gap="small-200">
                <s-heading>
                  {p.name} {p.name === d.current && <s-badge tone="success">Current</s-badge>}
                </s-heading>
                <s-text type="strong">{p.priceUsd === 0 ? "Free" : "$" + p.priceUsd.toFixed(2) + " / month"}</s-text>
                <s-unordered-list>
                  {p.features.map((f) => (
                    <s-list-item key={f}>{f}</s-list-item>
                  ))}
                </s-unordered-list>
              </s-stack>
            </s-box>
          ))}
        </s-grid>
        <s-paragraph>Charged in USD by Shopify on your Shopify bill. Orders over your limit wait and send automatically when you upgrade or the month resets.</s-paragraph>
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
