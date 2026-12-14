/**
 * #6 Margin drift — deterministic margin math (rules, not LLM).
 * LLM only matches receipt lines → items when no SKU link (see receipt-line-match).
 */

/** Default shop target: 40% gross margin on sell. */
export const DEFAULT_TARGET_MARGIN_BPS = 4000;

/** Ignore tiny under-target noise (25 bps = 0.25%). */
export const MARGIN_DRIFT_EPS_BPS = 25;

export type MarginCostSource = "inventory_last_cost" | "expense_line";

export type MarginMatchMethod = "inventory_link" | "sku" | "ai_match";

export type MarginDriftInput = {
  priceBookItemId: string;
  priceBookItemName: string;
  currentUnitCents: number;
  costCents: number;
  targetMarginBps: number;
  inventoryItemId?: string | null;
  inventorySku?: string;
  priorCostCents?: number | null;
  costSource: MarginCostSource;
  expenseId?: string | null;
  expenseLineDescription?: string | null;
  matchMethod: MarginMatchMethod;
};

export type MarginDriftCandidate = MarginDriftInput & {
  currentMarginBps: number;
  proposedUnitCents: number;
  costDeltaPct: number | null;
  title: string;
  reasonHint: string;
  fingerprint: string;
};

export function normalizeTargetMarginBps(raw: unknown): number {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    const n = Math.round(raw);
    if (n >= 500 && n <= 9000) return n;
  }
  return DEFAULT_TARGET_MARGIN_BPS;
}

/** Gross margin on sell in basis points; null when sell or cost unusable. */
export function marginBps(sellCents: number, costCents: number): number | null {
  if (
    !Number.isFinite(sellCents) ||
    !Number.isFinite(costCents) ||
    sellCents <= 0 ||
    costCents < 0
  ) {
    return null;
  }
  return Math.round(((sellCents - costCents) / sellCents) * 10_000);
}

/**
 * Sell price that hits target margin on the given cost.
 * sell = cost / (1 - target/10000). Rounds up to next cent.
 */
export function sellCentsForTargetMargin(
  costCents: number,
  targetMarginBps: number,
): number | null {
  if (!Number.isFinite(costCents) || costCents <= 0) return null;
  const target = normalizeTargetMarginBps(targetMarginBps);
  const denom = 1 - target / 10_000;
  if (denom <= 0.05) return null;
  return Math.max(costCents + 1, Math.ceil(costCents / denom));
}

export function costDeltaPercent(
  priorCostCents: number | null | undefined,
  costCents: number,
): number | null {
  if (
    priorCostCents == null ||
    !Number.isFinite(priorCostCents) ||
    priorCostCents <= 0 ||
    !Number.isFinite(costCents) ||
    costCents <= 0
  ) {
    return null;
  }
  return Math.round(((costCents - priorCostCents) / priorCostCents) * 1000) / 10;
}

function money(cents: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format((cents || 0) / 100);
}

function pctFromBps(bps: number): string {
  return `${(bps / 100).toFixed(bps % 100 === 0 ? 0 : 1)}%`;
}

/**
 * Build a drift candidate when current margin is materially below target
 * and the proposed sell is strictly higher than today's book price.
 */
export function buildMarginDriftCandidate(
  input: MarginDriftInput,
): MarginDriftCandidate | null {
  const target = normalizeTargetMarginBps(input.targetMarginBps);
  const cost = Math.round(input.costCents);
  const sell = Math.round(input.currentUnitCents);
  if (cost <= 0 || sell <= 0) return null;

  const current = marginBps(sell, cost);
  if (current == null) return null;
  if (current >= target - MARGIN_DRIFT_EPS_BPS) return null;

  const proposed = sellCentsForTargetMargin(cost, target);
  if (proposed == null || proposed <= sell) return null;

  const costDeltaPct = costDeltaPercent(input.priorCostCents, cost);
  const name = input.priceBookItemName.trim() || "Book item";
  const deltaBit =
    costDeltaPct != null && costDeltaPct > 0
      ? `Cost up ${costDeltaPct}%`
      : `Material cost ${money(cost)}`;
  const reasonHint = `${deltaBit}; price ${money(sell)} gives ${pctFromBps(current)} margin vs ${pctFromBps(target)} target. Raise to ${money(proposed)}?`;

  return {
    ...input,
    costCents: cost,
    currentUnitCents: sell,
    targetMarginBps: target,
    currentMarginBps: current,
    proposedUnitCents: proposed,
    costDeltaPct,
    title: `Margin drift — ${name}`,
    reasonHint,
    fingerprint: marginDriftFingerprint(
      input.priceBookItemId,
      cost,
      proposed,
    ),
  };
}

export function marginDriftFingerprint(
  priceBookItemId: string,
  costCents: number,
  proposedUnitCents: number,
): string {
  return `price.margin_drift:${priceBookItemId}:${costCents}:${proposedUnitCents}`;
}

/**
 * Unit cost from an expense line (amount / qty).
 * Requires an explicit qty > 0 — never treat a missing qty as 1 (that turns a
 * line total into a bogus unit cost and can underprice the book).
 */
export function expenseLineUnitCostCents(line: {
  amountCents: number | null;
  quantity: number | null;
}): number | null {
  const amount =
    typeof line.amountCents === "number" && Number.isFinite(line.amountCents)
      ? Math.round(line.amountCents)
      : null;
  if (amount == null || amount <= 0) return null;
  const qty =
    typeof line.quantity === "number" &&
    Number.isFinite(line.quantity) &&
    line.quantity > 0
      ? line.quantity
      : null;
  if (qty == null) return null;
  return Math.max(1, Math.round(amount / qty));
}
