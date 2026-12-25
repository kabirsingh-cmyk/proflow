/**
 * Shared OpenAI dollar cap per organization per UTC calendar month.
 * Paying shops keep $500. Shops with no Stripe subscription use $25.
 * Stored and compared in integer cents. The existing per-user request limit
 * is separate and still applies at the route.
 */

import { createAdminClient } from "@/lib/supabase/admin";

export const OPENAI_MONTHLY_CAP_CENTS = 50_000;
export const OPENAI_TRIAL_CAP_CENTS = 2_500;
export const MICROS_PER_CENT = 10_000;

export const OPENAI_SPEND_CAP_REASON = "openai_spend_cap";
export const OPENAI_SPEND_CAP_ERROR =
  "This shop has reached its $500 OpenAI spend cap for this calendar month. OpenAI was not called.";
/** Separate reason so routes that only pass the reason on still show $25. */
export const OPENAI_TRIAL_SPEND_CAP_REASON = "openai_trial_spend_cap";
export const OPENAI_TRIAL_SPEND_CAP_ERROR =
  "This shop has reached its $25 OpenAI spend cap for this calendar month. OpenAI was not called.";

export function isOpenAiSpendCapReason(reason: string): boolean {
  return (
    reason === OPENAI_SPEND_CAP_REASON ||
    reason === OPENAI_TRIAL_SPEND_CAP_REASON
  );
}

export const OPENAI_SPEND_UNAVAILABLE_REASON = "openai_spend_unavailable";
export const OPENAI_SPEND_UNAVAILABLE_ERROR =
  "OpenAI spend for this shop could not be checked, so the request was not sent.";

export const OPENAI_SPEND_ORG_REQUIRED_REASON = "openai_spend_org_required";
export const OPENAI_SPEND_ORG_REQUIRED_ERROR =
  "OpenAI spend is tracked per shop, so this request was not sent without an organization.";

export type OpenAiSpendSnapshot = {
  spendCents: number;
  remainderMicros: number;
};

export type OpenAiSpendStore = {
  read(organizationId: string, periodMonth: string): Promise<OpenAiSpendSnapshot>;
  addMicros(
    organizationId: string,
    periodMonth: string,
    costMicros: number,
  ): Promise<OpenAiSpendSnapshot>;
};

export type OpenAiSpendGate =
  | { ok: true; organizationId: string; periodMonth: string }
  | { ok: false; reason: string; error: string };

let storeOverride: OpenAiSpendStore | null = null;
let nowOverride: Date | null = null;
let billingOverride:
  | ((organizationId: string) => Promise<{ stripeSubscriptionId: string | null }>)
  | null = null;

export function setOpenAiSpendStoreForTests(store: OpenAiSpendStore | null) {
  storeOverride = store;
}

export function setOpenAiSpendNowForTests(now: Date | null) {
  nowOverride = now;
}

export function setOpenAiSpendBillingForTests(
  lookup:
    | ((organizationId: string) => Promise<{ stripeSubscriptionId: string | null }>)
    | null,
) {
  billingOverride = lookup;
}

export function openaiSpendNow(): Date {
  return nowOverride ?? new Date();
}

/** UTC calendar month as YYYY-MM-01. */
export function utcCalendarMonth(now: Date = openaiSpendNow()): string {
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}-01`;
}

export function openAiSpendBlockError(reason: string): string | null {
  if (reason === OPENAI_SPEND_CAP_REASON) return OPENAI_SPEND_CAP_ERROR;
  if (reason === OPENAI_TRIAL_SPEND_CAP_REASON) return OPENAI_TRIAL_SPEND_CAP_ERROR;
  if (reason === OPENAI_SPEND_UNAVAILABLE_REASON) {
    return OPENAI_SPEND_UNAVAILABLE_ERROR;
  }
  if (reason === OPENAI_SPEND_ORG_REQUIRED_REASON) {
    return OPENAI_SPEND_ORG_REQUIRED_ERROR;
  }
  return null;
}

export function openAiRouteFailure(
  reason: string,
  fallbackError: string,
  fallbackStatus = 422,
): { status: number; error: string } {
  const spendError = openAiSpendBlockError(reason);
  const spendStatus = openAiSpendBlockStatus(reason);
  if (spendError && spendStatus) {
    return { status: spendStatus, error: spendError };
  }
  return { status: fallbackStatus, error: fallbackError };
}

export function openAiSpendBlockStatus(reason: string): number | null {
  if (isOpenAiSpendCapReason(reason)) return 402;
  if (
    reason === OPENAI_SPEND_UNAVAILABLE_REASON ||
    reason === OPENAI_SPEND_ORG_REQUIRED_REASON
  ) {
    return 503;
  }
  return null;
}

function asInt(value: unknown): number | null {
  if (typeof value === "number" && Number.isInteger(value)) return value;
  if (typeof value === "string" && /^-?\d+$/.test(value)) {
    const n = Number(value);
    if (Number.isInteger(n)) return n;
  }
  return null;
}

function parseSnapshot(data: unknown): OpenAiSpendSnapshot | null {
  if (!data || typeof data !== "object") return null;
  const row = data as { spend_cents?: unknown; remainder_micros?: unknown };
  const spendCents = asInt(row.spend_cents);
  const remainderMicros = asInt(row.remainder_micros);
  if (spendCents == null || remainderMicros == null) return null;
  if (spendCents < 0 || remainderMicros < 0) return null;
  return { spendCents, remainderMicros };
}

function supabaseSpendStore(): OpenAiSpendStore {
  return {
    async read(organizationId, periodMonth) {
      const sb = createAdminClient();
      if (!sb) {
        throw new Error("admin_client_missing");
      }
      const { data, error } = await sb.rpc("openai_org_month_spend", {
        p_org: organizationId,
        p_month: periodMonth,
      });
      if (error) throw new Error(error.message);
      const snap = parseSnapshot(data);
      if (!snap) throw new Error("spend_read_invalid");
      return snap;
    },
    async addMicros(organizationId, periodMonth, costMicros) {
      if (!Number.isInteger(costMicros) || costMicros < 0) {
        throw new Error("cost_micros_not_integer");
      }
      const sb = createAdminClient();
      if (!sb) {
        throw new Error("admin_client_missing");
      }
      const { data, error } = await sb.rpc("record_openai_org_spend_micros", {
        p_org: organizationId,
        p_month: periodMonth,
        p_cost_micros: costMicros,
      });
      if (error) {
        throw new OpenAiSpendWriteError(error.message || "spend_write_rpc_error", {
          retryable: !isSpendWriteNetworkFailure(error.message),
        });
      }
      const snap = parseSnapshot(data);
      if (!snap) {
        throw new OpenAiSpendWriteError("spend_write_invalid", { retryable: true });
      }
      return snap;
    },
  };
}

function activeStore(): OpenAiSpendStore {
  return storeOverride ?? supabaseSpendStore();
}

async function monthlyCapCents(organizationId: string): Promise<number> {
  if (billingOverride) {
    const billing = await billingOverride(organizationId);
    return billing.stripeSubscriptionId?.trim()
      ? OPENAI_MONTHLY_CAP_CENTS
      : OPENAI_TRIAL_CAP_CENTS;
  }
  // Existing unit tests inject a spend store and do not mock billing.
  if (storeOverride) return OPENAI_MONTHLY_CAP_CENTS;

  const sb = createAdminClient();
  if (!sb) throw new Error("admin_client_missing");
  const { data, error } = await sb
    .from("workspace_subscriptions")
    .select("stripe_subscription_id")
    .eq("organization_id", organizationId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const subscriptionId =
    data && typeof data.stripe_subscription_id === "string"
      ? data.stripe_subscription_id.trim()
      : "";
  return subscriptionId ? OPENAI_MONTHLY_CAP_CENTS : OPENAI_TRIAL_CAP_CENTS;
}

export function createMemoryOpenAiSpendStore(): OpenAiSpendStore & {
  snapshot(organizationId: string, periodMonth: string): OpenAiSpendSnapshot;
} {
  const rows = new Map<string, OpenAiSpendSnapshot>();
  const key = (org: string, month: string) => `${org}::${month}`;
  return {
    snapshot(organizationId, periodMonth) {
      return (
        rows.get(key(organizationId, periodMonth)) ?? {
          spendCents: 0,
          remainderMicros: 0,
        }
      );
    },
    async read(organizationId, periodMonth) {
      return this.snapshot(organizationId, periodMonth);
    },
    async addMicros(organizationId, periodMonth, costMicros) {
      if (!Number.isInteger(costMicros) || costMicros < 0) {
        throw new Error("cost_micros_not_integer");
      }
      const current = this.snapshot(organizationId, periodMonth);
      const total = current.remainderMicros + costMicros;
      const addCents = Math.trunc(total / MICROS_PER_CENT);
      const next: OpenAiSpendSnapshot = {
        spendCents: current.spendCents + addCents,
        remainderMicros: total % MICROS_PER_CENT,
      };
      if (!Number.isInteger(next.spendCents)) {
        throw new Error("spend_cents_not_integer");
      }
      rows.set(key(organizationId, periodMonth), next);
      return next;
    },
  };
}

/**
 * Refuse before an OpenAI call when this shop is already at the monthly cap.
 * A missing ledger read fails closed so spend cannot go untracked.
 */
export async function assertOpenAiSpendAllowed(
  organizationId: string | null | undefined,
): Promise<OpenAiSpendGate> {
  const orgId = organizationId?.trim() || "";
  if (!orgId) {
    return {
      ok: false,
      reason: OPENAI_SPEND_ORG_REQUIRED_REASON,
      error: OPENAI_SPEND_ORG_REQUIRED_ERROR,
    };
  }
  const periodMonth = utcCalendarMonth();
  try {
    const capCents = await monthlyCapCents(orgId);
    const snap = await activeStore().read(orgId, periodMonth);
    if (!Number.isInteger(snap.spendCents)) {
      return {
        ok: false,
        reason: OPENAI_SPEND_UNAVAILABLE_REASON,
        error: OPENAI_SPEND_UNAVAILABLE_ERROR,
      };
    }
    if (snap.spendCents >= capCents) {
      const trial = capCents === OPENAI_TRIAL_CAP_CENTS;
      return {
        ok: false,
        reason: trial ? OPENAI_TRIAL_SPEND_CAP_REASON : OPENAI_SPEND_CAP_REASON,
        error: trial ? OPENAI_TRIAL_SPEND_CAP_ERROR : OPENAI_SPEND_CAP_ERROR,
      };
    }
    return { ok: true, organizationId: orgId, periodMonth };
  } catch (err) {
    console.error(
      "[openai_spend] cap check failed",
      err instanceof Error ? err.message : err,
    );
    return {
      ok: false,
      reason: OPENAI_SPEND_UNAVAILABLE_REASON,
      error: OPENAI_SPEND_UNAVAILABLE_ERROR,
    };
  }
}

export class OpenAiSpendWriteError extends Error {
  retryable: boolean;
  constructor(message: string, opts: { retryable: boolean }) {
    super(message);
    this.name = "OpenAiSpendWriteError";
    this.retryable = opts.retryable;
  }
}

function isSpendWriteNetworkFailure(message: string | null | undefined): boolean {
  const text = (message || "").toLowerCase();
  return (
    text.includes("timeout") ||
    text.includes("timed out") ||
    text.includes("network") ||
    text.includes("fetch failed") ||
    text.includes("failed to fetch") ||
    text.includes("econnreset") ||
    text.includes("enotfound") ||
    text.includes("econnrefused") ||
    text.includes("aborted") ||
    text.includes("socket")
  );
}

function spendWriteRetryable(err: unknown): boolean {
  if (err instanceof OpenAiSpendWriteError) return err.retryable;
  const message = err instanceof Error ? err.message : String(err);
  return !isSpendWriteNetworkFailure(message);
}

function logSpendWriteFailure(opts: {
  organizationId: string;
  periodMonth: string;
  costMicros: number;
  err: unknown;
}) {
  console.error("[openai_spend] record failed", {
    organizationId: opts.organizationId,
    periodMonth: opts.periodMonth,
    costMicros: opts.costMicros,
    error: opts.err instanceof Error ? opts.err.message : opts.err,
  });
}

/** Record integer-micro cost after a completed OpenAI call. */
export async function recordOpenAiSpendMicros(opts: {
  organizationId: string;
  periodMonth: string;
  costMicros: number;
}): Promise<void> {
  const micros = Math.max(0, Math.trunc(opts.costMicros));
  if (!Number.isInteger(micros)) {
    console.error("[openai_spend] refused non-integer micros");
    return;
  }
  try {
    await activeStore().addMicros(opts.organizationId, opts.periodMonth, micros);
    return;
  } catch (err) {
    if (!spendWriteRetryable(err)) {
      logSpendWriteFailure({ ...opts, costMicros: micros, err });
      return;
    }
    try {
      await activeStore().addMicros(opts.organizationId, opts.periodMonth, micros);
    } catch (retryErr) {
      logSpendWriteFailure({ ...opts, costMicros: micros, err: retryErr });
    }
  }
}
