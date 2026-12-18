-- Follow-up to 20270104010000_sms_send_guard.sql.
-- Not applied to hosted Supabase by this change.
--
-- Daily SMS claims apply only to automatic scans and en route:
-- visit_reminder, invoice_due, and en_route. The en_route variant is part of
-- the claim key so a later late_update is not blocked by the earlier
-- standard send. Manual office sends (invoice, quote, service report) keep
-- the hourly cap and do not take a daily claim.
--
-- Customer texts go out only when the org is paid or approved.
-- Paid: workspace_subscriptions.status in (active, trialing, past_due)
-- and stripe_subscription_id is present.
-- Approved: a row in organization_messaging_approvals. Authenticated users
-- cannot insert or update that table.
--
-- office_invite_link_token can also return a token by invite id.

alter table public.sms_send_claims
  add column if not exists variant text not null default '';

update public.sms_send_claims
set variant = 'standard'
where kind = 'en_route'
  and variant = '';

delete from public.sms_send_claims
where kind not in ('visit_reminder', 'en_route', 'invoice_due');

alter table public.sms_send_claims
  drop constraint if exists sms_send_claims_org_kind_entity_day_key;

alter table public.sms_send_claims
  drop constraint if exists sms_send_claims_kind_check;

alter table public.sms_send_claims
  add constraint sms_send_claims_kind_check check (
    kind in ('visit_reminder', 'en_route', 'invoice_due')
  );

alter table public.sms_send_claims
  drop constraint if exists sms_send_claims_variant_check;

alter table public.sms_send_claims
  add constraint sms_send_claims_variant_check check (
    (kind = 'en_route' and variant in ('standard', 'late_update'))
    or (kind <> 'en_route' and variant = '')
  );

alter table public.sms_send_claims
  drop constraint if exists sms_send_claims_org_kind_entity_variant_day_key;

alter table public.sms_send_claims
  add constraint sms_send_claims_org_kind_entity_variant_day_key
  unique (organization_id, kind, entity_id, variant, day);

drop function if exists public.claim_sms_send(uuid, text, text);

create or replace function public.claim_sms_send(
  p_org uuid,
  p_kind text,
  p_entity_id text,
  p_variant text default ''
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  claim_id uuid;
  send_day date;
  claim_variant text;
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  if not exists (
    select 1
    from public.organization_members m
    where m.organization_id = p_org
      and m.user_id = auth.uid()
  ) then
    raise exception 'not a member of this organization';
  end if;
  if p_entity_id is null or length(trim(p_entity_id)) = 0 then
    raise exception 'missing entity id';
  end if;
  if p_kind not in ('visit_reminder', 'en_route', 'invoice_due') then
    raise exception 'daily SMS claim is only for automatic scans and en route';
  end if;

  if p_kind = 'en_route' then
    claim_variant := coalesce(nullif(trim(p_variant), ''), 'standard');
    if claim_variant not in ('standard', 'late_update') then
      raise exception 'invalid en_route variant';
    end if;
  else
    claim_variant := '';
  end if;

  send_day := (timezone('America/Los_Angeles', now()))::date;

  insert into public.sms_send_claims (organization_id, kind, entity_id, variant, day)
  values (p_org, p_kind, trim(p_entity_id), claim_variant, send_day)
  on conflict on constraint sms_send_claims_org_kind_entity_variant_day_key
  do nothing
  returning id into claim_id;

  return claim_id;
end;
$$;

revoke all on function public.claim_sms_send(uuid, text, text, text) from public, anon;
grant execute on function public.claim_sms_send(uuid, text, text, text) to authenticated;

create table if not exists public.organization_messaging_approvals (
  organization_id uuid primary key
    references public.organizations (id) on delete cascade,
  approved_at timestamptz not null default now(),
  note text
);

alter table public.organization_messaging_approvals enable row level security;

revoke all on table public.organization_messaging_approvals from public, anon, authenticated;

grant select, insert, update, delete on table public.organization_messaging_approvals to service_role;

create or replace function public.org_can_send_customer_messages(p_org uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if p_org is null then
    return false;
  end if;
  if auth.uid() is null then
    return false;
  end if;
  if not exists (
    select 1
    from public.organization_members m
    where m.organization_id = p_org
      and m.user_id = auth.uid()
  ) then
    return false;
  end if;

  if exists (
    select 1
    from public.organization_messaging_approvals a
    where a.organization_id = p_org
  ) then
    return true;
  end if;

  return exists (
    select 1
    from public.workspace_subscriptions s
    where s.organization_id = p_org
      and s.status in ('active', 'trialing', 'past_due')
      and s.stripe_subscription_id is not null
      and length(trim(s.stripe_subscription_id)) > 0
  );
end;
$$;

revoke all on function public.org_can_send_customer_messages(uuid) from public, anon;
grant execute on function public.org_can_send_customer_messages(uuid) to authenticated;

-- Existing shops named in the review. Insert only orgs that exist.
-- QBO Push Test Co is looked up by name. No id is invented if it is absent.
insert into public.organization_messaging_approvals (organization_id, note)
select o.id, 'Approved with live customer SMS'
from public.organizations o
where o.id in (
  '30dbf51e-55d1-460d-9546-6254ee570fd8',
  '30ef10f4-6de2-4cb3-9141-921d3339e9ef'
)
or o.name = 'QBO Push Test Co'
on conflict (organization_id) do nothing;

drop function if exists public.office_invite_link_token(text, text);

create or replace function public.office_invite_link_token(
  p_member_id text default null,
  p_email text default null,
  p_invite_id uuid default null
)
returns table (
  token text,
  membership_role text,
  expires_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    return;
  end if;

  return query
  select i.token, i.membership_role, i.expires_at
  from public.organization_invites i
  where public.current_user_is_office_or_above(i.organization_id)
    and i.accepted_at is null
    and i.revoked_at is null
    and i.expires_at > now()
    and (
      (p_invite_id is not null and i.id = p_invite_id)
      or (p_invite_id is null and p_member_id is not null and i.team_member_id = p_member_id)
      or (
        p_invite_id is null
        and p_email is not null
        and length(trim(p_email)) > 0
        and lower(i.email) = lower(trim(p_email))
      )
    )
  order by i.created_at desc
  limit 1;
end;
$$;

revoke all on function public.office_invite_link_token(text, text, uuid) from public, anon;
grant execute on function public.office_invite_link_token(text, text, uuid) to authenticated;
