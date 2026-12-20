-- Retention release migration checks.
-- Run after 20270115010000_void_frozen_release.sql on a scratch database.
-- Do not run against hosted Proflow. The script rolls back.
--
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/retention_release.sql
--
-- Expect: NOTICE PASS retention release migration checks

begin;

select set_config('request.jwt.claim.role', 'service_role', true);

do $$
declare
  v_org uuid := gen_random_uuid();
  v_customer text := 'cus-rel-check';
  v_job text := 'job-rel-check';
  v_work text := 'inv-rel-check-work';
  v_bill jsonb;
  v_release text;
  v_version bigint;
  v_status text;
  v_staff integer;
  v_msg text;
  v_reuse text;
  v_issue date;
  v_due date;
  v_frozen bigint;
  v_after bigint;
  v_marked jsonb;
  v_lines jsonb;
  v_second text;
  v_voided jsonb;
  v_frozen_at timestamptz;
begin
  insert into public.organizations (id, name, slug, settings)
  values (
    v_org,
    'Release check',
    'release-check-' || substr(v_org::text, 1, 8),
    jsonb_build_object('paymentTerms', 'net_30', 'timezone', 'America/Los_Angeles')
  );

  insert into public.customers (id, organization_id, company_name)
  values (v_customer, v_org, 'Release check');

  insert into public.jobs (id, organization_id, kind, title, customer_id, date, retention_bps)
  values (v_job, v_org, 'job', 'Lobby RTU', v_customer, current_date, 1000);

  insert into public.invoices (
    id, organization_id, number, customer_id, job_id, status,
    issue_date, due_date, line_items, tax_rate_bps,
    retention_bps, retention_snapshotted
  ) values (
    v_work, v_org, 1, v_customer, v_job, 'sent',
    current_date, current_date + 7,
    jsonb_build_array(
      jsonb_build_object('id', 'line-work', 'description', 'Work', 'quantity', 1, 'unitCents', 100000),
      jsonb_build_object('id', 'line-ret', 'description', 'Retention', 'quantity', 1, 'unitCents', -10000, 'isRetention', true)
    ),
    875, 1000, true
  );

  -- A release can be billed beside the live work invoice.
  v_bill := public.bill_job_retention(v_job, date '2026-12-19');
  if coalesce((v_bill->>'created')::boolean, false) is not true then
    raise exception 'bill_job_retention did not create a release';
  end if;
  v_release := v_bill->'invoice'->>'id';

  select issue_date, due_date into v_issue, v_due
  from public.invoices where id = v_release;
  if v_issue is distinct from date '2026-12-19' or v_due is distinct from date '2027-01-18' then
    raise exception 'release dates were % / %, expected 2026-12-19 / 2027-01-18', v_issue, v_due;
  end if;

  select count(*) into v_staff from public.invoice_staff where invoice_id = v_release;
  if v_staff <> 1 then
    raise exception 'expected one staff row, found %', v_staff;
  end if;

  select id into v_reuse
  from public.invoices
  where organization_id = v_org
    and job_id = v_job
    and status <> 'void'
    and change_order_id is null
    and is_retention_release = false
  order by created_at
  limit 1;
  if v_reuse is distinct from v_work then
    raise exception 'live work invoice lookup returned %', v_reuse;
  end if;

  begin
    perform public.set_retention_release_basis(v_release, 'percent', 0, null, null);
    raise exception 'invalid release percent was accepted';
  exception
    when sqlstate '22023' then
      get stacked diagnostics v_msg = message_text;
      if v_msg is distinct from 'Release percent must be between 0.01% and 100%' then
        raise exception 'unexpected percent message: %', v_msg;
      end if;
  end;

  select version into v_version from public.invoices where id = v_release;
  begin
    perform public.save_invoice_with_retention(
      v_release,
      v_version,
      jsonb_build_object('status', 'sent'),
      false
    );
    raise exception 'draft release was marked sent by save';
  exception
    when sqlstate '22023' then
      get stacked diagnostics v_msg = message_text;
      if v_msg is distinct from 'Send a retention release through the invoice send' then
        raise exception 'unexpected send refusal: %', v_msg;
      end if;
  end;

  select status into v_status from public.invoices where id = v_release;
  if v_status is distinct from 'draft' then
    raise exception 'release status became %', v_status;
  end if;

  -- Leave Still to bill so a second draft can be billed after this send.
  perform public.set_retention_release_basis(v_release, 'percent', 5000, null, null);

  perform public.prepare_release_send(v_release);
  select version into v_frozen from public.invoices where id = v_release;

  -- QuickBooks bookkeeping bumps version and leaves the frozen lines and tax.
  update public.invoices
  set qbo_push_state = 'pending',
      qbo_invoice_id = 'qb-rel-check'
  where id = v_release;
  select version into v_after from public.invoices where id = v_release;
  if v_after is not distinct from v_frozen then
    raise exception 'qbo update did not bump version';
  end if;

  v_marked := public.mark_invoice_sent_with_retention(v_release, v_after, now(), 'email');
  select status into v_status from public.invoices where id = v_release;
  if v_marked is null or v_status is distinct from 'sent' then
    raise exception 'release stayed % after a QuickBooks version bump', v_status;
  end if;

  v_bill := public.bill_job_retention(v_job, date '2026-12-19');
  v_second := v_bill->'invoice'->>'id';
  if v_second is null or v_second = v_release then
    raise exception 'second release was not billed';
  end if;
  perform public.prepare_release_send(v_second);
  select line_items into v_lines from public.invoices where id = v_second;
  update public.invoices
  set line_items = jsonb_set(v_lines, '{0,unitCents}', '1')
  where id = v_second;
  select version into v_after from public.invoices where id = v_second;
  begin
    perform public.mark_invoice_sent_with_retention(v_second, v_after, now(), 'email');
    raise exception 'changed release lines were marked sent';
  exception
    when sqlstate '22023' then
      get stacked diagnostics v_msg = message_text;
      if v_msg is distinct from 'This release changed after it was prepared to send' then
        raise exception 'unexpected line-change message: %', v_msg;
      end if;
  end;
  select status into v_status from public.invoices where id = v_second;
  if v_status is distinct from 'draft' then
    raise exception 'changed release became %', v_status;
  end if;

  -- A send still inside the claim window cannot be voided.
  update public.invoices
  set send_started_at = now()
  where id = v_second;
  select version into v_after from public.invoices where id = v_second;
  begin
    perform public.save_invoice_with_retention(
      v_second,
      v_after,
      jsonb_build_object('status', 'void'),
      false
    );
    raise exception 'frozen release was voided while a send was in flight';
  exception
    when sqlstate '22023' then
      get stacked diagnostics v_msg = message_text;
      if v_msg is distinct from 'This release is being sent' then
        raise exception 'unexpected in-flight void refusal: %', v_msg;
      end if;
  end;
  select status, retention_release_frozen_at
    into v_status, v_frozen_at
  from public.invoices where id = v_second;
  if v_status is distinct from 'draft' or v_frozen_at is null then
    raise exception 'in-flight void changed the frozen draft';
  end if;

  -- A claim older than the send route window can be voided, and the freeze clears.
  update public.invoices
  set send_started_at = now() - interval '3 minutes'
  where id = v_second;
  select version into v_after from public.invoices where id = v_second;
  v_voided := public.save_invoice_with_retention(
    v_second,
    v_after,
    jsonb_build_object('status', 'void'),
    false
  );
  select status, retention_release_frozen_at
    into v_status, v_frozen_at
  from public.invoices where id = v_second;
  if v_voided is null
    or v_status is distinct from 'void'
    or v_frozen_at is not null
  then
    raise exception 'stale frozen release stayed % with freeze %', v_status, v_frozen_at;
  end if;
  if exists (
    select 1 from public.invoices
    where id = v_second
      and (
        retention_release_frozen_version is not null
        or retention_release_frozen_lines is not null
        or retention_release_frozen_tax_bps is not null
        or retention_release_frozen_tax_cents is not null
      )
  ) then
    raise exception 'void left a frozen release field set';
  end if;

  raise notice 'PASS retention release migration checks';
end
$$;

rollback;
