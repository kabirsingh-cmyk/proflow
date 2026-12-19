-- Capture the Becca agent functions that exist on production and in no
-- earlier migration. Definitions below are pg_get_functiondef from prod.
-- Apply this before 20270107010000_portal_staff_columns.sql, which recreates
-- agent_patch_job so p_internal_notes writes job_staff.
--
-- agent_hash_key calls extensions.digest. Production already has pgcrypto
-- in the extensions schema.

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

CREATE OR REPLACE FUNCTION public.agent_hash_key(p_key text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'extensions'
AS $function$
  select encode(extensions.digest(convert_to(p_key, 'UTF8'), 'sha256'), 'hex');
$function$;

CREATE OR REPLACE FUNCTION public.agent_auth_org(p_key text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  v_org uuid;
  v_id uuid;
begin
  if p_key is null or length(trim(p_key)) < 16 then
    return null;
  end if;

  select k.organization_id, k.id
    into v_org, v_id
  from public.agent_api_keys k
  where k.key_hash = public.agent_hash_key(trim(p_key))
    and k.revoked_at is null
  limit 1;

  if v_org is null then
    return null;
  end if;

  update public.agent_api_keys
    set last_used_at = now()
  where id = v_id;

  return v_org;
end;
$function$;

CREATE OR REPLACE FUNCTION public.agent_jobs_for_date(p_key text, p_date date)
 RETURNS SETOF jobs
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_org uuid;
begin
  v_org := public.agent_auth_org(p_key);
  if v_org is null then
    raise exception 'unauthorized' using errcode = '42501';
  end if;

  return query
    select j.*
    from public.jobs j
    where j.organization_id = v_org
      and j.date = p_date
    order by j.sort_order, j.start_time, j.id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.agent_list_crews(p_key text)
 RETURNS SETOF crews
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_org uuid;
begin
  v_org := public.agent_auth_org(p_key);
  if v_org is null then
    raise exception 'unauthorized' using errcode = '42501';
  end if;

  return query
    select c.*
    from public.crews c
    where c.organization_id = v_org
    order by c.name, c.id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.agent_list_members(p_key text)
 RETURNS SETOF team_members
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_org uuid;
begin
  v_org := public.agent_auth_org(p_key);
  if v_org is null then
    raise exception 'unauthorized' using errcode = '42501';
  end if;

  return query
    select m.*
    from public.team_members m
    where m.organization_id = v_org
    order by m.full_name, m.id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.agent_org_meta(p_key text)
 RETURNS TABLE(id uuid, name text, slug text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_org uuid;
begin
  v_org := public.agent_auth_org(p_key);
  if v_org is null then
    raise exception 'unauthorized' using errcode = '42501';
  end if;

  return query
    select o.id, o.name, o.slug
    from public.organizations o
    where o.id = v_org;
end;
$function$;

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
    internal_notes = coalesce(p_internal_notes, internal_notes),
    updated_at = now()
  where id = p_job_id
    and organization_id = v_org
  returning * into v_job;

  return v_job;
end;
$function$;

-- Production grants: postgres and service_role only. No anon or authenticated execute.
revoke all on function public.agent_hash_key(text) from public, anon, authenticated;
revoke all on function public.agent_auth_org(text) from public, anon, authenticated;
revoke all on function public.agent_jobs_for_date(text, date) from public, anon, authenticated;
revoke all on function public.agent_list_crews(text) from public, anon, authenticated;
revoke all on function public.agent_list_members(text) from public, anon, authenticated;
revoke all on function public.agent_org_meta(text) from public, anon, authenticated;
revoke all on function public.agent_patch_job(
  text, text, text, text, boolean, boolean, date, text,
  timestamp with time zone, timestamp with time zone, integer,
  timestamp with time zone, integer, boolean, text
) from public, anon, authenticated;

grant execute on function public.agent_hash_key(text) to service_role;
grant execute on function public.agent_auth_org(text) to service_role;
grant execute on function public.agent_jobs_for_date(text, date) to service_role;
grant execute on function public.agent_list_crews(text) to service_role;
grant execute on function public.agent_list_members(text) to service_role;
grant execute on function public.agent_org_meta(text) to service_role;
grant execute on function public.agent_patch_job(
  text, text, text, text, boolean, boolean, date, text,
  timestamp with time zone, timestamp with time zone, integer,
  timestamp with time zone, integer, boolean, text
) to service_role;
