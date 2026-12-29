-- One live work invoice per visit on a job.
-- A later visit on the same job can get its own invoice once the earlier
-- invoice was sent or paid. Callers that pass no visit_index keep the old
-- one-invoice-per-job behavior.
--
-- Apply this before the matching app deploy. Do not apply it from the app,
-- and do not apply it to a live database from this change.

alter table public.invoices
  add column if not exists visit_index integer not null default 1;

alter table public.invoices
  drop constraint if exists invoices_visit_index_range;
alter table public.invoices
  add constraint invoices_visit_index_range
  check (visit_index >= 1 and visit_index <= 5);

drop index if exists public.invoices_one_live_per_job;
create unique index if not exists invoices_one_live_per_visit
  on public.invoices (organization_id, job_id, visit_index)
  where job_id is not null
    and status <> 'void'
    and change_order_id is null
    and not is_retention_release;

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
  v_lines jsonb;
  v_visit integer := nullif(p_invoice->>'visit_index', '')::integer;
  v_job_row public.jobs;
  v_slot_invoice text;
begin
  if v_org is null then
    raise exception 'organization_id is required' using errcode = '22023';
  end if;
  if not public.current_user_is_office_or_above(v_org) then
    raise exception 'Only office staff can create invoices' using errcode = '42501';
  end if;

  -- Job row before the invoice-number lock, matching bill and send.
  if v_job is not null then
    v_job_row := public.lock_job_retention(v_job);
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
      return jsonb_build_object(
        'invoice', public.invoice_json_with_staff(v_existing),
        'created', false
      );
    end if;
  elsif v_job is not null and v_visit > 1 then
    if v_visit <> coalesce(v_job_row.current_visit_index, 1) then
      raise exception 'Only the current visit can be invoiced' using errcode = '22023';
    end if;
    select nullif(v->>'invoiceId', '') into v_slot_invoice
    from jsonb_array_elements(
      case when jsonb_typeof(v_job_row.visits) = 'array' then v_job_row.visits else '[]'::jsonb end
    ) v
    where v->>'index' = v_visit::text
    limit 1;

    -- The invoice already covering this visit, else an unpaid draft that
    -- should take the new work.
    select * into v_existing
    from public.invoices
    where organization_id = v_org
      and job_id = v_job
      and status <> 'void'
      and change_order_id is null
      and is_retention_release = false
      and (
        visit_index = v_visit
        or id = v_job_row.invoice_id
        or id = v_slot_invoice
        or exists (
          select 1 from jsonb_array_elements(
            case when jsonb_typeof(line_items) = 'array' then line_items else '[]'::jsonb end
          ) l
          where starts_with(l->>'id', 'visit-' || v_visit || '-')
        )
        or (status = 'draft' and coalesce(amount_paid_cents, 0) = 0)
      )
    order by
      (status = 'draft' and coalesce(amount_paid_cents, 0) = 0
        and visit_index <> v_visit
        and id is distinct from v_job_row.invoice_id
        and id is distinct from v_slot_invoice),
      visit_index desc
    limit 1;
    if found then
      if v_existing.visit_index = v_visit
        or v_existing.id = v_job_row.invoice_id
        or v_existing.id = v_slot_invoice
        or exists (
          select 1 from jsonb_array_elements(
            case when jsonb_typeof(v_existing.line_items) = 'array' then v_existing.line_items else '[]'::jsonb end
          ) l
          where starts_with(l->>'id', 'visit-' || v_visit || '-')
        )
      then
        update public.jobs
        set invoice_id = v_existing.id
        where id = v_job and organization_id = v_org
          and invoice_id is distinct from v_existing.id;
      end if;
      return jsonb_build_object(
        'invoice', public.invoice_json_with_staff(v_existing),
        'created', false
      );
    end if;
  elsif v_job is not null then
    select * into v_existing
    from public.invoices
    where organization_id = v_org
      and job_id = v_job
      and status <> 'void'
      and change_order_id is null
      and is_retention_release = false
    order by (id = v_job_row.invoice_id) desc nulls last, created_at
    limit 1;
    if found then
      update public.jobs
      set invoice_id = v_existing.id
      where id = v_job and organization_id = v_org
        and invoice_id is distinct from v_existing.id;
      return jsonb_build_object(
        'invoice', public.invoice_json_with_staff(v_existing),
        'created', false
      );
    end if;
  end if;

  select nullif(settings->>'nextInvoiceNumber', '')::integer into v_floor
  from public.organizations where id = v_org;
  select max(number) into v_highest
  from public.invoices where organization_id = v_org;

  v_lines := public.invoice_lines_without_retention(coalesce(p_invoice->'line_items', '[]'::jsonb));

  insert into public.invoices (
    id, organization_id, number, customer_id, site_id, job_id, change_order_id, status,
    issue_date, due_date, line_items, tax_rate_bps, memo,
    sent_via, sent_at, paid_at, payment_method, payment_intent_id,
    created_at, updated_at, visit_index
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
    v_lines,
    coalesce((p_invoice->>'tax_rate_bps')::integer, 0),
    coalesce(p_invoice->>'memo', ''),
    nullif(p_invoice->>'sent_via', ''),
    (p_invoice->>'sent_at')::timestamptz,
    (p_invoice->>'paid_at')::timestamptz,
    nullif(p_invoice->>'payment_method', ''),
    nullif(p_invoice->>'payment_intent_id', ''),
    coalesce((p_invoice->>'created_at')::timestamptz, now()),
    coalesce((p_invoice->>'updated_at')::timestamptz, now()),
    case when v_job is not null and v_change_order is null and v_visit > 1 then v_visit else 1 end
  )
  returning * into v_row;

  insert into public.invoice_staff (
    invoice_id, organization_id, notes, activity, reminders_paused_reason
  ) values (
    v_row.id,
    v_org,
    coalesce(p_invoice->>'notes', ''),
    coalesce(p_invoice->'activity', '[]'::jsonb),
    nullif(p_invoice->>'reminders_paused_reason', '')
  )
  on conflict (invoice_id) do update
  set
    notes = excluded.notes,
    activity = excluded.activity,
    reminders_paused_reason = excluded.reminders_paused_reason,
    updated_at = now();

  if v_job is not null and v_change_order is null then
    update public.jobs
    set invoice_id = v_row.id
    where id = v_job and organization_id = v_org;
  end if;

  perform public.recalc_invoice_retention(v_row.id);
  select * into v_row from public.invoices where id = v_row.id;

  return jsonb_build_object(
    'invoice', public.invoice_json_with_staff(v_row),
    'created', true
  );
end;
$$;

revoke all on function public.create_invoice(jsonb) from public, anon;
grant execute on function public.create_invoice(jsonb) to authenticated;

-- Moving on to a later visit starts that visit without an invoice. Charges
-- already on a live invoice stay behind; unbilled charges carry over.
-- This also covers techs, whose saves cannot clear either field.
create or replace function public.jobs_start_later_visit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.current_visit_index <= old.current_visit_index or old.invoice_id is null then
    return new;
  end if;
  if exists (
    select 1 from public.invoices
    where id = old.invoice_id and organization_id = old.organization_id and status <> 'void'
  ) then
    new.charges := coalesce((
      select jsonb_agg(c order by n)
      from jsonb_array_elements(
        case when jsonb_typeof(new.charges) = 'array' then new.charges else '[]'::jsonb end
      ) with ordinality as x(c, n)
      where not exists (
        select 1 from jsonb_array_elements(
          case when jsonb_typeof(old.charges) = 'array' then old.charges else '[]'::jsonb end
        ) o
        where o->>'id' = c->>'id'
      )
    ), '[]'::jsonb);
  end if;
  if new.invoice_id is not distinct from old.invoice_id then
    new.invoice_id := null;
  end if;
  return new;
end;
$$;

revoke all on function public.jobs_start_later_visit() from public, anon, authenticated;

drop trigger if exists jobs_start_later_visit on public.jobs;
create trigger jobs_start_later_visit
  before update of current_visit_index on public.jobs
  for each row execute function public.jobs_start_later_visit();
