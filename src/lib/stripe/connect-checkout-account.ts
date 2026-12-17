/** A Connect Checkout event may mark an invoice paid only for that workspace's account. */

export function connectCheckoutAccountMatches(
  connectionAccountId: string | null | undefined,
  eventAccount: string | null | undefined,
): boolean {
  const stored = connectionAccountId?.trim() || "";
  const incoming = eventAccount?.trim() || "";
  return Boolean(stored && incoming && stored === incoming);
}
