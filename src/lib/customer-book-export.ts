/**
 * Business → Export your records: customer book CSV (contacts + sites).
 * No path-alias imports so node:test can load this module directly.
 */

export type CustomerBookSite = {
  name: string;
  kind: string;
  line1: string;
  line2: string;
  city: string;
  state: string;
  zip: string;
  country: string;
  isPrimary: boolean;
  isBilling: boolean;
  lockedGate: boolean;
  dogOnSite: boolean;
  accessNotes: string;
};

export type CustomerBookRow = {
  companyName: string;
  customerType: string;
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  tags: string[];
  archived: boolean;
  contactPreference: string | null;
  deliveryPreference: string;
  hasJob: boolean;
  unpaidCents: number;
  lastVisitAt: string | null;
  nextVisitAt: string | null;
  sites: CustomerBookSite[];
};

/** CSV header — stays close to SAMPLE_CSV so re-import stays natural. */
export const CUSTOMER_BOOK_CSV_HEADERS = [
  "company",
  "type",
  "first_name",
  "last_name",
  "phone",
  "email",
  "status",
  "tags",
  "archived",
  "contact_preference",
  "delivery_preference",
  "site_name",
  "site_kind",
  "address",
  "address2",
  "city",
  "state",
  "zip",
  "country",
  "is_primary",
  "is_billing",
  "locked_gate",
  "dog_on_site",
  "access_notes",
  "unpaid_cents",
  "last_visit",
  "next_visit",
] as const;

/** Neutralize spreadsheet formula injection (=, +, -, @, tab, CR). */
function neutralizeCsvFormula(value: string): string {
  const first = value.charAt(0);
  if (
    first === "=" ||
    first === "+" ||
    first === "-" ||
    first === "@" ||
    first === "\t" ||
    first === "\r"
  ) {
    return `'${value}`;
  }
  return value;
}

function csvEscapeCell(value: string): string {
  if (/[",\n\r]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function csvCell(value: string | number | boolean | null | undefined): string {
  if (value == null) return "";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") return String(value);
  return csvEscapeCell(neutralizeCsvFormula(value));
}

function displayName(customer: CustomerBookRow): string {
  const person = `${customer.firstName} ${customer.lastName}`.trim();
  if (customer.customerType === "commercial" && customer.companyName.trim()) {
    return customer.companyName.trim();
  }
  return person || customer.companyName.trim() || "Customer";
}

function siteTitle(site: CustomerBookSite): string {
  return site.name.trim() || site.line1.trim() || "Site";
}

function statusOf(customer: CustomerBookRow): "lead" | "active" {
  return customer.hasJob ? "active" : "lead";
}

/**
 * One row per site (customers with no sites get a single contact-only row).
 */
export function buildCustomerBookCsv(customers: CustomerBookRow[]): string {
  const lines = [CUSTOMER_BOOK_CSV_HEADERS.join(",")];
  const sorted = [...customers].sort((a, b) =>
    displayName(a).localeCompare(displayName(b)),
  );

  for (const customer of sorted) {
    const sites =
      customer.sites.length > 0
        ? [...customer.sites].sort((a, b) => {
            if (a.isPrimary !== b.isPrimary) return a.isPrimary ? -1 : 1;
            return siteTitle(a).localeCompare(siteTitle(b));
          })
        : [null];

    for (const site of sites) {
      const cells = [
        csvCell(customer.companyName),
        csvCell(customer.customerType),
        csvCell(customer.firstName),
        csvCell(customer.lastName),
        csvCell(customer.phone),
        csvCell(customer.email),
        csvCell(statusOf(customer)),
        csvCell(customer.tags.join("; ")),
        csvCell(customer.archived),
        csvCell(customer.contactPreference ?? ""),
        csvCell(customer.deliveryPreference),
        csvCell(site?.name ?? ""),
        csvCell(site?.kind ?? ""),
        csvCell(site?.line1 ?? ""),
        csvCell(site?.line2 ?? ""),
        csvCell(site?.city ?? ""),
        csvCell(site?.state ?? ""),
        csvCell(site?.zip ?? ""),
        csvCell(site?.country ?? ""),
        csvCell(site ? site.isPrimary : ""),
        csvCell(site ? site.isBilling : ""),
        csvCell(site ? site.lockedGate : ""),
        csvCell(site ? site.dogOnSite : ""),
        csvCell(site?.accessNotes ?? ""),
        csvCell(customer.unpaidCents),
        csvCell(customer.lastVisitAt ?? ""),
        csvCell(customer.nextVisitAt ?? ""),
      ];
      lines.push(cells.join(","));
    }
  }

  return `${lines.join("\n")}\n`;
}

export function downloadCustomerBookCsv(
  customers: CustomerBookRow[],
  opts?: { filename?: string },
):
  | { ok: true; rowCount: number; customerCount: number }
  | { ok: false; reason: string } {
  if (typeof window === "undefined") {
    return { ok: false, reason: "Export only runs in the browser." };
  }
  const csv = buildCustomerBookCsv(customers);
  const rowCount = Math.max(0, csv.trim().split("\n").length - 1);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  const stamp = new Date().toISOString().slice(0, 10);
  anchor.href = url;
  anchor.download = opts?.filename ?? `jobsflow-customers-${stamp}.csv`;
  anchor.click();
  URL.revokeObjectURL(url);
  return { ok: true, rowCount, customerCount: customers.length };
}
