import type { SupabaseClient } from "@supabase/supabase-js";
import type { TeamRemoveMember } from "@/lib/team-remove";

export async function loadTeamMember(
  sb: SupabaseClient,
  orgId: string,
  memberId: string,
): Promise<TeamRemoveMember | null> {
  const { data, error } = await sb
    .from("team_members")
    .select("id, auth_user_id, role_id, email, status")
    .eq("organization_id", orgId)
    .eq("id", memberId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  return {
    id: String(data.id),
    authUserId: typeof data.auth_user_id === "string" ? data.auth_user_id : null,
    roleId: typeof data.role_id === "string" ? data.role_id : null,
    email: typeof data.email === "string" ? data.email : null,
    status: typeof data.status === "string" ? data.status : null,
  };
}

export async function membershipRoleFor(
  admin: SupabaseClient | null,
  orgId: string,
  userId: string,
): Promise<string | null> {
  if (!admin) throw new Error("Could not check this member's role.");
  const { data, error } = await admin
    .from("organization_members")
    .select("role")
    .eq("organization_id", orgId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return typeof data?.role === "string" ? data.role : null;
}

export async function deleteMembershipAsUser(
  sb: SupabaseClient,
  orgId: string,
  userId: string,
): Promise<string[]> {
  const { data, error } = await sb
    .from("organization_members")
    .delete()
    .eq("organization_id", orgId)
    .eq("user_id", userId)
    .select("user_id");
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => String(row.user_id));
}

export async function memberHasTimesheetEntries(
  sb: SupabaseClient,
  admin: SupabaseClient | null,
  orgId: string,
  memberId: string,
): Promise<boolean> {
  const reader = admin ?? sb;
  const { data, error } = await reader
    .from("timesheet_entries")
    .select("id")
    .eq("organization_id", orgId)
    .eq("member_id", memberId)
    .limit(1);
  if (error) throw new Error(error.message);
  return (data ?? []).length > 0;
}

export async function revokeMemberInvites(
  sb: SupabaseClient,
  admin: SupabaseClient | null,
  orgId: string,
  member: TeamRemoveMember,
): Promise<void> {
  const email = member.email?.trim().toLowerCase() || null;
  const { error } = await sb.rpc("revoke_organization_invite", {
    p_team_member_id: member.id,
    p_email: email,
  });
  if (!error) return;

  if (!admin) {
    throw new Error(error.message || "Could not revoke invite");
  }

  const byMember = await admin
    .from("organization_invites")
    .update({ revoked_at: new Date().toISOString() })
    .eq("organization_id", orgId)
    .eq("team_member_id", member.id)
    .is("accepted_at", null)
    .is("revoked_at", null);
  if (byMember.error) {
    throw new Error(byMember.error.message || "Could not revoke invite");
  }
  if (email) {
    const byEmail = await admin
      .from("organization_invites")
      .update({ revoked_at: new Date().toISOString() })
      .eq("organization_id", orgId)
      .eq("email", email)
      .is("accepted_at", null)
      .is("revoked_at", null);
    if (byEmail.error) {
      throw new Error(byEmail.error.message || "Could not revoke invite");
    }
  }
}

export async function officeOrAbove(
  sb: SupabaseClient,
  orgId: string,
): Promise<boolean> {
  const { data, error } = await sb.rpc("current_user_is_office_or_above", {
    p_org: orgId,
  });
  if (error) throw new Error(error.message);
  return data === true;
}
