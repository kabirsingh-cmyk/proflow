import { isFieldTech, type MembershipRole } from "@/lib/permissions";

/**
 * Techs cannot read these tables: every row holds a price, cost or margin.
 * Postgres gives them the same rows without money in `<table>_no_prices`
 * (see 20270124010000_tech_no_prices.sql).
 */
const TABLES_WITH_MONEY = new Set([
  "customers",
  "inventory_items",
  "jobs",
  "organizations",
  "price_book_items",
  "quotes",
  "timesheet_entries",
]);

/**
 * A tech's phone can hold an old copy of the job, and the office drafts the
 * parts quote. Postgres keeps the saved value of anything left out.
 */
export function techJobRow(row: Record<string, unknown>): Record<string, unknown> {
  const kept = { ...row };
  delete kept.parts_quote_id;
  return kept;
}

export function readTable(
  table: string,
  role: MembershipRole | null | undefined,
): string {
  return isFieldTech(role) && TABLES_WITH_MONEY.has(table)
    ? `${table}_no_prices`
    : table;
}
