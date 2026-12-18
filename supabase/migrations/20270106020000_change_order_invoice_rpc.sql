-- Portal change-order approval writes with the service role, which has no
-- office auth.uid(), so create_invoice refuses. This function keeps invoice
-- numbering in the database: the same advisory lock and nextInvoiceNumber
-- floor as create_invoice. Granted to service_role only.
--
-- Apply after 20270106010000_job_change_orders.sql. Do not apply to hosted
-- Supabase until asked.

create or replace function public.create_change_order_invoice(p_invoice jsonb)
returns jsonb
language plpgsql
security definer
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
  v_quote public.quotes;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Only the service role can create a change-order invoice'
      using errcode = '42501';
  end if;
  if v_org is null then
    raise exception 'organization_id is required' using errcode = '22023';
  end if;
  if v_change_order is null or v_job is null then
    raise exception 'change_order_id and job_id are required' using errcode = '22023';
  end if;

  select * into v_quote
  from public.quotes
  where id = v_change_order
    and organization_id = v_org;
  if not found
    or v_quote.kind <> 'change_order'
    or v_quote.status <> 'accepted'
    or v_quote.job_id is distinct from v_job
  then
    raise exception 'Change order is not an accepted change order on this job'
      using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('create_invoice:' || v_org::text, 0));

  select * into v_existing
  from public.invoices
  where organization_id = v_org
    and change_order_id = v_change_order
    and status <> 'void'
  limit 1;
  if found then
    return jsonb_build_object('invoice', to_jsonb(v_existing), 'created', false);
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
    'draft',
    (p_invoice->>'issue_date')::date,
    (p_invoice->>'due_date')::date,
    coalesce(p_invoice->'line_items', '[]'::jsonb),
    coalesce((p_invoice->>'tax_rate_bps')::integer, 0),
    coalesce(p_invoice->>'notes', ''),
    coalesce(p_invoice->>'memo', ''),
    null,
    null,
    null,
    null,
    null,
    coalesce(p_invoice->'activity', '[]'::jsonb),
    coalesce((p_invoice->>'created_at')::timestamptz, now()),
    coalesce((p_invoice->>'updated_at')::timestamptz, now())
  )
  returning * into v_row;

  return jsonb_build_object('invoice', to_jsonb(v_row), 'created', true);
end;
$$;

revoke all on function public.create_change_order_invoice(jsonb) from public, anon, authenticated;
grant execute on function public.create_change_order_invoice(jsonb) to service_role;
