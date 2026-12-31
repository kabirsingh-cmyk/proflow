/** Keep typed cost and quantity text until blur or save. */

export function moneyToCents(raw: string): number {
  const cleaned = raw.replace(/[^0-9.]/g, "");
  if (!cleaned) return 0;
  const n = Number(cleaned);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100);
}

export function centsToInput(cents: number): string {
  return (cents / 100).toFixed(2);
}

export function qtyFromInput(
  raw: string,
  opts?: { min?: number; max?: number; empty?: number },
): number {
  if (!raw.trim()) return opts?.empty ?? 0;
  const n = Number(raw);
  if (!Number.isFinite(n)) return opts?.empty ?? 0;
  let qty = Math.round(n);
  if (opts?.min != null) qty = Math.max(opts.min, qty);
  if (opts?.max != null) qty = Math.min(opts.max, qty);
  return qty;
}
