-- Becca / external agent API keys + security-definer RPCs for dispatch.
-- Agent routes authenticate with Bearer pf_becca_… — no service_role in the Next app.

create extension if not exists pgcrypto with schema extensions;

create table public.agent_api_keys (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  provider text not null default 'becca'
    check (provider in ('becca', 'generic')),
  name text not null default 'GetBecca',
  key_prefix text not null,
  key_hash text not null,
  scopes text[] not null default array['dispatch:read', 'dispatch:write']::text[],
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (key_hash)
);

create index agent_api_keys_org_idx on public.agent_api_keys (organization_id);
create index agent_api_keys_prefix_idx on public.agent_api_keys (key_prefix);

alter table public.agent_api_keys enable row level security;

create policy agent_api_keys_select on public.agent_api_keys
  for select to authenticated
  using (organization_id in (select public.current_user_org_ids()));

create policy agent_api_keys_insert on public.agent_api_keys
  for insert to authenticated
  with check (organization_id in (select public.current_user_org_ids()));

create policy agent_api_keys_update on public.agent_api_keys
  for update to authenticated
  using (organization_id in (select public.current_user_org_ids()))
  with check (organization_id in (select public.current_user_org_ids()));

create or replace function public.agent_hash_key(p_key text)
returns text
language sql
immutable
set search_path = public, extensions
as $$
  select encode(extensions.digest(convert_to(p_key, 'UTF8'), 'sha256'), 'hex');
$$;

create or replace function public.agent_auth_org(p_key text)
returns uuid
language plpgsql
security definer
set search_path = public, extensions
as $$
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
$$;

revoke all on function public.agent_auth_org(text) from public;
grant execute on function public.agent_auth_org(text) to anon, authenticated;

create or replace function public.agent_jobs_for_date(p_key text, p_date date)
returns setof public.jobs
language plpgsql
security definer
set search_path = public
as $$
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
$$;

revoke all on function public.agent_jobs_for_date(text, date) from public;
grant execute on function public.agent_jobs_for_date(text, date) to anon, authenticated;

create or replace function public.agent_list_crews(p_key text)
returns setof public.crews
language plpgsql
security definer
set search_path = public
as $$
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
$$;

revoke all on function public.agent_list_crews(text) from public;
grant execute on function public.agent_list_crews(text) to anon, authenticated;

create or replace function public.agent_list_members(p_key text)
returns setof public.team_members
language plpgsql
security definer
set search_path = public
as $$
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
$$;

revoke all on function public.agent_list_members(text) from public;
grant execute on function public.agent_list_members(text) to anon, authenticated;

create or replace function public.agent_org_meta(p_key text)
returns table (id uuid, name text, slug text)
language plpgsql
security definer
set search_path = public
as $$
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
$$;

revoke all on function public.agent_org_meta(text) from public;
grant execute on function public.agent_org_meta(text) to anon, authenticated;

create or replace function public.agent_patch_job(
  p_key text,
  p_job_id text,
  p_crew_id text default null,
  p_assignee_id text default null,
  p_clear_crew boolean default false,
  p_clear_assignee boolean default false,
  p_date date default null,
  p_status text default null,
  p_started_at timestamptz default null,
  p_paused_at timestamptz default null,
  p_on_site_accumulated_ms integer default null,
  p_completed_at timestamptz default null,
  p_sort_order integer default null,
  p_on_demand boolean default null,
  p_internal_notes text default null
)
returns public.jobs
language plpgsql
security definer
set search_path = public
as $$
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
$$;

revoke all on function public.agent_patch_job(
  text, text, text, text, boolean, boolean, date, text,
  timestamptz, timestamptz, integer, timestamptz, integer, boolean, text
) from public;
grant execute on function public.agent_patch_job(
  text, text, text, text, boolean, boolean, date, text,
  timestamptz, timestamptz, integer, timestamptz, integer, boolean, text
) to anon, authenticated;
