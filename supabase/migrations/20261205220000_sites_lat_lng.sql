-- Persist geocoded site coordinates from Places autocomplete.
alter table public.sites
  add column if not exists lat double precision,
  add column if not exists lng double precision,
  add column if not exists place_id text;

comment on column public.sites.lat is 'Latitude from Places details / geocode';
comment on column public.sites.lng is 'Longitude from Places details / geocode';
comment on column public.sites.place_id is 'Google Place ID when resolved via Places API';
