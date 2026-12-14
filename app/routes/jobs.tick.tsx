import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { isAuthorisedJobRequest } from "../lib/sync/runner";
import { runScheduledTick } from "../lib/server/tick.server";

// Called every 10 minutes by the Cloudflare Worker in workers/cron (POST, Authorization: Bearer JOB_SECRET).
export const action = async ({ request }: ActionFunctionArgs) => {
  if (!isAuthorisedJobRequest(request.headers.get("authorization"), process.env.JOB_SECRET)) {
    return new Response("Unauthorized", { status: 401 });
  }
  const summary = await runScheduledTick();
  return Response.json({
    shops: summary.shops,
    ran: summary.ran,
    lockedElsewhere: summary.lockedElsewhere.length,
    outOfTime: summary.outOfTime.length,
    errors: summary.errors.length,
    sent: summary.results.reduce((n, r) => n + r.sent, 0),
    fulfilled: summary.results.reduce((n, r) => n + r.fulfilled, 0),
  });
};

// GET is a cheap health/wake-up probe with no side effects.
export const loader = async (_: LoaderFunctionArgs) => Response.json({ ok: true });
