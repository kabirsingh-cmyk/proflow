/**
 * Org parts rate card — tiered markup on cost → suggested sell.
 * Stored on WorkspaceSettings; no separate table in v1.
 */

export type PartsMarkupTier = {
  id: string;
  /** Inclusive cost lower bound (cents). */
  minCostCents: number;
  /** Exclusive cost upper bound; null = open-ended. */
  maxCostCents: number | null;
  /** Markup on cost (5 = +5% → sell = cost × 1.05). */
  markupPercent: number;
};

export const DEFAULT_PARTS_MARKUP_TIERS: PartsMarkupTier[] = [
  {
    id: "pmt-0-25",
    minCostCents: 0,
    maxCostCents: 2500,
    markupPercent: 100,
  },
  {
    id: "pmt-25-100",
    minCostCents: 2500,
    maxCostCents: 10000,
    markupPercent: 50,
  },
  {
    id: "pmt-100-500",
    minCostCents: 10000,
    maxCostCents: 50000,
    markupPercent: 35,
  },
  {
    id: "pmt-500-plus",
    minCostCents: 50000,
    maxCostCents: null,
    markupPercent: 25,
  },
];

export function createPartsMarkupTierId(): string {
  return `pmt-${Math.random().toString(36).slice(2, 9)}`;
}

export function normalizePartsMarkupTiers(
  raw: unknown,
): PartsMarkupTier[] {
  if (!Array.isArray(raw) || !raw.length) {
    return DEFAULT_PARTS_MARKUP_TIERS.map((t) => ({ ...t }));
  }
  const out: PartsMarkupTier[] = [];
  for (const row of raw) {
    if (!row || typeof row !== "object") continue;
    const r = row as Record<string, unknown>;
    const minCostCents =
      typeof r.minCostCents === "number" && r.minCostCents >= 0
        ? Math.round(r.minCostCents)
        : 0;
    const maxCostCents =
      r.maxCostCents === null
        ? null
        : typeof r.maxCostCents === "number" && r.maxCostCents > minCostCents
          ? Math.round(r.maxCostCents)
          : null;
    const markupPercent =
      typeof r.markupPercent === "number" && Number.isFinite(r.markupPercent)
        ? Math.max(0, r.markupPercent)
        : 0;
    out.push({
      id:
        typeof r.id === "string" && r.id
          ? r.id
          : createPartsMarkupTierId(),
      minCostCents,
      maxCostCents,
      markupPercent,
    });
  }
  out.sort((a, b) => a.minCostCents - b.minCostCents);
  return out.length ? out : DEFAULT_PARTS_MARKUP_TIERS.map((t) => ({ ...t }));
}

export function tierForCost(
  costCents: number,
  tiers: PartsMarkupTier[],
): PartsMarkupTier | null {
  if (!Number.isFinite(costCents) || costCents <= 0) return null;
  const cost = Math.round(costCents);
  for (const tier of tiers) {
    if (cost < tier.minCostCents) continue;
    if (tier.maxCostCents != null && cost >= tier.maxCostCents) continue;
    return tier;
  }
  return null;
}

/**
 * Suggested sell from cost × (1 + markup%). Returns null when disabled /
 * no cost / no matching tier.
 */
export function sellFromPartsMarkup(
  costCents: number,
  opts: {
    enabled: boolean;
    tiers: PartsMarkupTier[];
  },
): { priceCents: number; tier: PartsMarkupTier } | null {
  if (!opts.enabled) return null;
  const tier = tierForCost(costCents, opts.tiers);
  if (!tier) return null;
  const cost = Math.round(costCents);
  const priceCents = Math.max(
    0,
    Math.round(cost * (1 + tier.markupPercent / 100)),
  );
  return { priceCents, tier };
}

export function formatTierBand(tier: PartsMarkupTier): string {
  const min = (tier.minCostCents / 100).toFixed(2);
  if (tier.maxCostCents == null) return `$${min}+`;
  const max = (tier.maxCostCents / 100).toFixed(2);
  return `$${min} – $${max}`;
}
