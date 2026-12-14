# Jobsflow background worker — Backoffice Agent runtime

Render worker (`proflow-worker`). The Next.js app stays on Vercel. This process creates Backoffice Agent proposals server-side so the Exception desk fills up even when nobody has the app open. It **never** mutates money or stock: it writes `backoffice_proposals` (source = `agent`) and the office confirms or dismisses them.

## What it does

Serial loop, one tick at a time:

| Lane | Cadence | Does |
| --- | --- | --- |
| Events | `WORKER_POLL_MS` (15s) | Reads new `flow_events` by `seq` from the durable cursor in `worker_cursors`, and re-runs the affected sweep for that org only (e.g. `invoice.paid` expires the pending follow-up within seconds). |
| Sweeps | `WORKER_SWEEP_MS` (15 min) and at boot | Runs every sweep for every org. |

Sweeps (each reconciles: creates missing proposals and expires or supersedes its own pending ones whose condition cleared):

| Sweep | Proposal type | Fingerprint |
| --- | --- | --- |
| Completed job (`status=done`, `kind=job`), no `invoice_id` and no non-void invoice with `job_id`, past grace | `invoice.ready_propose` | `invoice.ready:<jobId>` |
| Invoice `sent`/`overdue`, `due_date` before today (org tz); skips when `reminders_paused_at` is set (office Confirm only — D9) | `invoice.followup_propose` | `invoice.followup:<id>:d<1/7/14/30>` |
| Invoice draft/sent/overdue linked to a job whose `price_cents` exceeds invoice subtotal by ≥$10 and ≥5% | `invoice.underbill_flag` | `invoice.underbill:<invoiceId>` (Exception only — no Confirm money write) |
| Quote `sent`, `sent_at` ≥ N days ago | `quote.followup_propose` | `quote.followup:<id>:d<N/7/14>` |
| Parts request `submitted`/`in_shop`/`ready` with linked **draft** quote | `quote.lines_propose` | `quote.lines:<quoteId>:<partsRequestId>:<contentRev>` (adds + keyed updates; resubmit with edited lines/notes gets a new rev) |
| Assessment `completed`, no `quote_id`, has customer + site | `quote.from_assessment_propose` | `quote.assessment:<assessmentId>:<contentRev>` (book-backed line suggestions; note edits get a new rev) |
| Job `en_route` with live Routes ETA past scheduled window start (≥10m) | `en_route.notify_propose` | `en_route.notify:<jobId>:late<10\|20\|40>` (re-propose only when lateness crosses the next stage) |
| `draft` timesheet entries in a closed Monday-start pay week (last 4 weeks) | `timesheet.submit_propose` | `timesheet.submit:<memberId>:<weekStart>` |

Idempotency: the partial unique index `(organization_id, fingerprint) where status='pending'` turns a duplicate insert into 23505 (skipped). A fingerprint already `confirmed` or `rejected` is never re-proposed; `expired`/`superseded` do not block. Each created proposal also writes a `flow_events` row (`backoffice.proposal.created`, `entity_type=proposal`, `source=agent`). Expiries write `backoffice.proposal.expired`.

What Confirm does on the Exception desk (`src/lib/backoffice/confirm.ts`, claim → write → roll back to pending on failure, emits `backoffice.proposal.confirmed`):

| Proposal type | Confirm |
| --- | --- |
| `invoice.ready_propose` | Drafts the invoice via `createOrOpenInvoiceForJob` (links `jobs.invoice_id`); checks the row saved, else unlinks and stays pending. No customer contact. |
| `invoice.followup_propose` | Emails a past-due reminder (`invoice_followup`) through the notify bus → `/api/notify/email` → Resend. Email only; needs the customer-messages setting on. |
| `invoice.reply_triage` | Created by Resend inbound webhook (#14.2), not this worker. Confirm may pause reminders; never auto-replies. |
| `invoice.underbill_flag` | **No Confirm path** — Exception desk dismiss / Open invoice only. Never auto-adjusts money. |
| `quote.followup_propose` | Emails a quote follow-up (`quote_followup`), same path. |
| `quote.lines_propose` | Applies adds + keyed updates on a **draft** quote; refuses if status≠draft, `updatedAt` drifted, or any line still `needsPricing`; re-reads price-book cents at Confirm. Never sends the quote. |
| `quote.from_assessment_propose` | Creates a **draft** quote + book lines, writes `assessments.quote_id`; refuses if assessment not completed, `updatedAt` drifted, or already linked. Never sends the quote. |
| `en_route.notify_propose` | Emails an updated ETA (re-reads live Routes minutes). Requires customer email; **SMS waits Twilio** — Confirm never claims live SMS. |
| `timesheet.submit_propose` | Emails the tech a nudge (`timesheet_nudge`, internal). Never submits for them. |

### Optional OpenAI selection

When `OPENAI_API_KEY` is set on the worker, each sweep still loads the full candidate set (for expiry), then asks OpenAI which fingerprints to **create**. The model never emails, invoices, or mutates stock — it only chooses pending `backoffice_proposals`. Without a key, behavior is unchanged (create all candidates). Fingerprint / pending-unique rules still apply.

The service role bypasses RLS, so every tenant query filters by `organization_id`. The only cross-org reads are the org list and the global event stream.

## Local

```bash
cd workers
cp .env.example .env   # SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY (local: `supabase status -o env`)
npm ci
npm start              # loop
node index.js --once   # one event pass + one full sweep, then exit
```

Logs are JSON lines: `boot`, `sweep` / `event_sweep` (only when something changed), `full_sweep_done` totals, `*_failed` errors. With env missing the process logs `waiting_for_env` and stays up, so Render can redeploy once secrets are set.

## Env

| Key | Default | Notes |
| --- | --- | --- |
| `SUPABASE_URL` | — | Supabase → Project Settings → API |
| `SUPABASE_SERVICE_ROLE_KEY` | — | `service_role` secret. Never in the Next/Vercel app or git. |
| `WORKER_POLL_MS` | 15000 | Event lane interval |
| `WORKER_SWEEP_MS` | 900000 | Full sweep interval |
| `BACKOFFICE_UNINVOICED_GRACE_HOURS` | 2 | Wait after completion before proposing an invoice (per-visit billing drafts one on Complete) |
| `BACKOFFICE_LOOKBACK_DAYS` | 60 | Ignore completed jobs older than this |
| `BACKOFFICE_QUOTE_FOLLOWUP_DAYS` | 3 | First quote follow-up after N days |

Requires migration `20261211180000_backoffice_worker_runtime.sql` (adds `flow_events.seq`, `worker_cursors`, `backoffice_proposals.source`, `timesheet` skill).

## Deploy

Infra is declared in `/render.yaml` (Blueprint project **Proflow** → worker **proflow-worker**). Apply the migration first, then deploy. Check Logs for `full_sweep_done` with `failed: 0`.
