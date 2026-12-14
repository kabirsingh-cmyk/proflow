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
- Optional QuickBooks (Kabir’s Intuit app only): `INTUIT_CLIENT_ID`, `INTUIT_CLIENT_SECRET`, `INTUIT_REDIRECT_URI`, `INTUIT_ENVIRONMENT=sandbox|production`, `QUICKBOOKS_COOKIE_SECRET` (strong random in production). See [QuickBooks Online](#quickbooks-online).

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

Direct Intuit OAuth (no aggregator). Routes: `/api/integrations/quickbooks/{connect,callback,status,sync,disconnect}`.

- **Storage:** one row per org in `public.quickbooks_connections` (migration `20261209200000_quickbooks_connections.sql`). Tokens are AES-GCM sealed server-side with `QUICKBOOKS_COOKIE_SECRET`; RLS limits the row to owner/admin/office of that org. Without Supabase configured (local demo), tokens fall back to a sealed browser cookie.
- **Sync:** manual **Sync now** pulls Customers + Invoices (paged, up to 5,000 each). Synced ids are namespaced per org (`qb-cus-<orgkey>-<id>`) because QBO sandbox Ids repeat across companies. No webhooks/CDC in v1.
- **Tokens:** access token refreshes within 5 minutes of expiry; rotated refresh token is persisted. `POST /sync?forceRefresh=1` forces a refresh (smoke test).
- **Demo:** **Connect demo books** stays available and is always labelled demo, never live.
- **Out of v1:** expense/purchase/bill push (`qbo_sync_status` stays a stub), payments, Items/CoA/TimeActivity, Jobsflow → QBO invoice create, Xero/Sage.
- **Intuit app:** scope `com.intuit.quickbooks.accounting`; redirect URIs must match exactly (`https://<host>/api/integrations/quickbooks/callback`, plus `http://localhost:3000/...` for local).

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

See [`workers/README.md`](./workers/README.md).

Notify bus (visit reminder / en route / invoice due / portal + team invite email)
uses **live Resend** when `RESEND_API_KEY` + `RESEND_FROM_EMAIL` are set — see
Profile → Business → Transactional notify. Without a key, email falls back to
mock/console (local/demo). Twilio SMS stays stubbed (`TWILIO_*`).

**Flow automation bus** (distinct from notify): named job/quote/invoice/assessment
events with a durable verified-write log — office UI at `/activity`. Postgres table
`flow_events`. No Resend/Twilio/QBO/Stripe on this path.

Deferred: live Twilio SMS, OpenRouter, Xero/Sage.
En route ETA: tech browser geolocation → Routes (~45s while visible).
