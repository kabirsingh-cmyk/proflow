-- Critical permission fixes. Apply this file in a later maintenance window.
-- This change set does not apply it to hosted Supabase.
--
-- SEC-12: only an owner can change membership roles, and only an owner can
--         remove the owner. A member cannot promote themselves.
-- SEC-01: join_organization no longer admits a signed-in user by slug.
-- SEC-13: technicians cannot read pay_rate_cents, pay_type, or pay_notes.

-- SEC-12 -------------------------------------------------------------------

create or replace function public.enforce_organization_member_role_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  actor_role text;
begin
  -- Invite accept, bootstrap, and the service role run as the function owner.
  -- Direct PostgREST writes run as authenticated and must pass the role check.
  if current_user is distinct from 'authenticated' then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if new.organization_id is distinct from old.organization_id
      or new.user_id is distinct from old.user_id then
      raise exception 'Membership identity cannot be changed';
    end if;

    if new.role is distinct from old.role then
      select m.role into actor_role
      from public.organization_members m
      where m.organization_id = old.organization_id
        and m.user_id = (select auth.uid());

      if actor_role is distinct from 'owner' then
        raise exception 'Only an owner can change membership roles';
      end if;
      if old.user_id = (select auth.uid()) and new.role is distinct from 'owner' then
        raise exception 'The owner cannot remove their own owner role';
      end if;
      if old.user_id = (select auth.uid()) then
        raise exception 'A member cannot promote themselves';
      end if;
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    select m.role into actor_role
    from public.organization_members m
    where m.organization_id = old.organization_id
      and m.user_id = (select auth.uid());

    if old.role = 'owner' and actor_role is distinct from 'owner' then
      raise exception 'Only an owner can remove the owner';
    end if;
    if actor_role is null or actor_role not in ('owner', 'admin', 'office') then
      raise exception 'Not allowed to remove this member';
    end if;
    return old;
  end if;

  return null;
end;
$$;

drop trigger if exists organization_members_role_guard on public.organization_members;
create trigger organization_members_role_guard
  before update or delete on public.organization_members
  for each row
  execute function public.enforce_organization_member_role_guard();

drop policy if exists organization_members_update on public.organization_members;
create policy organization_members_update on public.organization_members
  for update to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_org_role(organization_id) = 'owner'
  )
  with check (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_org_role(organization_id) = 'owner'
    and role in ('owner', 'admin', 'office', 'tech')
  );

drop policy if exists organization_members_delete on public.organization_members;
create policy organization_members_delete on public.organization_members
  for delete to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and (
      public.current_user_org_role(organization_id) = 'owner'
      or (
        role <> 'owner'
        and public.current_user_org_role(organization_id) in ('admin', 'office')
      )
    )
  );

-- SEC-01 -------------------------------------------------------------------

create or replace function public.join_organization(
  org_slug text,
  p_membership_role text default 'tech'
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Slug join stays closed. Membership is granted only by accept_organization_invite.
  raise exception 'A workspace invite is required';
end;
$$;

revoke all on function public.join_organization(text, text) from public;
revoke all on function public.join_organization(text, text) from anon;
grant execute on function public.join_organization(text, text) to authenticated;

-- SEC-13 -------------------------------------------------------------------

revoke select (pay_rate_cents, pay_type, pay_notes)
  on table public.team_members from anon, authenticated;

create or replace view public.team_members_visible
with (security_barrier = true)
as
select
  m.id,
  m.organization_id,
  m.full_name,
  m.title,
  m.email,
  m.phone,
  m.secondary_phone,
  m.preferred_contact,
  m.photo_data_url,
  m.home_address,
  m.sms_opt_in,
  m.employee_id,
  m.employment_type,
  m.employment_status,
  m.hire_date,
  m.skills,
  m.credentials,
  m.availability_days,
  m.preferred_shift,
  m.max_jobs_per_day,
  case
    when public.current_user_is_office_or_above(m.organization_id) then m.pay_type
    else 'none'
  end as pay_type,
  case
    when public.current_user_is_office_or_above(m.organization_id) then m.pay_rate_cents
    else null
  end as pay_rate_cents,
  case
    when public.current_user_is_office_or_above(m.organization_id) then m.pay_notes
    else ''
  end as pay_notes,
  m.vehicle_label,
  m.equipment_notes,
  m.emergency_name,
  m.emergency_phone,
  m.emergency_relation,
  m.activity,
  m.role_id,
  m.status,
  m.crew_ids,
  m.auth_user_id,
  m.invited_at,
  m.joined_at,
  m.notes,
  m.created_at,
  m.updated_at
from public.team_members m
where m.organization_id in (select public.current_user_org_ids());

revoke all on table public.team_members_visible from public, anon;
grant select on table public.team_members_visible to authenticated;
