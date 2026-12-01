# Proflow

Paid field service management for 5–20 crew businesses. First UI slice: **Profile & settings** with ProBase feature parity.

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

Tabs (hash): `#me` My Profile · `#business` Business · `#payments` Payments.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server (Turbopack) |
| `npm run build` | Production build |
| `npm start` | Serve production build |
| `npm run lint` | ESLint |

## What’s in this MVP

Surfaces mirrored from ProBase **My Profile**, **Business → Settings**, and **Business → Payments**:

- Owner photo/name/email/phone, password, 2FA stub, sessions, delete account, maps preference
- SMS + push notification toggles
- Business logo/name/address/phone/email/website
- Licenses / certifications / insurance
- Manage Industries (full trade catalog)
- Contact form controls (enable, URL, Google reviews, share link/QR/embed, button color)
- Invoice settings (terms, next number, late fee, overdue visibility, ratings, tips, Google review ask)
- Quote terms, scheduling (timezone, overdue-at, drive buffer, auto-optimize, portal visits)
- Materials / customer messages / message templates / export / delete business stubs
- Stripe Connect stub + Venmo / Cash App / PayPal payment links

Core loop (schedule → complete → invoice) is intentionally out of scope for this PR.
