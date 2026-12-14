-- F4 inbound email + #14.2 dispute triage (AI layer plan).
-- Do NOT apply to hosted prod until Kabir OKs (house rule). Include in PR only.

-- Opaque Reply-To tokens: one shared inbound subdomain, token identifies org + entity (D12).
create table if not exists public.inbound_reply_tokens (
  id text primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  entity_type text not null
    check (entity_type in ('invoice', 'quote', 'customer')),
  entity_id text not null,
  customer_id text,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);

create unique index if not exists inbound_reply_tokens_org_entity_uniq
  on public.inbound_reply_tokens (organization_id, entity_type, entity_id);

create index if not exists inbound_reply_tokens_org_created_idx
  on public.inbound_reply_tokens (organization_id, created_at desc);

alter table public.inbound_reply_tokens enable row level security;

-- Office+ can read tokens for debugging; inserts via service role / server only.
create policy inbound_reply_tokens_select on public.inbound_reply_tokens
  for select to authenticated
  using (public.current_user_is_office_or_above(organization_id));

comment on table public.inbound_reply_tokens is
  'Reply-To local-part tokens for shared inbound subdomain (F4 / D12). Server writes only.';

-- Stored inbound emails (no AI in F4 itself — classification columns filled by #14.2).
create table if not exists public.inbound_messages (
  id text primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  provider text not null default 'resend',
  provider_message_id text,
  from_email text not null default '',
  from_name text not null default '',
  to_emails text[] not null default '{}',
  reply_token text,
  subject text not null default '',
  body_text text not null default '',
  body_html text,
  received_at timestamptz not null default now(),
  entity_type text
    check (entity_type is null or entity_type in ('invoice', 'quote', 'customer')),
  entity_id text,
  customer_id text,
  classification text
    check (
      classification is null
      or classification in (
        'paid_already',
        'dispute_amount',
        'dispute_work',
        'asks_for_copy',
        'promise_to_pay',
        'other'
      )
    ),
  classification_payload jsonb not null default '{}'::jsonb,
  ai_run_id text,
  proposal_id text,
  raw_meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- Idempotent webhook deliveries (Resend email_id).
create unique index if not exists inbound_messages_provider_msg_uniq
  on public.inbound_messages (provider, provider_message_id)
  where provider_message_id is not null;

create index if not exists inbound_messages_org_received_idx
  on public.inbound_messages (organization_id, received_at desc);

create index if not exists inbound_messages_org_entity_idx
  on public.inbound_messages (organization_id, entity_type, entity_id)
  where entity_id is not null;

alter table public.inbound_messages enable row level security;

create policy inbound_messages_select on public.inbound_messages
  for select to authenticated
  using (public.current_user_is_office_or_above(organization_id));

-- No insert/update for authenticated — webhook uses service role.

comment on table public.inbound_messages is
  'Inbound customer emails via Resend (F4). Bodies kept with the linked record (D11).';

-- D9: office can pause chase reminders after confirming a paid_already (etc.) proposal.
alter table public.invoices
  add column if not exists reminders_paused_at timestamptz;

alter table public.invoices
  add column if not exists reminders_paused_reason text;

comment on column public.invoices.reminders_paused_at is
  'When set, overdue chase sweeps skip this invoice until office resumes (never auto-set).';

-- Feature flag (default on globally; org override still works).
insert into public.feature_flags (key, organization_id, enabled, description)
select
  'ai_invoice_reply_triage',
  null,
  true,
  'Classify inbound invoice replies → Exception desk proposal (#14.2); never auto-pause'
where not exists (
  select 1
  from public.feature_flags f
  where f.key = 'ai_invoice_reply_triage'
    and f.organization_id is null
);
