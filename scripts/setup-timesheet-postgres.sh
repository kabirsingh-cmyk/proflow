#!/usr/bin/env bash
# Apply local Postgres stubs and repo migrations for timesheet tests.
# This never targets a hosted or live database.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DB="${PGDATABASE:-proflow_mig}"

psql_admin() {
  if [[ -n "${PGHOST:-}" || -n "${PGUSER:-}" || -n "${CI:-}" ]]; then
    psql -d postgres -v ON_ERROR_STOP=1 "$@"
  else
    sudo -u postgres psql -d postgres -v ON_ERROR_STOP=1 "$@"
  fi
}

psql_db() {
  if [[ -n "${PGHOST:-}" || -n "${PGUSER:-}" || -n "${CI:-}" ]]; then
    psql -d "$DB" -v ON_ERROR_STOP=1 "$@"
  else
    sudo -u postgres psql -d "$DB" -v ON_ERROR_STOP=1 "$@"
  fi
}

if ! psql_admin -tAc "select 1 from pg_database where datname = '${DB}'" | grep -q 1; then
  psql_admin -c "create database ${DB};"
fi

psql_db <<'SQL'
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin bypassrls;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'supabase_admin') then
    create role supabase_admin nologin superuser;
  end if;
end
$$;

create schema if not exists auth;
create schema if not exists storage;
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create table if not exists auth.users (
  id uuid primary key,
  instance_id uuid,
  aud text,
  role text,
  email text,
  encrypted_password text,
  email_confirmed_at timestamptz,
  raw_app_meta_data jsonb,
  raw_user_meta_data jsonb,
  created_at timestamptz,
  updated_at timestamptz
);

create table if not exists auth.mfa_factors (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  status text not null default 'unverified'
);

create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid
$$;

create or replace function auth.role()
returns text
language sql
stable
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'),
    current_user
  )
$$;

create or replace function auth.jwt()
returns jsonb
language sql
stable
as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb)
$$;

create table if not exists storage.buckets (
  id text primary key,
  name text not null,
  public boolean default false,
  file_size_limit bigint,
  allowed_mime_types text[],
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets (id),
  name text,
  owner uuid,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  metadata jsonb
);

create or replace function storage.foldername(name text)
returns text[]
language sql
immutable
as $$
  select string_to_array(name, '/')
$$;

-- Hosted Supabase already owns these. Local Postgres does not.
alter table storage.objects enable row level security;
grant select, insert on storage.objects to authenticated;
grant select on storage.buckets to authenticated;

do $$
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
end
$$;

grant usage on schema auth to postgres, anon, authenticated, service_role;
grant usage on schema storage to postgres, anon, authenticated, service_role;
grant usage on schema extensions to postgres, anon, authenticated, service_role;
SQL

if psql_db -tAc "select 1 from information_schema.tables where table_schema = 'public' and table_name = 'timesheet_entries'" | grep -q 1; then
  psql_db -f "$ROOT/supabase/migrations/20270130010000_expense_receipts.sql" >/dev/null
  exit 0
fi

deferred="$ROOT/supabase/migrations/20260101120000_stripe_connect.sql"
shopt -s nullglob
for file in "$ROOT"/supabase/migrations/*.sql; do
  base="$(basename "$file")"
  if [[ "$base" == "20260101120000_stripe_connect.sql" ]]; then
    continue
  fi
  psql_db -f "$file" >/dev/null
  if [[ "$base" == "20270125010000_tighten_database_permissions.sql" ]]; then
    psql_db -f "$deferred" >/dev/null
  fi
done
