-- Review fixes for SaaS billing. Do not edit earlier billing migrations.
-- Existing workspaces stay open until they subscribe: clear the trial clock
-- that the previous migration started. New workspaces still get a 14-day trial
-- from bootstrap_organization.
-- Apply this only after the pull request is reviewed and merged.

alter table public.workspace_subscriptions
  add column if not exists last_event_at timestamptz;

update public.workspace_subscriptions
set
  status = 'none',
  trial_ends_at = null,
  updated_at = now()
where stripe_subscription_id is null
  and status in ('none', 'trialing');

-- Re-apply write locks, including tables created after the previous migration.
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

create or replace function public.assert_billing_write_policies()
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  missing text;
begin
  select string_agg(c.relname, ', ' order by c.relname)
    into missing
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
    and (
      not exists (
        select 1 from pg_policies p
        where p.schemaname = 'public'
          and p.tablename = c.relname
          and p.policyname = 'billing_write_insert'
      )
      or not exists (
        select 1 from pg_policies p
        where p.schemaname = 'public'
          and p.tablename = c.relname
          and p.policyname = 'billing_write_update'
      )
      or not exists (
        select 1 from pg_policies p
        where p.schemaname = 'public'
          and p.tablename = c.relname
          and p.policyname = 'billing_write_delete'
      )
    );

  if missing is not null then
    raise exception 'missing billing write policies: %', missing;
  end if;
end;
$$;

revoke all on function public.assert_billing_write_policies() from public, anon, authenticated;
grant execute on function public.assert_billing_write_policies() to service_role;

select public.assert_billing_write_policies();
