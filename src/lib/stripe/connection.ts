import type { SupabaseClient } from "@supabase/supabase-js";
import type Stripe from "stripe";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import {
  isStripeConfigured,
  isStripeTestMode,
} from "@/lib/stripe/env";
import {
  emptyStripeMeta,
  metaFromRow,
  type StripeConnectionMeta,
  type StripeConnectionRow,
} from "@/lib/stripe/types";

export type StripeScope =
  | {
      kind: "org";
      orgId: string;
      userId: string;
      sb: SupabaseClient;
    }
  | { kind: "local" };

export type ScopeResult =
  | { ok: true; scope: StripeScope }
  | { ok: false; status: number; code: string; error: string };

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Resolve the signed-in user's org and verify they may manage money
 * integrations. `orgHint` comes from the client's active workspace.
 * "manage" is for changing the Connect link: owner or admin only, and not while
 * the workspace is read only. These routes skip the billing gate and save with
 * the service role, so this is the only place that check happens.
 */
export async function resolveStripeScope(
  orgHint?: string | null,
  access: "view" | "manage" = "view",
): Promise<ScopeResult> {
  if (!isSupabaseConfigured()) {
    return { ok: true, scope: { kind: "local" } };
  }

  const sb = await createClient();
  const { data: userData } = await sb.auth.getUser();
  const user = userData?.user;
  if (!user) {
    return {
      ok: false,
      status: 401,
      code: "not_signed_in",
      error: "Sign in to manage Stripe.",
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

  const manage = access === "manage";
  const { data: allowed, error } = await sb.rpc(
    manage ? "current_user_is_org_admin" : "current_user_is_office_or_above",
    { p_org: orgId },
  );
  if (error || allowed !== true) {
    return {
      ok: false,
      status: 403,
      code: "forbidden",
      error: manage
        ? "Only an owner or admin can connect or disconnect Stripe."
        : "Only owners, admins, or office can manage Stripe.",
    };
  }

  if (manage) {
    const { data: writable, error: billingError } = await sb.rpc(
      "workspace_billing_allows_access",
      { p_org: orgId },
    );
    if (billingError || writable !== true) {
      return {
        ok: false,
        status: 403,
        code: "billing_read_only",
        error: "This workspace is read only until billing is fixed.",
      };
    }
  }

  return {
    ok: true,
    scope: { kind: "org", orgId, userId: user.id, sb },
  };
}

function asRow(raw: Record<string, unknown> | null): StripeConnectionRow | null {
  if (!raw || typeof raw.stripe_account_id !== "string") return null;
  return {
    organization_id: String(raw.organization_id),
    stripe_account_id: String(raw.stripe_account_id),
    charges_enabled: Boolean(raw.charges_enabled),
    payouts_enabled: Boolean(raw.payouts_enabled),
    details_submitted: Boolean(raw.details_submitted),
    disabled_reason:
      typeof raw.disabled_reason === "string" ? raw.disabled_reason : null,
    requirements_due: Array.isArray(raw.requirements_due)
      ? raw.requirements_due.filter((x): x is string => typeof x === "string")
      : [],
    connected_by:
      typeof raw.connected_by === "string" ? raw.connected_by : null,
    connected_at: String(raw.connected_at ?? ""),
    updated_at: String(raw.updated_at ?? ""),
  };
}

export async function readStripeConnection(
  scope: StripeScope,
): Promise<StripeConnectionRow | null> {
  if (scope.kind !== "org") return null;
  const { data, error } = await scope.sb
    .from("stripe_connections")
    .select("*")
    .eq("organization_id", scope.orgId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return asRow((data as Record<string, unknown> | null) ?? null);
}

export async function readStripeConnectionByAccount(
  sb: SupabaseClient,
  accountId: string,
): Promise<StripeConnectionRow | null> {
  const { data, error } = await sb
    .from("stripe_connections")
    .select("*")
    .eq("stripe_account_id", accountId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return asRow((data as Record<string, unknown> | null) ?? null);
}

export function connectionMeta(
  row: StripeConnectionRow | null,
): StripeConnectionMeta {
  return metaFromRow(row, isStripeConfigured(), isStripeTestMode());
}

export function localStripeMeta(): StripeConnectionMeta {
  return emptyStripeMeta(isStripeConfigured(), isStripeTestMode());
}

/** Map a Stripe Account object into our row fields. */
export function accountFields(account: Stripe.Account) {
  const due = [
    ...(account.requirements?.currently_due ?? []),
    ...(account.requirements?.past_due ?? []),
  ];
  const uniqueDue = [...new Set(due)];
  return {
    charges_enabled: Boolean(account.charges_enabled),
    payouts_enabled: Boolean(account.payouts_enabled),
    details_submitted: Boolean(account.details_submitted),
    disabled_reason: account.requirements?.disabled_reason ?? null,
    requirements_due: uniqueDue,
  };
}

/** Only the server writes stripe_connections. Check the role before calling. */
export function requireStripeAdminClient(): SupabaseClient {
  const admin = createAdminClient();
  if (!admin) throw new Error("Server is missing service role for Stripe.");
  return admin;
}

/**
 * Refuse a connected account that was made for another workspace. Older
 * accounts carry no workspace id, so those pass only as the saved account.
 */
export function assertStripeAccountOwner(
  account: Stripe.Account,
  orgId: string,
  savedAccountId: string,
): void {
  const owner = account.metadata?.jobsflow_org_id;
  if (owner ? owner === orgId : account.id === savedAccountId) return;
  throw new Error("This Stripe account belongs to another workspace.");
}

export async function upsertStripeConnection(
  scope: Extract<StripeScope, { kind: "org" }>,
  accountId: string,
  fields: ReturnType<typeof accountFields>,
): Promise<StripeConnectionRow> {
  const payload = {
    organization_id: scope.orgId,
    stripe_account_id: accountId,
    ...fields,
    connected_by: scope.userId,
    updated_at: new Date().toISOString(),
  };
  const { data, error } = await requireStripeAdminClient()
    .from("stripe_connections")
    .upsert(payload, { onConflict: "organization_id" })
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  const row = asRow(data as Record<string, unknown>);
  if (!row) throw new Error("Stripe connection was not saved");
  await syncSettingsStripeFlag(scope.sb, scope.orgId, row.charges_enabled);
  return row;
}

export async function updateStripeConnectionFromAccount(
  sb: SupabaseClient,
  organizationId: string,
  account: Stripe.Account,
  settingsSb: SupabaseClient = sb,
): Promise<StripeConnectionRow | null> {
  const fields = accountFields(account);
  const { data, error } = await sb
    .from("stripe_connections")
    .update({ ...fields, updated_at: new Date().toISOString() })
    .eq("organization_id", organizationId)
    .eq("stripe_account_id", account.id)
    .select("*")
    .maybeSingle();
  if (error) throw new Error(error.message);
  const row = asRow((data as Record<string, unknown> | null) ?? null);
  if (row) {
    await syncSettingsStripeFlag(settingsSb, organizationId, row.charges_enabled);
  }
  return row;
}

export async function deleteStripeConnection(
  scope: Extract<StripeScope, { kind: "org" }>,
): Promise<void> {
  const { error } = await requireStripeAdminClient()
    .from("stripe_connections")
    .delete()
    .eq("organization_id", scope.orgId);
  if (error) throw new Error(error.message);
  await syncSettingsStripeFlag(scope.sb, scope.orgId, false);
}

/**
 * Keep organizations.settings.stripeConnected in sync with real charges_enabled
 * so portal / help copy that still reads the settings flag stays honest.
 */
async function syncSettingsStripeFlag(
  sb: SupabaseClient,
  orgId: string,
  chargesEnabled: boolean,
): Promise<void> {
  const { data, error } = await sb
    .from("organizations")
    .select("settings")
    .eq("id", orgId)
    .maybeSingle();
  if (error || !data) return;
  const settings =
    data.settings && typeof data.settings === "object" && !Array.isArray(data.settings)
      ? { ...(data.settings as Record<string, unknown>) }
      : {};
  if (settings.stripeConnected === chargesEnabled) return;
  settings.stripeConnected = chargesEnabled;
  settings.updatedAt = new Date().toISOString();
  await sb.from("organizations").update({ settings }).eq("id", orgId);
}
