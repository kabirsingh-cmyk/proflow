-- Follow-up for service agreements. Do NOT apply to hosted/prod without Kabir OK.
-- Safe if 20270103010000 already created the table without these columns.

alter table public.service_agreements
  add column if not exists term_start_date date;

update public.service_agreements
set term_start_date = start_date
where term_start_date is null;

alter table public.jobs
  add column if not exists overage_invoice_pending boolean not null default false;

comment on column public.jobs.overage_invoice_pending is
  'Tech completed an agreement overage visit. Office drafts the invoice; techs cannot insert invoices.';

-- Keep the office queue on the job even if a later full-row save omits the flag.
-- A live invoice clears the queue. Does not insert invoices.
create or replace function public.mark_overage_invoice_pending()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_agreement public.service_agreements;
  v_term_start date;
  v_used integer;
  v_series text;
begin
  if new.invoice_id is not null then
    new.overage_invoice_pending := false;
    return new;
  end if;

  -- A visit that is already done keeps its flag. Later edits must not re-count.
  if tg_op = 'UPDATE' and old.status is not distinct from 'done' then
    new.overage_invoice_pending := old.overage_invoice_pending;
    return new;
  end if;

  if new.kind is distinct from 'job' or new.status is distinct from 'done' then
    return new;
  end if;

  v_series := coalesce(new.series_id, new.id);

  select *
    into v_agreement
  from public.service_agreements
  where organization_id = new.organization_id
    and series_id = v_series
  limit 1;

  if not found then
    return new;
  end if;

  v_term_start := coalesce(v_agreement.term_start_date, v_agreement.start_date);
  if new.date < v_term_start or new.date > v_agreement.end_date then
    return new;
  end if;

  select count(*)
    into v_used
  from public.jobs
  where organization_id = new.organization_id
    and kind = 'job'
    and status = 'done'
    and (series_id = v_series or id = v_series)
    and date >= v_term_start
    and date <= v_agreement.end_date
    and (
      date < new.date
      or (date = new.date and id < new.id)
    );

  -- This visit is overage only when earlier done visits already used the allowance.
  if v_used >= v_agreement.visit_allowance then
    new.overage_invoice_pending := true;
  else
    new.overage_invoice_pending := false;
  end if;

  return new;
end;
$$;

drop trigger if exists jobs_mark_overage_invoice_pending on public.jobs;
create trigger jobs_mark_overage_invoice_pending
  before insert or update on public.jobs
  for each row execute function public.mark_overage_invoice_pending();
