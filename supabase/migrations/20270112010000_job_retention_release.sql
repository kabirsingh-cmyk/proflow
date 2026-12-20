-- Slice 3b: rolling retention release.
-- Office bills held retention as one draft release invoice per job.
-- Drafts recalculate from Still to bill. Sending freezes the amount.
--
-- Do not apply to hosted Supabase unless asked.
-- QuickBooks retention mapping stays in a later slice.

-- Numbering -----------------------------------------------------------------

alter table public.invoices
  add column if not exists retention_release_number integer;

alter table public.invoices
  drop constraint if exists invoices_retention_release_number_positive;
alter table public.invoices
  add constraint invoices_retention_release_number_positive
  check (retention_release_number is null or retention_release_number > 0);

alter table public.invoices
  drop constraint if exists invoices_retention_release_needs_job;
alter table public.invoices
  add constraint invoices_retention_release_needs_job
  check (not is_retention_release or job_id is not null);

-- At most one draft release per job.
create unique index if not exists invoices_one_draft_retention_release
  on public.invoices (job_id)
  where is_retention_release and status = 'draft';

-- Release numbers are unique on a job, including voided releases.
create unique index if not exists invoices_retention_release_number_job
  on public.invoices (job_id, retention_release_number)
  where is_retention_release and retention_release_number is not null;

-- One live work invoice per job. A retention release is a separate invoice.
drop index if exists public.invoices_one_live_per_job;
create unique index if not exists invoices_one_live_per_job
  on public.invoices (organization_id, job_id)
  where job_id is not null
    and status <> 'void'
    and change_order_id is null
    and not is_retention_release;

-- Set before the customer message. While set, the draft line and tax stay put.
alter table public.invoices
  add column if not exists retention_release_frozen_at timestamptz;
alter table public.invoices
  add column if not exists retention_release_frozen_version bigint;
alter table public.invoices
  add column if not exists retention_release_frozen_lines jsonb;
alter table public.invoices
  add column if not exists retention_release_frozen_tax_bps integer;
alter table public.invoices
  add column if not exists retention_release_frozen_tax_cents integer;

-- Line amount on a release invoice (positive cents). -------------------------

create or replace function public.invoice_release_billed_cents(p_lines jsonb)
returns bigint
language sql
immutable
set search_path = public
as $$
  select greatest(
    0,
    coalesce(sum(public.invoice_line_cents(l)), 0)
  )::bigint
  from jsonb_array_elements(
    case when jsonb_typeof(p_lines) = 'array' then p_lines else '[]'::jsonb end
  ) l
  where coalesce((l->>'isRetentionRelease')::boolean, false);
$$;

create or replace function public.retention_release_amount_cents(
  p_still bigint,
  p_basis text,
  p_bps integer,
  p_fixed integer
)
returns bigint
language plpgsql
immutable
set search_path = public
as $$
declare
  v_amount bigint;
begin
  if p_still is null or p_still <= 0 then
    return 0;
  end if;
  if p_basis = 'fixed' then
    if p_fixed is null or p_fixed <= 0 then
      return 0;
    end if;
    return least(p_fixed::bigint, p_still);
  end if;
  -- Percent of Still to bill. 100%, or a rounded amount that meets Still to
  -- bill, takes the remainder exactly.
  if p_bps is null or p_bps < 1 then
    return 0;
  end if;
  if p_bps >= 10000 then
    return p_still;
  end if;
  v_amount := floor(p_still::float8 * p_bps::float8 / 10000 + 0.5)::bigint;
  if v_amount >= p_still then
    return p_still;
  end if;
  return greatest(v_amount, 0);
end;
$$;

-- Figures for one job. Still to bill never goes below zero. ------------------

create or replace function public.job_retention_figures(p_org uuid, p_job_id text)
returns table (
  held_cents bigint,
  release_billed_cents bigint,
  still_to_bill_cents bigint,
  retention_collected_cents bigint
)
language sql
stable
set search_path = public
as $$
  with held as (
    select coalesce(sum(public.invoice_retention_held_cents(i.line_items)), 0)::bigint as cents
    from public.invoices i
    where i.organization_id = p_org
      and i.job_id = p_job_id
      and i.is_retention_release = false
      and i.status not in ('draft', 'void')
  ),
  released as (
    select
      coalesce(sum(public.invoice_release_billed_cents(i.line_items)), 0)::bigint as billed,
      coalesce(sum(coalesce(i.amount_paid_cents, 0)), 0)::bigint as collected
    from public.invoices i
    where i.organization_id = p_org
      and i.job_id = p_job_id
      and i.is_retention_release = true
      and i.status not in ('draft', 'void')
  )
  select
    held.cents,
    released.billed,
    greatest(0, held.cents - released.billed)::bigint,
    released.collected
  from held, released;
$$;

-- Job lock. Every path that changes Held, Release billed, or Still to bill
-- takes this lock before the invoice row.

create or replace function public.lock_job_retention(p_job_id text)
returns public.jobs
language plpgsql
security definer
set search_path = public
as $$
declare
  v_job public.jobs;
  v_role text := coalesce(auth.role(), '');
begin
  if p_job_id is null or p_job_id = '' then
    raise exception 'job id is required' using errcode = '22023';
  end if;

  select * into v_job
  from public.jobs
  where id = p_job_id
  for update;

  if not found then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;
  if v_role <> 'service_role'
    and v_job.organization_id not in (select public.current_user_org_ids())
  then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;
  return v_job;
end;
$$;

revoke all on function public.lock_job_retention(text) from public, anon;
grant execute on function public.lock_job_retention(text) to authenticated, service_role;

-- Tax rate copied from the job's held invoices. Mixed rates refuse the release.

create or replace function public.job_held_invoice_tax_bps(p_org uuid, p_job_id text)
returns integer
language plpgsql
stable
set search_path = public
as $$
declare
  v_count integer;
  v_bps integer;
begin
  select count(distinct i.tax_rate_bps), min(i.tax_rate_bps)
    into v_count, v_bps
  from public.invoices i
  where i.organization_id = p_org
    and i.job_id = p_job_id
    and i.is_retention_release = false
    and i.status not in ('draft', 'void')
    and public.invoice_retention_held_cents(i.line_items) > 0;

  if coalesce(v_count, 0) > 1 then
    raise exception 'This job''s invoices use different tax rates. Bill this retention as a normal invoice.'
      using errcode = '22023';
  end if;
  return v_bps;
end;
$$;

create or replace function public.release_line_json(
  p_invoice_id text,
  p_number integer,
  p_title text,
  p_amount bigint
)
returns jsonb
language sql
immutable
set search_path = public
as $$
  select jsonb_build_array(jsonb_build_object(
    'id', 'line-rel-' || p_invoice_id,
    'description', 'Retention release ' || p_number::text || ' — ' || coalesce(nullif(p_title, ''), 'Job'),
    'quantity', 1,
    'unitCents', coalesce(p_amount, 0),
    'isRetentionRelease', true
  ));
$$;

-- Rewrite the open draft from its basis and current Still to bill.
-- Caller holds the job lock. A sent release is not rewritten.

create or replace function public.sync_release_draft(p_job_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_job public.jobs;
  v_draft public.invoices;
  v_held bigint;
  v_billed bigint;
  v_still bigint;
  v_amount bigint;
  v_tax integer;
  v_lines jsonb;
  v_role text := coalesce(auth.role(), '');
begin
  v_job := public.lock_job_retention(p_job_id);

  if v_role <> 'service_role' then
    if not public.current_user_is_office_or_above(v_job.organization_id) then
      raise exception 'Only owners, admins, or office can update a retention release' using errcode = '42501';
    end if;
  end if;

  select * into v_draft
  from public.invoices
  where organization_id = v_job.organization_id
    and job_id = v_job.id
    and is_retention_release = true
    and status = 'draft'
  for update;

  if not found then
    return null;
  end if;

  -- A send in progress already froze this draft. Leave the emailed amount alone.
  if v_draft.retention_release_frozen_at is not null then
    return public.invoice_json_with_staff(v_draft);
  end if;

  select f.held_cents, f.release_billed_cents, f.still_to_bill_cents
    into v_held, v_billed, v_still
  from public.job_retention_figures(v_job.organization_id, v_job.id) f;

  v_amount := public.retention_release_amount_cents(
    v_still,
    coalesce(v_draft.retention_release_basis, 'percent'),
    v_draft.retention_release_bps,
    v_draft.retention_release_cents
  );

  -- Mixed tax rates leave the draft as it is. Billing and sending refuse.
  begin
    v_tax := public.job_held_invoice_tax_bps(v_job.organization_id, v_job.id);
  exception
    when sqlstate '22023' then
      v_tax := v_draft.tax_rate_bps;
  end;

  v_lines := public.release_line_json(
    v_draft.id,
    v_draft.retention_release_number,
    v_job.title,
    v_amount
  );

  if v_lines is distinct from v_draft.line_items
    or (v_tax is not null and v_draft.tax_rate_bps is distinct from v_tax)
    or v_draft.tax_cents is not null
  then
    if coalesce(v_draft.amount_paid_cents, 0) > 0 then
      raise exception 'This invoice has payments. Issue a credit memo instead.';
    end if;
    update public.invoices
    set line_items = v_lines,
        tax_rate_bps = coalesce(v_tax, tax_rate_bps),
        tax_cents = null,
        retention_bps = 0,
        retention_snapshotted = true,
        updated_at = now()
    where id = v_draft.id;
  end if;

  select * into v_draft from public.invoices where id = v_draft.id;
  return public.invoice_json_with_staff(v_draft);
end;
$$;

revoke all on function public.sync_release_draft(text) from public, anon;
grant execute on function public.sync_release_draft(text) to authenticated, service_role;

-- Line guard also freezes the release number. -------------------------------

create or replace function public.invoices_guard_retention()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if coalesce(new.retention_bps, 0) <> 0
      or coalesce(new.retention_snapshotted, false)
      or coalesce(new.is_retention_release, false)
      or new.retention_release_basis is not null
      or new.retention_release_bps is not null
      or new.retention_release_cents is not null
      or new.retention_release_number is not null
      or new.retention_release_frozen_at is not null
      or new.retention_release_frozen_version is not null
      or new.retention_release_frozen_lines is not null
      or new.retention_release_frozen_tax_bps is not null
      or new.retention_release_frozen_tax_cents is not null
      or public.invoice_retention_elements(new.line_items) <> '[]'::jsonb
    then
      raise exception 'Retention lines are set by the server';
    end if;
    return new;
  end if;

  if new.retention_bps is distinct from old.retention_bps
    or new.retention_snapshotted is distinct from old.retention_snapshotted
    or new.is_retention_release is distinct from old.is_retention_release
    or new.retention_release_basis is distinct from old.retention_release_basis
    or new.retention_release_bps is distinct from old.retention_release_bps
    or new.retention_release_cents is distinct from old.retention_release_cents
    or new.retention_release_number is distinct from old.retention_release_number
    or new.retention_release_frozen_at is distinct from old.retention_release_frozen_at
    or new.retention_release_frozen_version is distinct from old.retention_release_frozen_version
    or new.retention_release_frozen_lines is distinct from old.retention_release_frozen_lines
    or new.retention_release_frozen_tax_bps is distinct from old.retention_release_frozen_tax_bps
    or new.retention_release_frozen_tax_cents is distinct from old.retention_release_frozen_tax_cents
    or public.invoice_retention_elements(new.line_items)
         is distinct from public.invoice_retention_elements(old.line_items)
  then
    raise exception 'Retention lines are set by the server';
  end if;

  if new.line_items is distinct from old.line_items
    and coalesce(current_setting('app.invoice_retention_save', true), '') <> 'on'
  then
    raise exception 'Save invoice lines through the invoice save';
  end if;
  return new;
end;
$$;

-- A release number is never reused, including after a void.
create or replace function public.invoices_guard_retention_release_delete()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if old.is_retention_release then
    raise exception 'Void a retention release instead of deleting it';
  end if;
  return old;
end;
$$;

drop trigger if exists invoices_guard_retention_release_delete on public.invoices;
create trigger invoices_guard_retention_release_delete
  before delete on public.invoices
  for each row execute function public.invoices_guard_retention_release_delete();

-- Recalc locks the job first, then the invoice, then refreshes any open draft.

create or replace function public.recalc_invoice_retention(p_invoice_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inv public.invoices;
  v_job public.jobs;
  v_job_id text;
  v_bps integer;
  v_base bigint;
  v_held bigint;
  v_lines jsonb;
  v_existing jsonb;
  v_line_id text;
  v_next jsonb;
  v_role text := coalesce(auth.role(), '');
begin
  if p_invoice_id is null or p_invoice_id = '' then
    raise exception 'invoice id is required' using errcode = '22023';
  end if;

  select job_id into v_job_id from public.invoices where id = p_invoice_id;
  if not found then
    raise exception 'Invoice not found' using errcode = 'P0002';
  end if;

  if v_job_id is not null then
    perform public.lock_job_retention(v_job_id);
  end if;

  select * into v_inv from public.invoices where id = p_invoice_id for update;
  if not found then
    raise exception 'Invoice not found' using errcode = 'P0002';
  end if;

  if v_role <> 'service_role' then
    if v_inv.organization_id not in (select public.current_user_org_ids()) then
      raise exception 'Invoice not found' using errcode = 'P0002';
    end if;
    if not public.current_user_is_office_or_above(v_inv.organization_id) then
      raise exception 'Only owners, admins, or office can recalculate retention' using errcode = '42501';
    end if;
  end if;

  -- A send already froze this draft. Do not rewrite its line or tax.
  if v_inv.is_retention_release and v_inv.retention_release_frozen_at is not null then
    return public.invoice_json_with_staff(v_inv);
  end if;

  -- Release invoices never get a hold line. The open draft is rewritten below.
  if v_inv.id like 'qb-inv-%' or v_inv.is_retention_release then
    v_lines := public.invoice_lines_without_retention(v_inv.line_items);
    -- Keep the release line. invoice_lines_without_retention drops it, so
    -- restore release elements for a release invoice.
    if v_inv.is_retention_release then
      v_lines := v_inv.line_items;
    end if;
    if not v_inv.is_retention_release
      and (
        v_lines is distinct from v_inv.line_items
        or v_inv.retention_bps <> 0
        or not v_inv.retention_snapshotted
      )
    then
      update public.invoices
      set line_items = v_lines,
          retention_bps = 0,
          retention_snapshotted = true,
          updated_at = now()
      where id = v_inv.id;
    elsif v_inv.is_retention_release
      and (v_inv.retention_bps <> 0 or not v_inv.retention_snapshotted)
    then
      update public.invoices
      set retention_bps = 0,
          retention_snapshotted = true,
          updated_at = now()
      where id = v_inv.id;
    end if;
    if v_inv.job_id is not null then
      perform public.sync_release_draft(v_inv.job_id);
    end if;
    select * into v_inv from public.invoices where id = p_invoice_id;
    return public.invoice_json_with_staff(v_inv);
  end if;

  if not v_inv.retention_snapshotted then
    v_bps := 0;
    if v_inv.job_id is not null then
      select * into v_job
      from public.jobs
      where id = v_inv.job_id
        and organization_id = v_inv.organization_id;
      if found then
        v_bps := coalesce(v_job.retention_bps, 0);
      end if;
    end if;
  else
    v_bps := coalesce(v_inv.retention_bps, 0);
  end if;

  v_lines := public.invoice_lines_without_retention(v_inv.line_items);

  if v_inv.job_id is not null and v_bps > 0 then
    v_base := public.invoice_retention_base_cents(v_lines);
    if v_base > 0 then
      v_held := floor(v_base::float8 * v_bps::float8 / 10000 + 0.5)::bigint;
    else
      v_held := 0;
    end if;
    v_existing := public.invoice_retention_elements(v_inv.line_items);
    v_line_id := nullif(v_existing->0->>'id', '');
    if v_line_id is null then
      v_line_id := 'line-ret-' || v_inv.id;
    end if;
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'id', v_line_id,
      'description', 'Retention held (' || public.retention_percent_label(v_bps) || ')',
      'quantity', 1,
      'unitCents', -v_held,
      'isRetention', true
    ));
  end if;

  v_next := v_lines;
  if v_next is distinct from v_inv.line_items
    or v_inv.retention_bps is distinct from v_bps
    or not v_inv.retention_snapshotted
  then
    if coalesce(v_inv.amount_paid_cents, 0) > 0
      and v_next is distinct from v_inv.line_items
    then
      raise exception 'This invoice has payments. Issue a credit memo instead.';
    end if;
    update public.invoices
    set line_items = v_next,
        retention_bps = v_bps,
        retention_snapshotted = true,
        updated_at = now()
    where id = v_inv.id;
  end if;

  if v_inv.job_id is not null then
    perform public.sync_release_draft(v_inv.job_id);
  end if;

  select * into v_inv from public.invoices where id = p_invoice_id;
  return public.invoice_json_with_staff(v_inv);
end;
$$;

-- Save locks the job, then the invoice. -------------------------------------

create or replace function public.save_invoice_with_retention(
  p_id text,
  p_expected_version bigint,
  p_patch jsonb,
  p_require_draft boolean default false
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_old public.invoices;
  v_row public.invoices;
  v_job_id text;
  v_dest_job_id text;
  v_lock_job text;
  v_from_job_id text;
  v_role text := coalesce(auth.role(), '');
begin
  if p_id is null or p_id = '' then
    raise exception 'invoice id is required' using errcode = '22023';
  end if;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then
    raise exception 'invoice patch is required' using errcode = '22023';
  end if;

  select job_id into v_job_id from public.invoices where id = p_id;
  if not found then
    return null;
  end if;
  v_dest_job_id := case
    when p_patch ? 'job_id' then nullif(p_patch->>'job_id', '')
    else v_job_id
  end;

  -- Lock every job whose figures will change, in id order, before the invoice.
  for v_lock_job in
    select distinct job_id
    from unnest(array[v_job_id, v_dest_job_id]) as job_id
    where job_id is not null
    order by job_id
  loop
    perform public.lock_job_retention(v_lock_job);
  end loop;

  select * into v_old
  from public.invoices
  where id = p_id
  for update;
  if not found then
    return null;
  end if;

  -- The row moved to a job this save did not lock. Do not write it.
  if v_old.job_id is not null
    and v_old.job_id is distinct from v_job_id
    and v_old.job_id is distinct from v_dest_job_id
  then
    raise exception 'Invoice job changed. Save again.' using errcode = '40001';
  end if;
  v_from_job_id := v_old.job_id;

  if v_old.is_retention_release
    and v_old.status = 'draft'
    and v_old.retention_release_frozen_at is not null
  then
    raise exception 'This release is being sent' using errcode = '22023';
  end if;

  if v_role <> 'service_role'
    and v_old.organization_id not in (select public.current_user_org_ids())
  then
    return null;
  end if;

  -- A release becomes sent only through mark_invoice_sent_with_retention.
  -- Voiding through this save is allowed. The browser save always sends status.
  if v_old.is_retention_release
    and p_patch ? 'status'
    and coalesce(nullif(p_patch->>'status', ''), v_old.status) is distinct from v_old.status
    and coalesce(nullif(p_patch->>'status', ''), v_old.status) is distinct from 'void'
  then
    raise exception 'Send a retention release through the invoice send' using errcode = '22023';
  end if;

  if p_patch ? 'line_items'
    and public.invoice_retention_elements(p_patch->'line_items')
      is distinct from public.invoice_retention_elements(v_old.line_items)
  then
    raise exception 'Retention lines are set by the server';
  end if;

  if coalesce(v_old.amount_paid_cents, 0) > 0
    and (
      (p_patch ? 'line_items' and p_patch->'line_items' is distinct from v_old.line_items)
      or (
        p_patch ? 'tax_rate_bps'
        and (p_patch->>'tax_rate_bps')::integer is distinct from v_old.tax_rate_bps
      )
    )
  then
    raise exception 'This invoice has payments. Issue a credit memo instead.';
  end if;

  -- A sent release amount stays frozen. Status may still move to void.
  if v_old.is_retention_release
    and v_old.status <> 'draft'
    and p_patch ? 'line_items'
    and p_patch->'line_items' is distinct from v_old.line_items
  then
    raise exception 'A sent retention release keeps its amount';
  end if;

  perform set_config('app.invoice_retention_save', 'on', true);

  update public.invoices
  set
    number = case when p_patch ? 'number' then (p_patch->>'number')::integer else number end,
    customer_id = case when p_patch ? 'customer_id' then coalesce(p_patch->>'customer_id', '') else customer_id end,
    site_id = case when p_patch ? 'site_id' then nullif(p_patch->>'site_id', '') else site_id end,
    job_id = case when p_patch ? 'job_id' then nullif(p_patch->>'job_id', '') else job_id end,
    change_order_id = case
      when p_patch ? 'change_order_id' then nullif(p_patch->>'change_order_id', '')
      else change_order_id
    end,
    status = case when p_patch ? 'status' then coalesce(nullif(p_patch->>'status', ''), status) else status end,
    issue_date = case when p_patch ? 'issue_date' then (p_patch->>'issue_date')::date else issue_date end,
    due_date = case when p_patch ? 'due_date' then (p_patch->>'due_date')::date else due_date end,
    line_items = case when p_patch ? 'line_items' then p_patch->'line_items' else line_items end,
    tax_rate_bps = case
      when p_patch ? 'tax_rate_bps' then coalesce((p_patch->>'tax_rate_bps')::integer, 0)
      else tax_rate_bps
    end,
    tax_cents = case
      when not (p_patch ? 'tax_cents') then tax_cents
      when jsonb_typeof(p_patch->'tax_cents') = 'null' then null
      else (p_patch->>'tax_cents')::integer
    end,
    memo = case when p_patch ? 'memo' then coalesce(p_patch->>'memo', '') else memo end,
    sent_via = case when p_patch ? 'sent_via' then nullif(p_patch->>'sent_via', '') else sent_via end,
    sent_at = case
      when not (p_patch ? 'sent_at') then sent_at
      when jsonb_typeof(p_patch->'sent_at') = 'null' then null
      else (p_patch->>'sent_at')::timestamptz
    end,
    paid_at = case
      when not (p_patch ? 'paid_at') then paid_at
      when jsonb_typeof(p_patch->'paid_at') = 'null' then null
      else (p_patch->>'paid_at')::timestamptz
    end,
    payment_method = case
      when p_patch ? 'payment_method' then nullif(p_patch->>'payment_method', '')
      else payment_method
    end,
    payment_intent_id = case
      when p_patch ? 'payment_intent_id' then nullif(p_patch->>'payment_intent_id', '')
      else payment_intent_id
    end,
    updated_at = case
      when p_patch ? 'updated_at' then coalesce((p_patch->>'updated_at')::timestamptz, now())
      else now()
    end,
    reminders_paused_at = case
      when not (p_patch ? 'reminders_paused_at') then reminders_paused_at
      when jsonb_typeof(p_patch->'reminders_paused_at') = 'null' then null
      else (p_patch->>'reminders_paused_at')::timestamptz
    end
  where id = p_id
    and version = p_expected_version
    and (not coalesce(p_require_draft, false) or status = 'draft')
  returning * into v_row;

  if not found then
    perform set_config('app.invoice_retention_save', 'off', true);
    return null;
  end if;

  perform public.recalc_invoice_retention(p_id);
  -- The invoice left this job. Refresh that job's open release draft.
  if v_from_job_id is not null
    and v_from_job_id is distinct from v_row.job_id
  then
    perform public.sync_release_draft(v_from_job_id);
  end if;
  perform set_config('app.invoice_retention_save', 'off', true);

  select * into v_row from public.invoices where id = p_id;
  return public.invoice_json_with_staff(v_row);
end;
$$;

-- Open the job's draft release, or create one at 100% of Still to bill. ------

create or replace function public.bill_job_retention(p_job_id text)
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
    current_date,
    current_date + 7,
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

revoke all on function public.bill_job_retention(text) from public, anon;
grant execute on function public.bill_job_retention(text) to authenticated, service_role;

-- Change the draft basis or note. Amount is recalculated. -------------------

create or replace function public.set_retention_release_basis(
  p_invoice_id text,
  p_basis text,
  p_bps integer,
  p_cents integer,
  p_note text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inv public.invoices;
  v_job public.jobs;
  v_role text := coalesce(auth.role(), '');
begin
  if p_invoice_id is null or p_invoice_id = '' then
    raise exception 'invoice id is required' using errcode = '22023';
  end if;
  if p_basis is distinct from 'percent' and p_basis is distinct from 'fixed' then
    raise exception 'Release basis must be percent or fixed' using errcode = '22023';
  end if;
  if p_basis = 'percent' and (p_bps is null or p_bps < 1 or p_bps > 10000) then
    raise exception 'Release percent must be between 0.01%% and 100%%' using errcode = '22023';
  end if;
  if p_basis = 'fixed' and (p_cents is null or p_cents <= 0) then
    raise exception 'Fixed release amount must be greater than zero' using errcode = '22023';
  end if;

  select * into v_inv from public.invoices where id = p_invoice_id;
  if not found or not v_inv.is_retention_release or v_inv.job_id is null then
    raise exception 'Invoice not found' using errcode = 'P0002';
  end if;

  v_job := public.lock_job_retention(v_inv.job_id);

  if v_role <> 'service_role' then
    if v_inv.organization_id not in (select public.current_user_org_ids()) then
      raise exception 'Invoice not found' using errcode = 'P0002';
    end if;
    if not public.current_user_is_office_or_above(v_job.organization_id) then
      raise exception 'Only owners, admins, or office can edit a retention release' using errcode = '42501';
    end if;
  end if;

  select * into v_inv from public.invoices where id = p_invoice_id for update;
  if v_inv.status <> 'draft' then
    raise exception 'Only a draft retention release can change its basis' using errcode = '22023';
  end if;
  if v_inv.retention_release_frozen_at is not null then
    raise exception 'This release is being sent' using errcode = '22023';
  end if;

  update public.invoices
  set retention_release_basis = p_basis,
      retention_release_bps = case when p_basis = 'percent' then p_bps else null end,
      retention_release_cents = case when p_basis = 'fixed' then p_cents else null end,
      memo = coalesce(p_note, memo),
      updated_at = now()
  where id = v_inv.id;

  perform public.sync_release_draft(v_job.id);
  select * into v_inv from public.invoices where id = p_invoice_id;
  return public.invoice_json_with_staff(v_inv);
end;
$$;

revoke all on function public.set_retention_release_basis(text, text, integer, integer, text) from public, anon;
grant execute on function public.set_retention_release_basis(text, text, integer, integer, text) to authenticated, service_role;

-- Freeze a draft release under the job lock before the customer message.
-- Recalculate, refuse 0 or more than Still to bill, then store the lines and tax.
-- A retry keeps the already frozen amount and only restamps the version.

create or replace function public.prepare_release_send(p_invoice_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inv public.invoices;
  v_job public.jobs;
  v_still bigint;
  v_amount bigint;
  v_role text := coalesce(auth.role(), '');
begin
  select * into v_inv from public.invoices where id = p_invoice_id;
  if not found then
    raise exception 'Invoice not found' using errcode = 'P0002';
  end if;
  if not v_inv.is_retention_release then
    return public.invoice_json_with_staff(v_inv);
  end if;
  if v_inv.job_id is null then
    raise exception 'Invoice not found' using errcode = 'P0002';
  end if;

  v_job := public.lock_job_retention(v_inv.job_id);

  if v_role <> 'service_role' then
    if v_inv.organization_id not in (select public.current_user_org_ids()) then
      raise exception 'Invoice not found' using errcode = 'P0002';
    end if;
    if not public.current_user_is_office_or_above(v_job.organization_id) then
      raise exception 'Only owners, admins, or office can send a retention release' using errcode = '42501';
    end if;
  end if;

  select * into v_inv from public.invoices where id = p_invoice_id for update;
  if v_inv.status is distinct from 'draft' then
    return public.invoice_json_with_staff(v_inv);
  end if;

  if v_inv.retention_release_frozen_at is not null then
    if v_inv.line_items is distinct from v_inv.retention_release_frozen_lines
      or v_inv.tax_rate_bps is distinct from v_inv.retention_release_frozen_tax_bps
      or v_inv.tax_cents is distinct from v_inv.retention_release_frozen_tax_cents
    then
      raise exception 'This release changed after it was prepared to send' using errcode = '22023';
    end if;
    -- The send claim bumps version. Keep the frozen lines and tax.
    update public.invoices
    set retention_release_frozen_version = version + 1,
        updated_at = now()
    where id = v_inv.id
    returning * into v_inv;
    return public.invoice_json_with_staff(v_inv);
  end if;

  -- Refuse mixed tax rates before the customer is billed.
  perform public.job_held_invoice_tax_bps(v_job.organization_id, v_job.id);

  perform public.sync_release_draft(v_job.id);
  select * into v_inv from public.invoices where id = p_invoice_id;
  select f.still_to_bill_cents into v_still
  from public.job_retention_figures(v_job.organization_id, v_job.id) f;
  v_amount := public.invoice_release_billed_cents(v_inv.line_items);
  if v_amount <= 0 then
    raise exception 'Nothing left to release' using errcode = '22023';
  end if;
  if v_amount > v_still then
    raise exception 'This release is more than Still to bill' using errcode = '22023';
  end if;

  -- version + 1 is the version after invoices_bump_version runs on this update.
  update public.invoices
  set retention_release_frozen_at = now(),
      retention_release_frozen_version = version + 1,
      retention_release_frozen_lines = line_items,
      retention_release_frozen_tax_bps = tax_rate_bps,
      retention_release_frozen_tax_cents = tax_cents,
      updated_at = now()
  where id = v_inv.id
  returning * into v_inv;

  return public.invoice_json_with_staff(v_inv);
end;
$$;

revoke all on function public.prepare_release_send(text) from public, anon;
grant execute on function public.prepare_release_send(text) to authenticated, service_role;

-- Provider did not accept the message. Drop the freeze so the draft can recalc.

create or replace function public.unfreeze_release_send(p_invoice_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inv public.invoices;
  v_job public.jobs;
  v_role text := coalesce(auth.role(), '');
begin
  select * into v_inv from public.invoices where id = p_invoice_id;
  if not found or not v_inv.is_retention_release or v_inv.job_id is null then
    return null;
  end if;

  v_job := public.lock_job_retention(v_inv.job_id);

  if v_role <> 'service_role' then
    if v_inv.organization_id not in (select public.current_user_org_ids()) then
      raise exception 'Invoice not found' using errcode = 'P0002';
    end if;
    if not public.current_user_is_office_or_above(v_job.organization_id) then
      raise exception 'Only owners, admins, or office can send a retention release' using errcode = '42501';
    end if;
  end if;

  select * into v_inv from public.invoices where id = p_invoice_id for update;
  if v_inv.status = 'draft' and v_inv.retention_release_frozen_at is not null then
    update public.invoices
    set retention_release_frozen_at = null,
        retention_release_frozen_version = null,
        retention_release_frozen_lines = null,
        retention_release_frozen_tax_bps = null,
        retention_release_frozen_tax_cents = null,
        updated_at = now()
    where id = v_inv.id;
    perform public.sync_release_draft(v_job.id);
  end if;

  select * into v_inv from public.invoices where id = p_invoice_id;
  return public.invoice_json_with_staff(v_inv);
end;
$$;

revoke all on function public.unfreeze_release_send(text) from public, anon;
grant execute on function public.unfreeze_release_send(text) to authenticated, service_role;

-- Mark a job invoice sent under the job lock.
-- A draft release is marked only when the frozen lines, tax, and version still match.
-- Do not recalculate the release line here. After a held invoice is sent, the open draft recalculates.

create or replace function public.mark_invoice_sent_with_retention(
  p_id text,
  p_expected_version bigint,
  p_sent_at timestamptz,
  p_sent_via text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inv public.invoices;
  v_job public.jobs;
  v_role text := coalesce(auth.role(), '');
begin
  select * into v_inv from public.invoices where id = p_id;
  if not found then
    return null;
  end if;

  if v_inv.job_id is not null then
    v_job := public.lock_job_retention(v_inv.job_id);
  end if;

  if v_role <> 'service_role' then
    if v_inv.organization_id not in (select public.current_user_org_ids()) then
      return null;
    end if;
    if not public.current_user_is_office_or_above(v_inv.organization_id) then
      raise exception 'Only owners, admins, or office can send invoices' using errcode = '42501';
    end if;
  end if;

  select * into v_inv from public.invoices where id = p_id for update;
  if not found or v_inv.version is distinct from p_expected_version then
    return null;
  end if;
  if v_inv.status in ('void', 'paid') then
    raise exception 'This invoice cannot be marked sent' using errcode = '22023';
  end if;

  if v_inv.is_retention_release and v_inv.status = 'draft' then
    if v_inv.retention_release_frozen_at is null then
      raise exception 'This release was not frozen before send' using errcode = '22023';
    end if;
    if v_inv.version is distinct from v_inv.retention_release_frozen_version
      or v_inv.line_items is distinct from v_inv.retention_release_frozen_lines
      or v_inv.tax_rate_bps is distinct from v_inv.retention_release_frozen_tax_bps
      or v_inv.tax_cents is distinct from v_inv.retention_release_frozen_tax_cents
    then
      raise exception 'This release changed after it was prepared to send' using errcode = '22023';
    end if;
  end if;

  update public.invoices
  set status = 'sent',
      sent_at = coalesce(p_sent_at, now()),
      sent_via = nullif(p_sent_via, ''),
      paid_at = null,
      send_started_at = null,
      retention_release_frozen_at = null,
      retention_release_frozen_version = null,
      retention_release_frozen_lines = null,
      retention_release_frozen_tax_bps = null,
      retention_release_frozen_tax_cents = null,
      updated_at = now()
  where id = p_id
    and version = p_expected_version
  returning * into v_inv;

  if not found then
    return null;
  end if;

  -- Sent amount stays as frozen. Refresh a different open draft, if one exists.
  if v_inv.job_id is not null then
    perform public.sync_release_draft(v_inv.job_id);
  end if;

  select * into v_inv from public.invoices where id = p_id;
  return public.invoice_json_with_staff(v_inv);
end;
$$;

revoke all on function public.mark_invoice_sent_with_retention(text, bigint, timestamptz, text) from public, anon;
grant execute on function public.mark_invoice_sent_with_retention(text, bigint, timestamptz, text) to authenticated, service_role;

-- Summary includes all four figures. ----------------------------------------

create or replace function public.job_retention_summary(p_job_id text)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
  v_job public.jobs;
  v_held bigint := 0;
  v_billed bigint := 0;
  v_still bigint := 0;
  v_collected bigint := 0;
  v_releases jsonb := '[]'::jsonb;
begin
  if p_job_id is null or p_job_id = '' then
    raise exception 'job id is required' using errcode = '22023';
  end if;

  select * into v_job from public.jobs where id = p_job_id;
  if not found then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;
  if v_job.organization_id not in (select public.current_user_org_ids()) then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;

  select f.held_cents, f.release_billed_cents, f.still_to_bill_cents, f.retention_collected_cents
    into v_held, v_billed, v_still, v_collected
  from public.job_retention_figures(v_job.organization_id, v_job.id) f;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', i.id,
    'number', i.number,
    'retention_release_number', i.retention_release_number,
    'status', i.status,
    'memo', i.memo,
    'amount_paid_cents', coalesce(i.amount_paid_cents, 0),
    'line_cents', public.invoice_release_billed_cents(i.line_items),
    'tax_rate_bps', i.tax_rate_bps,
    'tax_cents', i.tax_cents,
    'issue_date', i.issue_date
  ) order by i.retention_release_number), '[]'::jsonb)
    into v_releases
  from public.invoices i
  where i.organization_id = v_job.organization_id
    and i.job_id = v_job.id
    and i.is_retention_release = true;

  return jsonb_build_object(
    'job_id', v_job.id,
    'retention_bps', v_job.retention_bps,
    'held_cents', v_held,
    'release_billed_cents', v_billed,
    'still_to_bill_cents', v_still,
    'retention_collected_cents', v_collected,
    'released_over_held_cents', greatest(0, v_billed - v_held),
    'releases', v_releases
  );
end;
$$;

create or replace function public.org_retention_still_to_bill(p_org uuid)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
  v_held bigint := 0;
  v_billed bigint := 0;
  v_still bigint := 0;
  v_collected bigint := 0;
begin
  if p_org is null then
    raise exception 'organization id is required' using errcode = '22023';
  end if;
  if p_org not in (select public.current_user_org_ids()) then
    raise exception 'Not a member of this organization' using errcode = '42501';
  end if;

  select
    coalesce(sum(f.held_cents), 0),
    coalesce(sum(f.release_billed_cents), 0),
    coalesce(sum(f.still_to_bill_cents), 0),
    coalesce(sum(f.retention_collected_cents), 0)
  into v_held, v_billed, v_still, v_collected
  from (
    select distinct i.job_id
    from public.invoices i
    where i.organization_id = p_org
      and i.job_id is not null
  ) jobs
  cross join lateral public.job_retention_figures(p_org, jobs.job_id) f;

  return jsonb_build_object(
    'held_cents', v_held,
    'still_to_bill_cents', v_still,
    'release_billed_cents', v_billed,
    'retention_collected_cents', v_collected
  );
end;
$$;

revoke all on function public.job_retention_figures(uuid, text) from public, anon;
grant execute on function public.job_retention_figures(uuid, text) to authenticated, service_role;
grant execute on function public.invoice_release_billed_cents(jsonb) to authenticated, service_role;
grant execute on function public.retention_release_amount_cents(bigint, text, integer, integer) to authenticated, service_role;

-- A job's live work invoice is not a retention release. ----------------------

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
begin
  if v_org is null then
    raise exception 'organization_id is required' using errcode = '22023';
  end if;
  if not public.current_user_is_office_or_above(v_org) then
    raise exception 'Only office staff can create invoices' using errcode = '42501';
  end if;

  -- Job row before the invoice-number lock, matching bill and send.
  if v_job is not null then
    perform public.lock_job_retention(v_job);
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
  elsif v_job is not null then
    select * into v_existing
    from public.invoices
    where organization_id = v_org
      and job_id = v_job
      and status <> 'void'
      and change_order_id is null
      and is_retention_release = false
    order by created_at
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
    v_lines,
    coalesce((p_invoice->>'tax_rate_bps')::integer, 0),
    coalesce(p_invoice->>'memo', ''),
    nullif(p_invoice->>'sent_via', ''),
    (p_invoice->>'sent_at')::timestamptz,
    (p_invoice->>'paid_at')::timestamptz,
    nullif(p_invoice->>'payment_method', ''),
    nullif(p_invoice->>'payment_intent_id', ''),
    coalesce((p_invoice->>'created_at')::timestamptz, now()),
    coalesce((p_invoice->>'updated_at')::timestamptz, now())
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
