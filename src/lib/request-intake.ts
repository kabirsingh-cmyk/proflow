/** Public contact-form intake. No workspace store import — safe for the API route. */

import {
  emptyCustomer,
  emptySite,
  formatPhone,
  primarySite,
  type Customer,
  type Site,
} from "@/lib/customers";
import { createEntityId } from "@/lib/ids";
import type { ServiceRequest } from "@/lib/requests";

export function phoneDigits(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("1")) return digits.slice(1);
  return digits;
}

export function matchCustomerByContact(
  customers: Array<Pick<Customer, "id" | "phone" | "email" | "archived">>,
  phone: string,
  email: string,
): string | null {
  const digits = phoneDigits(phone);
  if (digits.length >= 10) {
    const byPhone = customers.find(
      (customer) => phoneDigits(customer.phone) === digits,
    );
    if (byPhone) return byPhone.id;
  }
  const normalizedEmail = email.trim().toLowerCase();
  if (normalizedEmail) {
    const byEmail = customers.find(
      (customer) => customer.email.trim().toLowerCase() === normalizedEmail,
    );
    if (byEmail) return byEmail.id;
  }
  return null;
}

export type ContactFormInput = {
  name: string;
  company: string;
  phone: string;
  email: string;
  address: string;
  title: string;
  details: string;
  availability: string;
};

export type ContactFormPlan = {
  matchedCustomerId: string | null;
  customer: Customer;
  createdCustomer: boolean;
  createdSite: boolean;
  request: ServiceRequest;
};

/** Shop calendar day. Contact-form dates use America/Los_Angeles, not UTC. */
export function shopToday(
  now = new Date(),
  timeZone = "America/Los_Angeles",
): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function shopDateFromIso(
  iso: string,
  timeZone = "America/Los_Angeles",
): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso.slice(0, 10);
  return shopToday(date, timeZone);
}

/** Plan a public form submit. Creates or matches the customer. Does not create an assessment. */
export function planContactFormSubmit(
  customers: Customer[],
  input: ContactFormInput,
  today = shopToday(),
): ContactFormPlan {
  const name = input.name.trim();
  const [firstName, ...rest] = name.split(/\s+/);
  const matchedId = matchCustomerByContact(customers, input.phone, input.email);
  const existing = matchedId
    ? customers.find((customer) => customer.id === matchedId)
    : undefined;
  let customer: Customer;
  let createdCustomer = false;
  let createdSite = false;
  const address = input.address.trim();

  if (existing) {
    customer = {
      ...existing,
      sites: [...existing.sites],
      notes: [...existing.notes],
    };
  } else {
    createdCustomer = true;
    customer = emptyCustomer();
    customer.firstName = firstName || name || "New";
    customer.lastName = rest.join(" ");
    customer.companyName = input.company.trim();
    customer.phone = formatPhone(input.phone);
    customer.email = input.email.trim();
    customer.hasJob = false;
  }

  const siteMatch = address
    ? customer.sites.find(
        (item) => item.line1.trim().toLowerCase() === address.toLowerCase(),
      )
    : undefined;
  let site: Site | undefined = siteMatch;
  if (!site && existing && !address) {
    site = primarySite(customer.sites) ?? undefined;
  } else if (!site) {
    createdSite = true;
    const nextSite = emptySite({
      isBilling: customer.sites.length === 0,
      isPrimary: customer.sites.length === 0,
      kind: customer.companyName ? "commercial" : "residence",
    });
    nextSite.name = address || "Service address";
    nextSite.line1 = address;
    customer = {
      ...customer,
      sites: [...customer.sites, nextSite],
      updatedAt: new Date().toISOString(),
    };
    site = nextSite;
  }

  const now = new Date().toISOString();
  const title = input.title.trim() || "Contact form request";
  const request: ServiceRequest = {
    id: createEntityId("req"),
    customerId: customer.id,
    siteId: site?.id ?? "",
    title,
    details: input.details.trim(),
    availability: input.availability.trim() || "Any time",
    referralSource: "Contact form",
    requestedOn: today,
    lifecycle: "open",
    kind: "service",
    assessmentId: null,
    quoteId: null,
    jobId: null,
    convertedAt: null,
    archivedAt: null,
    source: "contact_form",
    history: [{ at: today, text: "Request created from contact form" }],
    createdAt: now,
    updatedAt: now,
  };

  return {
    matchedCustomerId: existing?.id ?? null,
    customer,
    createdCustomer,
    createdSite,
    request,
  };
}
