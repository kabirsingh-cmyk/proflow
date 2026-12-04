-- Proflow multi-tenant schema: orgs, membership, domain tables, RLS, storage, realtime.

-- Helpers -------------------------------------------------------------------

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- Organizations -------------------------------------------------------------

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  settings jsonb not null default '{}'::jsonb,
  seeded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.organization_members (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null default 'owner'
    check (role in ('owner', 'admin', 'manager', 'crew_chief', 'crew_standard', 'crew_limited')),
  created_at timestamptz not null default now(),
  unique (organization_id, user_id)
);

create index organization_members_user_id_idx
  on public.organization_members (user_id);

create or replace function public.current_user_org_ids()
returns setof uuid
language sql
stable
security definer
set search_path = public
as $$
  select organization_id
  from public.organization_members
  where user_id = (select auth.uid());
$$;

create trigger organizations_set_updated_at
  before update on public.organizations
  for each row execute function public.set_updated_at();

-- Domain tables -------------------------------------------------------------

create table public.customers (
  id text primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  company_name text not null default '',
  customer_type text not null default 'commercial'
    check (customer_type in ('residential', 'commercial')),
  first_name text not null default '',
  last_name text not null default '',
  phone text not null default '',
  email text not null default '',
  contact_preference text
    check (contact_preference is null or contact_preference in ('calls', 'text', 'none')),
  delivery_preference text not null default 'email'
    check (delivery_preference in ('text', 'email')),
  tags text[] not null default '{}',
  archived boolean not null default false,
  from_import boolean not null default false,
  has_job boolean not null default false,
  last_visit_at timestamptz,
  next_visit_at timestamptz,
  unpaid_cents integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index customers_org_idx on public.customers (organization_id);

create table public.sites (
  id text primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  customer_id text not null references public.customers (id) on delete cascade,
  name text not null default '',
  kind text not null default 'other'
    check (kind in ('residence', 'condo', 'rental', 'commercial', 'retail', 'other')),
  line1 text not null default '',
  line2 text not null default '',
  city text not null default '',
  state text not null default '',
  zip text not null default '',
  country text not null default 'US',
  is_primary boolean not null default false,
  is_billing boolean not null default false,
  locked_gate boolean not null default false,
  dog_on_site boolean not null default false,
  access_notes text not null default '',
  note text not null default '',
  sort_index integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index sites_customer_idx on public.sites (customer_id);
create index sites_org_idx on public.sites (organization_id);

create table public.customer_notes (
  id text primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  customer_id text not null references public.customers (id) on delete cascade,
  body text not null default '',
  scope text not null default 'customer' check (scope in ('customer', 'site')),
  site_id text,
  created_at timestamptz not null default now()
);

create index customer_notes_customer_idx on public.customer_notes (customer_id);

create table public.crews (
  id text primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null default '',
  color text not null default '#1f7a68',
  start_location text not null default '',
  end_location text not null default '',
  work_start text not null default '08:00',
  work_end text not null default '17:00',
  work_days integer[] not null default '{1,2,3,4,5}',
  member_ids text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index crews_org_idx on public.crews (organization_id);

create table public.team_members (
  id text primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  full_name text not null default '',
  title text not null default '',
  email text not null default '',
  phone text not null default '',
  secondary_phone text not null default '',
  preferred_contact text not null default 'text'
    check (preferred_contact in ('call', 'text', 'email')),
  photo_data_url text,
  home_address jsonb not null default '{"line1":"","city":"","state":"","zip":""}'::jsonb,
  sms_opt_in boolean not null default true,
  employee_id text not null default '',
  employment_type text not null default 'w2',
  employment_status text not null default 'full_time',
  hire_date date,
  skills text[] not null default '{}',
  credentials jsonb not null default '[]'::jsonb,
  availability_days integer[] not null default '{1,2,3,4,5}',
  preferred_shift text not null default 'day',
  max_jobs_per_day integer,
  pay_type text not null default 'none',
  pay_rate_cents integer,
  pay_notes text not null default '',
  vehicle_label text not null default '',
  equipment_notes text not null default '',
  emergency_name text not null default '',
  emergency_phone text not null default '',
  emergency_relation text not null default '',
  activity jsonb not null default '[]'::jsonb,
  role_id text not null default 'crew_standard',
  status text not null default 'active'
    check (status in ('active', 'pending', 'deactivated')),
  crew_ids text[] not null default '{}',
  invited_at timestamptz,
  joined_at timestamptz,
  notes text not null default '',
  auth_user_id uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index team_members_org_idx on public.team_members (organization_id);

create table public.jobs (
  id text primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  kind text not null default 'job' check (kind in ('job', 'stop', 'assessment')),
  title text not null default '',
  service text not null default '',
  customer_id text,
  site_id text,
  address text not null default '',
  crew_id text,
  assignee_id text,
  date date not null,
  start_time text not null default '09:00',
  duration_minutes integer not null default 60,
  status text not null default 'scheduled'
    check (status in ('scheduled', 'en_route', 'in_progress', 'paused', 'done', 'cancelled', 'rescheduled')),
  priority text not null default 'normal'
    check (priority in ('normal', 'high', 'urgent')),
  recurrence text not null default 'one_off'
    check (recurrence in ('one_off', 'weekly', 'biweekly', 'monthly', 'on_demand')),
  sort_order integer not null default 100,
  drive_minutes integer,
  lat double precision,
  lng double precision,
  price_cents integer,
  on_demand boolean not null default false,
  rescheduled_from date,
  notes text not null default '',
  internal_notes text not null default '',
  access_notes text not null default '',
  started_at timestamptz,
  paused_at timestamptz,
  on_site_accumulated_ms integer not null default 0,
  visit_notes text not null default '',
  customer_report_notes text not null default '',
  checklist_items jsonb not null default '[]'::jsonb,
  charges jsonb not null default '[]'::jsonb,
  before_photos jsonb not null default '[]'::jsonb,
  after_photos jsonb not null default '[]'::jsonb,
  invoice_id text,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index jobs_org_date_idx on public.jobs (organization_id, date);
create index jobs_org_status_idx on public.jobs (organization_id, status);

create table public.quotes (
  id text primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  number integer not null,
  customer_id text not null default '',
  site_id text not null default '',
  status text not null default 'draft'
    check (status in ('draft', 'sent', 'accepted', 'declined', 'expired', 'void')),
  title text not null default 'New quote',
  services jsonb not null default '[]'::jsonb,
  customer_message text not null default '',
  private_notes text not null default '',
  terms text not null default '',
  valid_until date,
  deposit_cents integer not null default 0,
  tax_rate_bps integer not null default 875,
  sent_via text check (sent_via is null or sent_via in ('sms', 'email')),
  converted_job_id text,
  sent_at timestamptz,
  accepted_at timestamptz,
  declined_at timestamptz,
  activity jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, number)
);

create index quotes_org_idx on public.quotes (organization_id);

create table public.invoices (
  id text primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  number integer not null,
  customer_id text not null default '',
  site_id text,
  job_id text,
  status text not null default 'draft'
    check (status in ('draft', 'sent', 'paid', 'overdue', 'void')),
  issue_date date not null,
  due_date date not null,
  line_items jsonb not null default '[]'::jsonb,
  tax_rate_bps integer not null default 875,
  notes text not null default '',
  memo text not null default '',
  pdf_path text,
  sent_at timestamptz,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, number)
);

create index invoices_org_idx on public.invoices (organization_id);

create table public.assessments (
  id text primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  customer_id text not null default '',
  site_id text not null default '',
  status text not null default 'draft'
    check (status in ('draft', 'waiting_on_customer', 'visit_scheduled', 'completed', 'cancelled')),
  method text check (method is null or method in ('photos', 'onsite')),
  photo_question text not null default '',
  photo_link_token text,
  photo_link_created_at timestamptz,
  visit_job_id text,
  visit_date date,
  visit_start_time text,
  visit_duration_minutes integer,
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index assessments_org_idx on public.assessments (organization_id);

-- updated_at triggers -------------------------------------------------------

do $$
declare
  t text;
begin
  foreach t in array array[
    'customers', 'sites', 'crews', 'team_members', 'jobs',
    'quotes', 'invoices', 'assessments'
  ]
  loop
    execute format(
      'create trigger %I_set_updated_at before update on public.%I
       for each row execute function public.set_updated_at()',
      t, t
    );
  end loop;
end $$;

-- Bootstrap org for signed-in user ------------------------------------------

create or replace function public.bootstrap_organization(org_name text default 'Proflow workspace')
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := (select auth.uid());
  existing uuid;
  new_id uuid;
  base_slug text;
  slug_try text;
  i integer := 0;
begin
  if uid is null then
    raise exception 'Not authenticated';
  end if;

  select organization_id into existing
  from public.organization_members
  where user_id = uid
  order by created_at asc
  limit 1;

  if existing is not null then
    return existing;
  end if;

  base_slug := lower(coalesce(nullif(trim(org_name), ''), 'proflow'));
  base_slug := regexp_replace(base_slug, '[^a-z0-9]+', '-', 'g');
  base_slug := trim(both '-' from base_slug);
  if base_slug = '' then
    base_slug := 'proflow';
  end if;
  slug_try := base_slug;

  loop
    begin
      insert into public.organizations (name, slug)
      values (coalesce(nullif(trim(org_name), ''), 'Proflow workspace'), slug_try)
      returning id into new_id;
      exit;
    exception when unique_violation then
      i := i + 1;
      slug_try := base_slug || '-' || i::text;
      if i > 50 then
        raise;
      end if;
    end;
  end loop;

  insert into public.organization_members (organization_id, user_id, role)
  values (new_id, uid, 'owner');

  return new_id;
end;
$$;

revoke all on function public.bootstrap_organization(text) from public;
revoke all on function public.bootstrap_organization(text) from anon;
grant execute on function public.bootstrap_organization(text) to authenticated;

-- Join an existing workspace by slug (second user / teammate) ----------------

create or replace function public.join_organization(org_slug text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := (select auth.uid());
  target uuid;
  existing uuid;
begin
  if uid is null then
    raise exception 'Not authenticated';
  end if;

  select organization_id into existing
  from public.organization_members
  where user_id = uid
  limit 1;
  if existing is not null then
    return existing;
  end if;

  select id into target
  from public.organizations
  where slug = lower(trim(org_slug))
  limit 1;

  if target is null then
    raise exception 'Workspace not found';
  end if;

  insert into public.organization_members (organization_id, user_id, role)
  values (target, uid, 'admin')
  on conflict (organization_id, user_id) do nothing;

  return target;
end;
$$;

revoke all on function public.join_organization(text) from public;
revoke all on function public.join_organization(text) from anon;
grant execute on function public.join_organization(text) to authenticated;

-- RLS -----------------------------------------------------------------------

alter table public.organizations enable row level security;
alter table public.organization_members enable row level security;
alter table public.customers enable row level security;
alter table public.sites enable row level security;
alter table public.customer_notes enable row level security;
alter table public.crews enable row level security;
alter table public.team_members enable row level security;
alter table public.jobs enable row level security;
alter table public.quotes enable row level security;
alter table public.invoices enable row level security;
alter table public.assessments enable row level security;

-- Organizations
create policy organizations_select on public.organizations
  for select to authenticated
  using (id in (select public.current_user_org_ids()));

create policy organizations_insert on public.organizations
  for insert to authenticated
  with check (true);

create policy organizations_update on public.organizations
  for update to authenticated
  using (id in (select public.current_user_org_ids()))
  with check (id in (select public.current_user_org_ids()));

-- Membership
create policy organization_members_select on public.organization_members
  for select to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    or user_id = (select auth.uid())
  );

create policy organization_members_insert on public.organization_members
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    or organization_id in (select public.current_user_org_ids())
  );

create policy organization_members_update on public.organization_members
  for update to authenticated
  using (organization_id in (select public.current_user_org_ids()))
  with check (organization_id in (select public.current_user_org_ids()));

create policy organization_members_delete on public.organization_members
  for delete to authenticated
  using (organization_id in (select public.current_user_org_ids()));

-- Generic org-scoped policies
create policy customers_all on public.customers
  for all to authenticated
  using (organization_id in (select public.current_user_org_ids()))
  with check (organization_id in (select public.current_user_org_ids()));

create policy sites_all on public.sites
  for all to authenticated
  using (organization_id in (select public.current_user_org_ids()))
  with check (organization_id in (select public.current_user_org_ids()));

create policy customer_notes_all on public.customer_notes
  for all to authenticated
  using (organization_id in (select public.current_user_org_ids()))
  with check (organization_id in (select public.current_user_org_ids()));

create policy crews_all on public.crews
  for all to authenticated
  using (organization_id in (select public.current_user_org_ids()))
  with check (organization_id in (select public.current_user_org_ids()));

create policy team_members_all on public.team_members
  for all to authenticated
  using (organization_id in (select public.current_user_org_ids()))
  with check (organization_id in (select public.current_user_org_ids()));

create policy jobs_all on public.jobs
  for all to authenticated
  using (organization_id in (select public.current_user_org_ids()))
  with check (organization_id in (select public.current_user_org_ids()));

create policy quotes_all on public.quotes
  for all to authenticated
  using (organization_id in (select public.current_user_org_ids()))
  with check (organization_id in (select public.current_user_org_ids()));

create policy invoices_all on public.invoices
  for all to authenticated
  using (organization_id in (select public.current_user_org_ids()))
  with check (organization_id in (select public.current_user_org_ids()));

create policy assessments_all on public.assessments
  for all to authenticated
  using (organization_id in (select public.current_user_org_ids()))
  with check (organization_id in (select public.current_user_org_ids()));

-- Grants for Data API -------------------------------------------------------

grant usage on schema public to anon, authenticated;

grant select, insert, update, delete on all tables in schema public to authenticated;
grant select on all tables in schema public to anon;

revoke all on function public.current_user_org_ids() from public;
revoke all on function public.current_user_org_ids() from anon;
grant execute on function public.current_user_org_ids() to authenticated;
grant execute on function public.bootstrap_organization(text) to authenticated;

-- Realtime ------------------------------------------------------------------

alter publication supabase_realtime add table public.jobs;

-- Storage -------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  (
    'visit-photos',
    'visit-photos',
    false,
    10485760,
    array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']
  ),
  (
    'invoice-pdfs',
    'invoice-pdfs',
    false,
    20971520,
    array['application/pdf']
  )
on conflict (id) do nothing;

create policy visit_photos_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'visit-photos'
    and (storage.foldername(name))[1] in (
      select id::text from public.organizations
      where id in (select public.current_user_org_ids())
    )
  );

create policy visit_photos_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'visit-photos'
    and (storage.foldername(name))[1] in (
      select id::text from public.organizations
      where id in (select public.current_user_org_ids())
    )
  );

create policy visit_photos_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'visit-photos'
    and (storage.foldername(name))[1] in (
      select id::text from public.organizations
      where id in (select public.current_user_org_ids())
    )
  )
  with check (
    bucket_id = 'visit-photos'
    and (storage.foldername(name))[1] in (
      select id::text from public.organizations
      where id in (select public.current_user_org_ids())
    )
  );

create policy visit_photos_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'visit-photos'
    and (storage.foldername(name))[1] in (
      select id::text from public.organizations
      where id in (select public.current_user_org_ids())
    )
  );

create policy invoice_pdfs_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'invoice-pdfs'
    and (storage.foldername(name))[1] in (
      select id::text from public.organizations
      where id in (select public.current_user_org_ids())
    )
  );

create policy invoice_pdfs_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'invoice-pdfs'
    and (storage.foldername(name))[1] in (
      select id::text from public.organizations
      where id in (select public.current_user_org_ids())
    )
  );

create policy invoice_pdfs_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'invoice-pdfs'
    and (storage.foldername(name))[1] in (
      select id::text from public.organizations
      where id in (select public.current_user_org_ids())
    )
  )
  with check (
    bucket_id = 'invoice-pdfs'
    and (storage.foldername(name))[1] in (
      select id::text from public.organizations
      where id in (select public.current_user_org_ids())
    )
  );

create policy invoice_pdfs_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'invoice-pdfs'
    and (storage.foldername(name))[1] in (
      select id::text from public.organizations
      where id in (select public.current_user_org_ids())
    )
  );
