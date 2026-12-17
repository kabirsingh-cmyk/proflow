-- Jobsflow SaaS subscription billing (Stripe Billing on the platform account).
-- Separate from Connect: stripe_connections stays the shop's Express account.
-- Writes come from the platform webhook (service_role). Members can read status.

create table if not exists public.workspace_subscriptions (
  organization_id uuid primary key
    references public.organizations (id) on delete cascade,
  stripe_customer_id text unique,
  stripe_subscription_id text unique,
  plan text
    check (plan is null or plan in ('core', 'connect', 'grow', 'plus')),
  status text not null default 'none'
    check (status in (
      'none',
      'incomplete',
      'incomplete_expired',
      'trialing',
      'active',
      'past_due',
      'canceled',
      'unpaid',
      'paused'
    )),
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  updated_at timestamptz not null default now()
);

create index if not exists workspace_subscriptions_customer_idx
  on public.workspace_subscriptions (stripe_customer_id);

create index if not exists workspace_subscriptions_subscription_idx
  on public.workspace_subscriptions (stripe_subscription_id);

alter table public.workspace_subscriptions enable row level security;

drop policy if exists workspace_subscriptions_select on public.workspace_subscriptions;
create policy workspace_subscriptions_select on public.workspace_subscriptions
  for select to authenticated
  using (organization_id in (select public.current_user_org_ids()));

revoke all on public.workspace_subscriptions from anon, authenticated;
grant select on public.workspace_subscriptions to authenticated;
grant select, insert, update, delete on public.workspace_subscriptions to service_role;

-- No row, or status none: existing shops stay usable until they subscribe.
-- active / trialing / past_due keep access. past_due still shows a banner.
-- canceled, unpaid, incomplete, incomplete_expired, paused deny access.
create or replace function public.workspace_billing_allows_access(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (
      select s.status in ('none', 'active', 'trialing', 'past_due')
      from public.workspace_subscriptions s
      where s.organization_id = p_org
    ),
    true
  );
$$;

revoke all on function public.workspace_billing_allows_access(uuid) from public, anon;
grant execute on function public.workspace_billing_allows_access(uuid) to authenticated, service_role;

-- Restrictive gate on tenant tables. Portal customers and active support
-- sessions stay readable so a canceled shop does not strand its customers
-- or a platform operator helping with billing.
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
    execute format(
      $policy$
        create policy billing_access_gate on public.%I
          as restrictive
          for all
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
  end loop;
end $$;
