-- Invoice sends move to the server, one at a time per invoice.
--
-- POST /api/invoices/[id]/send claims the invoice by setting send_started_at
-- (only if it is empty or older than 2 minutes — a crashed send can't block
-- the invoice forever), sends the email, then marks the invoice sent and
-- clears the claim. A second click, tab or office user hitting Send while the
-- first is in flight finds the claim taken and gets "already sending"
-- instead of a second email to the customer.
--
-- Browser saves never write this column (invoiceToRow leaves it out), so the
-- claim can't be overwritten by an open edit form.

alter table public.invoices
  add column if not exists send_started_at timestamptz;
