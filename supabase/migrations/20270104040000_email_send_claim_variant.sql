-- Daily email claims cover automatic customer mail only, and an en_route
-- late update is a separate claim from the earlier on-my-way email.
--
-- Manual office sends (invoice, quote, portal invite, team invite, follow-ups,
-- timesheet nudge, service report) keep the hourly cap and skip the day claim.

alter table public.email_send_claims
  add column if not exists variant text not null default '';

alter table public.email_send_claims
  drop constraint if exists email_send_claims_kind_check;

alter table public.email_send_claims
  add constraint email_send_claims_kind_check check (
    kind in ('visit_reminder', 'en_route', 'invoice_due')
  );

alter table public.email_send_claims
  drop constraint if exists email_send_claims_org_kind_entity_day_key;

alter table public.email_send_claims
  drop constraint if exists email_send_claims_org_kind_entity_variant_day_key;

alter table public.email_send_claims
  add constraint email_send_claims_org_kind_entity_variant_day_key
    unique (organization_id, kind, entity_id, variant, day);

drop function if exists public.claim_email_send(uuid, text, text);

create or replace function public.claim_email_send(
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
  send_variant text;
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
    raise exception 'daily email claim is only for visit reminder, en route, and invoice due';
  end if;

  send_variant := coalesce(nullif(trim(p_variant), ''), '');
  if p_kind = 'en_route' and send_variant = '' then
    send_variant := 'standard';
  end if;
  if p_kind <> 'en_route' then
    send_variant := '';
  end if;
  if p_kind = 'en_route' and send_variant not in ('standard', 'late_update') then
    raise exception 'invalid en_route variant';
  end if;

  send_day := (timezone('America/Los_Angeles', now()))::date;

  insert into public.email_send_claims (organization_id, kind, entity_id, variant, day)
  values (p_org, p_kind, trim(p_entity_id), send_variant, send_day)
  on conflict on constraint email_send_claims_org_kind_entity_variant_day_key
  do nothing
  returning id into claim_id;

  return claim_id;
end;
$$;

revoke all on function public.claim_email_send(uuid, text, text, text) from public, anon;
grant execute on function public.claim_email_send(uuid, text, text, text) to authenticated;
