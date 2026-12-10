-- QuickBooks Online connection per organization (v1 harden).
--
-- Replaces browser-cookie-only token storage. One row per org. Tokens are
-- stored as an AES-256-GCM sealed blob (`sealed_tokens`) produced server-side
-- with QUICKBOOKS_COOKIE_SECRET — the database never sees raw access/refresh
-- tokens, and a client that can read the row cannot use the blob.
--
-- Access: owner / admin / office of that org only (money-role gate). Techs and
-- other orgs cannot read or write. No service role needed; Next API routes use
-- the signed-in user's session.

create table if not exists public.quickbooks_connections (
  organization_id uuid primary key
    references public.organizations (id) on delete cascade,
  mode text not null check (mode in ('demo', 'live')),
  realm_id text not null,
  company_name text,
  environment text not null default 'sandbox'
    check (environment in ('sandbox', 'production')),
  sealed_tokens text not null,
  connected_by uuid,
  connected_at timestamptz not null default now(),
  last_sync_at timestamptz,
  last_sync_customers integer not null default 0,
  last_sync_invoices integer not null default 0,
  updated_at timestamptz not null default now()
);

alter table public.quickbooks_connections enable row level security;

drop policy if exists quickbooks_connections_select on public.quickbooks_connections;
create policy quickbooks_connections_select on public.quickbooks_connections
  for select to authenticated
  using (public.current_user_is_office_or_above(organization_id));

drop policy if exists quickbooks_connections_insert on public.quickbooks_connections;
create policy quickbooks_connections_insert on public.quickbooks_connections
  for insert to authenticated
  with check (public.current_user_is_office_or_above(organization_id));

drop policy if exists quickbooks_connections_update on public.quickbooks_connections;
create policy quickbooks_connections_update on public.quickbooks_connections
  for update to authenticated
  using (public.current_user_is_office_or_above(organization_id))
  with check (public.current_user_is_office_or_above(organization_id));

drop policy if exists quickbooks_connections_delete on public.quickbooks_connections;
create policy quickbooks_connections_delete on public.quickbooks_connections
  for delete to authenticated
  using (public.current_user_is_office_or_above(organization_id));

revoke all on public.quickbooks_connections from anon;
grant select, insert, update, delete on public.quickbooks_connections to authenticated;
