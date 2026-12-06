-- Recurring visit series + visit billing cadence (Jobber Grow-leaning).
-- Series members are sibling job rows sharing series_id (not parts WO visits[]).

alter table public.jobs
  add column if not exists series_id text,
  add column if not exists recurrence_end_date date,
  add column if not exists visit_billing_mode text not null default 'per_visit';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'jobs_visit_billing_mode_check'
  ) then
    alter table public.jobs
      add constraint jobs_visit_billing_mode_check
      check (visit_billing_mode in ('per_visit', 'manual'));
  end if;
end $$;

create index if not exists jobs_org_series_idx
  on public.jobs (organization_id, series_id)
  where series_id is not null;

comment on column public.jobs.series_id is
  'Shared id for a recurring series; anchor visit usually equals job id.';
comment on column public.jobs.recurrence_end_date is
  'Inclusive end date for generated upcoming visits.';
comment on column public.jobs.visit_billing_mode is
  'per_visit drafts invoice on Complete; manual leaves AR to office.';
