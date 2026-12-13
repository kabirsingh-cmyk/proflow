-- QuickBooks pay link on invoices, and a per-org sync lock for webhooks.
--
--   invoices.qbo_invoice_link
--     QuickBooks' pay page for the customer (Invoice.InvoiceLink), read after
--     each push (src/lib/quickbooks/push.ts). Null when QuickBooks gives none
--     (online payments off for the invoice, or no customer email). Shown in
--     the invoice email and as "Pay online" in the customer portal.
--
--   quickbooks_connections.sync_started_at / sync_requested_at
--     QuickBooks webhooks (/api/integrations/quickbooks/webhook) and the
--     15-minute cron both sync an org; src/lib/quickbooks/org-sync.ts runs
--     one at a time per org. sync_started_at = the lock (a lease);
--     sync_requested_at = a change arrived, sync again.

alter table public.invoices
  add column if not exists qbo_invoice_link text;

alter table public.quickbooks_connections
  add column if not exists sync_started_at timestamptz,
  add column if not exists sync_requested_at timestamptz;
