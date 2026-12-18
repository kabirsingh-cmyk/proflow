-- Server-side SMS send guard, atomic org rate limit, and invite token reads.
--
-- sms_send_claims: one outbound text per organization, kind, entity, and
-- America/Los_Angeles day. The unique constraint makes two concurrent inserts
-- race to a single winner. A failed provider send deletes the claim so a
-- later retry can send.
--
-- sms_rate_events: rolling one-hour window. consume_org_sms_rate_limit takes
-- an advisory lock per org, counts, and inserts in one transaction.
--
-- organization_invites.token is no longer selectable by ordinary members.
-- Office and above read the token through office_invite_link_token.

create table if not exists public.sms_send_claims (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  kind text not null,
  entity_id text not null,
  day date not null,
  created_at timestamptz not null default now(),
  constraint sms_send_claims_kind_check check (
    kind in (
      'visit_reminder',
      'en_route',
      'invoice_due',
      'invoice_sent',
      'quote_sent',
      'service_report'
    )
  ),
  constraint sms_send_claims_org_kind_entity_day_key
    unique (organization_id, kind, entity_id, day)
);

create index if not exists sms_send_claims_org_day_idx
  on public.sms_send_claims (organization_id, day);

alter table public.sms_send_claims enable row level security;

revoke all on table public.sms_send_claims from public, anon, authenticated;

create table if not exists public.sms_rate_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists sms_rate_events_org_created_idx
  on public.sms_rate_events (organization_id, created_at);

alter table public.sms_rate_events enable row level security;

revoke all on table public.sms_rate_events from public, anon, authenticated;

create or replace function public.claim_sms_send(
  p_org uuid,
  p_kind text,
  p_entity_id text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  claim_id uuid;
  send_day date;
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

  send_day := (timezone('America/Los_Angeles', now()))::date;

  insert into public.sms_send_claims (organization_id, kind, entity_id, day)
  values (p_org, p_kind, trim(p_entity_id), send_day)
  on conflict on constraint sms_send_claims_org_kind_entity_day_key
  do nothing
  returning id into claim_id;

  return claim_id;
end;
$$;

create or replace function public.release_sms_send_claim(p_claim_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or p_claim_id is null then
    return;
  end if;
  delete from public.sms_send_claims c
  where c.id = p_claim_id
    and exists (
      select 1
      from public.organization_members m
      where m.organization_id = c.organization_id
        and m.user_id = auth.uid()
    );
end;
$$;

create or replace function public.consume_org_sms_rate_limit(p_org uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  window_start timestamptz := now() - interval '1 hour';
  recent_count integer;
  oldest timestamptz;
  event_id uuid;
  retry_after integer;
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

  -- One waiter per org. The count and insert stay in this transaction.
  perform pg_advisory_xact_lock(872314, hashtext(p_org::text));

  delete from public.sms_rate_events
  where organization_id = p_org
    and created_at <= window_start;

  select count(*), min(created_at)
    into recent_count, oldest
  from public.sms_rate_events
  where organization_id = p_org
    and created_at > window_start;

  if recent_count >= 60 then
    retry_after := greatest(
      1,
      ceil(extract(epoch from (oldest + interval '1 hour' - now())))::integer
    );
    return jsonb_build_object(
      'allowed', false,
      'event_id', null,
      'retry_after_sec', retry_after
    );
  end if;

  insert into public.sms_rate_events (organization_id)
  values (p_org)
  returning id into event_id;

  return jsonb_build_object(
    'allowed', true,
    'event_id', event_id,
    'retry_after_sec', 0
  );
end;
$$;

create or replace function public.release_org_sms_rate_event(p_event_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or p_event_id is null then
    return;
  end if;
  delete from public.sms_rate_events e
  where e.id = p_event_id
    and exists (
      select 1
      from public.organization_members m
      where m.organization_id = e.organization_id
        and m.user_id = auth.uid()
    );
end;
$$;

revoke all on function public.claim_sms_send(uuid, text, text) from public, anon;
revoke all on function public.release_sms_send_claim(uuid) from public, anon;
revoke all on function public.consume_org_sms_rate_limit(uuid) from public, anon;
revoke all on function public.release_org_sms_rate_event(uuid) from public, anon;

grant execute on function public.claim_sms_send(uuid, text, text) to authenticated;
grant execute on function public.release_sms_send_claim(uuid) to authenticated;
grant execute on function public.consume_org_sms_rate_limit(uuid) to authenticated;
grant execute on function public.release_org_sms_rate_event(uuid) to authenticated;

-- Invite tokens: members may still read non-secret invite columns.
revoke select on table public.organization_invites from anon, authenticated;

grant select (
  id,
  organization_id,
  email,
  full_name,
  membership_role,
  team_role_id,
  team_member_id,
  crew_ids,
  invited_by,
  expires_at,
  accepted_at,
  revoked_at,
  created_at
) on table public.organization_invites to authenticated;

create or replace function public.office_invite_link_token(
  p_member_id text,
  p_email text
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
      (p_member_id is not null and i.team_member_id = p_member_id)
      or (
        p_email is not null
        and length(trim(p_email)) > 0
        and lower(i.email) = lower(trim(p_email))
      )
    )
  order by i.created_at desc
  limit 1;
end;
$$;

revoke all on function public.office_invite_link_token(text, text) from public, anon;
grant execute on function public.office_invite_link_token(text, text) to authenticated;
