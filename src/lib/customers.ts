import type { CustomFieldValues } from "@/lib/custom-fields";
import { migrateCustomFieldValues } from "@/lib/custom-fields";
import {
  migrateServiceAgreements,
  type ServiceAgreement,
} from "@/lib/service-agreements-core";
import { createEntityId } from "@/lib/ids";
import {
  getWorkspaceState,
  subscribeWorkspace,
  workspaceReplaceCustomers,
  workspaceUpsertCustomer,
} from "@/lib/workspace/store";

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

/** Typed nickname — ProBase bakes type into the name; Jobsflow keeps it separate. */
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
  /** Geocoded pin from Places details (null until resolved). */
  lat: number | null;
  lng: number | null;
  /** Google Place ID when resolved via Places autocomplete. */
  placeId: string | null;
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
  /** Auth user linked for the customer portal (null = not invited / claimed). */
  authUserId: string | null;
  /** Hourly labor rate for this customer in cents; null/absent = shop rate. */
  laborRateCents?: number | null;
  /** Shop-defined custom field values keyed by definition id. */
  customFieldValues?: CustomFieldValues;
  sites: Site[];
  notes: CustomerNote[];
  /** Commercial visit agreements. Recurring series are the calendar rule. */
  agreements?: ServiceAgreement[];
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
  return createEntityId(prefix);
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

/** Prefer stored site coords; fall back to seeded SITE_COORDS map by id. */
export function siteCoords(
  site: Pick<Site, "id" | "lat" | "lng">,
  fallback?: Record<string, { lat: number; lng: number }>,
): { lat: number; lng: number } | null {
  if (
    typeof site.lat === "number" &&
    Number.isFinite(site.lat) &&
    typeof site.lng === "number" &&
    Number.isFinite(site.lng)
  ) {
    return { lat: site.lat, lng: site.lng };
  }
  return fallback?.[site.id] ?? null;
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
    companyName: "Harborview Property Mgmt",
    customerType: "commercial",
    firstName: "Maya",
    lastName: "Chen",
    phone: "(415) 555-0188",
    email: "maya.chen@harborviewpm.com",
    contactPreference: "text",
    deliveryPreference: "email",
    tags: ["Commercial", "Property Manager", "RTU"],
    archived: false,
    fromImport: false,
    hasJob: true,
    lastVisitAt: "2026-11-24T18:00:00.000Z",
    nextVisitAt: "2026-12-03T17:00:00.000Z",
    unpaidCents: 13594,
    authUserId: null,
    sites: [
      {
        id: "site-chen-1",
        name: "Valencia Office Tower",
        kind: "commercial",
        line1: "412 Valencia St",
        line2: "Mechanical penthouse",
        city: "San Francisco",
        state: "CA",
        zip: "94103",
        country: "US",
        isPrimary: true,
        isBilling: true,
        lockedGate: true,
        dogOnSite: false,
        accessNotes:
          "Roof hatch badge required. Freight elevator after 7a — call Maya for escort.",
        note: "Two Carrier RTUs + shared VAV boxes floors 2–6",
        lat: 37.7649,
        lng: -122.4218,
        placeId: null,
      },
      {
        id: "site-chen-2",
        name: "Mission Medical Suite",
        kind: "commercial",
        line1: "888 Capp St",
        line2: "Suite 200 mech closet",
        city: "San Francisco",
        state: "CA",
        zip: "94110",
        country: "US",
        isPrimary: false,
        isBilling: false,
        lockedGate: true,
        dogOnSite: false,
        accessNotes:
          "After-hours key box #412. Clinical hours — quiet tools only until 5p.",
        note: "Split systems + dedicated server-closet cooling",
        lat: 37.7565,
        lng: -122.4182,
        placeId: null,
      },
    ],
    agreements: [],
    notes: [
      {
        id: "note-chen-1",
        body: "Prefers morning RTU windows before tenant open. Referred by Ortiz Facilities.",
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
    tags: ["Commercial", "Portfolio", "Chiller"],
    archived: false,
    fromImport: true,
    hasJob: true,
    lastVisitAt: "2026-11-10T19:00:00.000Z",
    nextVisitAt: "2026-12-08T18:00:00.000Z",
    unpaidCents: 0,
    authUserId: null,
    sites: [
      {
        id: "site-ortiz-1",
        name: "Telegraph Office — Mech Room",
        kind: "commercial",
        line1: "88 Telegraph Ave",
        line2: "Basement mechanical",
        city: "Oakland",
        state: "CA",
        zip: "94609",
        country: "US",
        isPrimary: true,
        isBilling: true,
        lockedGate: true,
        dogOnSite: false,
        accessNotes: "Lobby after 6pm — code 4421#. Chillers + pumps in basement.",
        note: "York chiller plant · BACnet BAS",
        lat: 37.8271,
        lng: -122.2668,
        placeId: null,
      },
      {
        id: "site-ortiz-2",
        name: "Broadway Retail Block",
        kind: "retail",
        line1: "1200 Broadway",
        line2: "Rooftop RTU bank",
        city: "Oakland",
        state: "CA",
        zip: "94612",
        country: "US",
        isPrimary: false,
        isBilling: false,
        lockedGate: false,
        dogOnSite: false,
        accessNotes: "Roof ladder from dock — hours 7a–3p. Fall protection required.",
        note: "Four packaged RTUs serving storefronts",
        lat: 37.8032,
        lng: -122.2712,
        placeId: null,
      },
      {
        id: "site-ortiz-3",
        name: "Lakeside Mixed-Use",
        kind: "commercial",
        line1: "401 Lakeside Dr",
        line2: "Podium mechanical",
        city: "Oakland",
        state: "CA",
        zip: "94612",
        country: "US",
        isPrimary: false,
        isBilling: false,
        lockedGate: false,
        dogOnSite: false,
        accessNotes: "Property manager escort for podium deck. Badge renew annually.",
        note: "Quarterly filter + belt PM across RTU-1..4",
        lat: 37.8066,
        lng: -122.259,
        placeId: null,
      },
    ],
    agreements: [],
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
    tags: ["Commercial", "Healthcare", "Lead"],
    archived: false,
    fromImport: false,
    hasJob: false,
    lastVisitAt: null,
    nextVisitAt: null,
    unpaidCents: 0,
    authUserId: null,
    sites: [
      {
        id: "site-nguyen-1",
        name: "Menlo Campus — Central Plant",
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
        accessNotes: "Check in at facilities desk. Infection-control PPE in OR wing.",
        note: "Wants quote for VAV rebalance + OR suite pressurization review",
        lat: 37.4529,
        lng: -122.1817,
        placeId: null,
      },
      {
        id: "site-nguyen-2",
        name: "Redwood Outpatient Wing",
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
        accessNotes: "Service alley gate — ask for Linh. After-hours only for rooftop.",
        note: "Packaged heat pumps + dedicated pharmacy cooler",
        lat: 37.4852,
        lng: -122.2364,
        placeId: null,
      },
    ],
    agreements: [],
    notes: [
      {
        id: "note-nguyen-1",
        body: "Came in through contact form. Flexible on day — avoid clinic open hours if possible.",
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
    lat: typeof raw.lat === "number" && Number.isFinite(raw.lat) ? raw.lat : null,
    lng: typeof raw.lng === "number" && Number.isFinite(raw.lng) ? raw.lng : null,
    placeId:
      typeof raw.placeId === "string"
        ? raw.placeId
        : typeof raw.place_id === "string"
          ? raw.place_id
          : null,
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
    authUserId: typeof raw.authUserId === "string" ? raw.authUserId : null,
    customFieldValues: migrateCustomFieldValues(raw.customFieldValues),
    sites: normalizeSiteRoles(
      sitesRaw.map((site, index) => migrateSite(site, customerType, index)),
    ),
    agreements: migrateServiceAgreements(
      raw.agreements,
      typeof raw.id === "string" ? raw.id : "",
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

let cachedCustomersSnapshot: CustomersState | null = null;
let cachedCustomersUpdatedAt: string | null = null;
let cachedCustomersRef: Customer[] | null = null;

export function getCustomersSnapshot(): CustomersState {
  if (typeof window === "undefined") {
    return SERVER_CUSTOMERS_SNAPSHOT;
  }
  const ws = getWorkspaceState();
  if (ws.ready) {
    if (
      cachedCustomersSnapshot &&
      cachedCustomersUpdatedAt === ws.updatedAt &&
      cachedCustomersRef === ws.customers
    ) {
      return cachedCustomersSnapshot;
    }
    cachedCustomersUpdatedAt = ws.updatedAt;
    cachedCustomersRef = ws.customers;
    cachedCustomersSnapshot = {
      customers: ws.customers,
      updatedAt: ws.updatedAt,
    };
    return cachedCustomersSnapshot;
  }
  return SERVER_CUSTOMERS_SNAPSHOT;
}

export function getServerCustomersSnapshot(): CustomersState {
  return SERVER_CUSTOMERS_SNAPSHOT;
}

export function subscribeCustomers(onStoreChange: () => void): () => void {
  return subscribeWorkspace(onStoreChange);
}

function writeState(customers: Customer[]): CustomersState {
  const next: CustomersState = {
    customers,
    updatedAt: new Date().toISOString(),
  };
  workspaceReplaceCustomers(customers);
  return next;
}

export function upsertCustomer(customer: Customer): CustomersState {
  const normalized: Customer = {
    ...customer,
    sites: normalizeSiteRoles(customer.sites),
  };
  workspaceUpsertCustomer(normalized);
  return getCustomersSnapshot();
}

export function archiveCustomer(customerId: string, archived: boolean): CustomersState {
  const { customers } = getCustomersSnapshot();
  const next = customers.map((customer) =>
    customer.id === customerId
      ? { ...customer, archived, updatedAt: new Date().toISOString() }
      : customer,
  );
  return writeState(next);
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
    lat: null,
    lng: null,
    placeId: null,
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
    authUserId: null,
    customFieldValues: {},
    sites: [],
    notes: [],
    agreements: [],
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
