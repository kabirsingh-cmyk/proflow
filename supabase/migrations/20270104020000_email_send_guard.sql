-- Server-side email send guard and atomic org rate limit.
--
-- email_send_claims: one outbound email per organization, kind, entity, and
-- America/Los_Angeles day. The unique constraint makes two concurrent inserts
-- race to a single winner. A failed provider send deletes the claim so a
-- later retry can send.
--
-- email_rate_events: rolling one-hour window, separate from the SMS cap.
-- consume_org_email_rate_limit takes an advisory lock per org, counts, and
-- inserts in one transaction.

create table if not exists public.email_send_claims (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  kind text not null,
  entity_id text not null,
  day date not null,
  created_at timestamptz not null default now(),
  constraint email_send_claims_kind_check check (
    kind in (
      'visit_reminder',
      'en_route',
      'invoice_due',
      'invoice_sent',
      'portal_invite',
      'team_invite',
      'invoice_followup',
      'quote_followup',
      'quote_sent',
      'timesheet_nudge',
      'service_report'
    )
  ),
  constraint email_send_claims_org_kind_entity_day_key
    unique (organization_id, kind, entity_id, day)
);

create index if not exists email_send_claims_org_day_idx
  on public.email_send_claims (organization_id, day);

alter table public.email_send_claims enable row level security;

revoke all on table public.email_send_claims from public, anon, authenticated;

create table if not exists public.email_rate_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists email_rate_events_org_created_idx
  on public.email_rate_events (organization_id, created_at);

alter table public.email_rate_events enable row level security;

revoke all on table public.email_rate_events from public, anon, authenticated;

create or replace function public.claim_email_send(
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

  insert into public.email_send_claims (organization_id, kind, entity_id, day)
  values (p_org, p_kind, trim(p_entity_id), send_day)
  on conflict on constraint email_send_claims_org_kind_entity_day_key
  do nothing
  returning id into claim_id;

  return claim_id;
end;
$$;

create or replace function public.release_email_send_claim(p_claim_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or p_claim_id is null then
    return;
  end if;
  delete from public.email_send_claims c
  where c.id = p_claim_id
    and exists (
      select 1
      from public.organization_members m
      where m.organization_id = c.organization_id
        and m.user_id = auth.uid()
    );
end;
$$;

create or replace function public.consume_org_email_rate_limit(p_org uuid)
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
  -- 872315 is the email lock; the SMS cap uses a different lock.
  perform pg_advisory_xact_lock(872315, hashtext(p_org::text));

  delete from public.email_rate_events
  where organization_id = p_org
    and created_at <= window_start;

  select count(*), min(created_at)
    into recent_count, oldest
  from public.email_rate_events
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

  insert into public.email_rate_events (organization_id)
  values (p_org)
  returning id into event_id;

  return jsonb_build_object(
    'allowed', true,
    'event_id', event_id,
    'retry_after_sec', 0
  );
end;
$$;

create or replace function public.release_org_email_rate_event(p_event_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or p_event_id is null then
    return;
  end if;
  delete from public.email_rate_events e
  where e.id = p_event_id
    and exists (
      select 1
      from public.organization_members m
      where m.organization_id = e.organization_id
        and m.user_id = auth.uid()
    );
end;
$$;

revoke all on function public.claim_email_send(uuid, text, text) from public, anon;
revoke all on function public.release_email_send_claim(uuid) from public, anon;
revoke all on function public.consume_org_email_rate_limit(uuid) from public, anon;
revoke all on function public.release_org_email_rate_event(uuid) from public, anon;

grant execute on function public.claim_email_send(uuid, text, text) to authenticated;
grant execute on function public.release_email_send_claim(uuid) to authenticated;
grant execute on function public.consume_org_email_rate_limit(uuid) to authenticated;
grant execute on function public.release_org_email_rate_event(uuid) to authenticated;
