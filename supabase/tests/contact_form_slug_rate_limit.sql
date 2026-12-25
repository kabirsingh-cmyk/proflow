-- Local check for 20270126010000_contact_form_slug_rate_limit.sql.
-- Do not run against hosted Supabase. The script rolls back.
--
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/contact_form_slug_rate_limit.sql
--
-- Expect NOTICE lines that start with PASS.

begin;

do $$
declare
  v_org_a uuid := gen_random_uuid();
  v_org_b uuid := gen_random_uuid();
  v_slug text;
  v_count integer;
  v_allowed jsonb;
  v_other_name text;
begin
  if to_regprocedure('public.normalized_contact_form_slug(jsonb)') is null then
    raise exception 'normalized_contact_form_slug is missing';
  end if;

  v_slug := public.normalized_contact_form_slug(
    jsonb_build_object(
      'contactFormEnabled', true,
      'contactFormSlug', ' Edwards-HVAC '
    )
  );
  if v_slug is distinct from 'edwards-hvac' then
    raise exception 'slug normalize failed: %', v_slug;
  end if;
  raise notice 'PASS slug is lowercased and trimmed';

  if public.normalized_contact_form_slug(
    jsonb_build_object('contactFormEnabled', false, 'contactFormSlug', 'edwards-hvac')
  ) is not null then
    raise exception 'disabled form should not occupy a slug';
  end if;
  raise notice 'PASS disabled form slug is null';

  insert into public.organizations (id, name, slug, settings)
  values
    (
      v_org_a,
      'Org A',
      'org-a-slug-check',
      jsonb_build_object(
        'businessName', 'Org A',
        'contactFormEnabled', true,
        'contactFormSlug', 'Shared-Form',
        'contactFormLeadsReceived', 2
      )
    ),
    (
      v_org_b,
      'Org B',
      'org-b-slug-check',
      jsonb_build_object(
        'businessName', 'Keep me',
        'contactFormEnabled', false,
        'contactFormSlug', 'other-shop',
        'contactFormLeadsReceived', 0
      )
    );

  begin
    update public.organizations
    set settings = settings || jsonb_build_object(
      'contactFormEnabled', true,
      'contactFormSlug', ' shared-form '
    )
    where id = v_org_b;
    raise exception 'second org enabled a taken slug';
  exception
    when unique_violation then
      raise notice 'PASS second org cannot enable the same slug';
  end;

  update public.organizations
  set settings = settings || jsonb_build_object('businessName', 'Saved during submit')
  where id = v_org_a;

  v_count := public.increment_contact_form_leads(v_org_a);
  select settings ->> 'businessName' into v_other_name
  from public.organizations
  where id = v_org_a;
  if v_count <> 3 then
    raise exception 'lead count was %, expected 3', v_count;
  end if;
  if v_other_name is distinct from 'Saved during submit' then
    raise exception 'increment overwrote another settings change: %', v_other_name;
  end if;
  raise notice 'PASS increment keeps other settings';

  v_allowed := public.consume_rate_limit('sql-check:one', 1, 60);
  if coalesce((v_allowed ->> 'allowed')::boolean, false) is not true then
    raise exception 'first consume should allow';
  end if;
  v_allowed := public.consume_rate_limit('sql-check:one', 1, 60);
  if coalesce((v_allowed ->> 'allowed')::boolean, true) is not false then
    raise exception 'second consume should refuse';
  end if;
  if coalesce((v_allowed ->> 'retry_after_seconds')::integer, 0) < 1 then
    raise exception 'retry_after_seconds missing';
  end if;
  raise notice 'PASS shared rate limit refuses the second hit';

  if public.assessment_photo_link_is_open('waiting_on_customer', null) then
    raise exception 'missing created date should be closed';
  end if;
  raise notice 'PASS missing photo-link created date is closed';
end;
$$;

rollback;
