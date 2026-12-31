-- A field tech may run a visit when they are the named tech, or when the
-- job's crew is one of the crews on their own roster row in that shop.
-- A job with no crew and no named tech stays closed.
-- Do not apply this to a live database from this change.

create or replace function public.current_user_assigned_to_job(
  p_org uuid,
  p_job_id text
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.jobs j
    where j.id = p_job_id
      and j.organization_id = p_org
      and (
        public.current_user_is_job_assignee(p_org, j.assignee_id)
        or (
          j.crew_id is not null
          and exists (
            select 1
            from public.team_members tm
            where tm.organization_id = p_org
              and tm.id = public.current_user_team_member_id(p_org)
              and j.crew_id = any (tm.crew_ids)
          )
        )
      )
  );
$$;

revoke all on function public.current_user_assigned_to_job(uuid, text) from public;
revoke all on function public.current_user_assigned_to_job(uuid, text) from anon;
grant execute on function public.current_user_assigned_to_job(uuid, text) to authenticated;
