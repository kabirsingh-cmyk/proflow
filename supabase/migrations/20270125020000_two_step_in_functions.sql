-- Two-step sign-in applies inside the functions that run with owner rights too,
-- so they match the mfa_required_when_enrolled policies on the tables.
-- Logins without two-step sign-in are unaffected: mfa_aal_ok() is true for them.
-- Each function below is its newest definition plus that one check.

CREATE OR REPLACE FUNCTION public.is_platform_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select
    auth.uid() is not null
    and (select public.mfa_aal_ok())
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
$function$
;

CREATE OR REPLACE FUNCTION public.current_user_org_ids()
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select organization_id
  from public.organization_members
  where user_id = (select auth.uid())
    and (select public.mfa_aal_ok())
  union
  select s.organization_id
  from public.support_sessions s
  where s.operator_user_id = (select auth.uid())
    and s.ended_at is null
    and public.is_platform_admin();
$function$
;

CREATE OR REPLACE FUNCTION public.current_user_price_org_ids()
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select organization_id
  from public.organization_members
  where user_id = (select auth.uid())
    and (select public.mfa_aal_ok())
    and role in ('owner', 'admin', 'office')
  union
  select s.organization_id
  from public.support_sessions s
  where s.operator_user_id = (select auth.uid())
    and s.ended_at is null
    and public.is_platform_admin();
$function$
;

CREATE OR REPLACE FUNCTION public.current_user_org_role(p_org uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select m.role
  from public.organization_members m
  where m.organization_id = p_org
    and m.user_id = (select auth.uid())
    and (select public.mfa_aal_ok())
  limit 1;
$function$
;

CREATE OR REPLACE FUNCTION public.current_user_is_office_or_above(p_org uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (
    select 1
    from public.organization_members m
    where m.organization_id = p_org
      and m.user_id = (select auth.uid())
    and (select public.mfa_aal_ok())
      and m.role in ('owner', 'admin', 'office')
  );
$function$
;

CREATE OR REPLACE FUNCTION public.current_user_is_org_admin(p_org uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (
    select 1
    from public.organization_members m
    where m.organization_id = p_org
      and m.user_id = (select auth.uid())
    and (select public.mfa_aal_ok())
      and m.role in ('owner', 'admin')
  );
$function$
;

CREATE OR REPLACE FUNCTION public.current_user_team_member_id(p_org uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select tm.id
  from public.team_members tm
  where tm.organization_id = p_org
    and tm.auth_user_id = (select auth.uid())
    and (select public.mfa_aal_ok())
  limit 1;
$function$
;

CREATE OR REPLACE FUNCTION public.current_user_portal_customer_ids()
 RETURNS SETOF text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select c.id
  from public.customers c
  where c.auth_user_id = (select auth.uid())
    and (select public.mfa_aal_ok());
$function$
;

CREATE OR REPLACE FUNCTION public.current_user_portal_org_ids()
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select distinct c.organization_id
  from public.customers c
  where c.auth_user_id = (select auth.uid())
    and (select public.mfa_aal_ok());
$function$
;

CREATE OR REPLACE FUNCTION public.get_my_portal_links()
 RETURNS TABLE(organization_id uuid, customer_id text, org_name text, org_slug text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select
    c.organization_id,
    c.id as customer_id,
    o.name as org_name,
    o.slug as org_slug
  from public.customers c
  join public.organizations o on o.id = c.organization_id
  where c.auth_user_id = (select auth.uid())
    and (select public.mfa_aal_ok())
  order by c.updated_at desc;
$function$
;

CREATE OR REPLACE FUNCTION public.portal_respond_to_quote(p_quote_id text, p_accept boolean, p_selected_service_ids text[] DEFAULT NULL::text[])
 RETURNS quotes
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  uid uuid := (select auth.uid());
  row public.quotes;
  next_status text;
  next_services jsonb;
begin
  if uid is null then
    raise exception 'Not authenticated';
  end if;

  select q.* into row
  from public.quotes q
  join public.customers c on c.id = q.customer_id
  where q.id = p_quote_id
    and c.auth_user_id = uid
    and (select public.mfa_aal_ok())
  for update of q;

  if not found then
    raise exception 'Quote not found';
  end if;

  if row.status not in ('sent', 'expired') then
    raise exception 'Quote cannot be responded to';
  end if;

  next_status := case when p_accept then 'accepted' else 'declined' end;
  next_services := row.services;

  if p_accept and p_selected_service_ids is not null then
    select coalesce(
      jsonb_agg(elem order by ord),
      '[]'::jsonb
    )
    into next_services
    from jsonb_array_elements(coalesce(row.services, '[]'::jsonb))
      with ordinality as t(elem, ord)
    where coalesce(elem->'optional', 'false'::jsonb) <> 'true'::jsonb
       or (elem->>'id') = any (p_selected_service_ids);
  end if;

  update public.quotes
  set
    status = next_status,
    services = next_services,
    accepted_at = case when p_accept then now() else null end,
    declined_at = case when p_accept then null else now() end,
    approved_via = case when p_accept then 'customer_portal' else approved_via end,
    updated_at = now()
  where id = p_quote_id
  returning * into row;

  return row;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.create_organization_invite(p_email text, p_full_name text DEFAULT ''::text, p_team_role_id text DEFAULT 'crew_standard'::text, p_crew_ids text[] DEFAULT '{}'::text[], p_team_member_id text DEFAULT NULL::text)
 RETURNS TABLE(invite_id uuid, token text, membership_role text, organization_id uuid, organization_slug text, expires_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    and (select public.mfa_aal_ok())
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
$function$
;

CREATE OR REPLACE FUNCTION public.revoke_organization_invite(p_team_member_id text DEFAULT NULL::text, p_email text DEFAULT NULL::text)
 RETURNS TABLE(revoked_count integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  uid uuid := (select auth.uid());
  org uuid;
  email_norm text;
  n integer := 0;
begin
  if uid is null then
    raise exception 'Not authenticated';
  end if;

  select m.organization_id
    into org
  from public.organization_members m
  where m.user_id = uid
    and (select public.mfa_aal_ok())
    and m.role in ('owner', 'admin')
  order by m.created_at asc
  limit 1;

  if org is null then
    raise exception 'Only owners and admins can revoke invites';
  end if;

  email_norm := lower(trim(coalesce(p_email, '')));
  if (p_team_member_id is null or trim(p_team_member_id) = '')
     and (email_norm is null or email_norm = '') then
    raise exception 'team_member_id or email is required';
  end if;

  update public.organization_invites i
  set revoked_at = now()
  where i.organization_id = org
    and i.accepted_at is null
    and i.revoked_at is null
    and (
      (
        p_team_member_id is not null
        and trim(p_team_member_id) <> ''
        and i.team_member_id = trim(p_team_member_id)
      )
      or (
        email_norm <> ''
        and lower(i.email) = email_norm
      )
    );

  get diagnostics n = row_count;
  revoked_count := n;
  return next;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.accept_organization_invite(invite_token text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  uid uuid := (select auth.uid());
  inv public.organization_invites%rowtype;
  existing uuid;
  user_email text;
begin
  if uid is null then
    raise exception 'Not authenticated';
  end if;
  if not (select public.mfa_aal_ok()) then
    raise exception 'Finish two-step sign-in first';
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
$function$
;

do $$
declare
  t text;
begin
  foreach t in array array[
    'requests', 'service_agreements', 'stripe_connections', 'sms_deliveries', 'workspace_subscriptions'
  ] loop
    execute format('drop policy if exists mfa_required_when_enrolled on public.%I', t);
    execute format(
      'create policy mfa_required_when_enrolled on public.%I as restrictive for all to authenticated '
      'using ((select public.mfa_aal_ok())) with check ((select public.mfa_aal_ok()))', t);
  end loop;
end $$;
