# Jobsflow background worker

Minimal Render worker scaffold. The Next.js app stays on Vercel; this process is for later background jobs (visit-reminder / invoice-due scans, and later Flow-bus agent subscribers). Live Resend/Twilio sends stay deferred — the app notify bus uses a mock/console provider today. The Flow automation event bus (`flow_events`) already logs named job-loop events in-app.

## Local

```bash
cd workers
cp .env.example .env
# fill SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY
npm start
```

Logs are JSON lines. Expect `boot`, `health_check`, then `heartbeat` every 30s. Missing env → `waiting_for_env` / `missing_supabase_env` (process still stays up so Render can redeploy once secrets are set).

## Render env (paste in Dashboard)

| Key | Where to get it |
| --- | --- |
| `SUPABASE_URL` | Supabase → Project Settings → API → Project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase → Project Settings → API → `service_role` (secret) |

Never put `service_role` in the Next/Vercel app or in git.

## Deploy

Infra is declared in `/render.yaml` (Blueprint project **Proflow** → worker **proflow-worker**). After secrets are set, check Logs for `health_check` with `ok: true`.
