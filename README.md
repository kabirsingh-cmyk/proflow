# Jobsflow

Paid field service management for 5–30 tech service businesses (commercial + residential).

## Stack

- Next.js App Router + TypeScript (Vercel)
- Tailwind CSS v4 + Muse/Grok atmospheric UI
- Supabase Auth + Postgres + Realtime + Storage (multi-user org)

## Env

Copy `.env.example` → `.env.local` and set:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- Optional Google Places/Maps: `GOOGLE_PLACES_API_KEY` (or `GOOGLE_MAPS_API_KEY`) for address/job location work.
- Optional QuickBooks (Kabir’s Intuit app only): `INTUIT_CLIENT_ID`, `INTUIT_CLIENT_SECRET`, `INTUIT_REDIRECT_URI`, `INTUIT_ENVIRONMENT=sandbox|production`, `INTUIT_WEBHOOK_VERIFIER_TOKEN` (Production webhooks), `QUICKBOOKS_COOKIE_SECRET` (required to seal tokens; no fallback). See [QuickBooks Online](#quickbooks-online).

Never put the service role key in the Next app. Demo QuickBooks connect works without Intuit keys.

## Run locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) — unauthenticated users land on `/login`.

- Auth: `/login`, `/signup`, `/forgot-password`, `/reset-password`. OAuth + reset links return via `/auth/callback`.
- Production Auth redirects use `https://www.jobsflow.io` (set `NEXT_PUBLIC_SITE_URL` on Vercel Production).
- Supabase Auth → URL configuration: Site URL `https://www.jobsflow.io`; allow `https://www.jobsflow.io/**`, `https://jobsflow.io/**`, `http://localhost:3000/**`, and optionally `https://*.vercel.app/**` for previews.
- Profile: `/profile` (Integrations tab → QuickBooks)
- QuickBooks desk: `/integrations/quickbooks`
- Customers / Team / Schedule / Jobs / Assessments / Quotes / Invoices

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server (Turbopack) |
| `npm run build` | Production build |
| `npm start` | Serve production build |
| `npm run lint` | ESLint |

## QuickBooks Online

Direct Intuit OAuth (no aggregator). Routes: `/api/integrations/quickbooks/{connect,callback,status,sync,disconnect,webhook,cron}`.

- **Storage:** one row per org in `public.quickbooks_connections`. Tokens are AES-GCM sealed with `QUICKBOOKS_COOKIE_SECRET`; RLS limits the row to owner/admin/office of that org. Without Supabase (local demo), tokens fall back to a sealed browser cookie.
- **Pull:** **Sync now**, Intuit webhooks, and the 15-minute Render cron all pull Customers + Invoices + Payments (paged, up to 5,000 each). Synced ids are namespaced per org (`qb-cus-<orgkey>-<id>`) because QBO sandbox Ids repeat across companies.
- **Push:** Jobsflow invoices → QBO on send/sync; payments recorded in Jobsflow → QBO (create/update/delete) during the same org sync. Expense/purchase/bill push stays stubbed (`Stub QBO`).
- **Pay link:** After an invoice push, QBO’s `InvoiceLink` is stored as `qbo_invoice_link` and used in the invoice email and portal **Pay online** (null when online payments are off or the customer has no email).
- **Webhooks:** Intuit Customer / Invoice / Payment → `POST /api/integrations/quickbooks/webhook` (HMAC via `INTUIT_WEBHOOK_VERIFIER_TOKEN`). Missing token → 503. Production: register `https://www.jobsflow.io/api/integrations/quickbooks/webhook`, set the verifier on Vercel Production, then redeploy. Cron remains the backstop for missed events.
- **Tokens:** access token refreshes within 5 minutes of expiry; rotated refresh token is persisted. `POST /sync?forceRefresh=1` forces a refresh (smoke test).
- **Demo:** **Connect demo books** stays available and is always labelled demo, never live.
- **Still out / parked:** expense → QBO, Items / CoA / TimeActivity, Xero / Sage. No Apideck / Rutter for QBO.
- **Intuit app:** scope `com.intuit.quickbooks.accounting`; redirect URIs must match exactly (`https://www.jobsflow.io/api/integrations/quickbooks/callback`, plus `http://localhost:3000/...` for local). Canonical env names are `INTUIT_*` (not `QUICKBOOKS_CLIENT_*`).

## Data model

Multi-tenant via `organizations` + `organization_members` with RLS. Domain tables: customers, sites, team, jobs (Realtime), quotes, invoices, assessments. Storage buckets: `visit-photos`, `invoice-pdfs`.

Schema: `supabase/migrations/20261204000000_proflow_multiuser.sql` (file name keeps historical `proflow_` prefix).

## Demo seed (Edwards Commercial HVAC)

Canonical demo org slug: `edwards-hvac` (legacy `simply-simp` still recognized). Primary demo user: **Greg Edwards**. How to apply / optionally wipe hosted Supabase: [`supabase/seed/README.md`](./supabase/seed/README.md). Domain for seed emails is `*.edwardshvac.demo` / product emails say **Jobsflow** — live `jobsflow.com` DNS is TBD.

## Background workers (Render)

Next.js stays on Vercel. Async workers deploy from [`render.yaml`](./render.yaml) → project **Proflow** / service **proflow-worker** (`workers/`).

Paste in the Render Dashboard (never commit):

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `JOBSFLOW_CRON_SECRET` (same value on Vercel; not the service role key)

See [`workers/README.md`](./workers/README.md).

Notify bus (visit reminder / en route / invoice due / portal + team invite email)
uses **live Resend** when `RESEND_API_KEY` + `RESEND_FROM_EMAIL` are set — see
Profile → Business → Transactional notify. Without a key, email falls back to
mock/console (local/demo). SMS uses live Twilio when `TWILIO_ACCOUNT_SID`,
`TWILIO_AUTH_TOKEN`, and a sender (`TWILIO_MESSAGING_SERVICE_SID` preferred,
otherwise `TWILIO_FROM_NUMBER`) are set. Unconfigured Twilio fails the send.
`POST /api/notify/sms` takes a kind and entity id; the recipient and template
fields are loaded from the job, invoice, or quote. Each shop is limited to
60 texts per hour, counted in the database. Visit reminders, invoice-due
scans, and en route texts are also limited to one send per job or invoice,
variant, and day. Manual invoice, quote, and service-report texts use the
hourly cap only. Customer texts go out only when the shop is paid or
approved. Every Twilio send includes a StatusCallback to
`/api/integrations/twilio/status`, which checks `X-Twilio-Signature` and
records delivered or failed plus the Twilio error code. Failed texts show
to the office on the job and the invoice. Apply
`supabase/migrations/20270104050000_sms_delivery_status.sql` before those
callbacks can be stored. Message bodies are not stored.

**Flow automation bus** (distinct from notify): named job/quote/invoice/assessment
events with a durable verified-write log — office UI at `/activity`. Postgres table
`flow_events`. No Resend/Twilio/QBO/Stripe on this path.

Deferred: OpenRouter, Xero/Sage. Two-way SMS and inbound replies stay out.
En route ETA: tech browser geolocation → Routes (~45s while visible).
