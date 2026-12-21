import { isOfficeOrAbove, parseMembershipRole, type MembershipRole } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import type { FlowContext } from "@/lib/flow/context";
import type { SupabaseClient } from "@supabase/supabase-js";

export type FlowSession =
  | { ok: true; sb: SupabaseClient; ctx: FlowContext; orgName: string }
  | { ok: false; status: number; error: string };

export function flowLabEnabled(): boolean {
  return process.env.FLOW_LAB_ENABLED === "1";
}

export async function requireFlowSession(): Promise<FlowSession> {
  if (!flowLabEnabled()) {
    return { ok: false, status: 404, error: "Flow lab is off" };
  }
  if (!isSupabaseConfigured()) {
    return { ok: false, status: 503, error: "Supabase is not configured" };
  }
  const sb = await createClient();
  const { data: userData } = await sb.auth.getUser();
  const user = userData?.user;
  if (!user) return { ok: false, status: 401, error: "Sign in required" };

  const { data: memberships, error } = await sb
    .from("organization_members")
    .select("organization_id, role")
    .eq("user_id", user.id);
  if (error) return { ok: false, status: 500, error: error.message };

  const parsed: Array<{ organization_id: string; role: MembershipRole }> = [];
  for (const row of memberships ?? []) {
    const role = parseMembershipRole(row.role);
    if (!role) continue;
    parsed.push({ organization_id: row.organization_id as string, role });
  }
  // isOfficeOrAbove treats a missing role as allowed for local preview. Flow
  // requires a real office, admin, or owner membership.
  const pick =
    parsed.find((row) => isOfficeOrAbove(row.role) && row.role !== "tech") ?? null;
  if (!pick || pick.role === "tech") {
    return { ok: false, status: 403, error: "Office role required" };
  }

  const { data: org } = await sb
    .from("organizations")
    .select("id, name")
    .eq("id", pick.organization_id)
    .maybeSingle();
  const orgName = typeof org?.name === "string" ? org.name : "";

  return {
    ok: true,
    sb,
    orgName,
    ctx: { orgId: pick.organization_id, userId: user.id, role: pick.role },
  };
}
