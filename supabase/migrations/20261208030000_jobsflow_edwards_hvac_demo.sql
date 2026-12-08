-- Jobsflow product rename + Edwards Commercial HVAC demo org cutover.
-- Idempotent. Does NOT wipe domain data — see supabase/seed/README.md for
-- the optional destructive reseed path (Kabir go-required).

-- Bootstrap defaults: product-facing workspace name --------------------
create or replace function public.bootstrap_organization(org_name text default 'Jobsflow workspace')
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

  base_slug := lower(coalesce(nullif(trim(org_name), ''), 'jobsflow'));
  base_slug := regexp_replace(base_slug, '[^a-z0-9]+', '-', 'g');
  base_slug := trim(both '-' from base_slug);
  if base_slug = '' then
    base_slug := 'jobsflow';
  end if;
  slug_try := base_slug;

  loop
    begin
      insert into public.organizations (name, slug)
      values (coalesce(nullif(trim(org_name), ''), 'Jobsflow workspace'), slug_try)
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

-- Rename legacy Simply Simp demo org → Edwards HVAC --------------------
update public.organizations
set
  slug = 'edwards-hvac',
  name = 'Edwards Commercial HVAC',
  settings = coalesce(settings, '{}'::jsonb) || jsonb_build_object(
    'businessName', 'Edwards Commercial HVAC',
    'ownerName', 'Greg Edwards',
    'ownerEmail', 'greg@edwardshvac.demo',
    'businessEmail', 'hello@edwardshvac.demo',
    'businessPhone', '(510) 555-0198',
    'businessAddress', '1840 Industrial Blvd, Oakland, CA 94607',
    'website', 'https://edwardshvac.demo',
    'industries', jsonb_build_array('HVAC'),
    'contactFormSlug', 'edwards-hvac',
    'venmoUsername', 'edwards-hvac',
    'cashAppTag', 'EdwardsHVAC',
    'paypalHandle', 'edwardshvac'
  ),
  updated_at = now()
where slug = 'simply-simp';

-- Soft-refresh day-of board job copy when those classic seed ids exist --
update public.jobs j
set
  title = v.title,
  service = v.service,
  notes = v.notes,
  internal_notes = v.internal_notes,
  access_notes = v.access_notes,
  updated_at = now()
from (
  values
    ('job-thu-chen-mow', 'RTU filter + belt PM', 'HVAC',
     'Morning window before tenants open.',
     'Day-of board — East Bay Plant.',
     'Roof hatch badge required. Freight elevator after 7a.'),
    ('job-thu-pool-hvac', 'Lobby HVAC triage', 'HVAC',
     'Waiting in unassigned pool — assign before noon.',
     'Day-of board unassigned seed.',
     'Lobby after 6pm — code 4421#. Chillers + pumps in basement.'),
    ('job-thu-solo-casey', 'Thermostat swap', 'HVAC',
     'Solo lane — Casey.',
     'Day-of board solo seed.',
     'After-hours key box #412. Quiet tools until 5p.'),
    ('job-thu-nguyen-walk', 'Clinic punch list — VAV', 'HVAC',
     'Afternoon Peninsula RTU stop.',
     'Day-of board seed.',
     'Check in at facilities desk. Infection-control PPE in OR wing.'),
    ('job-thu-working-priya', 'VAV box actuator replace', 'HVAC',
     'Floor 3 VAV stuck closed — live Working demo on day-of board.',
     'Day-of board in_progress seed.',
     'After-hours key box #412. Quiet tools until 5p.')
) as v(id, title, service, notes, internal_notes, access_notes)
where j.id = v.id
  and j.organization_id in (
    select id from public.organizations where slug in ('edwards-hvac', 'simply-simp')
  );

-- Platform allowlist label (product-facing operator note) --------------
update public.platform_admin_email_allowlist
set note = 'Kabir — Jobsflow operator'
where email = lower('9888494842@outlook.com');
