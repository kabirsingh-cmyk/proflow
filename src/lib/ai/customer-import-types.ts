/** Customer list extract from photo / PDF / pasted text — types + pure parsers. */

export const CUSTOMER_IMPORT_FEATURE = "customer_import";
export const CUSTOMER_IMPORT_PROMPT_VERSION = "customer_import_v1";

export type CustomerImportRow = {
  companyName: string;
  customerType: "residential" | "commercial";
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  line1: string;
  city: string;
  state: string;
  zip: string;
};

export type CustomerImportMode = "live" | "demo";

function formatPhoneLocal(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  const ten =
    digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
  if (ten.length !== 10) return raw.trim();
  return `(${ten.slice(0, 3)}) ${ten.slice(3, 6)}-${ten.slice(6)}`;
}

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function normalizeCustomerImportRow(
  raw: unknown,
): CustomerImportRow | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const companyName = asString(r.companyName);
  let firstName = asString(r.firstName);
  let lastName = asString(r.lastName);
  if (!lastName && firstName.includes(" ")) {
    const parts = firstName.split(/\s+/);
    firstName = parts[0] ?? "";
    lastName = parts.slice(1).join(" ");
  }
  if (!companyName && !firstName && !lastName) return null;

  const typeRaw = asString(r.customerType).toLowerCase();
  const customerType: CustomerImportRow["customerType"] = typeRaw.startsWith(
    "res",
  )
    ? "residential"
    : "commercial";

  return {
    companyName,
    customerType,
    firstName,
    lastName,
    phone: formatPhoneLocal(asString(r.phone)),
    email: asString(r.email),
    line1: asString(r.line1),
    city: asString(r.city),
    state: asString(r.state),
    zip: asString(r.zip),
  };
}

export function parseCustomerImportJson(
  raw: unknown,
): CustomerImportRow[] | null {
  if (!raw || typeof raw !== "object") return null;
  const customers = (raw as Record<string, unknown>).customers;
  if (!Array.isArray(customers)) return null;
  const rows: CustomerImportRow[] = [];
  for (const item of customers) {
    const row = normalizeCustomerImportRow(item);
    if (row) rows.push(row);
  }
  return rows;
}

/** Sample rows used when OpenAI / Document AI are unavailable locally. */
export function demoCustomerImportRows(): CustomerImportRow[] {
  return [
    {
      companyName: "Bay HVAC Partners",
      customerType: "commercial",
      firstName: "Jordan",
      lastName: "Lee",
      phone: formatPhoneLocal("(415) 555-0177"),
      email: "jordan@bayhvac.com",
      line1: "900 Market St",
      city: "San Francisco",
      state: "CA",
      zip: "94102",
    },
    {
      companyName: "",
      customerType: "residential",
      firstName: "Sam",
      lastName: "Patel",
      phone: formatPhoneLocal("(408) 555-0112"),
      email: "sam@patel.co",
      line1: "12 Castro St",
      city: "Mountain View",
      state: "CA",
      zip: "94041",
    },
    {
      companyName: "North Bay Mechanical",
      customerType: "commercial",
      firstName: "Priya",
      lastName: "Shah",
      phone: formatPhoneLocal("(707) 555-0144"),
      email: "priya@nbmech.com",
      line1: "44 Redwood Hwy",
      city: "San Rafael",
      state: "CA",
      zip: "94901",
    },
  ];
}
