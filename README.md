# Proflow

Paid field service management for 5–30 tech service businesses (commercial + residential).

## Stack

- Next.js App Router + TypeScript (Vercel)
- Tailwind CSS v4 + Muse/Grok atmospheric UI
- Supabase Auth + Postgres + Realtime + Storage (multi-user org)

## Env

Copy `.env.example` → `.env.local` and set:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- Optional Google reviews: `GOOGLE_PLACES_API_KEY` (Places search + featured reviews). Optional OAuth: `GOOGLE_OAUTH_CLIENT_ID` + `GOOGLE_OAUTH_CLIENT_SECRET` (Business Profile `business.manage`). Demo listings work without these.
- Optional QuickBooks (Kabir’s Intuit app only): `INTUIT_CLIENT_ID`, `INTUIT_CLIENT_SECRET`, `INTUIT_REDIRECT_URI`, `INTUIT_ENVIRONMENT=sandbox|production`

Never put the service role key in the Next app. Demo QuickBooks connect works without Intuit keys.

## Run locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) — unauthenticated users land on `/login`.

- Auth: `/login`, `/signup` (optional join code = org slug). Confirm-email links return via `/auth/callback`.
- Supabase Auth → URL configuration should allow your Vercel production/preview origins and `http://localhost:3000/**`.
- Profile: `/profile` (Integrations tab → Google Business Profile + QuickBooks)
- Reviews: `/reviews` (list + Sync now)
- QuickBooks desk: `/integrations/quickbooks`
- Customers / Team / Schedule / Jobs / Assessments / Quotes / Invoices

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server (Turbopack) |
| `npm run build` | Production build |
| `npm start` | Serve production build |
| `npm run lint` | ESLint |

## Data model

Multi-tenant via `organizations` + `organization_members` with RLS. Domain tables: customers, sites, team, jobs (Realtime), quotes, invoices, assessments. Storage buckets: `visit-photos`, `invoice-pdfs`.

Schema: `supabase/migrations/20261204000000_proflow_multiuser.sql`.

## Background workers (Render)

Next.js stays on Vercel. Async workers deploy from [`render.yaml`](./render.yaml) → project **Proflow** / service **proflow-worker** (`workers/`).

Paste in the Render Dashboard (never commit):

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`

See [`workers/README.md`](./workers/README.md).

Deferred: Resend/Twilio notify, OpenRouter, live map/ETA, Xero/Sage.
