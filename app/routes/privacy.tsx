import { PublicPage } from "../components/PublicPage";
import { SUPPORT_EMAIL } from "../lib/ui/links";

export const LAST_UPDATED = "15 December 2026";

export default function Privacy() {
  return (
    <PublicPage title="Privacy policy">
      <p>Last updated: {LAST_UPDATED}</p>
      <p>
        This policy explains how Parcel Sync for Click & Drop ("the app", "we") handles data when a Shopify merchant ("you") installs it. The app sends your Shopify orders to your own Royal Mail Click & Drop account and brings tracking numbers back to Shopify. It is an independent app, not made by or affiliated with Royal Mail Group or Shopify.
      </p>
      <p>
        The app is operated by Charlie N, Neuadd Pwllglas Village Hall, Pwllglas, Ruthin, LL15 2PB, United Kingdom. Contact for privacy questions:{" "}
        <a href={"mailto:" + SUPPORT_EMAIL}>{SUPPORT_EMAIL}</a>.
      </p>

      <h2>Who is the controller</h2>
      <p>
        For your customers' personal data, you are the controller and we act as your processor. We process it only to provide the app, on your instructions, as set out here and in Shopify's API terms. For your own account details (shop domain, alert email), we are the controller.
      </p>

      <h2>What we access and why</h2>
      <table>
        <thead>
          <tr><th>Data</th><th>Purpose</th><th>Stored by us?</th></tr>
        </thead>
        <tbody>
          <tr>
            <td>Order details: order number, items, quantities, prices, weights, HS codes, country of origin, shipping method</td>
            <td>To create the matching order in your Click & Drop account</td>
            <td>No. Read from Shopify when sending and passed to Royal Mail. We keep only the order ID, order number, status and Click & Drop order number.</td>
          </tr>
          <tr>
            <td>Customer name, shipping address, phone, email</td>
            <td>Needed by Royal Mail to deliver the parcel (phone and email can be switched off in Settings)</td>
            <td>No. Passed straight to your Click & Drop account and never written to our database or logs.</td>
          </tr>
          <tr>
            <td>Tracking numbers</td>
            <td>To mark the order fulfilled in Shopify and show it in the app</td>
            <td>Yes, with the order status, until you uninstall</td>
          </tr>
          <tr>
            <td>Your Click & Drop API key</td>
            <td>To call the Click & Drop API on your behalf</td>
            <td>Yes, encrypted (AES-256-GCM). Deleted as soon as you disconnect or uninstall.</td>
          </tr>
          <tr>
            <td>Shop domain, settings, optional alert email</td>
            <td>To run the app and email you about orders that need attention</td>
            <td>Yes, until 48 hours after uninstall</td>
          </tr>
        </tbody>
      </table>

      <h2>Who we share data with</h2>
      <ul>
        <li>Royal Mail Group Ltd: order and delivery details go to your Click & Drop account, under your agreement with Royal Mail.</li>
        <li>Hosting providers: Render (application hosting) and Neon (database). They act as our sub-processors and store data in the EU/US under standard contractual clauses. Our scheduled sync is triggered by cron-job.org, which only calls our server and receives no merchant or customer data.</li>
        <li>Email provider (if alert emails are enabled): your alert email address and the alert text only.</li>
      </ul>
      <p>We don't sell data, use it for advertising or combine it with other sources.</p>

      <h2>Security</h2>
      <p>
        All traffic uses HTTPS. API keys are encrypted at rest. Database backups are encrypted by the provider. Access to production systems is limited to the app's operator, protected by strong passwords and two-factor authentication, and logged. Test and production data are kept separate. If we become aware of a breach affecting your data, we will tell you without undue delay and within 72 hours.
      </p>

      <h2>Retention and deletion</h2>
      <ul>
        <li>Uninstalling deletes your Click & Drop key immediately.</li>
        <li>48 hours after uninstall, Shopify sends us a shop deletion request and we delete all remaining data for your shop.</li>
        <li>Activity logs (no customer data) are deleted after 90 days.</li>
        <li>Customer deletion requests from Shopify remove the related order records. Data requests are answered within 30 days. We hold no customer personal data beyond order numbers and tracking numbers.</li>
      </ul>

      <h2>Your rights</h2>
      <p>
        Under UK GDPR you can ask for access, correction or deletion of personal data we control, or object to processing. Your customers should contact you, and we will help you respond. You can also complain to the UK Information Commissioner's Office (ico.org.uk).
      </p>

      <h2>Changes</h2>
      <p>We will update this page and the date above if anything changes, and email active merchants about significant changes.</p>
    </PublicPage>
  );
}
