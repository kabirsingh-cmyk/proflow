-- Per-shop OpenAI spend cap: $500 (50000 integer cents) per organization
-- per UTC calendar month. Shared across users and server instances.
-- Do not apply until Kabir OKs (house rule). This file is schema only.
--
-- spend_cents is the amount compared to the cap. remainder_micros holds
-- leftover microdollars below one cent (1 cent = 10000 micros) so sub-cent
-- calls accumulate instead of rounding away. One shop's row never includes
-- another organization's spend.

create table if not exists public.openai_org_monthly_spend (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  period_month date not null,
  spend_cents bigint not null default 0,
  remainder_micros bigint not null default 0,
  updated_at timestamptz not null default now(),
  primary key (organization_id, period_month),
  constraint openai_org_monthly_spend_cents_nonneg
    check (spend_cents >= 0),
  constraint openai_org_monthly_spend_remainder_range
    check (remainder_micros >= 0 and remainder_micros < 10000),
  constraint openai_org_monthly_spend_month_start
    check (period_month = date_trunc('month', period_month)::date)
);

comment on table public.openai_org_monthly_spend is
  'OpenAI dollar spend per organization per UTC calendar month, in integer cents.';

alter table public.openai_org_monthly_spend enable row level security;

revoke all on table public.openai_org_monthly_spend from public, anon, authenticated;
grant select, insert, update, delete on table public.openai_org_monthly_spend to service_role;

-- Restrictive billing locks so a later assert_billing_write_policies() still passes.
-- Authenticated roles have no table grant; writes stay on the service-role RPCs.
create policy billing_write_insert on public.openai_org_monthly_spend
  as restrictive for insert to authenticated
  with check (
    public.workspace_billing_allows_access(organization_id)
    or organization_id in (select public.current_user_portal_org_ids())
    or exists (
      select 1 from public.support_sessions s
      where s.organization_id = openai_org_monthly_spend.organization_id
        and s.operator_user_id = (select auth.uid())
        and s.ended_at is null
    )
  );
create policy billing_write_update on public.openai_org_monthly_spend
  as restrictive for update to authenticated
  using (
    public.workspace_billing_allows_access(organization_id)
    or organization_id in (select public.current_user_portal_org_ids())
    or exists (
      select 1 from public.support_sessions s
      where s.organization_id = openai_org_monthly_spend.organization_id
        and s.operator_user_id = (select auth.uid())
        and s.ended_at is null
    )
  )
  with check (
    public.workspace_billing_allows_access(organization_id)
    or organization_id in (select public.current_user_portal_org_ids())
    or exists (
      select 1 from public.support_sessions s
      where s.organization_id = openai_org_monthly_spend.organization_id
        and s.operator_user_id = (select auth.uid())
        and s.ended_at is null
    )
  );
create policy billing_write_delete on public.openai_org_monthly_spend
  as restrictive for delete to authenticated
  using (
    public.workspace_billing_allows_access(organization_id)
    or organization_id in (select public.current_user_portal_org_ids())
    or exists (
      select 1 from public.support_sessions s
      where s.organization_id = openai_org_monthly_spend.organization_id
        and s.operator_user_id = (select auth.uid())
        and s.ended_at is null
    )
  );

create or replace function public.openai_org_month_spend(
  p_org uuid,
  p_month date
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  month_start date;
  cents bigint;
  remainder bigint;
begin
  if p_org is null or p_month is null then
    raise exception 'missing organization or month';
  end if;
  month_start := date_trunc('month', p_month)::date;

  select s.spend_cents, s.remainder_micros
    into cents, remainder
  from public.openai_org_monthly_spend s
  where s.organization_id = p_org
    and s.period_month = month_start;

  return jsonb_build_object(
    'spend_cents', coalesce(cents, 0),
    'remainder_micros', coalesce(remainder, 0)
  );
end;
$$;

create or replace function public.record_openai_org_spend_micros(
  p_org uuid,
  p_month date,
  p_cost_micros bigint
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  month_start date;
  add_micros bigint;
  total_micros bigint;
  add_cents bigint;
  next_remainder bigint;
  next_cents bigint;
begin
  if p_org is null or p_month is null then
    raise exception 'missing organization or month';
  end if;
  if p_cost_micros is null or p_cost_micros < 0 then
    raise exception 'cost_micros must be a non-negative integer';
  end if;

  month_start := date_trunc('month', p_month)::date;
  add_micros := p_cost_micros;

  perform pg_advisory_xact_lock(872315, hashtext(p_org::text));

  insert into public.openai_org_monthly_spend (
    organization_id,
    period_month,
    spend_cents,
    remainder_micros
  )
  values (p_org, month_start, 0, 0)
  on conflict (organization_id, period_month) do nothing;

  select s.spend_cents, s.remainder_micros
    into next_cents, next_remainder
  from public.openai_org_monthly_spend s
  where s.organization_id = p_org
    and s.period_month = month_start
  for update;

  total_micros := next_remainder + add_micros;
  add_cents := total_micros / 10000;
  next_remainder := total_micros % 10000;
  next_cents := next_cents + add_cents;

  update public.openai_org_monthly_spend
  set
    spend_cents = next_cents,
    remainder_micros = next_remainder,
    updated_at = now()
  where organization_id = p_org
    and period_month = month_start;

  return jsonb_build_object(
    'spend_cents', next_cents,
    'remainder_micros', next_remainder
  );
end;
$$;

revoke all on function public.openai_org_month_spend(uuid, date)
  from public, anon, authenticated;
revoke all on function public.record_openai_org_spend_micros(uuid, date, bigint)
  from public, anon, authenticated;

grant execute on function public.openai_org_month_spend(uuid, date)
  to service_role;
grant execute on function public.record_openai_org_spend_micros(uuid, date, bigint)
  to service_role;
