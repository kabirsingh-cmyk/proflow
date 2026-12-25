-- Contact-form slug uniqueness, atomic lead counts, and shared rate limits.
-- Put this file in the pull request only.
-- Do not apply to hosted Supabase unless asked. Kabir applies this before the
-- matching code merges.
-- Timestamp is after 20270125020000 so it can follow the open permissions
-- migrations if those land first.

-- ---------------------------------------------------------------------------
-- 1. One enabled public form slug, ignoring case and surrounding spaces
-- ---------------------------------------------------------------------------

create or replace function public.normalized_contact_form_slug(settings jsonb)
returns text
language sql
immutable
parallel safe
as $$
  select case
    when settings is null then null
    when lower(coalesce(settings ->> 'contactFormEnabled', '')) not in ('true', 't')
      then null
    when nullif(btrim(coalesce(settings ->> 'contactFormSlug', '')), '') is null
      then null
    else lower(btrim(settings ->> 'contactFormSlug'))
  end;
$$;

comment on function public.normalized_contact_form_slug(jsonb) is
  'Enabled public contact-form slug, lowercased and trimmed. Null when the form is off or the slug is blank.';

do $$
declare
  duplicate_slug text;
  duplicate_count integer;
begin
  select public.normalized_contact_form_slug(o.settings), count(*)
    into duplicate_slug, duplicate_count
  from public.organizations o
  where public.normalized_contact_form_slug(o.settings) is not null
  group by 1
  having count(*) > 1
  order by 1
  limit 1;

  if duplicate_slug is not null then
    raise exception
      'Cannot add the contact form slug unique index: % organizations already share the enabled slug "%". Rename or disable the extras, then apply this migration.',
      duplicate_count,
      duplicate_slug;
  end if;
end;
$$;

create unique index if not exists organizations_contact_form_slug_uidx
  on public.organizations (public.normalized_contact_form_slug(settings))
  where public.normalized_contact_form_slug(settings) is not null;

-- ---------------------------------------------------------------------------
-- 2. Increment the public-form lead count without rewriting other settings
-- ---------------------------------------------------------------------------

create or replace function public.increment_contact_form_leads(p_org uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  next_count integer;
begin
  if p_org is null then
    raise exception 'missing organization';
  end if;

  update public.organizations
  set settings = jsonb_set(
    coalesce(settings, '{}'::jsonb),
    '{contactFormLeadsReceived}',
    to_jsonb(
      coalesce(
        case
          when jsonb_typeof(settings -> 'contactFormLeadsReceived') = 'number'
            then (settings ->> 'contactFormLeadsReceived')::integer
          else 0
        end,
        0
      ) + 1
    ),
    true
  )
  where id = p_org
  returning coalesce((settings ->> 'contactFormLeadsReceived')::integer, 0)
    into next_count;

  if next_count is null then
    raise exception 'organization not found';
  end if;

  return next_count;
end;
$$;

revoke all on function public.increment_contact_form_leads(uuid)
  from public, anon, authenticated;
grant execute on function public.increment_contact_form_leads(uuid)
  to service_role;

-- ---------------------------------------------------------------------------
-- 3. Shared rate-limit hits
-- ---------------------------------------------------------------------------

create table if not exists public.rate_limit_hits (
  id bigint generated always as identity primary key,
  key text not null,
  hit_at timestamptz not null default now()
);

create index if not exists rate_limit_hits_key_hit_at_idx
  on public.rate_limit_hits (key, hit_at);

comment on table public.rate_limit_hits is
  'Shared request counts for public and signed-in rate limits. No client access.';

alter table public.rate_limit_hits enable row level security;

revoke all on table public.rate_limit_hits from public, anon, authenticated;
grant select, insert, update, delete on table public.rate_limit_hits to service_role;

create or replace function public.consume_rate_limit(
  p_key text,
  p_limit integer,
  p_window_seconds integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  window_start timestamptz;
  hit_count integer;
  oldest timestamptz;
  retry_after integer;
begin
  if p_key is null or btrim(p_key) = '' then
    raise exception 'missing rate limit key';
  end if;
  if p_limit is null or p_limit < 1 then
    raise exception 'rate limit must be a positive integer';
  end if;
  if p_window_seconds is null or p_window_seconds < 1 then
    raise exception 'rate limit window must be a positive integer';
  end if;

  perform pg_advisory_xact_lock(872316, hashtext(p_key));

  delete from public.rate_limit_hits
  where hit_at <= now() - interval '2 days'
     or (
       key = p_key
       and hit_at <= now() - make_interval(secs => p_window_seconds)
     );

  window_start := now() - make_interval(secs => p_window_seconds);

  select count(*), min(hit_at)
    into hit_count, oldest
  from public.rate_limit_hits
  where key = p_key
    and hit_at > window_start;

  if hit_count >= p_limit then
    retry_after := greatest(
      1,
      ceil(extract(epoch from (oldest + make_interval(secs => p_window_seconds) - now())))::integer
    );
    return jsonb_build_object(
      'allowed', false,
      'retry_after_seconds', retry_after
    );
  end if;

  insert into public.rate_limit_hits (key, hit_at)
  values (p_key, now());

  return jsonb_build_object(
    'allowed', true,
    'retry_after_seconds', 0
  );
end;
$$;

revoke all on function public.consume_rate_limit(text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.consume_rate_limit(text, integer, integer)
  to service_role;

-- Missing photo-link created dates stay closed, matching the public route.
create or replace function public.assessment_photo_link_is_open(
  p_status text,
  p_created_at timestamptz
)
returns boolean
language sql
stable
set search_path = public
as $$
  select p_status = 'waiting_on_customer'
    and p_created_at is not null
    and p_created_at > now() - interval '30 days';
$$;

revoke all on function public.assessment_photo_link_is_open(text, timestamptz)
  from public, anon, authenticated;
