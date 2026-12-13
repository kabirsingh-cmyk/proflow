import { createHash } from "crypto";
import { cookies } from "next/headers";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  QB_STATE_COOKIE,
  QB_TOKEN_COOKIE,
} from "@/lib/quickbooks/constants";
export { QB_ORG_HEADER } from "@/lib/quickbooks/constants";
import { openJson, sealJson } from "@/lib/quickbooks/crypto";
import {
  intuitEnvironment,
  isIntuitConfigured,
  missingIntuitEnvKeys,
} from "@/lib/quickbooks/env";
import type {
  QuickBooksConnectionMeta,
  QuickBooksTokenBundle,
} from "@/lib/quickbooks/types";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";

export {
  QB_CLIENT_META_KEY,
  QB_STATE_COOKIE,
  QB_TOKEN_COOKIE,
} from "@/lib/quickbooks/constants";


/**
 * Where a QuickBooks connection lives.
 * - `org`: production path. One row per organization in
 *   `public.quickbooks_connections` (RLS: owner/admin/office of that org).
 * - `local`: Supabase not configured (local demo only). Sealed browser cookie.
 */
export type QuickBooksScope =
  | {
      kind: "org";
      orgId: string;
      /** The signed-in user; null for the scheduled sync (service role). */
      userId: string | null;
      sb: SupabaseClient;
      /** Short stable key used to namespace synced record ids per org. */
      idKey: string;
    }
  | { kind: "local"; idKey: null };

export type ScopeResult =
  | { ok: true; scope: QuickBooksScope }
  | { ok: false; status: number; code: string; error: string };

export function orgIdKey(orgId: string): string {
  return createHash("sha256").update(orgId).digest("hex").slice(0, 8);
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Resolve the signed-in user's org and verify they may manage money
 * integrations for it. `orgHint` comes from the client's active workspace;
 * it is never trusted without the membership check.
 */
export async function resolveQuickBooksScope(
  orgHint?: string | null,
): Promise<ScopeResult> {
  if (!isSupabaseConfigured()) {
    return { ok: true, scope: { kind: "local", idKey: null } };
  }

  const sb = await createClient();
  const { data: userData } = await sb.auth.getUser();
  const user = userData?.user;
  if (!user) {
    return {
      ok: false,
      status: 401,
      code: "not_signed_in",
      error: "Sign in to manage QuickBooks.",
    };
  }

  let orgId = orgHint?.trim() || null;
  if (orgId && !UUID_RE.test(orgId)) orgId = null;

  if (!orgId) {
    const { data } = await sb
      .from("organization_members")
      .select("organization_id")
      .eq("user_id", user.id)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    orgId = data?.organization_id ? String(data.organization_id) : null;
  }

  if (!orgId) {
    return {
      ok: false,
      status: 403,
      code: "no_org",
      error: "No workspace found for this user.",
    };
  }

  const { data: allowed, error } = await sb.rpc(
    "current_user_is_office_or_above",
    { p_org: orgId },
  );
  if (error || allowed !== true) {
    return {
      ok: false,
      status: 403,
      code: "forbidden",
      error: "Only owners, admins, or office can manage QuickBooks.",
    };
  }

  return {
    ok: true,
    scope: { kind: "org", orgId, userId: user.id, sb, idKey: orgIdKey(orgId) },
  };
}

type SyncStats = Pick<
  QuickBooksConnectionMeta,
  "lastSyncAt" | "lastSyncCustomers" | "lastSyncInvoices"
>;

export type StoredConnection = {
  bundle: QuickBooksTokenBundle;
  sync: SyncStats;
};

type ConnectionRow = {
  sealed_tokens: string;
  last_sync_at: string | null;
  last_sync_customers: number | null;
  last_sync_invoices: number | null;
};

export function emptyConnectionMeta(): QuickBooksConnectionMeta {
  return {
    connected: false,
    mode: null,
    realmId: null,
    companyName: null,
    environment: null,
    connectedAt: null,
    lastSyncAt: null,
    lastSyncCustomers: 0,
    lastSyncInvoices: 0,
    configured: isIntuitConfigured(),
    missingEnv: missingIntuitEnvKeys(),
    configuredEnvironment: intuitEnvironment(),
    storage: null,
  };
}

export function metaFromConnection(
  conn: StoredConnection | null,
  scope: QuickBooksScope,
): QuickBooksConnectionMeta {
  const base: QuickBooksConnectionMeta = {
    ...emptyConnectionMeta(),
    storage: scope.kind === "org" ? "organization" : "browser_cookie",
  };
  if (!conn) return base;
  const { bundle, sync } = conn;
  return {
    ...base,
    connected: true,
    mode: bundle.mode,
    realmId: bundle.realmId,
    companyName: bundle.companyName,
    environment: bundle.environment,
    connectedAt: bundle.connectedAt,
    lastSyncAt: sync.lastSyncAt,
    lastSyncCustomers: sync.lastSyncCustomers,
    lastSyncInvoices: sync.lastSyncInvoices,
  };
}

const EMPTY_SYNC: SyncStats = {
  lastSyncAt: null,
  lastSyncCustomers: 0,
  lastSyncInvoices: 0,
};

export async function readConnection(
  scope: QuickBooksScope,
): Promise<StoredConnection | null> {
  if (scope.kind === "local") {
    const jar = await cookies();
    const raw = jar.get(QB_TOKEN_COOKIE)?.value;
    const bundle = raw ? openJson<QuickBooksTokenBundle>(raw) : null;
    return bundle ? { bundle, sync: EMPTY_SYNC } : null;
  }

  const { data, error } = await scope.sb
    .from("quickbooks_connections")
    .select("sealed_tokens,last_sync_at,last_sync_customers,last_sync_invoices")
    .eq("organization_id", scope.orgId)
    .maybeSingle<ConnectionRow>();
  if (error) throw new Error(`QuickBooks connection read failed: ${error.message}`);
  if (!data) return null;

  const bundle = openJson<QuickBooksTokenBundle>(data.sealed_tokens);
  if (!bundle) {
    // Seal secret rotated or row corrupted — treat as disconnected.
    return null;
  }
  return {
    bundle,
    sync: {
      lastSyncAt: data.last_sync_at,
      lastSyncCustomers: data.last_sync_customers ?? 0,
      lastSyncInvoices: data.last_sync_invoices ?? 0,
    },
  };
}

/** Persist tokens (connect or refresh). Does not reset last-sync stats. */
export async function writeConnection(
  scope: QuickBooksScope,
  bundle: QuickBooksTokenBundle,
): Promise<void> {
  if (scope.kind === "local") {
    const jar = await cookies();
    jar.set(QB_TOKEN_COOKIE, sealJson(bundle), {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 100,
    });
    return;
  }

  const { error } = await scope.sb.from("quickbooks_connections").upsert(
    {
      organization_id: scope.orgId,
      mode: bundle.mode,
      realm_id: bundle.realmId,
      company_name: bundle.companyName,
      environment: bundle.environment,
      sealed_tokens: sealJson(bundle),
      // A scheduled token refresh keeps whoever connected it.
      ...(scope.userId ? { connected_by: scope.userId } : {}),
      connected_at: bundle.connectedAt,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "organization_id" },
  );
  if (error) throw new Error(`QuickBooks connection save failed: ${error.message}`);
  await dropLegacyTokenCookie();
}

/** Fresh connect: replace tokens and reset sync stats. */
export async function replaceConnection(
  scope: QuickBooksScope,
  bundle: QuickBooksTokenBundle,
): Promise<void> {
  await writeConnection(scope, bundle);
  if (scope.kind === "org") {
    await scope.sb
      .from("quickbooks_connections")
      .update({
        last_sync_at: null,
        last_sync_customers: 0,
        last_sync_invoices: 0,
      })
      .eq("organization_id", scope.orgId);
  }
}

export async function recordSync(
  scope: QuickBooksScope,
  stats: SyncStats,
): Promise<void> {
  if (scope.kind === "local") return;
  await scope.sb
    .from("quickbooks_connections")
    .update({
      last_sync_at: stats.lastSyncAt,
      last_sync_customers: stats.lastSyncCustomers,
      last_sync_invoices: stats.lastSyncInvoices,
      updated_at: new Date().toISOString(),
    })
    .eq("organization_id", scope.orgId);
}

export async function clearConnection(scope: QuickBooksScope): Promise<void> {
  if (scope.kind === "org") {
    const { error } = await scope.sb
      .from("quickbooks_connections")
      .delete()
      .eq("organization_id", scope.orgId);
    if (error) throw new Error(`QuickBooks disconnect failed: ${error.message}`);
  }
  await dropLegacyTokenCookie();
}

/**
 * Pre-harden builds kept tokens in a browser cookie that was not tied to an
 * org. We never import it (it could attach one org's books to another); we
 * just remove it once an org-scoped write happens.
 */
async function dropLegacyTokenCookie(): Promise<void> {
  const jar = await cookies();
  if (jar.get(QB_TOKEN_COOKIE)) jar.delete(QB_TOKEN_COOKIE);
}

// OAuth state ---------------------------------------------------------------

export type OAuthStatePayload = {
  state: string;
  orgId: string | null;
  userId: string | null;
  exp: number;
};

export async function writeOAuthState(
  state: string,
  scope: QuickBooksScope,
): Promise<void> {
  const payload: OAuthStatePayload = {
    state,
    orgId: scope.kind === "org" ? scope.orgId : null,
    userId: scope.kind === "org" ? scope.userId : null,
    exp: Date.now() + 15 * 60 * 1000,
  };
  const jar = await cookies();
  jar.set(QB_STATE_COOKIE, sealJson(payload), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 15,
  });
}

export async function consumeOAuthState(): Promise<OAuthStatePayload | null> {
  const jar = await cookies();
  const raw = jar.get(QB_STATE_COOKIE)?.value ?? null;
  jar.delete(QB_STATE_COOKIE);
  if (!raw) return null;
  const payload = openJson<OAuthStatePayload>(raw);
  if (!payload || payload.exp < Date.now()) return null;
  return payload;
}

export function createDemoBundle(
  companyName = "Edwards HVAC Demo Books",
): QuickBooksTokenBundle {
  const now = Date.now();
  return {
    mode: "demo",
    realmId: "demo-realm",
    accessToken: "demo-access",
    refreshToken: "demo-refresh",
    accessTokenExpiresAt: now + 60 * 60 * 1000,
    refreshTokenExpiresAt: now + 100 * 24 * 60 * 60 * 1000,
    companyName,
    environment: "sandbox",
    connectedAt: new Date().toISOString(),
  };
}
