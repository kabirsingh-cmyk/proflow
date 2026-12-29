create or replace function public.keep_job_with_records()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Deleting a whole shop still removes its jobs.
  if not exists (select 1 from organizations where id = old.organization_id) then
    return old;
  end if;
  if coalesce(old.on_site_accumulated_ms, 0) > 0
    or (old.status = 'in_progress' and old.started_at is not null)
    or exists (select 1 from invoices where organization_id = old.organization_id and job_id = old.id)
    or exists (select 1 from timesheet_entries where organization_id = old.organization_id and job_id = old.id)
    or exists (select 1 from expenses where organization_id = old.organization_id and job_id = old.id)
    or exists (select 1 from inventory_movements where organization_id = old.organization_id and job_id = old.id)
    or exists (select 1 from parts_requests where organization_id = old.organization_id and job_id = old.id)
  then
    raise exception 'job_has_records' using errcode = 'P0001';
  end if;
  return old;
end;
$$;
revoke all on function public.keep_job_with_records() from public, anon, authenticated;
create trigger jobs_keep_with_records before delete on public.jobs
  for each row execute function public.keep_job_with_records();
