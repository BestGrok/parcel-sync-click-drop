import type { ActionFunctionArgs, HeadersFunction, LoaderFunctionArgs } from "react-router";
import { Form, useActionData, useLoaderData, useNavigation } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import { store } from "../lib/server/store.server";
import { backfillLabel, planByName } from "../lib/billing/plans";
import { listLocations } from "../lib/sync/shopifyGateway.server";
import { CUSTOMS_CATEGORIES, PACKAGE_FORMATS, formatServiceRules, parseSettingsForm } from "../lib/sync/settingsForm";
import { verifyAndSaveKey } from "../lib/server/keys.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session, admin } = await authenticate.admin(request);
  const shop = await store.ensureShop(session.shop);
  const locations = await listLocations((q, o) => admin.graphql(q, o)).catch(() => []);
  return {
    connected: !!shop.clickDropKey,
    keyLast4: shop.clickDropKeyLast4,
    keyInvalid: !!shop.keyInvalidSince,
    settings: shop.settings,
    serviceRulesText: formatServiceRules(shop.settings.serviceRules),
    autoSync: shop.autoSync,
    alertEmail: shop.alertEmail ?? "",
    emailAlerts: planByName(shop.planName).emailAlerts,
    backfillLabel: backfillLabel(planByName(shop.planName)),
    locations,
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const fd = await request.formData();
  const intent = String(fd.get("intent"));
  const shop = await store.ensureShop(session.shop);

  if (intent === "replaceKey") {
    const error = await verifyAndSaveKey(session.shop, String(fd.get("apiKey") ?? ""));
    if (error) return { ok: false, errors: [error] };
    await store.addEvent(session.shop, "key_replaced", "Click & Drop API key updated");
    return { ok: true, errors: [], message: "API key saved and verified. Sending resumes on the next sync." };
  }
  if (intent === "disconnect") {
    await store.setClickDropKey(session.shop, null);
    await store.addEvent(session.shop, "disconnected", "Click & Drop disconnected");
    return { ok: true, errors: [], message: "Disconnected. Your key has been deleted." };
  }
  const parsed = parseSettingsForm(fd, shop.settings);
  if (parsed.errors.length) return { ok: false, errors: parsed.errors };
  await store.updateShop(session.shop, {
    settings: parsed.settings,
    autoSync: parsed.autoSync,
    alertEmail: parsed.alertEmail,
    ...(parsed.backfillFrom ? { backfillFrom: parsed.backfillFrom } : {}),
  });
  return { ok: true, errors: [], message: "Settings saved." + (parsed.backfillFrom ? " Backfill will run on the next sync." : "") };
};

export default function Settings() {
  const d = useLoaderData<typeof loader>();
  const res = useActionData<typeof action>();
  const busy = useNavigation().state !== "idle";
  const s = d.settings;
  const on = (v: boolean) => (v ? { defaultChecked: true } : {});

  return (
    <s-page heading="Settings">
      {res?.ok && "message" in res && <s-banner tone="success">{res.message}</s-banner>}
      {res && !res.ok && (
        <s-banner tone="critical" heading="Please fix the following">
          <s-unordered-list>
            {res.errors.map((e) => (
              <s-list-item key={e}>{e}</s-list-item>
            ))}
          </s-unordered-list>
        </s-banner>
      )}

      <s-section heading="Click & Drop connection">
        {d.keyInvalid && <s-banner tone="critical">Click & Drop rejected the saved key. Paste the current key below.</s-banner>}
        <s-paragraph>{d.connected ? "Connected with key ending " + d.keyLast4 + "." : "Not connected."}</s-paragraph>
        <Form method="post">
          <input type="hidden" name="intent" value="replaceKey" />
          <s-stack direction="inline" gap="base" alignItems="end">
            <s-password-field name="apiKey" label={d.connected ? "Replace API key" : "API key"}></s-password-field>
            <s-button type="submit" {...(busy ? { loading: true } : {})}>Verify and save</s-button>
          </s-stack>
        </Form>
        {d.connected && (
          <Form method="post">
            <input type="hidden" name="intent" value="disconnect" />
            <s-button type="submit" tone="critical" variant="tertiary">Disconnect and delete key</s-button>
          </Form>
        )}
      </s-section>

      <Form method="post">
        <input type="hidden" name="intent" value="save" />
        <s-section heading="Sending orders">
          <s-stack direction="block" gap="base">
            <s-checkbox name="autoSync" label="Send new paid orders to Click & Drop automatically" {...on(d.autoSync)}></s-checkbox>
            <s-checkbox
              name="useClickDropProductLibrary"
              label="Don't overwrite my Click & Drop product details"
              details="Sends only SKU and quantity, so the weights, customs descriptions and HS codes you saved in Click & Drop are used and never replaced by Shopify's. Products must exist in Click & Drop with the same SKU."
              {...on(s.useClickDropProductLibrary)}
            ></s-checkbox>
            <s-text-field name="skipTags" label="Don't send orders tagged (comma separated)" value={s.skipTags.join(", ")} placeholder="collection, wholesale"></s-text-field>
            <s-text-field name="referencePrefix" label="Order reference prefix (if several shops share one Click & Drop account)" value={s.referencePrefix} placeholder="SHOPA-"></s-text-field>
          </s-stack>
        </s-section>

        <s-section heading="Locations">
          <s-paragraph>Only send orders fulfilled from these locations. Leave all unticked to send every location's orders.</s-paragraph>
          {d.locations.length === 0 ? (
            <s-paragraph>No locations found.</s-paragraph>
          ) : (
            <s-stack direction="block" gap="small-200">
              {d.locations.map((l) => (
                <s-checkbox key={l.id} name="locationIds" value={l.id} label={l.name} {...on(s.locationIds.includes(l.id))}></s-checkbox>
              ))}
            </s-stack>
          )}
        </s-section>

        <s-section heading="Royal Mail service and parcel size">
          <s-stack direction="block" gap="base">
            <s-text-area
              name="serviceRules"
              label="Match shipping rates to Royal Mail services"
              details="One per line: words in your shipping rate name => Click & Drop service code, optional package format. Example: Tracked 24 => TPN24 smallParcel"
              rows={5}
              value={d.serviceRulesText}
            ></s-text-area>
            <s-text-field name="defaultServiceCode" label="Default service code if nothing matches (optional)" value={s.defaultServiceCode ?? ""} placeholder="CRL48"></s-text-field>
            <s-select name="defaultPackageFormat" label="Default package format" value={s.defaultPackageFormat}>
              {PACKAGE_FORMATS.map((p) => (
                <s-option key={p.value} value={p.value}>{p.label}</s-option>
              ))}
            </s-select>
            <s-number-field name="packagingWeightGrams" label="Add packaging weight (grams)" value={String(s.packagingWeightGrams)} min={0}></s-number-field>
            <s-number-field
              name="fallbackItemWeightGrams"
              label="Weight to use when a product has none (grams)"
              details="0 = hold the order and tell me, instead of guessing."
              value={String(s.fallbackItemWeightGrams)}
              min={0}
            ></s-number-field>
          </s-stack>
        </s-section>

        <s-section heading="International">
          <s-stack direction="block" gap="base">
            <s-select name="customsCategory" label="Customs category" value={s.customsCategory}>
              {CUSTOMS_CATEGORIES.map((c) => (
                <s-option key={c.value} value={c.value}>{c.label}</s-option>
              ))}
            </s-select>
            <s-text-field name="defaultCustomsDescription" label="Customs description (optional, otherwise the product name is used)" value={s.defaultCustomsDescription ?? ""} maxLength={255}></s-text-field>
            <s-text-field name="defaultOriginCountry" label="Default country of origin" value={s.defaultOriginCountry} maxLength={3}></s-text-field>
            <s-text-field name="iossNumber" label="IOSS number for EU orders (optional)" value={s.iossNumber ?? ""} placeholder="IM1234567890"></s-text-field>
          </s-stack>
        </s-section>

        <s-section heading="Tracking and customers">
          <s-stack direction="block" gap="base">
            <s-checkbox name="notifyCustomerOnFulfil" label="Email the customer their tracking number when the order is fulfilled" {...on(s.notifyCustomerOnFulfil)}></s-checkbox>
            <s-checkbox name="fulfilWithoutTracking" label="Mark untracked orders (e.g. 2nd Class) as fulfilled once despatched in Click & Drop" {...on(s.fulfilWithoutTracking)}></s-checkbox>
            <s-checkbox name="sendRecipientEmail" label="Send the customer's email to Click & Drop (for Royal Mail delivery updates)" {...on(s.sendRecipientEmail)}></s-checkbox>
            <s-checkbox name="sendRecipientPhone" label="Send the customer's phone number to Click & Drop" {...on(s.sendRecipientPhone)}></s-checkbox>
          </s-stack>
        </s-section>

        <s-section heading="Alerts and backfill">
          <s-stack direction="block" gap="base">
            <s-email-field
              name="alertEmail"
              label={d.emailAlerts ? "Email me when orders need attention" : "Email me when orders need attention (Standard and Pro; Free shows alerts in the app only)"}
              value={d.alertEmail}
            ></s-email-field>
            <s-date-field name="backfillFrom" label={d.backfillLabel}></s-date-field>
          </s-stack>
        </s-section>

        <s-section>
          <s-button type="submit" variant="primary" {...(busy ? { loading: true } : {})}>Save settings</s-button>
        </s-section>
      </Form>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
