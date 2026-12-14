# parcel-sync-cron

Cloudflare Worker (free plan) that calls `POST {APP_URL}/jobs/tick` every 10 minutes with
`Authorization: Bearer {JOB_SECRET}`. Retries 3× with 20 s gaps to ride out Render cold starts.

    cd workers/cron
    npm install
    npx wrangler login
    npx wrangler secret put JOB_SECRET   # same value as the web service's JOB_SECRET
    npx wrangler deploy
    npx wrangler tail                     # watch the next cron run

Tests live in the main repo: `test/worker.test.ts`.
