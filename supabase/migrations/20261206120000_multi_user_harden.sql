-- Multi-user harden pass:
-- 1) Close organization_members self-insert hole (DEFINER invite/join only)
-- 2) Invite tokens with membership role + team_members.auth_user_id link
-- 3) join_organization defaults to tech (not admin)
-- 4) Lock agent_* EXECUTE away from anon (service_role only)

-- Membership role vocabulary ------------------------------------------------

alter table public.organization_members
  drop constraint if exists organization_members_role_check;

alter table public.organization_members
  add constraint organization_members_role_check
  check (role in ('owner', 'admin', 'office', 'tech'));

-- Normalize any legacy non-owner roles that are not admin → tech ------------
update public.organization_members
set role = 'tech'
where role not in ('owner', 'admin', 'office', 'tech');

-- Close direct INSERT hole: membership rows only via SECURITY DEFINER RPCs -
drop policy if exists organization_members_insert on public.organization_members;

-- Invites -------------------------------------------------------------------

create table if not exists public.organization_invites (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  email text not null,
  full_name text not null default '',
  membership_role text not null default 'tech'
    check (membership_role in ('admin', 'office', 'tech')),
  team_role_id text not null default 'crew_standard',
  team_member_id text,
  crew_ids text[] not null default '{}',
  token text not null unique,
  invited_by uuid,
  expires_at timestamptz not null default (now() + interval '14 days'),
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists organization_invites_org_idx
  on public.organization_invites (organization_id);

create index if not exists organization_invites_email_idx
  on public.organization_invites (organization_id, lower(email));

create unique index if not exists organization_invites_open_email_uidx
  on public.organization_invites (organization_id, lower(email))
  where accepted_at is null and revoked_at is null;

alter table public.organization_invites enable row level security;

drop policy if exists organization_invites_select on public.organization_invites;
create policy organization_invites_select on public.organization_invites
  for select to authenticated
  using (organization_id in (select public.current_user_org_ids()));

-- Helpers -------------------------------------------------------------------

create or replace function public.current_user_is_org_admin(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.organization_members m
    where m.organization_id = p_org
      and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin')
  );
$$;

revoke all on function public.current_user_is_org_admin(uuid) from public;
revoke all on function public.current_user_is_org_admin(uuid) from anon;
grant execute on function public.current_user_is_org_admin(uuid) to authenticated;

create or replace function public.map_team_role_to_membership(p_team_role text)
returns text
language sql
immutable
set search_path = public
as $$
  select case
    when p_team_role = 'admin' then 'admin'
    when p_team_role = 'manager' then 'office'
    when p_team_role in ('crew_chief', 'crew_standard', 'crew_limited') then 'tech'
    else 'tech'
  end;
$$;

revoke all on function public.map_team_role_to_membership(text) from public;
grant execute on function public.map_team_role_to_membership(text) to authenticated;

-- Peek invite (token is the secret; safe for signup form prefill) -----------

create or replace function public.get_organization_invite(invite_token text)
returns table (
  email text,
  full_name text,
  membership_role text,
  team_role_id text,
  organization_name text,
  organization_slug text,
  expires_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
  select
    i.email,
    i.full_name,
    i.membership_role,
    i.team_role_id,
    o.name,
    o.slug,
    i.expires_at
  from public.organization_invites i
  join public.organizations o on o.id = i.organization_id
  where i.token = trim(invite_token)
    and i.accepted_at is null
    and i.revoked_at is null
    and i.expires_at > now()
  limit 1;
end;
$$;

revoke all on function public.get_organization_invite(text) from public;
grant execute on function public.get_organization_invite(text) to anon, authenticated;

-- Create invite (owner/admin only) ------------------------------------------

create or replace function public.create_organization_invite(
  p_email text,
  p_full_name text default '',
  p_team_role_id text default 'crew_standard',
  p_crew_ids text[] default '{}',
  p_team_member_id text default null
)
returns table (
  invite_id uuid,
  token text,
  membership_role text,
  organization_id uuid,
  organization_slug text,
  expires_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := (select auth.uid());
  org uuid;
  org_slug text;
  email_norm text;
  role_mem text;
  role_team text;
  tok text;
  inv_id uuid;
  exp timestamptz;
begin
  if uid is null then
    raise exception 'Not authenticated';
  end if;

  select m.organization_id, o.slug
    into org, org_slug
  from public.organization_members m
  join public.organizations o on o.id = m.organization_id
  where m.user_id = uid
    and m.role in ('owner', 'admin')
  order by m.created_at asc
  limit 1;

  if org is null then
    raise exception 'Only owners and admins can invite';
  end if;

  email_norm := lower(trim(p_email));
  if email_norm is null or email_norm = '' or position('@' in email_norm) = 0 then
    raise exception 'Valid email is required';
  end if;

  role_team := case
    when p_team_role_id in ('admin', 'manager', 'crew_chief', 'crew_standard', 'crew_limited')
      then p_team_role_id
    else 'crew_standard'
  end;
  role_mem := public.map_team_role_to_membership(role_team);

  -- Revoke any prior open invite for this email in the org
  update public.organization_invites i
  set revoked_at = now()
  where i.organization_id = org
    and lower(i.email) = email_norm
    and i.accepted_at is null
    and i.revoked_at is null;

  tok := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  exp := now() + interval '14 days';

  insert into public.organization_invites (
    organization_id, email, full_name, membership_role, team_role_id,
    team_member_id, crew_ids, token, invited_by, expires_at
  )
  values (
    org, email_norm, coalesce(nullif(trim(p_full_name), ''), ''),
    role_mem, role_team, p_team_member_id, coalesce(p_crew_ids, '{}'),
    tok, uid, exp
  )
  returning id into inv_id;

  invite_id := inv_id;
  token := tok;
  membership_role := role_mem;
  organization_id := org;
  organization_slug := org_slug;
  expires_at := exp;
  return next;
end;
$$;

revoke all on function public.create_organization_invite(text, text, text, text[], text) from public;
revoke all on function public.create_organization_invite(text, text, text, text[], text) from anon;
grant execute on function public.create_organization_invite(text, text, text, text[], text) to authenticated;

-- Accept invite → membership + auth_user_id link ----------------------------

create or replace function public.accept_organization_invite(invite_token text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := (select auth.uid());
  inv public.organization_invites%rowtype;
  existing uuid;
  user_email text;
begin
  if uid is null then
    raise exception 'Not authenticated';
  end if;

  select * into inv
  from public.organization_invites
  where token = trim(invite_token)
  limit 1;

  if inv.id is null then
    raise exception 'Invite not found';
  end if;
  if inv.revoked_at is not null then
    raise exception 'Invite was revoked';
  end if;
  if inv.accepted_at is not null then
    raise exception 'Invite already used';
  end if;
  if inv.expires_at <= now() then
    raise exception 'Invite expired';
  end if;

  select email into user_email from auth.users where id = uid;
  if user_email is null or lower(user_email) <> lower(inv.email) then
    raise exception 'Sign in with the invited email (%)', inv.email;
  end if;

  select organization_id into existing
  from public.organization_members
  where user_id = uid
  limit 1;
  if existing is not null and existing <> inv.organization_id then
    raise exception 'Already a member of another workspace';
  end if;

  insert into public.organization_members (organization_id, user_id, role)
  values (inv.organization_id, uid, inv.membership_role)
  on conflict (organization_id, user_id) do update
    set role = excluded.role;

  if inv.team_member_id is not null then
    update public.team_members
    set
      auth_user_id = uid,
      status = 'active',
      joined_at = coalesce(joined_at, now()),
      role_id = inv.team_role_id,
      email = inv.email,
      full_name = case
        when coalesce(nullif(trim(full_name), ''), '') = '' then inv.full_name
        else full_name
      end,
      updated_at = now()
    where id = inv.team_member_id
      and organization_id = inv.organization_id;
  else
    -- Link any pending roster row with matching email
    update public.team_members
    set
      auth_user_id = uid,
      status = 'active',
      joined_at = coalesce(joined_at, now()),
      updated_at = now()
    where organization_id = inv.organization_id
      and lower(email) = lower(inv.email)
      and auth_user_id is null;
  end if;

  update public.organization_invites
  set accepted_at = now()
  where id = inv.id;

  return inv.organization_id;
end;
$$;

revoke all on function public.accept_organization_invite(text) from public;
revoke all on function public.accept_organization_invite(text) from anon;
grant execute on function public.accept_organization_invite(text) to authenticated;

-- Join by slug → tech (not admin) -------------------------------------------

create or replace function public.join_organization(org_slug text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := (select auth.uid());
  target uuid;
  existing uuid;
  user_email text;
begin
  if uid is null then
    raise exception 'Not authenticated';
  end if;

  select organization_id into existing
  from public.organization_members
  where user_id = uid
  limit 1;
  if existing is not null then
    return existing;
  end if;

  select id into target
  from public.organizations
  where slug = lower(trim(org_slug))
  limit 1;

  if target is null then
    raise exception 'Workspace not found';
  end if;

  insert into public.organization_members (organization_id, user_id, role)
  values (target, uid, 'tech')
  on conflict (organization_id, user_id) do nothing;

  select email into user_email from auth.users where id = uid;
  if user_email is not null then
    update public.team_members
    set
      auth_user_id = uid,
      status = case when status = 'pending' then 'active' else status end,
      joined_at = coalesce(joined_at, now()),
      updated_at = now()
    where organization_id = target
      and lower(email) = lower(user_email)
      and auth_user_id is null;
  end if;

  return target;
end;
$$;

revoke all on function public.join_organization(text) from public;
revoke all on function public.join_organization(text) from anon;
grant execute on function public.join_organization(text) to authenticated;

-- agent_* : revoke anon/authenticated EXECUTE; keep service_role only -------
-- Intentional Becca/agent path must call via service_role (Render worker),
-- not the public anon key. Zero active agent_api_keys at harden time.

do $$
declare
  r record;
begin
  for r in
    select p.oid::regprocedure as sig
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname like 'agent_%'
  loop
    execute format('revoke all on function %s from public', r.sig);
    execute format('revoke all on function %s from anon', r.sig);
    execute format('revoke all on function %s from authenticated', r.sig);
    execute format('grant execute on function %s to service_role', r.sig);
  end loop;
end $$;
