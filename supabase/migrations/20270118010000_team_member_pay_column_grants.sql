-- Follow-up to 20270117010000_critical_audit_permissions.sql.
-- That file revoked SELECT on the pay columns, but anon and authenticated
-- still hold table-level SELECT on team_members. In PostgreSQL a table-level
-- SELECT grant covers every column, so the column revoke did not hide
-- pay_rate_cents, pay_type, or pay_notes.
--
-- Office users and technicians both use the authenticated role, so the base
-- table cannot return pay to one and hide it from the other. Pay stays
-- unreadable on team_members for both. Office reads pay through
-- team_members_visible, which runs as the view owner and returns pay only
-- when current_user_is_office_or_above is true.
--
-- INSERT, UPDATE, and DELETE stay table-level so office can still save pay.
-- service_role and the table owner keep full SELECT.

revoke select on table public.team_members from public, anon, authenticated;

grant select (
  id,
  organization_id,
  full_name,
  title,
  email,
  phone,
  secondary_phone,
  preferred_contact,
  photo_data_url,
  home_address,
  sms_opt_in,
  employee_id,
  employment_type,
  employment_status,
  hire_date,
  skills,
  credentials,
  availability_days,
  preferred_shift,
  max_jobs_per_day,
  vehicle_label,
  equipment_notes,
  emergency_name,
  emergency_phone,
  emergency_relation,
  activity,
  role_id,
  status,
  crew_ids,
  auth_user_id,
  invited_at,
  joined_at,
  notes,
  created_at,
  updated_at
) on table public.team_members to anon, authenticated;
