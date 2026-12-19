-- Atomic customer photo-link writes. The public route uploads files, then
-- this function locks the assessment, checks the token, status, and 40-photo
-- cap, and appends photos and notes. Granted to service_role only.
--
-- Apply after 20270109010000_assessment_customer_photos.sql. Do not apply to
-- hosted Supabase until asked.

create or replace function public.append_assessment_photo_link(
  p_id text,
  p_token text,
  p_items jsonb,
  p_note text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.assessments%rowtype;
  v_items jsonb;
  v_existing jsonb;
  v_note text;
  v_entry text;
  v_reply text;
  v_item jsonb;
  v_count integer;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Only the service role can append a photo-link reply'
      using errcode = '42501';
  end if;

  if p_id is null or btrim(p_id) = '' or p_token is null or btrim(p_token) = '' then
    return jsonb_build_object('ok', false, 'reason', 'unavailable');
  end if;

  v_items := coalesce(p_items, '[]'::jsonb);
  if jsonb_typeof(v_items) <> 'array' then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;

  v_note := btrim(coalesce(p_note, ''));
  if char_length(v_note) > 2000 then
    return jsonb_build_object('ok', false, 'reason', 'note_too_long');
  end if;

  if jsonb_array_length(v_items) = 0 and v_note = '' then
    return jsonb_build_object('ok', false, 'reason', 'empty');
  end if;

  for v_item in select value from jsonb_array_elements(v_items)
  loop
    if jsonb_typeof(v_item) <> 'object'
      or nullif(btrim(coalesce(v_item->>'id', '')), '') is null
      or nullif(btrim(coalesce(v_item->>'path', '')), '') is null
    then
      return jsonb_build_object('ok', false, 'reason', 'invalid');
    end if;
  end loop;

  select * into v_row
  from public.assessments
  where id = p_id
  for update;

  if not found
    or v_row.photo_link_token is distinct from p_token
    or v_row.status is distinct from 'waiting_on_customer'
  then
    return jsonb_build_object('ok', false, 'reason', 'unavailable');
  end if;

  if jsonb_typeof(coalesce(v_row.customer_photos, '[]'::jsonb)) = 'array' then
    v_existing := coalesce(v_row.customer_photos, '[]'::jsonb);
  else
    v_existing := '[]'::jsonb;
  end if;

  v_count := jsonb_array_length(v_existing) + jsonb_array_length(v_items);
  if v_count > 40 then
    return jsonb_build_object('ok', false, 'reason', 'cap');
  end if;

  v_reply := coalesce(v_row.customer_reply, '');
  if v_note <> '' then
    v_entry := to_char(timezone('utc', now()), 'YYYY-MM-DD') || E'\n' || v_note;
    if btrim(v_reply) = '' then
      v_reply := v_entry;
    else
      v_reply := v_reply || E'\n\n' || v_entry;
    end if;
  end if;

  update public.assessments
  set
    customer_photos = v_existing || v_items,
    customer_reply = v_reply,
    updated_at = now()
  where id = v_row.id
  returning customer_photos, customer_reply
  into v_existing, v_reply;

  return jsonb_build_object(
    'ok', true,
    'photos', v_existing,
    'reply', v_reply
  );
end;
$$;

comment on function public.append_assessment_photo_link(text, text, jsonb, text) is
  'Locks an open assessment photo link and appends customer photos and a dated note.';

comment on column public.assessments.customer_reply is
  'Notes the customer sent with assessment photo-link photos, each prefixed with the UTC date.';

revoke all on function public.append_assessment_photo_link(text, text, jsonb, text)
  from public, anon, authenticated;
grant execute on function public.append_assessment_photo_link(text, text, jsonb, text)
  to service_role;
