-- Change orders on a job.
--
-- A change order is a quotes row with kind = 'change_order', job_id set to the
-- job, and parent_quote_id set to the job's original accepted quote (null when
-- the job never had a quote). Existing quotes stay kind = 'quote'.
-- change_order_number is per job (1, 2, …) and is shown as CO-1, CO-2.
--
-- Job price lines and invoice line items stay jsonb. Each copied line carries
-- changeOrderId so approving the same change order twice cannot add it twice.
-- invoices.change_order_id marks a separate invoice created when the job's
-- invoice was already sent or paid. The original job invoice stays the one
-- live invoice with change_order_id null.
--
-- Apply this migration BEFORE merge and before deploying the app.
-- quoteToRow writes quotes.kind, job_id, parent_quote_id, and
-- change_order_number on every quote save. Do not apply this to hosted
-- Supabase until asked.

alter table public.quotes
  add column if not exists kind text not null default 'quote';

alter table public.quotes
  drop constraint if exists quotes_kind_check;

alter table public.quotes
  add constraint quotes_kind_check
  check (kind in ('quote', 'change_order'));

alter table public.quotes
  add column if not exists job_id text;

alter table public.quotes
  add column if not exists parent_quote_id text;

alter table public.quotes
  add column if not exists change_order_number integer;

alter table public.quotes
  drop constraint if exists quotes_change_order_shape_check;

alter table public.quotes
  add constraint quotes_change_order_shape_check
  check (
    (
      kind = 'quote'
      and job_id is null
      and parent_quote_id is null
      and change_order_number is null
    )
    or (
      kind = 'change_order'
      and job_id is not null
      and change_order_number is not null
      and change_order_number >= 1
    )
  );

create unique index if not exists quotes_change_order_number_per_job
  on public.quotes (organization_id, job_id, change_order_number)
  where kind = 'change_order';

create index if not exists quotes_job_id_idx
  on public.quotes (organization_id, job_id)
  where job_id is not null;

comment on column public.quotes.kind is
  'quote, or change_order for a mid-job scope change.';
comment on column public.quotes.job_id is
  'Job this change order belongs to. Null on ordinary quotes.';
comment on column public.quotes.parent_quote_id is
  'Original accepted quote for the job. Null when the job never had a quote.';
comment on column public.quotes.change_order_number is
  'Per-job sequence: 1 is CO-1. Null on ordinary quotes.';

-- RLS stays the quotes policies already in place (office+ writes, org reads,
-- portal reads its own customer's quotes). No new quotes policies.

alter table public.jobs
  add column if not exists activity jsonb not null default '[]'::jsonb;

comment on column public.jobs.activity is
  'Job activity entries. Change-order approval appends here.';

alter table public.invoices
  add column if not exists change_order_id text;

create index if not exists invoices_change_order_id_idx
  on public.invoices (organization_id, change_order_id)
  where change_order_id is not null;

comment on column public.invoices.change_order_id is
  'Set when this invoice bills one approved change order after the job invoice was already sent or paid.';

-- One live primary invoice per job. Change-order invoices are separate.
drop index if exists public.invoices_one_live_per_job;

create unique index if not exists invoices_one_live_per_job
  on public.invoices (organization_id, job_id)
  where job_id is not null
    and status <> 'void'
    and change_order_id is null;

create unique index if not exists invoices_one_live_per_change_order
  on public.invoices (organization_id, change_order_id)
  where change_order_id is not null
    and status <> 'void';

-- Primary job invoices still reuse the live invoice (change_order_id null).
-- A change-order invoice is inserted even when the job already has an invoice,
-- and it does not replace jobs.invoice_id.
create or replace function public.create_invoice(p_invoice jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_org uuid := (p_invoice->>'organization_id')::uuid;
  v_job text := nullif(p_invoice->>'job_id', '');
  v_change_order text := nullif(p_invoice->>'change_order_id', '');
  v_existing public.invoices;
  v_row public.invoices;
  v_floor integer;
  v_highest integer;
begin
  if v_org is null then
    raise exception 'organization_id is required' using errcode = '22023';
  end if;
  if not public.current_user_is_office_or_above(v_org) then
    raise exception 'Only office staff can create invoices' using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('create_invoice:' || v_org::text, 0));

  if v_change_order is not null then
    select * into v_existing
    from public.invoices
    where organization_id = v_org
      and change_order_id = v_change_order
      and status <> 'void'
    limit 1;
    if found then
      return jsonb_build_object('invoice', to_jsonb(v_existing), 'created', false);
    end if;
  elsif v_job is not null then
    select * into v_existing
    from public.invoices
    where organization_id = v_org
      and job_id = v_job
      and status <> 'void'
      and change_order_id is null
    order by created_at
    limit 1;
    if found then
      update public.jobs
      set invoice_id = v_existing.id
      where id = v_job and organization_id = v_org
        and invoice_id is distinct from v_existing.id;
      return jsonb_build_object('invoice', to_jsonb(v_existing), 'created', false);
    end if;
  end if;

  select nullif(settings->>'nextInvoiceNumber', '')::integer into v_floor
  from public.organizations where id = v_org;
  select max(number) into v_highest
  from public.invoices where organization_id = v_org;

  insert into public.invoices (
    id, organization_id, number, customer_id, site_id, job_id, change_order_id, status,
    issue_date, due_date, line_items, tax_rate_bps, notes, memo,
    sent_via, sent_at, paid_at, payment_method, payment_intent_id, activity,
    created_at, updated_at
  ) values (
    p_invoice->>'id',
    v_org,
    greatest(coalesce(v_floor, 1), coalesce(v_highest, 0) + 1),
    coalesce(p_invoice->>'customer_id', ''),
    nullif(p_invoice->>'site_id', ''),
    v_job,
    v_change_order,
    coalesce(p_invoice->>'status', 'draft'),
    (p_invoice->>'issue_date')::date,
    (p_invoice->>'due_date')::date,
    coalesce(p_invoice->'line_items', '[]'::jsonb),
    coalesce((p_invoice->>'tax_rate_bps')::integer, 0),
    coalesce(p_invoice->>'notes', ''),
    coalesce(p_invoice->>'memo', ''),
    nullif(p_invoice->>'sent_via', ''),
    (p_invoice->>'sent_at')::timestamptz,
    (p_invoice->>'paid_at')::timestamptz,
    nullif(p_invoice->>'payment_method', ''),
    nullif(p_invoice->>'payment_intent_id', ''),
    coalesce(p_invoice->'activity', '[]'::jsonb),
    coalesce((p_invoice->>'created_at')::timestamptz, now()),
    coalesce((p_invoice->>'updated_at')::timestamptz, now())
  )
  returning * into v_row;

  if v_job is not null and v_change_order is null then
    update public.jobs
    set invoice_id = v_row.id
    where id = v_job and organization_id = v_org;
  end if;

  return jsonb_build_object('invoice', to_jsonb(v_row), 'created', true);
end;
$$;

revoke all on function public.create_invoice(jsonb) from public, anon;
grant execute on function public.create_invoice(jsonb) to authenticated;
