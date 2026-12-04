-- Backfill Dec 4 day-of Dispatch board seeds for orgs seeded before densify.
-- Job ids are globally unique; insert only when the id is free.

insert into public.jobs (
  id, organization_id, kind, title, service, customer_id, site_id, address,
  crew_id, assignee_id, date, start_time, duration_minutes, status, priority,
  recurrence, sort_order, drive_minutes, price_cents, on_demand, notes,
  internal_notes, access_notes, started_at, on_site_accumulated_ms, checklist_items
)
select
  v.id,
  o.id,
  'job',
  v.title,
  v.service,
  v.customer_id,
  v.site_id,
  '',
  v.crew_id,
  v.assignee_id,
  v.date::date,
  v.start_time,
  v.duration_minutes,
  v.status,
  v.priority,
  v.recurrence,
  v.sort_order,
  v.drive_minutes,
  v.price_cents,
  false,
  v.notes,
  v.internal_notes,
  v.access_notes,
  v.started_at::timestamptz,
  coalesce(v.on_site_ms, 0),
  '[{"id":"check-before","label":"Before photos","done":false},{"id":"check-after","label":"After photos","done":false}]'::jsonb
from public.organizations o
cross join (
  values
    ('job-thu-chen-mow', 'Weekly lawn + edge', 'Lawn Care', 'cus-chen', 'site-chen-1', 'crew-north', 'mem-jordan', '2026-12-04', '09:00', 75, 'scheduled', 'normal', 'weekly', 20, 18, 12500, 'Morning window preferred.', 'Day-of board — North crew.', 'Side-street parking. Friendly dog (Nori) in yard.', null, 0),
    ('job-thu-pool-hvac', 'Lobby HVAC triage', 'HVAC', 'cus-ortiz', 'site-ortiz-1', null, null, '2026-12-04', '10:30', 90, 'scheduled', 'urgent', 'one_off', 30, null, 28000, 'Waiting in unassigned pool — assign before noon.', 'Day-of board unassigned seed.', 'Lobby after 6pm — code 4421#', null, 0),
    ('job-thu-solo-casey', 'Thermostat swap', 'HVAC', 'cus-chen', 'site-chen-2', null, 'mem-casey', '2026-12-04', '11:00', 45, 'scheduled', 'high', 'one_off', 35, 16, 14500, 'Solo lane — Casey.', 'Day-of board solo seed.', 'Side gate latch sticks — lift then push.', null, 0),
    ('job-thu-nguyen-walk', 'Campus punch list', 'Facilities walk', 'cus-nguyen', 'site-nguyen-1', 'crew-bay', 'mem-diego', '2026-12-04', '13:00', 90, 'scheduled', 'normal', 'one_off', 40, 35, 32000, 'Afternoon Bay Facilities stop.', 'Day-of board seed.', 'Check in at facilities desk.', null, 0),
    ('job-thu-working-priya', 'Irrigation zone repair', 'Irrigation', 'cus-chen', 'site-chen-2', 'crew-north', 'mem-priya', '2026-12-04', '08:00', 60, 'in_progress', 'high', 'one_off', 5, 20, 19500, 'Zone 3 valve — live Working demo on day-of board.', 'Day-of board in_progress seed.', 'Side gate latch sticks — lift then push.', '2026-12-04T16:05:00.000Z', 0)
) as v(
  id, title, service, customer_id, site_id, crew_id, assignee_id, date, start_time,
  duration_minutes, status, priority, recurrence, sort_order, drive_minutes, price_cents,
  notes, internal_notes, access_notes, started_at, on_site_ms
)
where o.slug = 'simply-simp'
  and exists (select 1 from public.crews c where c.organization_id = o.id)
  and not exists (select 1 from public.jobs j where j.id = v.id)
on conflict (id) do nothing;

update public.jobs
set status = 'en_route',
    internal_notes = 'Day-of board seed — already en route.',
    updated_at = now()
where id = 'job-thu-ortiz'
  and organization_id = (select id from public.organizations where slug = 'simply-simp' limit 1);
