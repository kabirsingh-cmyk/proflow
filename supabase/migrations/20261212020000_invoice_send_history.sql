-- Invoice send history parity with quotes (sent_via + activity log).
-- Needed so office send/resend history is durable across devices, not only
-- the browser notify log.

alter table public.invoices
  add column if not exists sent_via text
    check (sent_via is null or sent_via in ('sms', 'email'));

alter table public.invoices
  add column if not exists activity jsonb not null default '[]'::jsonb;

comment on column public.invoices.sent_via is
  'Last office send channel (email live Resend; sms stub until Twilio).';

comment on column public.invoices.activity is
  'Office-readable activity trail (created / sent / paid / void).';
