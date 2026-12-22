# Jobsflow background worker — thin Exception scheduler

Render worker (`proflow-worker`). The Next.js app stays on Vercel.

This process **does not** contain Exception eligibility rules and **does not** call OpenAI. It:

1. Polls `flow_events` and asks the web app to re-run affected sweeps
2. On a timer, asks the web app for a full Exception sweep
3. On a timer, triggers QuickBooks sync on the web app

Shared rulebook (fingerprints / eligibility / reconcile):

- `src/lib/backoffice/ai-candidates.ts`
- `src/lib/backoffice/reconcile.ts`
- `src/lib/backoffice/run-sweeps.ts`
- `POST /api/backoffice/cron` (bearer = `JOBSFLOW_CRON_SECRET`)

Exception desk **Ask AI** uses the same `ai-candidates.ts` list, then OpenAI on Vercel only.

## Env

| Key | Notes |
| --- | --- |
| `SUPABASE_URL` | Project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Service role for worker database reads. Not the cron bearer. |
| `JOBSFLOW_CRON_SECRET` | Bearer for `/api/backoffice/cron` and `/api/integrations/quickbooks/cron`. Same value as Vercel. |
| `JOBSFLOW_APP_URL` | **Required** for Exception sweeps + QBO cron (e.g. `https://www.jobsflow.io`) |
| `WORKER_POLL_MS` | Event poll (default 15000) |
| `WORKER_SWEEP_MS` | Full sweep interval (default 900000) |
| `QUICKBOOKS_SYNC_MS` | QBO cron interval (default 900000) |

No OpenAI key is needed on Render for Exception propose (Phase 1 A + Phase 2).

## Local

```bash
cd workers
cp .env.example .env
npm ci
npm start
node index.js --once
```

## Deploy

Infra in `/render.yaml`. After deploy, Logs should show `rulebook: shared via /api/backoffice/cron` and `full_sweep_done`.
