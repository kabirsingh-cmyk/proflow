-- Customer profile extras and assessment-as-request kind.
-- Do NOT apply to hosted/prod Supabase without Kabir OK (house rule).

alter table public.customer_staff
  add column if not exists profile jsonb not null default '{}'::jsonb;

alter table public.requests
  add column if not exists kind text not null default 'service';

alter table public.requests
  drop constraint if exists requests_kind_check;

alter table public.requests
  add constraint requests_kind_check
  check (kind in ('service', 'assessment'));

update public.requests
set kind = 'assessment'
where assessment_id is not null
  and kind <> 'assessment';
