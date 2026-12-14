-- Bug bash #25: equipment / job_equipment RLS must bind customer/job/site
-- to the same organization (not org membership alone).
-- Do NOT apply to hosted/prod Supabase without Kabir OK (house rule).

drop policy if exists equipment_all on public.equipment;
drop policy if exists job_equipment_all on public.job_equipment;

create policy equipment_all on public.equipment
  for all to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and exists (
      select 1
      from public.customers c
      where c.id = equipment.customer_id
        and c.organization_id = equipment.organization_id
    )
    and (
      site_id is null
      or exists (
        select 1
        from public.sites s
        where s.id = equipment.site_id
          and s.organization_id = equipment.organization_id
      )
    )
  )
  with check (
    organization_id in (select public.current_user_org_ids())
    and exists (
      select 1
      from public.customers c
      where c.id = customer_id
        and c.organization_id = organization_id
    )
    and (
      site_id is null
      or exists (
        select 1
        from public.sites s
        where s.id = site_id
          and s.organization_id = organization_id
      )
    )
  );

create policy job_equipment_all on public.job_equipment
  for all to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and exists (
      select 1
      from public.jobs j
      where j.id = job_equipment.job_id
        and j.organization_id = job_equipment.organization_id
    )
    and exists (
      select 1
      from public.equipment e
      where e.id = job_equipment.equipment_id
        and e.organization_id = job_equipment.organization_id
    )
  )
  with check (
    organization_id in (select public.current_user_org_ids())
    and exists (
      select 1
      from public.jobs j
      where j.id = job_id
        and j.organization_id = organization_id
    )
    and exists (
      select 1
      from public.equipment e
      where e.id = equipment_id
        and e.organization_id = organization_id
    )
  );

comment on policy equipment_all on public.equipment is
  'Org members; customer (+ optional site) must belong to the same organization.';

comment on policy job_equipment_all on public.job_equipment is
  'Org members; job and equipment must belong to the same organization.';
