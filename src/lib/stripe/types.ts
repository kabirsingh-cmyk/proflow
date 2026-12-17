export type StripeConnectionRow = {
  organization_id: string;
  stripe_account_id: string;
  charges_enabled: boolean;
  payouts_enabled: boolean;
  details_submitted: boolean;
  disabled_reason: string | null;
  requirements_due: string[];
  connected_by: string | null;
  connected_at: string;
  updated_at: string;
};

export type StripeConnectionMeta = {
  configured: boolean;
  connected: boolean;
  accountId: string | null;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
  detailsSubmitted: boolean;
  disabledReason: string | null;
  requirementsDue: string[];
  connectedAt: string | null;
  testMode: boolean;
  /** Derived UI status for the Payments card. */
  status: "not_connected" | "pending" | "restricted" | "active";
};

export function emptyStripeMeta(configured: boolean, testMode: boolean): StripeConnectionMeta {
  return {
    configured,
    connected: false,
    accountId: null,
    chargesEnabled: false,
    payoutsEnabled: false,
    detailsSubmitted: false,
    disabledReason: null,
    requirementsDue: [],
    connectedAt: null,
    testMode,
    status: "not_connected",
  };
}

export function metaFromRow(
  row: StripeConnectionRow | null,
  configured: boolean,
  testMode: boolean,
): StripeConnectionMeta {
  if (!row) return emptyStripeMeta(configured, testMode);
  let status: StripeConnectionMeta["status"] = "pending";
  if (row.charges_enabled) status = "active";
  else if (row.disabled_reason || (row.requirements_due?.length ?? 0) > 0) {
    status = "restricted";
  }
  return {
    configured,
    connected: true,
    accountId: row.stripe_account_id,
    chargesEnabled: row.charges_enabled,
    payoutsEnabled: row.payouts_enabled,
    detailsSubmitted: row.details_submitted,
    disabledReason: row.disabled_reason,
    requirementsDue: Array.isArray(row.requirements_due) ? row.requirements_due : [],
    connectedAt: row.connected_at,
    testMode,
    status,
  };
}
