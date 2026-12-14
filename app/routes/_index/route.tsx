import type { LoaderFunctionArgs } from "react-router";
import { redirect, Form, useLoaderData } from "react-router";

import { login } from "../../shopify.server";

import styles from "./styles.module.css";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url);
  if (url.searchParams.get("shop")) {
    throw redirect("/app?" + url.searchParams.toString());
  }
  return { showForm: Boolean(login) };
};

export default function App() {
  const { showForm } = useLoaderData<typeof loader>();

  return (
    <div className={styles.index}>
      <div className={styles.content}>
        <h1 className={styles.heading}>Parcel Sync for Click & Drop</h1>
        <p className={styles.text}>Royal Mail orders out, tracking back. Never miss an order.</p>
        {showForm && (
          <Form className={styles.form} method="post" action="/auth/login">
            <label className={styles.label}>
              <span>Shop domain</span>
              <input className={styles.input} type="text" name="shop" />
              <span>e.g: my-shop-domain.myshopify.com</span>
            </label>
            <button className={styles.button} type="submit">
              Log in
            </button>
          </Form>
        )}
        <ul className={styles.list}>
          <li>
            <strong>No missed orders</strong>. Paid orders go to your Click & Drop account within a minute, with a safety check every 10 minutes.
          </li>
          <li>
            <strong>Tracking back automatically</strong>. Print the label in Click & Drop and the order is fulfilled in Shopify with Royal Mail tracking.
          </li>
          <li>
            <strong>See every order's status</strong>. Royal Mail's own reason when an order is rejected, with a link to fix it.
          </li>
        </ul>
        <p className={styles.text}>
          <a href="/support">Help</a> · <a href="/privacy">Privacy</a> · Not affiliated with Royal Mail.
        </p>
      </div>
    </div>
  );
}
