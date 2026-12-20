/**
 * QuickBooks has no retainage feature. The usual setup is a service item
 * named Retention (or Retainage) whose income account is Retainage
 * Receivable, an Other Current Asset. A negative line on a work invoice
 * moves the held amount out of accounts receivable. A positive line on the
 * release invoice moves it back. JobsFlow maps to that item. It does not
 * create the item or the account.
 */

export type QuickBooksItemRef = {
  Id?: string;
  Name?: string;
  Type?: string;
  Taxable?: boolean;
  IncomeAccountRef?: { value?: string; name?: string };
};

export type QuickBooksAccountRef = {
  Id?: string;
  Name?: string;
  AccountType?: string;
  Active?: boolean;
};

/** Names accepted for the retention item, in preference order. */
export const RETENTION_ITEM_NAMES = [
  "retention",
  "retainage",
  "retention held",
  "retainage held",
  "customer retention",
] as const;

export const RETENTION_ITEM_MISSING_MESSAGE =
  'QuickBooks has no Retention item — add a service item named "Retention" with its income account set to Retainage Receivable (Other Current Asset), then Retry';

const RETENTION_ACCOUNT_TYPE = "Other Current Asset";

function itemName(item: QuickBooksItemRef): string {
  return item.Name?.trim().toLowerCase() ?? "";
}

function usableItem(item: QuickBooksItemRef): boolean {
  return Boolean(item.Id) && (item.Type === "Service" || item.Type === "NonInventory");
}

/** The Retention item already in QuickBooks, or null when none of the names match. */
export function pickRetentionItem(items: QuickBooksItemRef[]): QuickBooksItemRef | null {
  const usable = items.filter(usableItem);
  for (const name of RETENTION_ITEM_NAMES) {
    const hit = usable.find((item) => itemName(item) === name);
    if (hit?.Id) return hit;
  }
  return null;
}

export function retentionItemLabel(item: QuickBooksItemRef): string {
  return item.Name?.trim() || "Retention";
}

/**
 * Why this item cannot carry retention lines. Null when the item posts to
 * an Other Current Asset and, when the invoice is taxed, the item is taxable.
 */
export function retentionItemProblem(
  item: QuickBooksItemRef,
  account: QuickBooksAccountRef | null | undefined,
  options: { requireTaxable: boolean },
): string | null {
  const label = retentionItemLabel(item);
  if (!item.IncomeAccountRef?.value) {
    return `QuickBooks item "${label}" has no income account — set it to Retainage Receivable (Other Current Asset), then Retry`;
  }
  if (!account?.Id || account.Active === false) {
    return `QuickBooks item "${label}" posts to an account JobsFlow can't read — set its income account to Retainage Receivable (Other Current Asset), then Retry`;
  }
  if (account.AccountType !== RETENTION_ACCOUNT_TYPE) {
    const accountName = account.Name?.trim() || "an income account";
    return `QuickBooks item "${label}" posts to ${accountName} — set its income account to Retainage Receivable (Other Current Asset), then Retry`;
  }
  if (options.requireTaxable && item.Taxable === false) {
    return `QuickBooks item "${label}" is not taxable — turn on sales tax for that item, then Retry`;
  }
  return null;
}
