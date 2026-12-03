export type CustomerStatus = "lead" | "active";
export type CustomerType = "residential" | "commercial";
export type ContactPreference = "calls" | "text" | "none" | null;
export type DeliveryPreference = "text" | "email";
export type SortKey =
  | "next_visit"
  | "last_visit"
  | "a_z"
  | "z_a"
  | "highest_unpaid";

/** Typed nickname — ProBase bakes type into the name; Proflow keeps it separate. */
export type SiteKind =
  | "residence"
  | "condo"
  | "rental"
  | "commercial"
  | "retail"
  | "other";

export const SITE_KINDS: { value: SiteKind; label: string }[] = [
  { value: "residence", label: "Residence" },
  { value: "condo", label: "Condo" },
  { value: "rental", label: "Rental" },
  { value: "commercial", label: "Commercial" },
  { value: "retail", label: "Retail" },
  { value: "other", label: "Other" },
];

/** Service / job location — vertical-agnostic (home, facility, campus, etc.). */
export type Site = {
  id: string;
  name: string;
  kind: SiteKind;
  line1: string;
  line2: string;
  city: string;
  state: string;
  zip: string;
  country: string;
  /** Default site for wizards / list previews. Only one per customer. */
  isPrimary: boolean;
  /** Billing address for invoices. Only one per customer. */
  isBilling: boolean;
  lockedGate: boolean;
  dogOnSite: boolean;
  /** Freeform access, hazards, codes, pets, dock hours — not trade-specific fields. */
  accessNotes: string;
  note: string;
};

export type CustomerNote = {
  id: string;
  body: string;
  createdAt: string;
  scope: "customer" | "site";
  siteId: string | null;
};

export type Customer = {
  id: string;
  companyName: string;
  customerType: CustomerType;
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  contactPreference: ContactPreference;
  deliveryPreference: DeliveryPreference;
  tags: string[];
  archived: boolean;
  fromImport: boolean;
  /** Stub until jobs ship — drives Lead vs Active. */
  hasJob: boolean;
  lastVisitAt: string | null;
  nextVisitAt: string | null;
  unpaidCents: number;
  sites: Site[];
  notes: CustomerNote[];
  createdAt: string;
  updatedAt: string;
};

export const CUSTOMERS_STORAGE_KEY = "proflow.customers.v2";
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

export function personName(customer: Pick<Customer, "firstName" | "lastName">): string {
  return `${customer.firstName} ${customer.lastName}`.trim();
}

export function displayName(customer: Customer): string {
  const person = personName(customer);
  const company = customer.companyName.trim();
  if (company && person) return `${company} · ${person}`;
  if (company) return company;
  return person || "Unnamed customer";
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

export function siteKindLabel(kind: SiteKind): string {
  return SITE_KINDS.find((item) => item.value === kind)?.label ?? "Other";
}

export function siteTitle(site: Site): string {
  const name = site.name.trim() || "Untitled site";
  if (site.kind === "other") return name;
  return `${name} — ${siteKindLabel(site.kind)}`;
}

export function siteAddress(site: Site): string {
  const street = [site.line1, site.line2].filter(Boolean).join(", ");
  const cityLine = [site.city, site.state, site.zip].filter(Boolean).join(" ");
  return [street, cityLine].filter(Boolean).join(", ") || "No address";
}

export function siteLabel(site: Site): string {
  const title = siteTitle(site);
  const address = siteAddress(site);
  if (title && address && address !== "No address") return `${title} · ${address}`;
  return title || address || "No address";
}

export function primarySite(sites: Site[]): Site | null {
  if (sites.length === 0) return null;
  return sites.find((site) => site.isPrimary) ?? sites[0] ?? null;
}

export function billingSite(sites: Site[]): Site | null {
  if (sites.length === 0) return null;
  return sites.find((site) => site.isBilling) ?? primarySite(sites);
}

/** Ensure exactly one primary and one billing when sites exist. */
export function normalizeSiteRoles(sites: Site[]): Site[] {
  if (sites.length === 0) return sites;
  let primaryIndex = sites.findIndex((site) => site.isPrimary);
  if (primaryIndex < 0) primaryIndex = 0;
  let billingIndex = sites.findIndex((site) => site.isBilling);
  if (billingIndex < 0) billingIndex = primaryIndex;
  return sites.map((site, index) => ({
    ...site,
    isPrimary: index === primaryIndex,
    isBilling: index === billingIndex,
  }));
}

export function reorderSites(
  sites: Site[],
  fromIndex: number,
  toIndex: number,
): Site[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= sites.length ||
    toIndex >= sites.length ||
    fromIndex === toIndex
  ) {
    return sites;
  }
  const next = [...sites];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

export function setSiteAsPrimary(sites: Site[], siteId: string): Site[] {
  if (!sites.some((site) => site.id === siteId)) return sites;
  return sites.map((site) => ({
    ...site,
    isPrimary: site.id === siteId,
  }));
}

export function setSiteAsBilling(sites: Site[], siteId: string): Site[] {
  if (!sites.some((site) => site.id === siteId)) return sites;
  return sites.map((site) => ({
    ...site,
    isBilling: site.id === siteId,
  }));
}

export function inferSiteKind(raw: {
  name?: string;
  kind?: unknown;
  customerType?: CustomerType;
}): SiteKind {
  if (
    typeof raw.kind === "string" &&
    SITE_KINDS.some((item) => item.value === raw.kind)
  ) {
    return raw.kind as SiteKind;
  }
  const name = (raw.name ?? "").toLowerCase();
  if (/\bcondo\b|\bapartment\b|\bapt\b/.test(name)) return "condo";
  if (/\brental\b|\blease\b/.test(name)) return "rental";
  if (/\bretail\b|\bstorefront\b|\bshop\b/.test(name)) return "retail";
  if (/\boffice\b|\bcommercial\b|\bcampus\b|\bfacilit/.test(name)) {
    return "commercial";
  }
  if (/\bhome\b|\bresidence\b|\bhouse\b|\bprimary\b/.test(name)) {
    return "residence";
  }
  return raw.customerType === "commercial" ? "commercial" : "residence";
}

export function siteAccessSummary(site: Site): string {
  const bits = [
    site.lockedGate ? "Locked gate" : null,
    site.dogOnSite ? "Dog on site" : null,
    site.accessNotes.trim() || null,
  ].filter(Boolean);
  return bits.join(" · ");
}

/** Tags suggested from customer type + the workspace's industries. */
export function suggestedTagsFor(
  customerType: CustomerType,
  industries: string[] = [],
): string[] {
  const typeTag = customerType === "commercial" ? "Commercial" : "Residential";
  const industryTags = industries.slice(0, 6);
  return uniqueTags([typeTag, ...industryTags]);
}

export function mergeSuggestedTags(
  existing: string[],
  suggested: string[],
): string[] {
  return uniqueTags([...existing, ...suggested]);
}

export function uniqueTags(tags: string[]): string[] {
  const seen = new Set<string>();
  const next: string[] = [];
  for (const tag of tags) {
    const cleaned = tag.trim();
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    next.push(cleaned);
  }
  return next;
}

const seedNow = "2026-12-01T20:00:00.000Z";

export const DEFAULT_CUSTOMERS: Customer[] = [
  {
    id: "cus-chen",
    companyName: "",
    customerType: "residential",
    firstName: "Maya",
    lastName: "Chen",
    phone: "(415) 555-0188",
    email: "maya.chen@email.com",
    contactPreference: "text",
    deliveryPreference: "text",
    tags: ["Residential", "Lawn Care"],
    archived: false,
    fromImport: false,
    hasJob: true,
    lastVisitAt: "2026-11-24T18:00:00.000Z",
    nextVisitAt: "2026-12-03T17:00:00.000Z",
    unpaidCents: 13594,
    sites: [
      {
        id: "site-chen-1",
        name: "Primary Residence",
        kind: "residence",
        line1: "412 Valencia St",
        line2: "",
        city: "San Francisco",
        state: "CA",
        zip: "94103",
        country: "US",
        isPrimary: true,
        isBilling: true,
        lockedGate: false,
        dogOnSite: true,
        accessNotes: "Side-street parking. Friendly dog (Nori) in yard.",
        note: "",
      },
      {
        id: "site-chen-2",
        name: "Mission Condo",
        kind: "condo",
        line1: "888 Capp St",
        line2: "Unit 4B",
        city: "San Francisco",
        state: "CA",
        zip: "94110",
        country: "US",
        isPrimary: false,
        isBilling: false,
        lockedGate: true,
        dogOnSite: false,
        accessNotes: "Callbox #412. Elevator freight only after 9a.",
        note: "",
      },
    ],
    notes: [
      {
        id: "note-chen-1",
        body: "Prefers morning windows. Referred by a neighbor.",
        createdAt: "2026-10-12T16:00:00.000Z",
        scope: "customer",
        siteId: null,
      },
    ],
    createdAt: "2026-10-12T16:00:00.000Z",
    updatedAt: seedNow,
  },
  {
    id: "cus-ortiz",
    companyName: "Ortiz Facilities Group",
    customerType: "commercial",
    firstName: "Diego",
    lastName: "Ortiz",
    phone: "(510) 555-0144",
    email: "diego@ortizfacilities.com",
    contactPreference: "calls",
    deliveryPreference: "email",
    tags: ["Commercial", "Property Maintenance"],
    archived: false,
    fromImport: true,
    hasJob: true,
    lastVisitAt: "2026-11-10T19:00:00.000Z",
    nextVisitAt: "2026-12-08T18:00:00.000Z",
    unpaidCents: 0,
    sites: [
      {
        id: "site-ortiz-1",
        name: "Telegraph Office",
        kind: "commercial",
        line1: "88 Telegraph Ave",
        line2: "Unit B",
        city: "Oakland",
        state: "CA",
        zip: "94609",
        country: "US",
        isPrimary: true,
        isBilling: true,
        lockedGate: true,
        dogOnSite: false,
        accessNotes: "Lobby after 6pm — code 4421#",
        note: "",
      },
      {
        id: "site-ortiz-2",
        name: "Broadway Frontage",
        kind: "retail",
        line1: "1200 Broadway",
        line2: "",
        city: "Oakland",
        state: "CA",
        zip: "94612",
        country: "US",
        isPrimary: false,
        isBilling: false,
        lockedGate: false,
        dogOnSite: false,
        accessNotes: "Dock hours 7a–3p. Frontage work only.",
        note: "",
      },
      {
        id: "site-ortiz-3",
        name: "Lake Merritt Rental",
        kind: "rental",
        line1: "401 Lakeside Dr",
        line2: "",
        city: "Oakland",
        state: "CA",
        zip: "94612",
        country: "US",
        isPrimary: false,
        isBilling: false,
        lockedGate: false,
        dogOnSite: true,
        accessNotes: "Tenant dogs in courtyard — knock first.",
        note: "Quarterly exterior wash",
      },
    ],
    notes: [],
    createdAt: "2026-09-02T15:00:00.000Z",
    updatedAt: seedNow,
  },
  {
    id: "cus-nguyen",
    companyName: "Bayview Clinics",
    customerType: "commercial",
    firstName: "Linh",
    lastName: "Nguyen",
    phone: "(650) 555-0190",
    email: "linh@bayviewclinics.com",
    contactPreference: null,
    deliveryPreference: "email",
    tags: ["Commercial", "Lead"],
    archived: false,
    fromImport: false,
    hasJob: false,
    lastVisitAt: null,
    nextVisitAt: null,
    unpaidCents: 0,
    sites: [
      {
        id: "site-nguyen-1",
        name: "Menlo Campus",
        kind: "commercial",
        line1: "77 Willow Rd",
        line2: "",
        city: "Menlo Park",
        state: "CA",
        zip: "94025",
        country: "US",
        isPrimary: true,
        isBilling: true,
        lockedGate: false,
        dogOnSite: false,
        accessNotes: "Check in at facilities desk.",
        note: "Wants quote for exterior refresh",
      },
      {
        id: "site-nguyen-2",
        name: "Redwood Retail Wing",
        kind: "retail",
        line1: "900 El Camino Real",
        line2: "Suite 12",
        city: "Redwood City",
        state: "CA",
        zip: "94063",
        country: "US",
        isPrimary: false,
        isBilling: false,
        lockedGate: true,
        dogOnSite: false,
        accessNotes: "Service alley gate — ask for Linh.",
        note: "",
      },
    ],
    notes: [
      {
        id: "note-nguyen-1",
        body: "Came in through contact form. Flexible on day.",
        createdAt: "2026-11-28T21:00:00.000Z",
        scope: "customer",
        siteId: null,
      },
    ],
    createdAt: "2026-11-28T21:00:00.000Z",
    updatedAt: seedNow,
  },
];

const SERVER_CUSTOMERS_SNAPSHOT: CustomersState = {
  customers: DEFAULT_CUSTOMERS,
  updatedAt: null,
};

let cachedRaw: string | null | undefined;
let cachedState: CustomersState = SERVER_CUSTOMERS_SNAPSHOT;

function migrateSite(
  raw: Record<string, unknown>,
  customerType: CustomerType,
  index: number,
): Site {
  const name = typeof raw.name === "string" ? raw.name : "";
  const lockedGate = Boolean(raw.lockedGate);
  const dogOnSite = Boolean(raw.dogOnSite ?? raw.dogOnProperty);
  const leftoverAccess = [
    typeof raw.accessNotes === "string" ? raw.accessNotes : "",
    lockedGate && typeof raw.gateNotes === "string" ? `Gate: ${raw.gateNotes}` : "",
    dogOnSite && typeof raw.dogNotes === "string" ? `Dog: ${raw.dogNotes}` : "",
    typeof raw.lawnSize === "string" && raw.lawnSize
      ? `Lawn size: ${raw.lawnSize}`
      : "",
  ]
    .filter(Boolean)
    .join(" · ");

  return {
    id: typeof raw.id === "string" ? raw.id : id("site"),
    name,
    kind: inferSiteKind({ name, kind: raw.kind, customerType }),
    line1: typeof raw.line1 === "string" ? raw.line1 : "",
    line2: typeof raw.line2 === "string" ? raw.line2 : "",
    city: typeof raw.city === "string" ? raw.city : "",
    state: typeof raw.state === "string" ? raw.state : "",
    zip: typeof raw.zip === "string" ? raw.zip : "",
    country: typeof raw.country === "string" ? raw.country : "US",
    isPrimary: Boolean(raw.isPrimary) || index === 0,
    isBilling: Boolean(raw.isBilling) || index === 0,
    lockedGate,
    dogOnSite,
    accessNotes: leftoverAccess,
    note: typeof raw.note === "string" ? raw.note : "",
  };
}

function migrateCustomer(raw: Record<string, unknown>): Customer {
  const sitesRaw = (raw.sites ?? raw.properties ?? []) as Record<
    string,
    unknown
  >[];
  const notesRaw = (raw.notes ?? []) as Record<string, unknown>[];
  const customerType: CustomerType =
    raw.customerType === "commercial" ? "commercial" : "residential";

  return {
    id: typeof raw.id === "string" ? raw.id : id("cus"),
    companyName: typeof raw.companyName === "string" ? raw.companyName : "",
    customerType,
    firstName: typeof raw.firstName === "string" ? raw.firstName : "",
    lastName: typeof raw.lastName === "string" ? raw.lastName : "",
    phone: typeof raw.phone === "string" ? raw.phone : "",
    email: typeof raw.email === "string" ? raw.email : "",
    contactPreference: (raw.contactPreference as ContactPreference) ?? null,
    deliveryPreference:
      raw.deliveryPreference === "email" ? "email" : "text",
    tags: Array.isArray(raw.tags)
      ? uniqueTags(raw.tags.filter((tag): tag is string => typeof tag === "string"))
      : suggestedTagsFor(customerType),
    archived: Boolean(raw.archived),
    fromImport: Boolean(raw.fromImport),
    hasJob: Boolean(raw.hasJob),
    lastVisitAt: typeof raw.lastVisitAt === "string" ? raw.lastVisitAt : null,
    nextVisitAt: typeof raw.nextVisitAt === "string" ? raw.nextVisitAt : null,
    unpaidCents: typeof raw.unpaidCents === "number" ? raw.unpaidCents : 0,
    sites: normalizeSiteRoles(
      sitesRaw.map((site, index) => migrateSite(site, customerType, index)),
    ),
    notes: notesRaw.map((note) => ({
      id: typeof note.id === "string" ? note.id : id("note"),
      body: typeof note.body === "string" ? note.body : "",
      createdAt:
        typeof note.createdAt === "string"
          ? note.createdAt
          : new Date().toISOString(),
      scope: note.scope === "site" || note.scope === "property" ? "site" : "customer",
      siteId:
        typeof note.siteId === "string"
          ? note.siteId
          : typeof note.propertyId === "string"
            ? note.propertyId
            : null,
    })),
    createdAt:
      typeof raw.createdAt === "string" ? raw.createdAt : new Date().toISOString(),
    updatedAt:
      typeof raw.updatedAt === "string" ? raw.updatedAt : new Date().toISOString(),
  };
}

function parseState(raw: string | null): CustomersState {
  if (!raw) {
    return { customers: DEFAULT_CUSTOMERS, updatedAt: null };
  }
  try {
    const parsed = JSON.parse(raw) as Partial<CustomersState> & {
      customers?: Record<string, unknown>[];
    };
    return {
      customers: parsed.customers?.map(migrateCustomer) ?? DEFAULT_CUSTOMERS,
      updatedAt: parsed.updatedAt ?? null,
    };
  } catch {
    return { customers: DEFAULT_CUSTOMERS, updatedAt: null };
  }
}

export function getCustomersSnapshot(): CustomersState {
  if (typeof window === "undefined") {
    return SERVER_CUSTOMERS_SNAPSHOT;
  }
  const raw =
    window.localStorage.getItem(CUSTOMERS_STORAGE_KEY) ??
    window.localStorage.getItem("proflow.customers.v1");
  if (raw === cachedRaw) return cachedState;
  cachedRaw = raw;
  cachedState = parseState(raw);
  return cachedState;
}

export function getServerCustomersSnapshot(): CustomersState {
  return SERVER_CUSTOMERS_SNAPSHOT;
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
  const normalized: Customer = {
    ...customer,
    sites: normalizeSiteRoles(customer.sites),
  };
  const index = customers.findIndex((item) => item.id === normalized.id);
  const next = [...customers];
  if (index >= 0) next[index] = normalized;
  else next.unshift(normalized);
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

export function emptySite(
  options: {
    isBilling?: boolean;
    isPrimary?: boolean;
    kind?: SiteKind;
  } = {},
): Site {
  const isBilling = options.isBilling ?? true;
  const isPrimary = options.isPrimary ?? isBilling;
  return {
    id: id("site"),
    name: "",
    kind: options.kind ?? "residence",
    line1: "",
    line2: "",
    city: "",
    state: "",
    zip: "",
    country: "US",
    isPrimary,
    isBilling,
    lockedGate: false,
    dogOnSite: false,
    accessNotes: "",
    note: "",
  };
}

export function emptyCustomer(industries: string[] = []): Customer {
  const now = new Date().toISOString();
  const customerType: CustomerType = "commercial";
  return {
    id: id("cus"),
    companyName: "",
    customerType,
    firstName: "",
    lastName: "",
    phone: "",
    email: "",
    contactPreference: null,
    deliveryPreference: "email",
    tags: suggestedTagsFor(customerType, industries),
    archived: false,
    fromImport: false,
    hasJob: false,
    lastVisitAt: null,
    nextVisitAt: null,
    unpaidCents: 0,
    sites: [],
    notes: [],
    createdAt: now,
    updatedAt: now,
  };
}

export type StatusFilter =
  | "lead"
  | "active"
  | "archived"
  | "from_import"
  | "residential"
  | "commercial";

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
            if (filter === "residential")
              return !customer.archived && customer.customerType === "residential";
            if (filter === "commercial")
              return !customer.archived && customer.customerType === "commercial";
            return false;
          });

    if (!statusOk) return false;
    if (!q) return true;

    const haystack = [
      customer.companyName,
      customer.firstName,
      customer.lastName,
      displayName(customer),
      customer.phone,
      customer.email,
      ...customer.tags,
      ...customer.sites.flatMap((site) => [
        site.name,
        siteKindLabel(site.kind),
        site.line1,
        site.line2,
        site.city,
        site.state,
        site.zip,
        siteLabel(site),
        site.lockedGate ? "locked gate" : "",
        site.dogOnSite ? "dog" : "",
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
  companyName: string;
  customerType: CustomerType;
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
  company: "companyName",
  companyname: "companyName",
  business: "companyName",
  businessname: "companyName",
  account: "companyName",
  type: "customerType",
  customertype: "customerType",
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

  if (
    !indexMap.has("firstName") &&
    !indexMap.has("lastName") &&
    !indexMap.has("companyName")
  ) {
    return {
      rows: [],
      errors: ["Need a company, first name, or last name column"],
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
    const companyName = get("companyName");
    if (!firstName && !lastName && !companyName) {
      errors.push(`Row ${i + 1}: missing company or name`);
      continue;
    }
    const typeRaw = get("customerType").toLowerCase();
    const customerType: CustomerType =
      typeRaw.startsWith("res") ? "residential" : "commercial";
    rows.push({
      companyName,
      customerType,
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

export function csvRowsToCustomers(
  rows: CsvRow[],
  industries: string[] = [],
): Customer[] {
  const now = new Date().toISOString();
  return rows.map((row) => {
    const customer = emptyCustomer(industries);
    customer.companyName = row.companyName;
    customer.customerType = row.customerType;
    customer.firstName = row.firstName;
    customer.lastName = row.lastName;
    customer.phone = row.phone;
    customer.email = row.email;
    customer.tags = suggestedTagsFor(row.customerType, industries);
    customer.deliveryPreference =
      row.customerType === "commercial" ? "email" : "text";
    customer.fromImport = true;
    customer.createdAt = now;
    customer.updatedAt = now;
    if (row.line1 || row.city || row.state || row.zip) {
      const site = emptySite({
        isBilling: true,
        isPrimary: true,
        kind: row.customerType === "commercial" ? "commercial" : "residence",
      });
      site.line1 = row.line1;
      site.city = row.city;
      site.state = row.state;
      site.zip = row.zip;
      customer.sites = [site];
    }
    return customer;
  });
}

export const SAMPLE_CSV = `company,type,first_name,last_name,phone,email,address,city,state,zip
Bay HVAC Partners,commercial,Jordan,Lee,(415) 555-0177,jordan@bayhvac.com,900 Market St,San Francisco,CA,94102
,residential,Sam,Patel,(408) 555-0112,sam@patel.co,12 Castro St,Mountain View,CA,94041
`;
