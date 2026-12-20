-- A retention release can stay frozen after a send emails the customer and
-- then fails to mark the release sent. The freeze has no time limit, so the
-- draft could not be voided and Bill retention kept reopening it.
--
-- A void is allowed when the release is frozen and no send is in flight:
-- send_started_at is null, or it is older than the send route claim of
-- 2 minutes (CLAIM_TTL_MS). The same update clears retention_release_frozen_*.
-- Every other edit stays blocked while frozen, and a void stays blocked while
-- a send is in flight.
--
-- invoices_guard_retention lets that void clear the freeze columns. The save
-- runs as the signed-in user, and the guard otherwise refuses those writes.
--
-- Replaces:
--   public.save_invoice_with_retention(text, bigint, jsonb, boolean)
--   public.invoices_guard_retention()
--
-- Do not apply to hosted Supabase unless asked.

create or replace function public.invoices_guard_retention()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_void_clears_freeze boolean := false;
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

  -- The invoice save voids a frozen draft only when no send is in flight,
  -- and clears the freeze in that same update.
  v_void_clears_freeze :=
    coalesce(current_setting('app.invoice_retention_save', true), '') = 'on'
    and old.is_retention_release
    and old.status = 'draft'
    and new.status = 'void'
    and old.retention_release_frozen_at is not null
    and new.retention_release_frozen_at is null
    and new.retention_release_frozen_version is null
    and new.retention_release_frozen_lines is null
    and new.retention_release_frozen_tax_bps is null
    and new.retention_release_frozen_tax_cents is null;

  if new.retention_bps is distinct from old.retention_bps
    or new.retention_snapshotted is distinct from old.retention_snapshotted
    or new.is_retention_release is distinct from old.is_retention_release
    or new.retention_release_basis is distinct from old.retention_release_basis
    or new.retention_release_bps is distinct from old.retention_release_bps
    or new.retention_release_cents is distinct from old.retention_release_cents
    or new.retention_release_number is distinct from old.retention_release_number
    or (
      not v_void_clears_freeze
      and (
        new.retention_release_frozen_at is distinct from old.retention_release_frozen_at
        or new.retention_release_frozen_version is distinct from old.retention_release_frozen_version
        or new.retention_release_frozen_lines is distinct from old.retention_release_frozen_lines
        or new.retention_release_frozen_tax_bps is distinct from old.retention_release_frozen_tax_bps
        or new.retention_release_frozen_tax_cents is distinct from old.retention_release_frozen_tax_cents
      )
    )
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
  v_next_status text;
  v_void_frozen boolean := false;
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
    v_next_status := case
      when p_patch ? 'status' then coalesce(nullif(p_patch->>'status', ''), v_old.status)
      else v_old.status
    end;
    -- Matches CLAIM_TTL_MS on POST /api/invoices/[id]/send.
    if v_next_status is distinct from 'void'
      or (
        v_old.send_started_at is not null
        and v_old.send_started_at >= now() - interval '2 minutes'
      )
    then
      raise exception 'This release is being sent' using errcode = '22023';
    end if;
    -- The void save may resend the current row. It may not change it.
    if (p_patch ? 'number' and (p_patch->>'number')::integer is distinct from v_old.number)
      or (p_patch ? 'customer_id' and coalesce(p_patch->>'customer_id', '') is distinct from v_old.customer_id)
      or (p_patch ? 'site_id' and nullif(p_patch->>'site_id', '') is distinct from v_old.site_id)
      or (p_patch ? 'job_id' and nullif(p_patch->>'job_id', '') is distinct from v_old.job_id)
      or (
        p_patch ? 'change_order_id'
        and nullif(p_patch->>'change_order_id', '') is distinct from v_old.change_order_id
      )
      or (p_patch ? 'issue_date' and (p_patch->>'issue_date')::date is distinct from v_old.issue_date)
      or (p_patch ? 'due_date' and (p_patch->>'due_date')::date is distinct from v_old.due_date)
      or (p_patch ? 'line_items' and p_patch->'line_items' is distinct from v_old.line_items)
      or (
        p_patch ? 'tax_rate_bps'
        and coalesce((p_patch->>'tax_rate_bps')::integer, 0) is distinct from v_old.tax_rate_bps
      )
      or (
        p_patch ? 'tax_cents'
        and (
          case
            when jsonb_typeof(p_patch->'tax_cents') = 'null' then null
            else (p_patch->>'tax_cents')::integer
          end
        ) is distinct from v_old.tax_cents
      )
      or (p_patch ? 'memo' and coalesce(p_patch->>'memo', '') is distinct from v_old.memo)
      or (p_patch ? 'sent_via' and nullif(p_patch->>'sent_via', '') is distinct from v_old.sent_via)
      or (
        p_patch ? 'sent_at'
        and (
          case
            when jsonb_typeof(p_patch->'sent_at') = 'null' then null
            else (p_patch->>'sent_at')::timestamptz
          end
        ) is distinct from v_old.sent_at
      )
      or (
        p_patch ? 'reminders_paused_at'
        and (
          case
            when jsonb_typeof(p_patch->'reminders_paused_at') = 'null' then null
            else (p_patch->>'reminders_paused_at')::timestamptz
          end
        ) is distinct from v_old.reminders_paused_at
      )
    then
      raise exception 'This release is being sent' using errcode = '22023';
    end if;
    v_void_frozen := true;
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
    end,
    retention_release_frozen_at = case
      when v_void_frozen then null
      else retention_release_frozen_at
    end,
    retention_release_frozen_version = case
      when v_void_frozen then null
      else retention_release_frozen_version
    end,
    retention_release_frozen_lines = case
      when v_void_frozen then null
      else retention_release_frozen_lines
    end,
    retention_release_frozen_tax_bps = case
      when v_void_frozen then null
      else retention_release_frozen_tax_bps
    end,
    retention_release_frozen_tax_cents = case
      when v_void_frozen then null
      else retention_release_frozen_tax_cents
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
