-- SaaS billing: 14-day no-card trial, monthly/annual interval, read-only writes
-- when a workspace is canceled or the trial has expired.
-- Existing shops get a fresh 14-day trial so this deploy does not lock them.

alter table public.workspace_subscriptions
  add column if not exists interval text
    check (interval is null or interval in ('monthly', 'annual'));

alter table public.workspace_subscriptions
  add column if not exists trial_ends_at timestamptz;

alter table public.workspace_subscriptions
  drop constraint if exists workspace_subscriptions_plan_check;

alter table public.workspace_subscriptions
  add constraint workspace_subscriptions_plan_check
  check (plan is null or plan in ('core', 'connect', 'grow'));

update public.workspace_subscriptions
set plan = null
where plan = 'plus';

-- Shops with no row, or a grandfathered none row, start a 14-day trial.
insert into public.workspace_subscriptions (
  organization_id, status, trial_ends_at, updated_at
)
select o.id, 'trialing', now() + interval '14 days', now()
from public.organizations o
where not exists (
  select 1
  from public.workspace_subscriptions s
  where s.organization_id = o.id
);

update public.workspace_subscriptions
set
  status = 'trialing',
  trial_ends_at = coalesce(trial_ends_at, now() + interval '14 days'),
  updated_at = now()
where status = 'none'
  and stripe_subscription_id is null;

create or replace function public.bootstrap_organization(org_name text default 'Jobsflow workspace')
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := (select auth.uid());
  existing uuid;
  new_id uuid;
  base_slug text;
  slug_try text;
  i integer := 0;
begin
  if uid is null then
    raise exception 'Not authenticated';
  end if;

  select organization_id into existing
  from public.organization_members
  where user_id = uid
  order by created_at asc
  limit 1;

  if existing is not null then
    return existing;
  end if;

  base_slug := lower(coalesce(nullif(trim(org_name), ''), 'jobsflow'));
  base_slug := regexp_replace(base_slug, '[^a-z0-9]+', '-', 'g');
  base_slug := trim(both '-' from base_slug);
  if base_slug = '' then
    base_slug := 'jobsflow';
  end if;
  slug_try := base_slug;

  loop
    begin
      insert into public.organizations (name, slug)
      values (coalesce(nullif(trim(org_name), ''), 'Jobsflow workspace'), slug_try)
      returning id into new_id;
      exit;
    exception when unique_violation then
      i := i + 1;
      slug_try := base_slug || '-' || i::text;
      if i > 50 then
        raise;
      end if;
    end;
  end loop;

  insert into public.organization_members (organization_id, user_id, role)
  values (new_id, uid, 'owner');

  insert into public.workspace_subscriptions (
    organization_id, status, trial_ends_at
  ) values (
    new_id, 'trialing', now() + interval '14 days'
  );

  return new_id;
end;
$$;

revoke all on function public.bootstrap_organization(text) from public;
revoke all on function public.bootstrap_organization(text) from anon;
grant execute on function public.bootstrap_organization(text) to authenticated;

-- Writes: trialing / active / past_due stay writable. past_due is grace.
-- An in-app trial expires when trial_ends_at passes and no subscription exists.
-- canceled, expired, unpaid, incomplete, paused are read-only.
create or replace function public.workspace_billing_allows_access(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (
      select
        case
          when s.stripe_subscription_id is null
            and s.status in ('none', 'trialing')
            and s.trial_ends_at is not null
            and s.trial_ends_at <= now()
            then false
          when s.status in ('none', 'active', 'trialing', 'past_due')
            then true
          else false
        end
      from public.workspace_subscriptions s
      where s.organization_id = p_org
    ),
    true
  );
$$;

revoke all on function public.workspace_billing_allows_access(uuid) from public, anon;
grant execute on function public.workspace_billing_allows_access(uuid) to authenticated, service_role;

-- Replace the FOR ALL gate with write-only gates so canceled shops can still read.
do $$
declare
  tbl text;
begin
  for tbl in
    select c.relname
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    join information_schema.columns col
      on col.table_schema = 'public'
     and col.table_name = c.relname
     and col.column_name = 'organization_id'
    where n.nspname = 'public'
      and c.relkind = 'r'
      and c.relname not in (
        'organization_members',
        'workspace_subscriptions',
        'support_sessions',
        'organizations',
        'feature_flags',
        'platform_audit_log'
      )
  loop
    execute format('drop policy if exists billing_access_gate on public.%I', tbl);
    execute format('drop policy if exists billing_write_insert on public.%I', tbl);
    execute format('drop policy if exists billing_write_update on public.%I', tbl);
    execute format('drop policy if exists billing_write_delete on public.%I', tbl);

    execute format(
      $policy$
        create policy billing_write_insert on public.%I
          as restrictive
          for insert
          to authenticated
          with check (
            public.workspace_billing_allows_access(%I.organization_id)
            or %I.organization_id in (select public.current_user_portal_org_ids())
            or exists (
              select 1
              from public.support_sessions s
              where s.organization_id = %I.organization_id
                and s.operator_user_id = (select auth.uid())
                and s.ended_at is null
            )
          )
      $policy$,
      tbl, tbl, tbl, tbl
    );

    execute format(
      $policy$
        create policy billing_write_update on public.%I
          as restrictive
          for update
          to authenticated
          using (
            public.workspace_billing_allows_access(%I.organization_id)
            or %I.organization_id in (select public.current_user_portal_org_ids())
            or exists (
              select 1
              from public.support_sessions s
              where s.organization_id = %I.organization_id
                and s.operator_user_id = (select auth.uid())
                and s.ended_at is null
            )
          )
          with check (
            public.workspace_billing_allows_access(%I.organization_id)
            or %I.organization_id in (select public.current_user_portal_org_ids())
            or exists (
              select 1
              from public.support_sessions s
              where s.organization_id = %I.organization_id
                and s.operator_user_id = (select auth.uid())
                and s.ended_at is null
            )
          )
      $policy$,
      tbl, tbl, tbl, tbl, tbl, tbl, tbl
    );

    execute format(
      $policy$
        create policy billing_write_delete on public.%I
          as restrictive
          for delete
          to authenticated
          using (
            public.workspace_billing_allows_access(%I.organization_id)
            or %I.organization_id in (select public.current_user_portal_org_ids())
            or exists (
              select 1
              from public.support_sessions s
              where s.organization_id = %I.organization_id
                and s.operator_user_id = (select auth.uid())
                and s.ended_at is null
            )
          )
      $policy$,
      tbl, tbl, tbl, tbl
    );
  end loop;
end $$;
