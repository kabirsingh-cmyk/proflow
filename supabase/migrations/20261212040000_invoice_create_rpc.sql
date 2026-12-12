-- Invoice creation moves to the database.
--
-- Before: the browser picked the invoice number from its own copy of the
-- settings + invoice list and saved the row fire-and-forget. Two office users
-- drafting at once could pick the same number (insert then failed on the
-- per-org unique constraint), and two users invoicing the same job could each
-- create an invoice for it.
--
-- create_invoice() runs as the caller (RLS applies: office+ to insert), takes
-- a per-org transaction lock, then:
--   * if the job already has a live (non-void) invoice, returns that one;
--   * otherwise assigns number = max(settings.nextInvoiceNumber, highest + 1),
--     inserts the row, and links jobs.invoice_id.
-- Returns { invoice: <row>, created: bool }.

-- Backstop for the job dedupe: at most one live invoice per job.
-- (Checked on prod 2026-12-12: no existing duplicates.)
create unique index if not exists invoices_one_live_per_job
  on public.invoices (organization_id, job_id)
  where job_id is not null and status <> 'void';

create or replace function public.create_invoice(p_invoice jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_org uuid := (p_invoice->>'organization_id')::uuid;
  v_job text := nullif(p_invoice->>'job_id', '');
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

  -- Serialises numbering and the per-job check for this org only.
  perform pg_advisory_xact_lock(hashtextextended('create_invoice:' || v_org::text, 0));

  if v_job is not null then
    select * into v_existing
    from public.invoices
    where organization_id = v_org and job_id = v_job and status <> 'void'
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
    id, organization_id, number, customer_id, site_id, job_id, status,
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

  if v_job is not null then
    update public.jobs
    set invoice_id = v_row.id
    where id = v_job and organization_id = v_org;
  end if;

  return jsonb_build_object('invoice', to_jsonb(v_row), 'created', true);
end;
$$;

revoke all on function public.create_invoice(jsonb) from public, anon;
grant execute on function public.create_invoice(jsonb) to authenticated;
