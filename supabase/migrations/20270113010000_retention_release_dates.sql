-- Retention release follow-up: issue and due dates.
-- bill_job_retention gains an optional issue date from the shop.
-- Due date follows the org's default payment terms.
-- Amount calculation is unchanged.
--
-- Do not apply to hosted Supabase unless asked.

drop function if exists public.bill_job_retention(text);

create or replace function public.bill_job_retention(
  p_job_id text,
  p_issue_date date default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_job public.jobs;
  v_draft public.invoices;
  v_still bigint;
  v_tax integer;
  v_number integer;
  v_invoice_number integer;
  v_floor integer;
  v_highest integer;
  v_id text;
  v_amount bigint;
  v_role text := coalesce(auth.role(), '');
  v_settings jsonb;
  v_issue date;
  v_due date;
  v_terms text;
  v_custom integer;
  v_tz text;
begin
  v_job := public.lock_job_retention(p_job_id);

  if v_role <> 'service_role' then
    if not public.current_user_is_office_or_above(v_job.organization_id) then
      raise exception 'Only owners, admins, or office can bill retention' using errcode = '42501';
    end if;
  end if;
  if v_job.kind is distinct from 'job' then
    raise exception 'Retention applies to jobs only' using errcode = '22023';
  end if;

  select * into v_draft
  from public.invoices
  where organization_id = v_job.organization_id
    and job_id = v_job.id
    and is_retention_release = true
    and status = 'draft'
  for update;

  if found then
    perform public.sync_release_draft(v_job.id);
    select * into v_draft from public.invoices where id = v_draft.id;
    return jsonb_build_object(
      'invoice', public.invoice_json_with_staff(v_draft),
      'created', false
    );
  end if;

  select f.still_to_bill_cents into v_still
  from public.job_retention_figures(v_job.organization_id, v_job.id) f;
  if coalesce(v_still, 0) <= 0 then
    raise exception 'Nothing left to release' using errcode = '22023';
  end if;
  if v_job.customer_id is null or v_job.customer_id = '' then
    raise exception 'Add a customer before billing retention' using errcode = '22023';
  end if;

  v_tax := public.job_held_invoice_tax_bps(v_job.organization_id, v_job.id);
  if v_tax is null then
    raise exception 'Nothing left to release' using errcode = '22023';
  end if;

  select settings into v_settings
  from public.organizations
  where id = v_job.organization_id;

  if p_issue_date is not null then
    v_issue := p_issue_date;
  else
    v_tz := nullif(btrim(coalesce(v_settings->>'timezone', '')), '');
    if v_tz is not null and exists (select 1 from pg_timezone_names where name = v_tz) then
      v_issue := (timezone(v_tz, now()))::date;
    else
      v_issue := (timezone('America/Los_Angeles', now()))::date;
    end if;
  end if;

  v_terms := coalesce(nullif(v_settings->>'paymentTerms', ''), 'net_7');
  begin
    v_custom := nullif(v_settings->>'customDueDays', '')::integer;
  exception
    when invalid_text_representation then
      v_custom := null;
  end;
  v_due := case v_terms
    when 'upon_receipt' then v_issue
    when 'net_15' then v_issue + 15
    when 'net_30' then v_issue + 30
    when 'custom' then v_issue + greatest(1, coalesce(v_custom, 1))
    when 'net_7' then v_issue + 7
    else v_issue + 7
  end;

  select coalesce(max(retention_release_number), 0) + 1
    into v_number
  from public.invoices
  where organization_id = v_job.organization_id
    and job_id = v_job.id
    and is_retention_release = true;

  perform pg_advisory_xact_lock(hashtextextended('create_invoice:' || v_job.organization_id::text, 0));

  select nullif(settings->>'nextInvoiceNumber', '')::integer into v_floor
  from public.organizations where id = v_job.organization_id;
  select max(number) into v_highest
  from public.invoices where organization_id = v_job.organization_id;
  v_invoice_number := greatest(coalesce(v_floor, 1), coalesce(v_highest, 0) + 1);

  v_id := 'inv-rel-' || replace(gen_random_uuid()::text, '-', '');
  v_amount := public.retention_release_amount_cents(v_still, 'percent', 10000, null);

  insert into public.invoices (
    id, organization_id, number, customer_id, site_id, job_id, status,
    issue_date, due_date, line_items, tax_rate_bps, memo,
    retention_bps, retention_snapshotted, is_retention_release,
    retention_release_basis, retention_release_bps, retention_release_cents,
    retention_release_number, created_at, updated_at
  ) values (
    v_id,
    v_job.organization_id,
    v_invoice_number,
    v_job.customer_id,
    v_job.site_id,
    v_job.id,
    'draft',
    v_issue,
    v_due,
    public.release_line_json(v_id, v_number, v_job.title, v_amount),
    v_tax,
    '',
    0,
    true,
    true,
    'percent',
    10000,
    null,
    v_number,
    now(),
    now()
  )
  returning * into v_draft;

  -- invoices_ensure_staff_row already inserted the staff row.
  insert into public.invoice_staff (invoice_id, organization_id, notes, activity)
  values (
    v_draft.id,
    v_job.organization_id,
    '',
    jsonb_build_array(jsonb_build_object(
      'id', 'iact-' || v_draft.id,
      'at', now(),
      'label', 'Retention release draft'
    ))
  )
  on conflict (invoice_id) do update
  set activity = excluded.activity,
      updated_at = now();

  return jsonb_build_object(
    'invoice', public.invoice_json_with_staff(v_draft),
    'created', true
  );
exception
  when unique_violation then
    select * into v_draft
    from public.invoices
    where organization_id = v_job.organization_id
      and job_id = p_job_id
      and is_retention_release = true
      and status = 'draft'
    limit 1;
    if not found then
      raise;
    end if;
    return jsonb_build_object(
      'invoice', public.invoice_json_with_staff(v_draft),
      'created', false
    );
end;
$$;

revoke all on function public.bill_job_retention(text, date) from public, anon;
grant execute on function public.bill_job_retention(text, date) to authenticated, service_role;
