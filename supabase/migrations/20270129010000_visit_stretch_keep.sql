-- Keep visit stretches when an older copy of a job is saved.
-- Stretches live on each visit in jobs.visits. An old payload must not
-- erase stretches already stored. Do not apply from the app, and do not
-- apply this to a live database from this change.

create or replace function public.merge_visit_stretch_lists(p_saved jsonb, p_incoming jsonb)
returns jsonb
language plpgsql
immutable
as $$
declare
  v_saved jsonb := case when jsonb_typeof(p_saved) = 'array' then p_saved else '[]'::jsonb end;
  v_incoming jsonb := case when jsonb_typeof(p_incoming) = 'array' then p_incoming else '[]'::jsonb end;
  v_out jsonb := '[]'::jsonb;
  v_saved_item jsonb;
  v_incoming_item jsonb;
  v_id text;
  v_seen text[] := '{}';
begin
  for v_saved_item in select value from jsonb_array_elements(v_saved)
  loop
    v_id := v_saved_item->>'id';
    if coalesce(v_id, '') = '' then
      continue;
    end if;
    v_seen := array_append(v_seen, v_id);
    select value into v_incoming_item
    from jsonb_array_elements(v_incoming)
    where value->>'id' = v_id
    limit 1;
    if v_incoming_item is null then
      v_out := v_out || jsonb_build_array(v_saved_item);
    elsif (v_saved_item->>'toMs') is not null and (v_incoming_item->>'toMs') is null then
      -- An older copy must not reopen a stretch that was already closed.
      v_out := v_out || jsonb_build_array(v_saved_item);
    elsif (v_saved_item->>'toMs') is not null and (v_incoming_item->>'toMs') is not null then
      v_out := v_out || jsonb_build_array(
        v_incoming_item || jsonb_build_object(
          'toMs',
          greatest((v_saved_item->>'toMs')::bigint, (v_incoming_item->>'toMs')::bigint)
        )
      );
    else
      v_out := v_out || jsonb_build_array(v_incoming_item);
    end if;
  end loop;

  for v_incoming_item in select value from jsonb_array_elements(v_incoming)
  loop
    v_id := v_incoming_item->>'id';
    if coalesce(v_id, '') = '' or v_id = any (v_seen) then
      continue;
    end if;
    v_out := v_out || jsonb_build_array(v_incoming_item);
  end loop;

  return v_out;
end;
$$;

create or replace function public.merge_job_visit_stretches(p_saved jsonb, p_incoming jsonb)
returns jsonb
language plpgsql
immutable
as $$
declare
  v_saved jsonb := case when jsonb_typeof(p_saved) = 'array' then p_saved else '[]'::jsonb end;
  v_incoming jsonb := case when jsonb_typeof(p_incoming) = 'array' then p_incoming else '[]'::jsonb end;
  v_out jsonb := '[]'::jsonb;
  v_visit jsonb;
  v_prior jsonb;
  v_stretches jsonb;
begin
  if jsonb_array_length(v_incoming) = 0 then
    return v_saved;
  end if;

  for v_visit in select value from jsonb_array_elements(v_incoming)
  loop
    select value into v_prior
    from jsonb_array_elements(v_saved)
    where value->>'index' = v_visit->>'index'
    limit 1;
    v_stretches := public.merge_visit_stretch_lists(
      v_prior->'stretches',
      v_visit->'stretches'
    );
    if jsonb_array_length(v_stretches) > 0 then
      v_visit := v_visit || jsonb_build_object('stretches', v_stretches);
    end if;
    v_out := v_out || jsonb_build_array(v_visit);
  end loop;

  return v_out;
end;
$$;

create or replace function public.jobs_keep_visit_stretches()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.visits := public.merge_job_visit_stretches(old.visits, new.visits);
  return new;
end;
$$;

drop trigger if exists jobs_keep_visit_stretches on public.jobs;
create trigger jobs_keep_visit_stretches
before update of visits on public.jobs
for each row
execute function public.jobs_keep_visit_stretches();

-- save_tech_visit writes visits from the caller. The trigger above keeps
-- stretches already saved when that payload is an older copy.
create or replace function public.save_tech_visit(p_org uuid, p_job jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id text := p_job->>'id';
  v_old public.jobs;
  v_new public.jobs;
  v_added jsonb;
begin
  perform public.assert_member_can_write(p_org);
  if not public.current_user_assigned_to_job(p_org, v_id) then
    raise exception 'You are not assigned to this job' using errcode = '42501';
  end if;

  select * into v_old
  from public.jobs
  where id = v_id and organization_id = p_org
  for update;
  v_new := jsonb_populate_record(v_old, p_job);

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c->>'id',
    'label', left(coalesce(c->>'label', ''), 500),
    'kind', 'charge',
    'priceBookItemId', b.id,
    'amountCents', coalesce(round(abs(b.unit_cents) * q.qty), 0)
  ) order by n), '[]'::jsonb)
  into v_added
  from jsonb_array_elements(
    case when jsonb_typeof(p_job->'charges') = 'array' then p_job->'charges' else '[]'::jsonb end
  ) with ordinality as x(c, n)
  cross join lateral (
    select case
      when jsonb_typeof(c->'quantity') = 'number' and (c->>'quantity')::numeric > 0
      then least((c->>'quantity')::numeric, 10000)
      else 1
    end as qty
  ) q
  left join public.price_book_items b
    on b.id = c->>'priceBookItemId'
    and b.organization_id = p_org
    and not b.archived
  where coalesce(c->>'id', '') <> ''
    and not exists (
      select 1 from jsonb_array_elements(coalesce(v_old.charges, '[]'::jsonb)) o
      where o->>'id' = c->>'id'
    );

  update public.jobs
  set
    title = v_new.title,
    service = v_new.service,
    address = v_new.address,
    date = v_new.date,
    start_time = v_new.start_time,
    duration_minutes = v_new.duration_minutes,
    status = v_new.status,
    priority = v_new.priority,
    sort_order = v_new.sort_order,
    drive_minutes = v_new.drive_minutes,
    live_eta_minutes = v_new.live_eta_minutes,
    live_eta_updated_at = v_new.live_eta_updated_at,
    live_eta_status = v_new.live_eta_status,
    lat = v_new.lat,
    lng = v_new.lng,
    on_demand = v_new.on_demand,
    rescheduled_from = v_new.rescheduled_from,
    notes = v_new.notes,
    started_at = v_new.started_at,
    paused_at = v_new.paused_at,
    on_site_accumulated_ms = v_new.on_site_accumulated_ms,
    customer_report_notes = v_new.customer_report_notes,
    checklist_items = v_new.checklist_items,
    attached_checklists = v_new.attached_checklists,
    before_photos = v_new.before_photos,
    after_photos = v_new.after_photos,
    completed_at = v_new.completed_at,
    work_order_phase = v_new.work_order_phase,
    current_visit_index = v_new.current_visit_index,
    visits = public.merge_job_visit_stretches(v_old.visits, v_new.visits),
    parts_request_id = v_new.parts_request_id,
    parts_quote_id = v_new.parts_quote_id,
    charges = coalesce(v_old.charges, '[]'::jsonb) || v_added
  where id = v_id and organization_id = p_org;
end;
$$;

revoke all on function public.save_tech_visit(uuid, jsonb) from public, anon;
grant execute on function public.save_tech_visit(uuid, jsonb) to authenticated;

revoke all on function public.merge_visit_stretch_lists(jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.merge_job_visit_stretches(jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.jobs_keep_visit_stretches() from public, anon, authenticated;
