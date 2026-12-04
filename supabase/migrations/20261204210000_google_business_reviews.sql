-- Google Business Profile connection + cached reviews (optional live path).
-- Demo/local-preview still uses browser localStorage; these tables back signed-in orgs.

create table if not exists public.google_business_connections (
  organization_id uuid primary key references public.organizations (id) on delete cascade,
  status text not null default 'disconnected'
    check (status in ('disconnected', 'connected', 'needs_attention')),
  mode text not null default 'demo'
    check (mode in ('places', 'oauth', 'demo')),
  place_id text,
  name text,
  address text,
  maps_url text,
  phone text,
  average_rating numeric,
  total_review_count integer,
  gbp_location_name text,
  last_synced_at timestamptz,
  last_sync_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger google_business_connections_set_updated_at
  before update on public.google_business_connections
  for each row execute function public.set_updated_at();

create table if not exists public.google_reviews (
  id text primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  place_id text not null,
  author_name text not null default '',
  rating integer not null default 0 check (rating >= 0 and rating <= 5),
  comment text not null default '',
  create_time timestamptz not null default now(),
  update_time timestamptz not null default now(),
  maps_url text,
  source text not null default 'google'
    check (source in ('google', 'private')),
  reply text,
  created_at timestamptz not null default now()
);

create index if not exists google_reviews_org_create_idx
  on public.google_reviews (organization_id, create_time desc);

alter table public.google_business_connections enable row level security;
alter table public.google_reviews enable row level security;

create policy google_business_connections_select
  on public.google_business_connections
  for select
  using (organization_id in (select public.current_user_org_ids()));

create policy google_business_connections_write
  on public.google_business_connections
  for all
  using (organization_id in (select public.current_user_org_ids()))
  with check (organization_id in (select public.current_user_org_ids()));

create policy google_reviews_select
  on public.google_reviews
  for select
  using (organization_id in (select public.current_user_org_ids()));

create policy google_reviews_write
  on public.google_reviews
  for all
  using (organization_id in (select public.current_user_org_ids()))
  with check (organization_id in (select public.current_user_org_ids()));
