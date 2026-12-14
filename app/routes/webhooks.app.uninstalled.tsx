import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import { handleWebhook } from "../lib/webhooks/handler";
import { deleteSessions, store } from "../lib/server/store.server";

export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, topic, payload } = await authenticate.webhook(request);
  const res = await handleWebhook({ shop, topic, payload }, { store, deleteSessions });
  return new Response(null, { status: res.status });
};
