/** Platform operator (god admin) helpers — fail closed. */

import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";

export type GodTenantSummary = {
  id: string;
  name: string;
  slug: string;
  created_at: string;
  member_count: number;
  settings: Record<string, unknown> | null;
};

export type GodTenantDetail = {
  id: string;
  name: string;
  slug: string;
  created_at: string;
  updated_at: string | null;
  seeded_at: string | null;
  member_count: number;
  customer_count: number;
  job_count: number;
  settings: Record<string, unknown> | null;
  members: Array<{
    user_id: string;
    role: string;
    created_at: string;
    email: string | null;
  }>;
};

export type GodFeatureFlag = {
  id: string;
  key: string;
  organization_id: string | null;
  enabled: boolean;
  description: string;
  updated_at: string;
  scope: "global" | "org";
};

export type GodAuditEntry = {
  id: string;
  actor_user_id: string | null;
  actor_email: string;
  action: string;
  organization_id: string | null;
  org_name: string | null;
  meta: Record<string, unknown>;
  created_at: string;
};

export type GodSupportSession = {
  session_id: string;
  organization_id: string;
  org_name: string;
  org_slug: string;
  started_at: string;
  note: string;
};

function parseEnvAllowlist(): string[] {
  const raw = process.env.PLATFORM_ADMIN_EMAILS?.trim() || "";
  if (!raw) return [];
  return raw
    .split(/[,;\s]+/)
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

/** App-layer gate: env allowlist OR DB is_platform_admin(). Fail closed. */
export async function requirePlatformOperator(): Promise<{
  ok: true;
  userId: string;
  email: string;
} | {
  ok: false;
  reason: "unconfigured" | "unauthenticated" | "forbidden";
}> {
  if (!isSupabaseConfigured()) {
    return { ok: false, reason: "unconfigured" };
  }

  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();
  const user = userData.user;
  if (!user) {
    return { ok: false, reason: "unauthenticated" };
  }

  const email = (user.email || "").trim().toLowerCase();
  const envOk = email.length > 0 && parseEnvAllowlist().includes(email);

  // Always try DB claim when env-allowlisted or already in DB
  const { data: isAdmin, error } = await supabase.rpc("is_platform_admin");
  if (error) {
    // Migration not applied yet — only env allowlist can pass (still fail closed for RPCs)
    if (envOk) {
      return { ok: true, userId: user.id, email };
    }
    return { ok: false, reason: "forbidden" };
  }

  if (isAdmin === true || envOk) {
    // Persist allowlisted operator into platform_admins when possible
    await supabase.rpc("ensure_platform_admin_self");
    return { ok: true, userId: user.id, email };
  }

  return { ok: false, reason: "forbidden" };
}

export async function godListTenants(
  search?: string | null,
): Promise<GodTenantSummary[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("god_list_tenants", {
    p_search: search?.trim() || null,
  });
  if (error) throw new Error(error.message);
  return (Array.isArray(data) ? data : []).map((row) => ({
    id: String(row.id),
    name: String(row.name ?? ""),
    slug: String(row.slug ?? ""),
    created_at: String(row.created_at ?? ""),
    member_count: Number(row.member_count ?? 0),
    settings:
      row.settings && typeof row.settings === "object"
        ? (row.settings as Record<string, unknown>)
        : null,
  }));
}

export async function godGetTenant(
  orgId: string,
): Promise<GodTenantDetail | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("god_get_tenant", {
    p_org_id: orgId,
  });
  if (error) throw new Error(error.message);
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) return null;

  const membersRaw = Array.isArray(row.members) ? row.members : [];
  return {
    id: String(row.id),
    name: String(row.name ?? ""),
    slug: String(row.slug ?? ""),
    created_at: String(row.created_at ?? ""),
    updated_at: row.updated_at ? String(row.updated_at) : null,
    seeded_at: row.seeded_at ? String(row.seeded_at) : null,
    member_count: Number(row.member_count ?? 0),
    customer_count: Number(row.customer_count ?? 0),
    job_count: Number(row.job_count ?? 0),
    settings:
      row.settings && typeof row.settings === "object"
        ? (row.settings as Record<string, unknown>)
        : null,
    members: membersRaw.map((m: Record<string, unknown>) => ({
      user_id: String(m.user_id ?? ""),
      role: String(m.role ?? ""),
      created_at: String(m.created_at ?? ""),
      email: m.email ? String(m.email) : null,
    })),
  };
}

export async function godListFlags(
  orgId?: string | null,
): Promise<GodFeatureFlag[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("god_list_feature_flags", {
    p_org_id: orgId || null,
  });
  if (error) throw new Error(error.message);
  return (Array.isArray(data) ? data : []).map((row) => ({
    id: String(row.id),
    key: String(row.key ?? ""),
    organization_id: row.organization_id
      ? String(row.organization_id)
      : null,
    enabled: Boolean(row.enabled),
    description: String(row.description ?? ""),
    updated_at: String(row.updated_at ?? ""),
    scope: row.scope === "org" ? "org" : "global",
  }));
}

export async function godListAudit(limit = 40): Promise<GodAuditEntry[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("god_list_audit", {
    p_limit: limit,
  });
  if (error) throw new Error(error.message);
  return (Array.isArray(data) ? data : []).map((row) => ({
    id: String(row.id),
    actor_user_id: row.actor_user_id ? String(row.actor_user_id) : null,
    actor_email: String(row.actor_email ?? ""),
    action: String(row.action ?? ""),
    organization_id: row.organization_id
      ? String(row.organization_id)
      : null,
    org_name: row.org_name ? String(row.org_name) : null,
    meta:
      row.meta && typeof row.meta === "object"
        ? (row.meta as Record<string, unknown>)
        : {},
    created_at: String(row.created_at ?? ""),
  }));
}

export async function godActiveSupport(): Promise<GodSupportSession | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("god_active_support_session");
  if (error) return null;
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) return null;
  return {
    session_id: String(row.session_id),
    organization_id: String(row.organization_id),
    org_name: String(row.org_name ?? ""),
    org_slug: String(row.org_slug ?? ""),
    started_at: String(row.started_at ?? ""),
    note: String(row.note ?? ""),
  };
}
