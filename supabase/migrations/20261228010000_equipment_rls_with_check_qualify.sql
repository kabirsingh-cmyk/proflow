-- Bug bash #25 follow-up: qualify WITH CHECK columns on equipment / job_equipment.
-- Environments that already applied 20261227010000 with unqualified WITH CHECK
-- stored a no-op (c.organization_id = c.organization_id). Re-create policies.
-- Do NOT apply to hosted/prod Supabase without Kabir/coordinator OK.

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
      equipment.site_id is null
      or exists (
        select 1
        from public.sites s
        where s.id = equipment.site_id
          and s.organization_id = equipment.organization_id
      )
    )
  )
  with check (
    equipment.organization_id in (select public.current_user_org_ids())
    and exists (
      select 1
      from public.customers c
      where c.id = equipment.customer_id
        and c.organization_id = equipment.organization_id
    )
    and (
      equipment.site_id is null
      or exists (
        select 1
        from public.sites s
        where s.id = equipment.site_id
          and s.organization_id = equipment.organization_id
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
    job_equipment.organization_id in (select public.current_user_org_ids())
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
  );

comment on policy equipment_all on public.equipment is
  'Org members; customer (+ optional site) must belong to the same organization. WITH CHECK qualifies equipment.* so org binding is not a no-op.';

comment on policy job_equipment_all on public.job_equipment is
  'Org members; job and equipment must belong to the same organization. WITH CHECK qualifies job_equipment.* so org binding is not a no-op.';
