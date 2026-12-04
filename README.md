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

Never put the service role key in the Next app.

## Run locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) — unauthenticated users land on `/login`.

- Auth: `/login`, `/signup` (optional join code = org slug). Confirm-email links return via `/auth/callback`.
- Supabase Auth → URL configuration should allow your Vercel production/preview origins and `http://localhost:3000/**`.
- Profile: `/profile`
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

## Becca / agent dispatch API

External AI receptionists (GetBecca + third parties) connect as a **plug-in** — Proflow does not rebuild the receptionist.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/agent/v1/dispatch/board?date=YYYY-MM-DD` | Day board lanes + jobs |
| `POST` | `/api/agent/v1/dispatch/assign` | Assign / rebalance / unassign |
| `POST` | `/api/agent/v1/dispatch/status` | Job-loop status |
| `GET/POST` | `/api/agent/v1/keys` | Mint / list org API keys |

Auth: `Authorization: Bearer pf_becca_…`

- **Demo (always on):** `pf_becca_demo_local` mutates an in-memory Dec 4 board — run `bash scripts/becca-mock.sh` or open `/integrations/becca`.
- **Live org:** Profile → **Integrations** → Connect Becca (stores hashed keys; RPCs in `supabase/migrations/20261204120000_becca_agent_api.sql`).

Deferred: Resend/Twilio notify, OpenRouter, live map/ETA, QuickBooks/Xero.
