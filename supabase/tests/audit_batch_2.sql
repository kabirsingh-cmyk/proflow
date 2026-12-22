-- Local check for 20270119010000_audit_batch_2_money_and_photo_links.sql.
-- Do not run against hosted Supabase.

-- Photo-link expiry helper.
select public.assessment_photo_link_is_open(
  'waiting_on_customer',
  now() - interval '29 days'
) as open_within_30_days;

select public.assessment_photo_link_is_open(
  'waiting_on_customer',
  now() - interval '30 days'
) as closed_at_30_days;

select public.assessment_photo_link_is_open(
  'waiting_on_customer',
  null
) as open_when_created_at_missing;
