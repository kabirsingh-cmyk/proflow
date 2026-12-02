export type CustomerStatus = "lead" | "active";
export type ContactPreference = "calls" | "text" | "none" | null;
export type DeliveryPreference = "text" | "email";
export type LawnSize = "small" | "medium" | "large" | null;
export type SortKey =
  | "next_visit"
  | "last_visit"
  | "a_z"
  | "z_a"
  | "highest_unpaid";

export type Property = {
  id: string;
  line1: string;
  line2: string;
  city: string;
  state: string;
  zip: string;
  country: string;
  isBilling: boolean;
  lockedGate: boolean;
  gateNotes: string;
  dogOnProperty: boolean;
  dogNotes: string;
  lawnSize: LawnSize;
  note: string;
};

export type CustomerNote = {
  id: string;
  body: string;
  createdAt: string;
  scope: "customer" | "property";
  propertyId: string | null;
};

export type Customer = {
  id: string;
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  contactPreference: ContactPreference;
  deliveryPreference: DeliveryPreference;
  archived: boolean;
  fromImport: boolean;
  /** Stub until jobs ship — drives Lead vs Active. */
  hasJob: boolean;
  lastVisitAt: string | null;
  nextVisitAt: string | null;
  unpaidCents: number;
  properties: Property[];
  notes: CustomerNote[];
  createdAt: string;
  updatedAt: string;
};

export const CUSTOMERS_STORAGE_KEY = "proflow.customers.v1";
export const CUSTOMERS_CHANGE_EVENT = "proflow-customers-change";

export type CustomersState = {
  customers: Customer[];
  updatedAt: string | null;
};

function id(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

export function createId(prefix: string): string {
  return id(prefix);
}

export function displayName(customer: Customer): string {
  const name = `${customer.firstName} ${customer.lastName}`.trim();
  return name || "Unnamed customer";
}

export function statusOf(customer: Customer): CustomerStatus {
  return customer.hasJob ? "active" : "lead";
}

export function formatPhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  const ten =
    digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
  if (ten.length !== 10) return raw.trim();
  return `(${ten.slice(0, 3)}) ${ten.slice(3, 6)}-${ten.slice(6)}`;
}

export function formatMoney(cents: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(cents / 100);
}

export function formatShortDate(iso: string | null): string {
  if (!iso) return "—";
  try {
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      timeZone: "America/Los_Angeles",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function propertyLabel(property: Property): string {
  const street = [property.line1, property.line2].filter(Boolean).join(", ");
  const cityLine = [property.city, property.state, property.zip]
    .filter(Boolean)
    .join(" ");
  return [street, cityLine].filter(Boolean).join(" · ") || "No address";
}

const seedNow = "2026-12-01T20:00:00.000Z";

export const DEFAULT_CUSTOMERS: Customer[] = [
  {
    id: "cus-chen",
    firstName: "Maya",
    lastName: "Chen",
    phone: "(415) 555-0188",
    email: "maya.chen@email.com",
    contactPreference: "text",
    deliveryPreference: "text",
    archived: false,
    fromImport: false,
    hasJob: true,
    lastVisitAt: "2026-11-24T18:00:00.000Z",
    nextVisitAt: "2026-12-03T17:00:00.000Z",
    unpaidCents: 8600,
    properties: [
      {
        id: "prop-chen-1",
        line1: "412 Valencia St",
        line2: "",
        city: "San Francisco",
        state: "CA",
        zip: "94103",
        country: "US",
        isBilling: true,
        lockedGate: false,
        gateNotes: "",
        dogOnProperty: true,
        dogNotes: "Friendly lab named Nori",
        lawnSize: "medium",
        note: "Park on side street",
      },
    ],
    notes: [
      {
        id: "note-chen-1",
        body: "Prefers morning windows. Referred by Greenline neighbor.",
        createdAt: "2026-10-12T16:00:00.000Z",
        scope: "customer",
        propertyId: null,
      },
    ],
    createdAt: "2026-10-12T16:00:00.000Z",
    updatedAt: seedNow,
  },
  {
    id: "cus-ortiz",
    firstName: "Diego",
    lastName: "Ortiz",
    phone: "(510) 555-0144",
    email: "diego@ortizhomes.com",
    contactPreference: "calls",
    deliveryPreference: "email",
    archived: false,
    fromImport: true,
    hasJob: true,
    lastVisitAt: "2026-11-10T19:00:00.000Z",
    nextVisitAt: "2026-12-08T18:00:00.000Z",
    unpaidCents: 0,
    properties: [
      {
        id: "prop-ortiz-1",
        line1: "88 Telegraph Ave",
        line2: "Unit B",
        city: "Oakland",
        state: "CA",
        zip: "94609",
        country: "US",
        isBilling: true,
        lockedGate: true,
        gateNotes: "Code 4421#",
        dogOnProperty: false,
        dogNotes: "",
        lawnSize: "large",
        note: "",
      },
      {
        id: "prop-ortiz-2",
        line1: "1200 Broadway",
        line2: "",
        city: "Oakland",
        state: "CA",
        zip: "94612",
        country: "US",
        isBilling: false,
        lockedGate: false,
        gateNotes: "",
        dogOnProperty: false,
        dogNotes: "",
        lawnSize: "small",
        note: "Commercial frontage only",
      },
    ],
    notes: [],
    createdAt: "2026-09-02T15:00:00.000Z",
    updatedAt: seedNow,
  },
  {
    id: "cus-nguyen",
    firstName: "Linh",
    lastName: "Nguyen",
    phone: "(650) 555-0190",
    email: "",
    contactPreference: null,
    deliveryPreference: "text",
    archived: false,
    fromImport: false,
    hasJob: false,
    lastVisitAt: null,
    nextVisitAt: null,
    unpaidCents: 0,
    properties: [
      {
        id: "prop-nguyen-1",
        line1: "77 Willow Rd",
        line2: "",
        city: "Menlo Park",
        state: "CA",
        zip: "94025",
        country: "US",
        isBilling: true,
        lockedGate: false,
        gateNotes: "",
        dogOnProperty: false,
        dogNotes: "",
        lawnSize: "medium",
        note: "Contact form lead — wants quote for leaf cleanup",
      },
    ],
    notes: [
      {
        id: "note-nguyen-1",
        body: "Came in through contact form. Flexible on day.",
        createdAt: "2026-11-28T21:00:00.000Z",
        scope: "customer",
        propertyId: null,
      },
    ],
    createdAt: "2026-11-28T21:00:00.000Z",
    updatedAt: seedNow,
  },
];

let cachedRaw: string | null | undefined;
let cachedState: CustomersState = {
  customers: DEFAULT_CUSTOMERS,
  updatedAt: null,
};

function parseState(raw: string | null): CustomersState {
  if (!raw) {
    return { customers: DEFAULT_CUSTOMERS, updatedAt: null };
  }
  try {
    const parsed = JSON.parse(raw) as Partial<CustomersState>;
    return {
      customers: parsed.customers ?? DEFAULT_CUSTOMERS,
      updatedAt: parsed.updatedAt ?? null,
    };
  } catch {
    return { customers: DEFAULT_CUSTOMERS, updatedAt: null };
  }
}

export function getCustomersSnapshot(): CustomersState {
  if (typeof window === "undefined") {
    return { customers: DEFAULT_CUSTOMERS, updatedAt: null };
  }
  const raw = window.localStorage.getItem(CUSTOMERS_STORAGE_KEY);
  if (raw === cachedRaw) return cachedState;
  cachedRaw = raw;
  cachedState = parseState(raw);
  return cachedState;
}

export function getServerCustomersSnapshot(): CustomersState {
  return { customers: DEFAULT_CUSTOMERS, updatedAt: null };
}

export function subscribeCustomers(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const handle = () => onStoreChange();
  window.addEventListener("storage", handle);
  window.addEventListener(CUSTOMERS_CHANGE_EVENT, handle);
  return () => {
    window.removeEventListener("storage", handle);
    window.removeEventListener(CUSTOMERS_CHANGE_EVENT, handle);
  };
}

function writeState(customers: Customer[]): CustomersState {
  const next: CustomersState = {
    customers,
    updatedAt: new Date().toISOString(),
  };
  if (typeof window !== "undefined") {
    const raw = JSON.stringify(next);
    window.localStorage.setItem(CUSTOMERS_STORAGE_KEY, raw);
    cachedRaw = raw;
    cachedState = next;
    window.dispatchEvent(new Event(CUSTOMERS_CHANGE_EVENT));
  }
  return next;
}

export function upsertCustomer(customer: Customer): CustomersState {
  const { customers } = getCustomersSnapshot();
  const index = customers.findIndex((item) => item.id === customer.id);
  const next = [...customers];
  if (index >= 0) next[index] = customer;
  else next.unshift(customer);
  return writeState(next);
}

export function archiveCustomer(customerId: string, archived: boolean): CustomersState {
  const { customers } = getCustomersSnapshot();
  return writeState(
    customers.map((customer) =>
      customer.id === customerId
        ? { ...customer, archived, updatedAt: new Date().toISOString() }
        : customer,
    ),
  );
}

export function addCustomersBulk(newCustomers: Customer[]): CustomersState {
  const { customers } = getCustomersSnapshot();
  return writeState([...newCustomers, ...customers]);
}

export function emptyProperty(isBilling = true): Property {
  return {
    id: id("prop"),
    line1: "",
    line2: "",
    city: "",
    state: "",
    zip: "",
    country: "US",
    isBilling,
    lockedGate: false,
    gateNotes: "",
    dogOnProperty: false,
    dogNotes: "",
    lawnSize: null,
    note: "",
  };
}

export function emptyCustomer(): Customer {
  const now = new Date().toISOString();
  return {
    id: id("cus"),
    firstName: "",
    lastName: "",
    phone: "",
    email: "",
    contactPreference: null,
    deliveryPreference: "text",
    archived: false,
    fromImport: false,
    hasJob: false,
    lastVisitAt: null,
    nextVisitAt: null,
    unpaidCents: 0,
    properties: [],
    notes: [],
    createdAt: now,
    updatedAt: now,
  };
}

export type StatusFilter = "lead" | "active" | "archived" | "from_import";

export function filterCustomers(
  customers: Customer[],
  query: string,
  filters: StatusFilter[],
  sort: SortKey,
): Customer[] {
  const q = query.trim().toLowerCase();
  let list = customers.filter((customer) => {
    const status = statusOf(customer);
    const statusOk =
      filters.length === 0
        ? !customer.archived
        : filters.some((filter) => {
            if (filter === "lead") return !customer.archived && status === "lead";
            if (filter === "active")
              return !customer.archived && status === "active";
            if (filter === "archived") return customer.archived;
            if (filter === "from_import") return customer.fromImport;
            return false;
          });

    if (!statusOk) return false;
    if (!q) return true;

    const haystack = [
      customer.firstName,
      customer.lastName,
      displayName(customer),
      customer.phone,
      customer.email,
      ...customer.properties.flatMap((property) => [
        property.line1,
        property.line2,
        property.city,
        property.state,
        property.zip,
        propertyLabel(property),
      ]),
    ]
      .join(" ")
      .toLowerCase();

    return haystack.includes(q);
  });

  list = [...list].sort((a, b) => {
    switch (sort) {
      case "a_z":
        return displayName(a).localeCompare(displayName(b));
      case "z_a":
        return displayName(b).localeCompare(displayName(a));
      case "highest_unpaid":
        return b.unpaidCents - a.unpaidCents;
      case "last_visit": {
        const aTime = a.lastVisitAt ? Date.parse(a.lastVisitAt) : Number.POSITIVE_INFINITY;
        const bTime = b.lastVisitAt ? Date.parse(b.lastVisitAt) : Number.POSITIVE_INFINITY;
        return aTime - bTime;
      }
      case "next_visit":
      default: {
        const aTime = a.nextVisitAt ? Date.parse(a.nextVisitAt) : Number.POSITIVE_INFINITY;
        const bTime = b.nextVisitAt ? Date.parse(b.nextVisitAt) : Number.POSITIVE_INFINITY;
        return aTime - bTime;
      }
    }
  });

  return list;
}

export type CsvRow = {
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  line1: string;
  city: string;
  state: string;
  zip: string;
};

function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (char === "," && !inQuotes) {
      cells.push(current.trim());
      current = "";
      continue;
    }
    current += char;
  }
  cells.push(current.trim());
  return cells;
}

function normalizeHeader(value: string): string {
  return value.trim().toLowerCase().replace(/[\s_]+/g, "");
}

const HEADER_MAP: Record<string, keyof CsvRow> = {
  firstname: "firstName",
  first: "firstName",
  lastname: "lastName",
  last: "lastName",
  name: "firstName",
  phone: "phone",
  phonenumber: "phone",
  mobile: "phone",
  email: "email",
  emailaddress: "email",
  address: "line1",
  addressline1: "line1",
  street: "line1",
  city: "city",
  state: "state",
  zip: "zip",
  zipcode: "zip",
  postalcode: "zip",
};

export function parseCustomerCsv(text: string): {
  rows: CsvRow[];
  errors: string[];
} {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length === 0) {
    return { rows: [], errors: ["CSV is empty"] };
  }

  const headerCells = splitCsvLine(lines[0]).map(normalizeHeader);
  const indexMap = new Map<keyof CsvRow, number>();
  headerCells.forEach((header, index) => {
    const key = HEADER_MAP[header];
    if (key && !indexMap.has(key)) indexMap.set(key, index);
  });

  if (!indexMap.has("firstName") && !indexMap.has("lastName")) {
    return {
      rows: [],
      errors: ["Need at least a first name or last name column"],
    };
  }

  const rows: CsvRow[] = [];
  const errors: string[] = [];

  for (let i = 1; i < lines.length; i += 1) {
    const cells = splitCsvLine(lines[i]);
    const get = (key: keyof CsvRow) => {
      const index = indexMap.get(key);
      return index == null ? "" : (cells[index] ?? "").trim();
    };
    let firstName = get("firstName");
    let lastName = get("lastName");
    if (indexMap.has("firstName") && !indexMap.has("lastName") && firstName.includes(" ")) {
      const parts = firstName.split(/\s+/);
      firstName = parts[0] ?? "";
      lastName = parts.slice(1).join(" ");
    }
    if (!firstName && !lastName) {
      errors.push(`Row ${i + 1}: missing name`);
      continue;
    }
    rows.push({
      firstName,
      lastName,
      phone: formatPhone(get("phone")),
      email: get("email"),
      line1: get("line1"),
      city: get("city"),
      state: get("state"),
      zip: get("zip"),
    });
  }

  return { rows, errors };
}

export function csvRowsToCustomers(rows: CsvRow[]): Customer[] {
  const now = new Date().toISOString();
  return rows.map((row) => {
    const customer = emptyCustomer();
    customer.firstName = row.firstName;
    customer.lastName = row.lastName;
    customer.phone = row.phone;
    customer.email = row.email;
    customer.fromImport = true;
    customer.createdAt = now;
    customer.updatedAt = now;
    if (row.line1 || row.city || row.state || row.zip) {
      const property = emptyProperty(true);
      property.line1 = row.line1;
      property.city = row.city;
      property.state = row.state;
      property.zip = row.zip;
      customer.properties = [property];
    }
    return customer;
  });
}

export const SAMPLE_CSV = `first_name,last_name,phone,email,address,city,state,zip
Jordan,Lee,(415) 555-0177,jordan.lee@email.com,900 Market St,San Francisco,CA,94102
Sam,Patel,(408) 555-0112,sam@patel.co,12 Castro St,Mountain View,CA,94041
`;
