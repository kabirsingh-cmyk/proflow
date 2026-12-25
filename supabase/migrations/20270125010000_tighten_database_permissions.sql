-- Tighten database permissions to what the app uses.

-- The app only reads this view.
revoke all on table public.team_members_visible from public, anon, authenticated;
grant select on table public.team_members_visible to authenticated;

-- Workspaces are created only through bootstrap_organization().
drop policy if exists organizations_insert on public.organizations;

-- Owner removes anyone, admin removes anyone but an owner, office removes techs.
drop policy if exists organization_members_delete on public.organization_members;
create policy organization_members_delete
  on public.organization_members for delete to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and case public.current_user_org_role(organization_id)
      when 'owner' then true
      when 'admin' then role <> 'owner'
      when 'office' then role = 'tech'
      else false
    end
  );

CREATE OR REPLACE FUNCTION public.enforce_organization_member_role_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    if actor_role is null
      or actor_role not in ('owner', 'admin', 'office')
      or (actor_role = 'office' and old.role <> 'tech')
    then
      raise exception 'Not allowed to remove this member';
    end if;
    return old;
  end if;

  return null;
end;
$function$;

-- No migration creates agent_api_keys, so a fresh database may not have it.
do $$
begin
  if to_regclass('public.agent_api_keys') is null then
    return;
  end if;
  drop policy if exists agent_api_keys_select on public.agent_api_keys;
  drop policy if exists agent_api_keys_insert on public.agent_api_keys;
  drop policy if exists agent_api_keys_update on public.agent_api_keys;
  create policy agent_api_keys_select on public.agent_api_keys for select to authenticated
    using (public.current_user_is_org_admin(organization_id));
  create policy agent_api_keys_insert on public.agent_api_keys for insert to authenticated
    with check (public.current_user_is_org_admin(organization_id));
  create policy agent_api_keys_update on public.agent_api_keys for update to authenticated
    using (public.current_user_is_org_admin(organization_id))
    with check (public.current_user_is_org_admin(organization_id));
end $$;

-- Same rows as before, without pay.
create or replace function public.agent_list_members(p_key text)
returns setof public.team_members
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_org uuid;
  v_member public.team_members;
begin
  v_org := public.agent_auth_org(p_key);
  if v_org is null then
    raise exception 'unauthorized' using errcode = '42501';
  end if;

  for v_member in
    select m.*
    from public.team_members m
    where m.organization_id = v_org
    order by m.full_name, m.id
  loop
    v_member.pay_type := 'none';
    v_member.pay_rate_cents := null;
    v_member.pay_notes := '';
    return next v_member;
  end loop;
end;
$function$;

-- A job can only be given to a crew or person from the same workspace.
CREATE OR REPLACE FUNCTION public.agent_patch_job(p_key text, p_job_id text, p_crew_id text DEFAULT NULL::text, p_assignee_id text DEFAULT NULL::text, p_clear_crew boolean DEFAULT false, p_clear_assignee boolean DEFAULT false, p_date date DEFAULT NULL::date, p_status text DEFAULT NULL::text, p_started_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_paused_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_on_site_accumulated_ms integer DEFAULT NULL::integer, p_completed_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_sort_order integer DEFAULT NULL::integer, p_on_demand boolean DEFAULT NULL::boolean, p_internal_notes text DEFAULT NULL::text)
 RETURNS jobs
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_org uuid;
  v_job public.jobs;
begin
  v_org := public.agent_auth_org(p_key);
  if v_org is null then
    raise exception 'unauthorized' using errcode = '42501';
  end if;

  select * into v_job
  from public.jobs
  where id = p_job_id
    and organization_id = v_org
  for update;

  if not found then
    raise exception 'job_not_found' using errcode = 'P0002';
  end if;

  if p_status is not null and p_status not in (
    'scheduled', 'en_route', 'in_progress', 'paused', 'done', 'cancelled', 'rescheduled'
  ) then
    raise exception 'invalid_status' using errcode = '22023';
  end if;

  if p_crew_id is not null and not p_clear_crew and not exists (
    select 1 from public.crews c where c.id = p_crew_id and c.organization_id = v_org
  ) then
    raise exception 'crew_not_found' using errcode = 'P0002';
  end if;
  -- jobs.assignee_id holds a team_members id (current_user_is_job_assignee).
  if p_assignee_id is not null and not p_clear_assignee and not exists (
    select 1 from public.team_members m where m.id = p_assignee_id and m.organization_id = v_org
  ) then
    raise exception 'assignee_not_found' using errcode = 'P0002';
  end if;

  update public.jobs
  set
    crew_id = case
      when p_clear_crew then null
      when p_crew_id is not null then p_crew_id
      else crew_id
    end,
    assignee_id = case
      when p_clear_assignee then null
      when p_assignee_id is not null then p_assignee_id
      else assignee_id
    end,
    date = coalesce(p_date, date),
    status = coalesce(p_status, status),
    started_at = case
      when p_started_at is not null then p_started_at
      else started_at
    end,
    paused_at = case
      when p_status = 'in_progress' then null
      when p_paused_at is not null then p_paused_at
      else paused_at
    end,
    on_site_accumulated_ms = coalesce(p_on_site_accumulated_ms, on_site_accumulated_ms),
    completed_at = case
      when p_status in ('scheduled', 'en_route', 'in_progress', 'paused') then null
      when p_completed_at is not null then p_completed_at
      else completed_at
    end,
    sort_order = coalesce(p_sort_order, sort_order),
    on_demand = coalesce(p_on_demand, on_demand),
    updated_at = now()
  where id = p_job_id
    and organization_id = v_org
  returning * into v_job;

  if p_internal_notes is not null then
    insert into public.job_staff (job_id, organization_id, internal_notes)
    values (p_job_id, v_org, p_internal_notes)
    on conflict (job_id) do update
    set
      internal_notes = excluded.internal_notes,
      updated_at = now();
  end if;

  return v_job;
end;
$function$;
