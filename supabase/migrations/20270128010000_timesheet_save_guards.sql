-- Timesheet save guards: bigint duration, locked rows stay locked,
-- status cannot move backward on an ordinary save, and visit rows
-- can be submitted, approved, or locked only after the visit is done
-- or cancelled. Reopen is its own function. Do not apply from the app.

alter table public.timesheet_entries
  alter column duration_ms type bigint
  using duration_ms::bigint;

drop view if exists public.timesheet_entries_no_prices;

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

create or replace function public.guard_timesheet_entry_write()
returns trigger
language plpgsql
as $$
declare
  v_job_status text;
  v_reopen boolean := coalesce(current_setting('jobsflow.timesheet_reopen', true), '') = '1';
begin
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
    select status into v_job_status
    from public.jobs
    where id = new.job_id
      and organization_id = new.organization_id;
    if v_job_status is null or v_job_status not in ('done', 'cancelled') then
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

-- Save each of the caller's rows on its own. A bad row is skipped.
create or replace function public.save_tech_timesheet_entries(p_org uuid, p_entries jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_member public.team_members;
  v_shop_rate integer;
  v_entry jsonb;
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
    exception
      when others then
        null;
    end;
  end loop;
end;
$$;

revoke all on function public.save_tech_timesheet_entries(uuid, jsonb) from public, anon;
grant execute on function public.save_tech_timesheet_entries(uuid, jsonb) to authenticated;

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
