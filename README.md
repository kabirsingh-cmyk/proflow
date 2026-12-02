# Proflow

Paid field service management for 5–20 crew businesses.

## Stack

- Next.js App Router + TypeScript
- Tailwind CSS v4 + custom Muse/Grok atmospheric styles
- Thin persistence via `localStorage`

## Run locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) — redirects to `/profile`.

- Profile: `/profile` (`#me` / `#business` / `#payments`)
- Customers: `/customers`, `/customers/new`, `/customers/import`, `/customers/[id]`

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server (Turbopack) |
| `npm run build` | Production build |
| `npm start` | Serve production build |
| `npm run lint` | ESLint |

## What’s in the app so far

**Profile & settings** — My Profile, Business, Payments (ProBase parity).

**Customers** — list (search/sort/status filters), add/edit, detail (properties, notes, services/visits stubs), CSV import with review.

Core loop (schedule → complete → invoice) is still out of scope.
