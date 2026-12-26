-- Timesheet save guards: bigint duration, locked rows stay locked,
-- status cannot move backward on an ordinary save, and a visit row
-- can be submitted, approved, or locked only after that visit is done
-- or cancelled. Reopen is its own function. Do not apply from the app.
-- Drop the price-free view before changing duration_ms, then recreate it.

drop view if exists public.timesheet_entries_no_prices;

alter table public.timesheet_entries
  alter column duration_ms type bigint
  using duration_ms::bigint;

create view public.timesheet_entries_no_prices
with (security_barrier = true) as
select
  id, organization_id, member_id, job_id, visit_index, work_date, started_at,
  ended_at, duration_ms, hours, source, status, notes, created_at, updated_at
from public.timesheet_entries
where organization_id in (select public.current_user_org_ids())
  and (select public.mfa_aal_ok());

revoke all on public.timesheet_entries_no_prices from public, anon, authenticated;
grant select on public.timesheet_entries_no_prices to authenticated, service_role;

create or replace function public.timesheet_status_rank(p_status text)
returns integer
language sql
immutable
as $$
  select case p_status
    when 'draft' then 0
    when 'submitted' then 1
    when 'approved' then 2
    when 'locked' then 3
    else -1
  end;
$$;

-- Clearing job_id or member_id is the foreign-key action when a job or
-- team member is deleted. Hours and status stay the same.
create or replace function public.timesheet_fk_clear_only(
  old public.timesheet_entries,
  new public.timesheet_entries
)
returns boolean
language sql
immutable
as $$
  select
    new.status is not distinct from old.status
    and new.duration_ms is not distinct from old.duration_ms
    and new.hours is not distinct from old.hours
    and new.work_date is not distinct from old.work_date
    and new.started_at is not distinct from old.started_at
    and new.ended_at is not distinct from old.ended_at
    and new.visit_index is not distinct from old.visit_index
    and new.source is not distinct from old.source
    and new.notes is not distinct from old.notes
    and new.organization_id is not distinct from old.organization_id
    and (
      (new.job_id is null and old.job_id is not null
        and new.member_id is not distinct from old.member_id)
      or (new.member_id is null and old.member_id is not null
        and new.job_id is not distinct from old.job_id)
      or (new.job_id is null and old.job_id is not null
        and new.member_id is null and old.member_id is not null)
    );
$$;

create or replace function public.timesheet_visit_review_ready(
  p_job_id text,
  p_org uuid,
  p_visit_index integer
)
returns boolean
language plpgsql
stable
as $$
declare
  v_job_status text;
  v_visits jsonb;
  v_current integer;
  v_slot integer;
  v_visit_status text;
begin
  if p_job_id is null then
    return true;
  end if;
  select status, visits, current_visit_index
    into v_job_status, v_visits, v_current
  from public.jobs
  where id = p_job_id
    and organization_id = p_org;
  if v_job_status is null then
    return false;
  end if;
  v_slot := coalesce(p_visit_index, v_current, 1);
  select elem->>'status' into v_visit_status
  from jsonb_array_elements(coalesce(v_visits, '[]'::jsonb)) elem
  where coalesce((elem->>'index')::integer, 0) = v_slot
  limit 1;
  if v_visit_status in ('done', 'cancelled') then
    return true;
  end if;
  if v_slot = coalesce(v_current, 1) then
    return v_job_status in ('done', 'cancelled');
  end if;
  return false;
end;
$$;

create or replace function public.guard_timesheet_entry_write()
returns trigger
language plpgsql
as $$
declare
  v_reopen boolean := coalesce(current_setting('jobsflow.timesheet_reopen', true), '') = '1';
begin
  if tg_op = 'UPDATE' and public.timesheet_fk_clear_only(old, new) then
    return new;
  end if;

  if tg_op = 'UPDATE' and not v_reopen then
    if old.status = 'locked' then
      raise exception 'Locked timesheet rows cannot be changed'
        using errcode = '42501';
    end if;

    if public.timesheet_status_rank(new.status) < public.timesheet_status_rank(old.status) then
      raise exception 'Timesheet status cannot move backward'
        using errcode = '42501';
    end if;

    if old.status in ('submitted', 'approved', 'locked')
       and new.status = old.status then
      raise exception 'Submitted, approved, and locked timesheet rows cannot be changed by an ordinary save'
        using errcode = '42501';
    end if;

    if old.status in ('submitted', 'approved')
       and new.status is distinct from old.status
       and (
         new.duration_ms is distinct from old.duration_ms
         or new.hours is distinct from old.hours
         or new.member_id is distinct from old.member_id
         or new.work_date is distinct from old.work_date
         or new.started_at is distinct from old.started_at
         or new.ended_at is distinct from old.ended_at
         or new.job_id is distinct from old.job_id
       ) then
      raise exception 'Status changes cannot rewrite timesheet hours'
        using errcode = '42501';
    end if;
  end if;

  if new.status in ('submitted', 'approved', 'locked')
     and (tg_op = 'INSERT' or new.status is distinct from old.status)
     and new.source = 'visit'
     and new.job_id is not null then
    if not public.timesheet_visit_review_ready(new.job_id, new.organization_id, new.visit_index) then
      raise exception 'Submit, approve, and lock wait until the visit is completed'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists timesheet_entries_guard_write on public.timesheet_entries;
create trigger timesheet_entries_guard_write
  before insert or update on public.timesheet_entries
  for each row execute function public.guard_timesheet_entry_write();

-- Save each of the caller's rows on its own. Refused rows are returned.
drop function if exists public.save_tech_timesheet_entries(uuid, jsonb);

create or replace function public.save_tech_timesheet_entries(p_org uuid, p_entries jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_member public.team_members;
  v_shop_rate integer;
  v_entry jsonb;
  v_id text;
  v_refused jsonb := '[]'::jsonb;
  v_written integer;
begin
  perform public.assert_member_can_write(p_org);
  select * into v_member
  from public.team_members
  where id = public.current_user_team_member_id(p_org);
  if not found then
    raise exception 'Your login is not linked to a team member' using errcode = '42501';
  end if;

  select case
    when jsonb_typeof(settings->'laborRateCents') = 'number'
    then round((settings->>'laborRateCents')::numeric)::integer
  end
  into v_shop_rate
  from public.organizations
  where id = p_org;

  for v_entry in
    select value from jsonb_array_elements(coalesce(p_entries, '[]'::jsonb))
  loop
    v_id := v_entry->>'id';
    begin
      insert into public.timesheet_entries as t (
        id, organization_id, member_id, job_id, visit_index, work_date, started_at,
        ended_at, duration_ms, hours, source, status, notes, cost_rate_cents,
        bill_rate_cents, created_at, updated_at
      )
      select
        e.id, p_org, v_member.id, j.id, e.visit_index, e.work_date, e.started_at,
        e.ended_at, coalesce(e.duration_ms, 0), coalesce(e.hours, 0),
        coalesce(e.source, 'manual'), e.status, coalesce(e.notes, ''),
        case v_member.pay_type
          when 'hourly' then v_member.pay_rate_cents
          when 'salary' then round(v_member.pay_rate_cents / 2080.0)::integer
        end,
        coalesce(c.labor_rate_cents, v_shop_rate),
        coalesce(e.created_at, now()), now()
      from jsonb_populate_record(null::public.timesheet_entries, v_entry) e
      left join public.jobs j on j.id = e.job_id and j.organization_id = p_org
      left join public.customers c on c.id = j.customer_id and c.organization_id = p_org
      where e.member_id = v_member.id
        and e.status in ('draft', 'submitted')
      on conflict (id) do update
      set
        job_id = excluded.job_id,
        visit_index = excluded.visit_index,
        work_date = excluded.work_date,
        started_at = excluded.started_at,
        ended_at = excluded.ended_at,
        duration_ms = excluded.duration_ms,
        hours = excluded.hours,
        source = excluded.source,
        status = excluded.status,
        notes = excluded.notes,
        cost_rate_cents = excluded.cost_rate_cents,
        bill_rate_cents = excluded.bill_rate_cents
      where t.organization_id = p_org
        and t.member_id = v_member.id
        and t.status = 'draft';

      get diagnostics v_written = row_count;
      if v_written = 0 then
        v_refused := v_refused || jsonb_build_array(jsonb_build_object(
          'id', v_id,
          'reason', 'This timesheet row was not saved'
        ));
      end if;
    exception
      when others then
        v_refused := v_refused || jsonb_build_array(jsonb_build_object(
          'id', v_id,
          'reason', SQLERRM
        ));
    end;
  end loop;

  return jsonb_build_object('refused', v_refused);
end;
$$;

revoke all on function public.save_tech_timesheet_entries(uuid, jsonb) from public, anon;
grant execute on function public.save_tech_timesheet_entries(uuid, jsonb) to authenticated;

-- Status only. Hours stay whatever the database already has.
create or replace function public.set_timesheet_entry_status(
  p_org uuid,
  p_id text,
  p_status text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.timesheet_entries;
  v_member text;
begin
  perform public.assert_member_can_write(p_org);
  if p_status not in ('submitted', 'approved', 'locked') then
    raise exception 'Timesheet status change is not allowed' using errcode = '42501';
  end if;

  select * into v_row
  from public.timesheet_entries
  where id = p_id
    and organization_id = p_org;
  if not found then
    raise exception 'Timesheet row not found' using errcode = '42501';
  end if;

  if public.current_user_is_office_or_above(p_org) then
    null;
  else
    v_member := public.current_user_team_member_id(p_org);
    if v_member is null
       or v_row.member_id is distinct from v_member
       or v_row.status <> 'draft'
       or p_status <> 'submitted' then
      raise exception 'You can only submit your own draft time' using errcode = '42501';
    end if;
  end if;

  update public.timesheet_entries
  set status = p_status, updated_at = now()
  where id = p_id
    and organization_id = p_org;
end;
$$;

revoke all on function public.set_timesheet_entry_status(uuid, text, text) from public, anon;
grant execute on function public.set_timesheet_entry_status(uuid, text, text) to authenticated;

create or replace function public.reopen_timesheet_entry(p_org uuid, p_id text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.assert_member_can_write(p_org);
  if not public.current_user_is_office_or_above(p_org) then
    raise exception 'Office reopen required' using errcode = '42501';
  end if;

  perform set_config('jobsflow.timesheet_reopen', '1', true);

  update public.timesheet_entries
  set status = 'draft', updated_at = now()
  where id = p_id
    and organization_id = p_org
    and status in ('submitted', 'approved');
end;
$$;

revoke all on function public.reopen_timesheet_entry(uuid, text) from public, anon;
grant execute on function public.reopen_timesheet_entry(uuid, text) to authenticated;
