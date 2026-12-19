-- Prove a portal customer cannot read staff-only fields.
-- Run after 20270107010000_portal_staff_columns.sql.
-- The whole script rolls back. Expect NOTICE lines that start with PASS.
--
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/portal_staff_columns.sql

begin;

do $$
declare
  v_office uuid := gen_random_uuid();
  v_portal uuid := gen_random_uuid();
  v_org uuid := gen_random_uuid();
  v_customer text := 'cus-portal-staff-check';
  v_site text := 'site-portal-staff-check';
  v_job text := 'job-portal-staff-check';
  v_quote text := 'quote-portal-staff-check';
  v_invoice text := 'inv-portal-staff-check';
  v_note text := 'note-portal-staff-check';
  v_count bigint;
  v_text text;
  v_json jsonb;
  v_settings jsonb;
  v_key text;
begin
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password,
    email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
    created_at, updated_at
  ) values
    (
      v_office, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
      'office-portal-staff-check@example.com', 'x', now(), '{}'::jsonb, '{}'::jsonb, now(), now()
    ),
    (
      v_portal, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
      'portal-staff-check@example.com', 'x', now(), '{}'::jsonb, '{}'::jsonb, now(), now()
    );

  insert into public.organizations (id, name, slug, settings)
  values (
    v_org,
    'Staff Check Shop',
    'staff-check-shop',
    jsonb_build_object(
      'businessName', 'Staff Check Shop',
      'businessPhone', '555-0100',
      'businessEmail', 'shop@example.com',
      'businessAddress', '1 Main St',
      'logoDataUrl', 'data:image/png;base64,aaa',
      'venmoEnabled', true,
      'venmoUsername', 'staffcheck',
      'cashAppEnabled', true,
      'cashAppTag', 'staffcheck',
      'paypalEnabled', true,
      'paypalHandle', 'staffcheck',
      'quoteTerms', 'Net 15',
      'tipMode', 'suggested',
      'showOverdueToCustomers', true,
      'showUpcomingVisitsOnCustomerPages', false,
      'targetMarginBps', 4200,
      'partsMarkupEnabled', true,
      'partsMarkupTiers', jsonb_build_array(jsonb_build_object('uptoCents', 1000, 'markupBps', 5000)),
      'laborRateCents', 15000,
      'ownerPhone', '555-0199',
      'ownerEmail', 'owner@example.com',
      'ownerPhotoDataUrl', 'data:image/png;base64,bbb',
      'ownerName', 'Secret Owner',
      'contactFormLeadsReceived', 9
    )
  );

  insert into public.organization_members (organization_id, user_id, role)
  values (v_org, v_office, 'owner');

  insert into public.customers (
    id, organization_id, company_name, first_name, last_name, email, auth_user_id
  ) values (
    v_customer, v_org, 'Portal Co', 'Pat', 'Portal', 'pat@example.com', v_portal
  );
  insert into public.customer_staff (customer_id, organization_id, tags, custom_field_values)
  values (v_customer, v_org, array['vip', 'staff-only'], '{"gate":"secret"}'::jsonb);

  insert into public.sites (id, organization_id, customer_id, name, line1, city)
  values (v_site, v_org, v_customer, 'Home', '1 Main St', 'Town');
  insert into public.site_staff (site_id, organization_id, access_notes, note)
  values (v_site, v_org, 'Gate code 9999', 'Staff site note');

  insert into public.customer_notes (id, organization_id, customer_id, body)
  values (v_note, v_org, v_customer, 'Internal customer note');

  insert into public.jobs (
    id, organization_id, customer_id, site_id, date, notes, customer_report_notes, visits
  ) values (
    v_job, v_org, v_customer, v_site, current_date,
    'Customer-visible job notes',
    'Customer report notes',
    jsonb_build_array(jsonb_build_object('index', 1, 'kind', 'service', 'status', 'scheduled'))
  );
  insert into public.job_staff (
    job_id, organization_id, internal_notes, visit_notes, diagnose_notes,
    access_notes, activity, custom_field_values, visit_slot_notes
  ) values (
    v_job, v_org, 'Internal job notes', 'Visit notes', 'Diagnose notes',
    'Job access notes', '[{"id":"a1","label":"Staff job activity"}]'::jsonb,
    '{"job":"secret"}'::jsonb, '{"1":"Slot note staff only"}'::jsonb
  );

  insert into public.quotes (
    id, organization_id, number, customer_id, site_id, status, customer_message, terms
  ) values (
    v_quote, v_org, 1040, v_customer, v_site, 'sent', 'Hello from the shop', 'Quote terms'
  );
  insert into public.quote_staff (
    quote_id, organization_id, private_notes, activity, custom_field_values
  ) values (
    v_quote, v_org, 'Private quote notes',
    '[{"id":"q1","label":"Staff quote activity"}]'::jsonb,
    '{"quote":"secret"}'::jsonb
  );

  insert into public.invoices (
    id, organization_id, number, customer_id, site_id, job_id, status,
    issue_date, due_date, memo
  ) values (
    v_invoice, v_org, 2201, v_customer, v_site, v_job, 'sent',
    current_date, current_date + 14, 'Customer memo'
  );
  insert into public.invoice_staff (
    invoice_id, organization_id, notes, activity, qbo_push_error, reminders_paused_reason
  ) values (
    v_invoice, v_org, 'Staff invoice notes',
    '[{"id":"i1","label":"Staff invoice activity"}]'::jsonb,
    'QuickBooks refused the invoice',
    'Paused after a customer reply'
  );

  -- Dropped columns must be gone from the customer-readable tables.
  foreach v_text in array array[
    'customers.tags',
    'customers.custom_field_values',
    'sites.access_notes',
    'sites.note',
    'quotes.private_notes',
    'quotes.activity',
    'quotes.custom_field_values',
    'jobs.internal_notes',
    'jobs.visit_notes',
    'jobs.diagnose_notes',
    'jobs.access_notes',
    'jobs.activity',
    'jobs.custom_field_values',
    'invoices.notes',
    'invoices.activity',
    'invoices.qbo_push_error',
    'invoices.reminders_paused_reason'
  ]
  loop
    if exists (
      select 1
      from information_schema.columns
      where table_schema = 'public'
        and table_name = split_part(v_text, '.', 1)
        and column_name = split_part(v_text, '.', 2)
    ) then
      raise exception 'FAIL: % is still on the customer-readable table', v_text;
    end if;
    raise notice 'PASS dropped column %', v_text;
  end loop;

  perform set_config('request.jwt.claim.sub', v_portal::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', v_portal, 'role', 'authenticated', 'aal', 'aal1')::text,
    true
  );
  execute 'set local role authenticated';

  select count(*) into v_count from public.customers where id = v_customer;
  if v_count <> 1 then
    raise exception 'FAIL: portal customer could not read their customer row';
  end if;
  raise notice 'PASS portal can read own customer';

  select notes, customer_report_notes into v_text, v_key
  from public.jobs where id = v_job;
  if v_text is distinct from 'Customer-visible job notes'
    or v_key is distinct from 'Customer report notes' then
    raise exception 'FAIL: portal customer lost jobs.notes or jobs.customer_report_notes';
  end if;
  raise notice 'PASS portal can read jobs.notes and jobs.customer_report_notes';

  select visits into v_json from public.jobs where id = v_job;
  if v_json->0 ? 'notes' then
    raise exception 'FAIL: jobs.visits still carries notes: %', v_json;
  end if;
  raise notice 'PASS jobs.visits[].notes is not on the customer-readable job';

  select memo into v_text from public.invoices where id = v_invoice;
  if v_text is distinct from 'Customer memo' then
    raise exception 'FAIL: portal customer could not read invoices.memo';
  end if;
  raise notice 'PASS portal can read invoices.memo';

  select count(*) into v_count from public.customer_notes where id = v_note;
  if v_count <> 0 then
    raise exception 'FAIL: portal customer can still read customer_notes';
  end if;
  raise notice 'PASS customer_notes hidden from portal';

  select count(*) into v_count from public.organizations where id = v_org;
  if v_count <> 0 then
    raise exception 'FAIL: portal customer can still select organizations';
  end if;
  raise notice 'PASS organizations row hidden from portal';

  foreach v_text in array array[
    'customer_staff', 'site_staff', 'quote_staff', 'job_staff', 'invoice_staff'
  ]
  loop
    execute format('select count(*) from public.%I', v_text) into v_count;
    if v_count <> 0 then
      raise exception 'FAIL: portal customer can read %', v_text;
    end if;
    raise notice 'PASS portal cannot read %', v_text;
  end loop;

  v_json := public.get_portal_organization(v_org);
  if v_json is null then
    raise exception 'FAIL: get_portal_organization returned null';
  end if;
  v_settings := v_json->'settings';
  foreach v_key in array array[
    'businessName', 'businessPhone', 'businessEmail', 'businessAddress', 'logoDataUrl',
    'venmoEnabled', 'venmoUsername', 'cashAppEnabled', 'cashAppTag',
    'paypalEnabled', 'paypalHandle', 'quoteTerms', 'tipMode',
    'showOverdueToCustomers', 'showUpcomingVisitsOnCustomerPages'
  ]
  loop
    if not (v_settings ? v_key) then
      raise exception 'FAIL: portal settings missing %', v_key;
    end if;
  end loop;
  foreach v_key in array array[
    'targetMarginBps', 'partsMarkupTiers', 'partsMarkupEnabled', 'laborRateCents',
    'ownerPhone', 'ownerEmail', 'ownerPhotoDataUrl', 'ownerName',
    'contactFormLeadsReceived'
  ]
  loop
    if v_settings ? v_key then
      raise exception 'FAIL: portal settings still includes %', v_key;
    end if;
  end loop;
  raise notice 'PASS get_portal_organization returns only portal settings';

  execute 'reset role';

  -- Office still reads the staff tables.
  perform set_config('request.jwt.claim.sub', v_office::text, true);
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', v_office, 'role', 'authenticated', 'aal', 'aal1')::text,
    true
  );
  execute 'set local role authenticated';
  select private_notes into v_text from public.quote_staff where quote_id = v_quote;
  if v_text is distinct from 'Private quote notes' then
    raise exception 'FAIL: office cannot read quote_staff';
  end if;
  select visit_slot_notes->>'1' into v_text from public.job_staff where job_id = v_job;
  if v_text is distinct from 'Slot note staff only' then
    raise exception 'FAIL: office cannot read job visit notes';
  end if;
  raise notice 'PASS office can read staff tables';
end $$;

rollback;
