-- Recheck later done visits when an earlier visit turns done.
-- Does not rewrite 20270103010000 or 20270103020000.
-- Do NOT apply to hosted/prod without Kabir OK.

-- Keep the office queue on the job even if a later full-row save omits the flag.
-- A live invoice clears the queue. Does not insert invoices.
-- A visit that just turned done still counts only earlier done visits.
-- The later-visit recheck may set the flag on a visit that is already done.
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

  -- A visit that is already done keeps its flag, unless the later-visit
  -- recheck is writing the flag. Later edits must not re-count.
  if tg_op = 'UPDATE' and old.status is not distinct from 'done' then
    if current_setting('proflow.overage_recheck', true) = '1' then
      return new;
    end if;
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

-- When a visit turns done, a later done visit in the same term may now be past
-- the allowance. Flag the first such visit, and only when it has no invoice.
-- security definer: a tech may complete a visit they are assigned without
-- being allowed to update the later visit.
create or replace function public.recheck_later_overage_invoice_pending()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_agreement public.service_agreements;
  v_term_start date;
  v_series text;
  v_later public.jobs;
  v_used integer;
begin
  if new.kind is distinct from 'job' or new.status is distinct from 'done' then
    return new;
  end if;

  if tg_op = 'UPDATE' and old.status is not distinct from 'done' then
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

  for v_later in
    select *
    from public.jobs
    where organization_id = new.organization_id
      and kind = 'job'
      and status = 'done'
      and (series_id = v_series or id = v_series)
      and date >= v_term_start
      and date <= v_agreement.end_date
      and id is distinct from new.id
      and (
        date > new.date
        or (date = new.date and id > new.id)
      )
    order by date, id
  loop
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
        date < v_later.date
        or (date = v_later.date and id < v_later.id)
      );

    if v_used < v_agreement.visit_allowance then
      continue;
    end if;

    -- First later visit past the allowance. Flag it only when it has no invoice.
    if v_later.invoice_id is null then
      perform set_config('proflow.overage_recheck', '1', true);
      update public.jobs
        set overage_invoice_pending = true
      where id = v_later.id
        and organization_id = new.organization_id
        and invoice_id is null
        and overage_invoice_pending is distinct from true;
      perform set_config('proflow.overage_recheck', '0', true);
    end if;
    exit;
  end loop;

  return new;
end;
$$;

revoke all on function public.recheck_later_overage_invoice_pending() from public;
revoke all on function public.recheck_later_overage_invoice_pending() from anon;
grant execute on function public.recheck_later_overage_invoice_pending() to authenticated;

drop trigger if exists jobs_mark_overage_invoice_pending on public.jobs;
create trigger jobs_mark_overage_invoice_pending
  before insert or update on public.jobs
  for each row execute function public.mark_overage_invoice_pending();

drop trigger if exists jobs_recheck_later_overage_invoice_pending on public.jobs;
create trigger jobs_recheck_later_overage_invoice_pending
  after insert or update on public.jobs
  for each row execute function public.recheck_later_overage_invoice_pending();
