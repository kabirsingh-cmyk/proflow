-- Outbound SMS delivery tracking.
--
-- Each Twilio send gets a row before the provider call so a StatusCallback
-- can attach delivered or failed, plus the Twilio error code.
-- Message bodies are not stored.
--
-- Apply this migration on hosted Supabase after the pull request is merged.
-- Do not treat a code deploy as having created the table.

create table if not exists public.sms_deliveries (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  kind text not null,
  entity_id text not null,
  twilio_sid text,
  status text not null default 'queued',
  twilio_status text,
  error_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint sms_deliveries_kind_check check (
    kind in (
      'visit_reminder',
      'en_route',
      'invoice_due',
      'invoice_sent',
      'quote_sent',
      'service_report'
    )
  ),
  constraint sms_deliveries_status_check check (
    status in ('queued', 'sent', 'delivered', 'failed')
  ),
  constraint sms_deliveries_entity_id_check check (
    length(trim(entity_id)) > 0
  )
);

create unique index if not exists sms_deliveries_twilio_sid_key
  on public.sms_deliveries (twilio_sid)
  where twilio_sid is not null;

create index if not exists sms_deliveries_org_entity_idx
  on public.sms_deliveries (organization_id, entity_id, updated_at desc);

create index if not exists sms_deliveries_org_failed_idx
  on public.sms_deliveries (organization_id, entity_id)
  where status = 'failed';

alter table public.sms_deliveries enable row level security;

revoke all on table public.sms_deliveries from public, anon, authenticated;

grant select on table public.sms_deliveries to authenticated;

drop policy if exists sms_deliveries_office_select on public.sms_deliveries;
create policy sms_deliveries_office_select on public.sms_deliveries
  for select to authenticated
  using (public.current_user_is_office_or_above(organization_id));

comment on table public.sms_deliveries is
  'Outbound SMS delivery status from Twilio StatusCallback. Message text is not stored.';

comment on column public.sms_deliveries.error_code is
  'Twilio ErrorCode when the carrier failed or undelivered the text.';
