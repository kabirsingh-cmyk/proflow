-- Live En route ETA from tech browser geolocation → Routes computeRoutes.
alter table public.jobs
  add column if not exists live_eta_minutes integer,
  add column if not exists live_eta_updated_at timestamptz,
  add column if not exists live_eta_status text
    check (
      live_eta_status is null
      or live_eta_status in ('ok', 'unavailable')
    );

comment on column public.jobs.live_eta_minutes is
  'Live drive ETA minutes while status=en_route (from Routes API)';
comment on column public.jobs.live_eta_updated_at is
  'When live_eta_minutes / live_eta_status was last refreshed';
comment on column public.jobs.live_eta_status is
  'ok when Routes returned an ETA; unavailable when geo denied, insecure, or no key';
