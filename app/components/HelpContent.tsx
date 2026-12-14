import { SUPPORT_EMAIL } from "../lib/ui/links";

// Plain HTML so the same content renders in the embedded app and on the public /support page.
export function HelpContent() {
  return (
    <div>
      <h2>Getting started</h2>
      <ol>
        <li>In Click & Drop go to Settings → Integrations → Add a new integration → "Click & Drop API". Name it, choose your trading name, press Update.</li>
        <li>Click the new row and copy the Auth key.</li>
        <li>Open Parcel Sync in Shopify, paste the key and press Connect. We check it with Royal Mail straight away.</li>
        <li>If you used Royal Mail's own Shopify integration, switch it off in Click & Drop so orders don't arrive twice.</li>
      </ol>

      <h2>How orders flow</h2>
      <ul>
        <li>Paid orders go to Click & Drop within about a minute. Every 10 minutes we also check Shopify for anything missed.</li>
        <li>Backfill (sending older unfulfilled orders once): the last 30 days on Free, any age on Standard and Pro.</li>
        <li>Alerts: every plan shows them in the app. Alert emails are included on Standard and Pro.</li>
        <li>Buy and print the label in Click & Drop as usual.</li>
        <li>Within 10 minutes of printing, the tracking number comes back and the order is marked fulfilled in Shopify (the customer is emailed if you've turned that on).</li>
        <li>Cancel an order in Shopify before printing and we remove it from Click & Drop. If the label was already printed, we tell you so you can cancel it in Click & Drop for a refund.</li>
      </ul>

      <h2>Order statuses</h2>
      <ul>
        <li><b>Needs details</b>: something Royal Mail needs is missing, such as a weight, postcode or HS code. Use the link next to the order to fix it, and it sends automatically.</li>
        <li><b>Rejected</b>: Click & Drop refused the order. Royal Mail's own reason is shown. Fix it and press Retry.</li>
        <li><b>In Click & Drop</b>: waiting for you to print the label.</li>
        <li><b>Skipped</b>: not for Royal Mail (tagged, another location, no shippable items, or fulfilled elsewhere).</li>
      </ul>

      <h2>Common questions</h2>
      <p><b>Will it overwrite my Click & Drop product details?</b> Only if you want it to. Turn on "Don't overwrite my Click & Drop product details" in Settings and we send just the SKU and quantity, so your saved weights and customs descriptions are used.</p>
      <p><b>Which Royal Mail service is used?</b> Match your Shopify shipping rate names to Click & Drop service codes in Settings, for example {'"Tracked 24 => TPN24"'}. Anything unmatched uses your Click & Drop default, so you can pick it when printing.</p>
      <p><b>I have more than one shop and one Click & Drop account.</b> Set a different order reference prefix in each shop (Pro plan).</p>
      <p><b>Click & Drop says my key is invalid.</b> Deleting or recreating the Click & Drop API integration issues a new key. Paste the new one in Settings. Sending pauses until you do, and nothing is lost.</p>
      <p><b>Do you buy postage or log in to my account?</b> No. We only create orders and read their status using the key you give us. You buy postage in Click & Drop.</p>

      <h2>Contact</h2>
      <p>
        Email <a href={"mailto:" + SUPPORT_EMAIL}>{SUPPORT_EMAIL}</a> with your shop's .myshopify.com address and the order number. We reply within one working day (UK time).
      </p>
      <p>Parcel Sync is an independent app. It is not made by or affiliated with Royal Mail Group.</p>
    </div>
  );
}
