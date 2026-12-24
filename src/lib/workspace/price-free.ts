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

export function readTable(
  table: string,
  role: MembershipRole | null | undefined,
): string {
  return isFieldTech(role) && TABLES_WITH_MONEY.has(table)
    ? `${table}_no_prices`
    : table;
}
