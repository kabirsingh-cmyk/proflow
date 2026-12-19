-- Customer photo-link replies. Staff assessment saves must not need these
-- columns in the upsert payload; the public photo-link API writes them.

alter table public.assessments
  add column if not exists customer_photos jsonb not null default '[]'::jsonb,
  add column if not exists customer_reply text not null default '';

comment on column public.assessments.customer_photos is
  'Photos the customer sent through the assessment photo link. Not staff visit photos.';
comment on column public.assessments.customer_reply is
  'Note the customer sent with assessment photo-link photos.';

-- Public photo-link lookup. Returns only customer-facing fields.
create or replace function public.get_assessment_photo_link(
  p_id text,
  p_token text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.assessments%rowtype;
  v_org_name text;
  v_settings jsonb;
  v_business text;
  v_site public.sites%rowtype;
  v_address text;
begin
  if p_id is null or btrim(p_id) = '' or p_token is null or btrim(p_token) = '' then
    return null;
  end if;

  select * into v_row
  from public.assessments
  where id = p_id
    and photo_link_token = p_token
    and status = 'waiting_on_customer';

  if not found then
    return null;
  end if;

  select o.name, o.settings
    into v_org_name, v_settings
  from public.organizations o
  where o.id = v_row.organization_id;

  v_business := nullif(btrim(coalesce(v_settings->>'businessName', '')), '');
  if v_business is null then
    v_business := nullif(btrim(coalesce(v_org_name, '')), '');
  end if;

  if v_row.site_id is not null and v_row.site_id <> '' then
    select * into v_site
    from public.sites
    where id = v_row.site_id
      and organization_id = v_row.organization_id;
  end if;

  v_address := nullif(btrim(concat_ws(
    ', ',
    nullif(btrim(coalesce(v_site.line1, '')), ''),
    nullif(btrim(coalesce(v_site.line2, '')), ''),
    nullif(btrim(coalesce(v_site.city, '')), ''),
    nullif(btrim(coalesce(v_site.state, '')), ''),
    nullif(btrim(coalesce(v_site.zip, '')), '')
  )), '');

  return jsonb_build_object(
    'businessName', coalesce(v_business, 'Your contractor'),
    'photoQuestion', coalesce(nullif(btrim(v_row.photo_question), ''), 'Please send a few photos of the property.'),
    'siteAddress', v_address,
    'askedAt', v_row.photo_link_created_at,
    'photos', coalesce(v_row.customer_photos, '[]'::jsonb),
    'reply', coalesce(v_row.customer_reply, '')
  );
end;
$$;

revoke all on function public.get_assessment_photo_link(text, text) from public;
grant execute on function public.get_assessment_photo_link(text, text) to anon, authenticated;

