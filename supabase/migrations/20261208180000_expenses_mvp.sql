-- Expenses MVP: receipt OCR ledger (Document AI → vendor/date/total/lines).
-- Full QuickBooks Purchase/Bill push is intentionally stubbed (qbo_sync_status).

create table if not exists public.expenses (
  id text primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  vendor text not null default '',
  expense_date date,
  total_cents integer not null default 0,
  currency text not null default 'USD',
  category text not null default '',
  line_hints jsonb not null default '[]'::jsonb,
  receipt_mime text,
  receipt_name text,
  raw_entities jsonb,
  job_id text references public.jobs (id) on delete set null,
  status text not null default 'saved'
    check (status in ('draft', 'saved', 'void')),
  qbo_sync_status text not null default 'unlinked'
    check (qbo_sync_status in ('unlinked', 'stubbed', 'synced')),
  qbo_txn_id text,
  notes text not null default '',
  created_by_name text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists expenses_org_idx
  on public.expenses (organization_id);

create index if not exists expenses_org_date_idx
  on public.expenses (organization_id, expense_date desc nulls last);

create index if not exists expenses_job_idx
  on public.expenses (job_id);

create trigger expenses_set_updated_at
  before update on public.expenses
  for each row execute function public.set_updated_at();

alter table public.expenses enable row level security;

create policy expenses_all on public.expenses
  for all to authenticated
  using (organization_id in (select public.current_user_org_ids()))
  with check (organization_id in (select public.current_user_org_ids()));

comment on table public.expenses is
  'Supplier/parts receipts from Document AI OCR. Job attach optional; QBO push stubbed.';
