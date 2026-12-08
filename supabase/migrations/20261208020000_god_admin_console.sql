-- Proflow god admin (platform operator) console
-- Fail-closed: org owners are NOT platform admins by default.
-- All elevated RPCs require is_platform_admin(); revoke from anon.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table if not exists public.platform_admin_email_allowlist (
  email text primary key,
  note text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.platform_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  note text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null
);

create unique index if not exists platform_admins_email_uidx
  on public.platform_admins (lower(email));

create table if not exists public.support_sessions (
  id uuid primary key default gen_random_uuid(),
  operator_user_id uuid not null references auth.users (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  note text not null default ''
);

create index if not exists support_sessions_active_idx
  on public.support_sessions (operator_user_id)
  where ended_at is null;

create index if not exists support_sessions_org_idx
  on public.support_sessions (organization_id, started_at desc);

-- At most one active support session per operator
create unique index if not exists support_sessions_one_active_uidx
  on public.support_sessions (operator_user_id)
  where ended_at is null;

create table if not exists public.platform_audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid references auth.users (id) on delete set null,
  actor_email text not null default '',
  action text not null,
  organization_id uuid references public.organizations (id) on delete set null,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists platform_audit_log_created_idx
  on public.platform_audit_log (created_at desc);

create index if not exists platform_audit_log_org_idx
  on public.platform_audit_log (organization_id, created_at desc);

create table if not exists public.feature_flags (
  id uuid primary key default gen_random_uuid(),
  key text not null,
  organization_id uuid references public.organizations (id) on delete cascade,
  enabled boolean not null default false,
  description text not null default '',
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);

-- Global row: organization_id is null. Org override: organization_id set.
create unique index if not exists feature_flags_global_key_uidx
  on public.feature_flags (key)
  where organization_id is null;

create unique index if not exists feature_flags_org_key_uidx
  on public.feature_flags (organization_id, key)
  where organization_id is not null;

create trigger feature_flags_set_updated_at
  before update on public.feature_flags
  for each row execute function public.set_updated_at();

-- Seed default global flags (idempotent)
insert into public.feature_flags (key, organization_id, enabled, description)
select v.key, null, v.enabled, v.description
from (
  values
    ('portal', true, 'Customer portal shell'),
    ('payments_mock', true, 'Mock multi-rail invoice payments (no live Stripe)')
) as v(key, enabled, description)
where not exists (
  select 1
  from public.feature_flags f
  where f.key = v.key
    and f.organization_id is null
);

-- ---------------------------------------------------------------------------
-- RLS (fail closed — no anon/authenticated table access except via RPCs)
-- ---------------------------------------------------------------------------

alter table public.platform_admin_email_allowlist enable row level security;
alter table public.platform_admins enable row level security;
alter table public.support_sessions enable row level security;
alter table public.platform_audit_log enable row level security;
alter table public.feature_flags enable row level security;

-- No direct table policies for authenticated — operators use SECURITY DEFINER RPCs.
-- Service role bypasses RLS for ops/scripts.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create or replace function public.current_user_email()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select lower(coalesce(
    nullif(auth.jwt() ->> 'email', ''),
    (select u.email from auth.users u where u.id = auth.uid())
  ));
$$;

revoke all on function public.current_user_email() from public;
revoke all on function public.current_user_email() from anon;
grant execute on function public.current_user_email() to authenticated;

create or replace function public.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    auth.uid() is not null
    and (
      exists (
        select 1
        from public.platform_admins a
        where a.user_id = auth.uid()
      )
      or exists (
        select 1
        from public.platform_admin_email_allowlist e
        where e.email = public.current_user_email()
      )
    );
$$;

revoke all on function public.is_platform_admin() from public;
revoke all on function public.is_platform_admin() from anon;
grant execute on function public.is_platform_admin() to authenticated;

create or replace function public.write_platform_audit(
  p_action text,
  p_organization_id uuid default null,
  p_meta jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.platform_audit_log (
    actor_user_id,
    actor_email,
    action,
    organization_id,
    meta
  )
  values (
    auth.uid(),
    coalesce(public.current_user_email(), ''),
    p_action,
    p_organization_id,
    coalesce(p_meta, '{}'::jsonb)
  );
end;
$$;

revoke all on function public.write_platform_audit(text, uuid, jsonb) from public;
revoke all on function public.write_platform_audit(text, uuid, jsonb) from anon;
revoke all on function public.write_platform_audit(text, uuid, jsonb) from authenticated;
-- callable only from other definer functions / service_role
grant execute on function public.write_platform_audit(text, uuid, jsonb) to service_role;

-- Extend org scope with active support sessions (enter-as)
create or replace function public.current_user_org_ids()
returns setof uuid
language sql
stable
security definer
set search_path = public
as $$
  select organization_id
  from public.organization_members
  where user_id = (select auth.uid())
  union
  select s.organization_id
  from public.support_sessions s
  where s.operator_user_id = (select auth.uid())
    and s.ended_at is null
    and public.is_platform_admin();
$$;

revoke all on function public.current_user_org_ids() from public;
revoke all on function public.current_user_org_ids() from anon;
grant execute on function public.current_user_org_ids() to authenticated;

-- ---------------------------------------------------------------------------
-- Operator RPCs
-- ---------------------------------------------------------------------------

-- Claim / refresh platform_admins row when email is allowlisted (or already admin)
create or replace function public.ensure_platform_admin_self()
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text;
  v_uid uuid;
begin
  v_uid := auth.uid();
  if v_uid is null then
    return false;
  end if;

  v_email := public.current_user_email();
  if v_email is null or v_email = '' then
    return false;
  end if;

  if not public.is_platform_admin() then
    return false;
  end if;

  insert into public.platform_admins (user_id, email, note)
  values (v_uid, v_email, 'auto-claimed from allowlist or existing admin')
  on conflict (user_id) do update
    set email = excluded.email;

  return true;
end;
$$;

revoke all on function public.ensure_platform_admin_self() from public;
revoke all on function public.ensure_platform_admin_self() from anon;
grant execute on function public.ensure_platform_admin_self() to authenticated;

create or replace function public.god_list_tenants(p_search text default null)
returns table (
  id uuid,
  name text,
  slug text,
  created_at timestamptz,
  member_count bigint,
  settings jsonb
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  q text := nullif(trim(coalesce(p_search, '')), '');
begin
  if not public.is_platform_admin() then
    raise exception 'not_platform_admin' using errcode = '42501';
  end if;

  return query
  select
    o.id,
    o.name,
    o.slug,
    o.created_at,
    (
      select count(*)::bigint
      from public.organization_members m
      where m.organization_id = o.id
    ) as member_count,
    o.settings
  from public.organizations o
  where
    q is null
    or o.name ilike '%' || q || '%'
    or o.slug ilike '%' || q || '%'
  order by o.created_at desc;
end;
$$;

revoke all on function public.god_list_tenants(text) from public;
revoke all on function public.god_list_tenants(text) from anon;
grant execute on function public.god_list_tenants(text) to authenticated;

create or replace function public.god_get_tenant(p_org_id uuid)
returns table (
  id uuid,
  name text,
  slug text,
  created_at timestamptz,
  updated_at timestamptz,
  seeded_at timestamptz,
  member_count bigint,
  customer_count bigint,
  job_count bigint,
  settings jsonb,
  members jsonb
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'not_platform_admin' using errcode = '42501';
  end if;

  return query
  select
    o.id,
    o.name,
    o.slug,
    o.created_at,
    o.updated_at,
    o.seeded_at,
    (
      select count(*)::bigint
      from public.organization_members m
      where m.organization_id = o.id
    ),
    (
      select count(*)::bigint
      from public.customers c
      where c.organization_id = o.id
    ),
    (
      select count(*)::bigint
      from public.jobs j
      where j.organization_id = o.id
    ),
    o.settings,
    coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'user_id', m.user_id,
            'role', m.role,
            'created_at', m.created_at,
            'email', u.email
          )
          order by m.created_at
        )
        from public.organization_members m
        left join auth.users u on u.id = m.user_id
        where m.organization_id = o.id
      ),
      '[]'::jsonb
    ) as members
  from public.organizations o
  where o.id = p_org_id;
end;
$$;

revoke all on function public.god_get_tenant(uuid) from public;
revoke all on function public.god_get_tenant(uuid) from anon;
grant execute on function public.god_get_tenant(uuid) to authenticated;

create or replace function public.god_enter_support(
  p_org_id uuid,
  p_note text default ''
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session_id uuid;
  v_uid uuid := auth.uid();
begin
  if not public.is_platform_admin() then
    raise exception 'not_platform_admin' using errcode = '42501';
  end if;

  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;

  if not exists (select 1 from public.organizations o where o.id = p_org_id) then
    raise exception 'org_not_found' using errcode = 'P0002';
  end if;

  -- End any active session first
  update public.support_sessions
  set ended_at = now()
  where operator_user_id = v_uid
    and ended_at is null;

  insert into public.support_sessions (
    operator_user_id,
    organization_id,
    note
  )
  values (
    v_uid,
    p_org_id,
    coalesce(p_note, '')
  )
  returning id into v_session_id;

  perform public.write_platform_audit(
    'support_enter',
    p_org_id,
    jsonb_build_object(
      'session_id', v_session_id,
      'note', coalesce(p_note, '')
    )
  );

  return v_session_id;
end;
$$;

revoke all on function public.god_enter_support(uuid, text) from public;
revoke all on function public.god_enter_support(uuid, text) from anon;
grant execute on function public.god_enter_support(uuid, text) to authenticated;

create or replace function public.god_exit_support()
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_org uuid;
  v_session uuid;
  n int := 0;
begin
  if not public.is_platform_admin() then
    raise exception 'not_platform_admin' using errcode = '42501';
  end if;

  if v_uid is null then
    return false;
  end if;

  select id, organization_id
  into v_session, v_org
  from public.support_sessions
  where operator_user_id = v_uid
    and ended_at is null
  order by started_at desc
  limit 1;

  if v_session is null then
    return false;
  end if;

  update public.support_sessions
  set ended_at = now()
  where id = v_session;

  get diagnostics n = row_count;

  perform public.write_platform_audit(
    'support_exit',
    v_org,
    jsonb_build_object('session_id', v_session)
  );

  return n > 0;
end;
$$;

revoke all on function public.god_exit_support() from public;
revoke all on function public.god_exit_support() from anon;
grant execute on function public.god_exit_support() to authenticated;

create or replace function public.god_active_support_session()
returns table (
  session_id uuid,
  organization_id uuid,
  org_name text,
  org_slug text,
  started_at timestamptz,
  note text
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_platform_admin() then
    return;
  end if;

  return query
  select
    s.id as session_id,
    s.organization_id,
    o.name as org_name,
    o.slug as org_slug,
    s.started_at,
    s.note
  from public.support_sessions s
  join public.organizations o on o.id = s.organization_id
  where s.operator_user_id = auth.uid()
    and s.ended_at is null
  order by s.started_at desc
  limit 1;
end;
$$;

revoke all on function public.god_active_support_session() from public;
revoke all on function public.god_active_support_session() from anon;
grant execute on function public.god_active_support_session() to authenticated;

create or replace function public.god_list_feature_flags(p_org_id uuid default null)
returns table (
  id uuid,
  key text,
  organization_id uuid,
  enabled boolean,
  description text,
  updated_at timestamptz,
  scope text
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'not_platform_admin' using errcode = '42501';
  end if;

  return query
  select
    f.id,
    f.key,
    f.organization_id,
    f.enabled,
    f.description,
    f.updated_at,
    case when f.organization_id is null then 'global' else 'org' end as scope
  from public.feature_flags f
  where
    (p_org_id is null and f.organization_id is null)
    or (p_org_id is not null and (f.organization_id is null or f.organization_id = p_org_id))
  order by f.key, f.organization_id nulls first;
end;
$$;

revoke all on function public.god_list_feature_flags(uuid) from public;
revoke all on function public.god_list_feature_flags(uuid) from anon;
grant execute on function public.god_list_feature_flags(uuid) to authenticated;

create or replace function public.god_set_feature_flag(
  p_key text,
  p_enabled boolean,
  p_org_id uuid default null,
  p_description text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_key text := lower(trim(p_key));
begin
  if not public.is_platform_admin() then
    raise exception 'not_platform_admin' using errcode = '42501';
  end if;

  if v_key is null or v_key = '' then
    raise exception 'invalid_flag_key' using errcode = '22023';
  end if;

  if p_org_id is null then
    select f.id into v_id
    from public.feature_flags f
    where f.key = v_key
      and f.organization_id is null
    limit 1;

    if v_id is null then
      insert into public.feature_flags (key, organization_id, enabled, description, updated_by)
      values (v_key, null, p_enabled, coalesce(p_description, ''), auth.uid())
      returning id into v_id;
    else
      update public.feature_flags
      set
        enabled = p_enabled,
        description = case
          when p_description is null then description
          else p_description
        end,
        updated_by = auth.uid(),
        updated_at = now()
      where id = v_id;
    end if;
  else
    select f.id into v_id
    from public.feature_flags f
    where f.key = v_key
      and f.organization_id = p_org_id
    limit 1;

    if v_id is null then
      insert into public.feature_flags (key, organization_id, enabled, description, updated_by)
      values (v_key, p_org_id, p_enabled, coalesce(p_description, ''), auth.uid())
      returning id into v_id;
    else
      update public.feature_flags
      set
        enabled = p_enabled,
        description = case
          when p_description is null then description
          else p_description
        end,
        updated_by = auth.uid(),
        updated_at = now()
      where id = v_id;
    end if;
  end if;

  perform public.write_platform_audit(
    'feature_flag_set',
    p_org_id,
    jsonb_build_object(
      'key', v_key,
      'enabled', p_enabled,
      'flag_id', v_id
    )
  );

  return v_id;
end;
$$;

revoke all on function public.god_set_feature_flag(text, boolean, uuid, text) from public;
revoke all on function public.god_set_feature_flag(text, boolean, uuid, text) from anon;
grant execute on function public.god_set_feature_flag(text, boolean, uuid, text) to authenticated;

create or replace function public.god_list_audit(p_limit int default 50)
returns table (
  id uuid,
  actor_user_id uuid,
  actor_email text,
  action text,
  organization_id uuid,
  org_name text,
  meta jsonb,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_limit int := least(greatest(coalesce(p_limit, 50), 1), 200);
begin
  if not public.is_platform_admin() then
    raise exception 'not_platform_admin' using errcode = '42501';
  end if;

  return query
  select
    a.id,
    a.actor_user_id,
    a.actor_email,
    a.action,
    a.organization_id,
    o.name as org_name,
    a.meta,
    a.created_at
  from public.platform_audit_log a
  left join public.organizations o on o.id = a.organization_id
  order by a.created_at desc
  limit v_limit;
end;
$$;

revoke all on function public.god_list_audit(int) from public;
revoke all on function public.god_list_audit(int) from anon;
grant execute on function public.god_list_audit(int) to authenticated;

-- Resolve effective flag for an org (org override wins over global)
create or replace function public.feature_flag_enabled(
  p_key text,
  p_org_id uuid default null
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (
      select f.enabled
      from public.feature_flags f
      where f.key = lower(trim(p_key))
        and p_org_id is not null
        and f.organization_id = p_org_id
      limit 1
    ),
    (
      select f.enabled
      from public.feature_flags f
      where f.key = lower(trim(p_key))
        and f.organization_id is null
      limit 1
    ),
    false
  );
$$;

revoke all on function public.feature_flag_enabled(text, uuid) from public;
revoke all on function public.feature_flag_enabled(text, uuid) from anon;
grant execute on function public.feature_flag_enabled(text, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Seed allowlist: Kabir's known Proflow operator email (fail-closed for others)
-- Additional emails: PLATFORM_ADMIN_EMAILS env (app gate) + insert into this table
-- ---------------------------------------------------------------------------

insert into public.platform_admin_email_allowlist (email, note)
values
  (lower('9888494842@outlook.com'), 'Kabir — Proflow operator')
on conflict (email) do nothing;
