/** Pay fields stay with office and above. Technicians do not receive them. */

import { isFieldTech, type MembershipRole } from "./permissions";
import type { TeamMember } from "./team";

export const TEAM_MEMBER_PUBLIC_COLUMNS = [
  "id",
  "organization_id",
  "full_name",
  "title",
  "email",
  "phone",
  "secondary_phone",
  "preferred_contact",
  "photo_data_url",
  "home_address",
  "sms_opt_in",
  "employee_id",
  "employment_type",
  "employment_status",
  "hire_date",
  "skills",
  "credentials",
  "availability_days",
  "preferred_shift",
  "max_jobs_per_day",
  "vehicle_label",
  "equipment_notes",
  "emergency_name",
  "emergency_phone",
  "emergency_relation",
  "activity",
  "role_id",
  "status",
  "crew_ids",
  "auth_user_id",
  "invited_at",
  "joined_at",
  "notes",
  "created_at",
  "updated_at",
  "version",
].join(", ");

export function hidePayFromTechnician<T extends Pick<TeamMember, "payType" | "payRateCents" | "payNotes">>(
  member: T,
  role: MembershipRole | null | undefined,
): T {
  if (!isFieldTech(role)) return member;
  return {
    ...member,
    payType: "none",
    payRateCents: null,
    payNotes: "",
  };
}

export function hidePayRowsForTechnician(
  members: TeamMember[],
  role: MembershipRole | null | undefined,
): TeamMember[] {
  if (!isFieldTech(role)) return members;
  return members.map((member) => hidePayFromTechnician(member, role));
}
