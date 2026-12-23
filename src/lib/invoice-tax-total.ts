/**
 * Integer-cent invoice total. taxCents wins when set (QuickBooks imports);
 * otherwise tax is rounded from basis points. Matches invoiceTotalCents.
 */
export function invoiceTaxTotalCents(input: {
  subtotalCents: number;
  taxRateBps: number;
  taxCents?: number | null;
}): number {
  const subtotal = Math.trunc(input.subtotalCents) || 0;
  if (typeof input.taxCents === "number" && Number.isFinite(input.taxCents)) {
    return subtotal + Math.trunc(input.taxCents);
  }
  const bps = Number.isFinite(input.taxRateBps) ? input.taxRateBps : 0;
  return subtotal + Math.round((subtotal * bps) / 10000);
}

/** Live invoice_collectible_cents currently ignores tax_cents and uses the rate. */
export function liveCollectibleTaxCentsIgnoringStoredTax(input: {
  subtotalCents: number;
  taxRateBps: number;
}): number {
  return invoiceTaxTotalCents({
    subtotalCents: input.subtotalCents,
    taxRateBps: input.taxRateBps,
    taxCents: null,
  });
}
