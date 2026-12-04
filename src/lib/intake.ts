/** In-app intake → customer + unassigned job on Dispatch. */

import {
  createId,
  emptyCustomer,
  emptySite,
  formatPhone,
  getCustomersSnapshot,
  suggestedTagsFor,
  upsertCustomer,
  type Customer,
  type CustomerType,
  type SiteKind,
} from "@/lib/customers";
import {
  emptyJob,
  sortOrderForStartTime,
  todayIsoDate,
  upsertJob,
  type Job,
  type JobPriority,
} from "@/lib/schedule";
import { getSettingsSnapshot } from "@/lib/settings";

export type IntakeMode = "chat" | "form";

export type IntakeDraft = {
  companyName: string;
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  customerType: CustomerType;
  siteName: string;
  line1: string;
  line2: string;
  city: string;
  state: string;
  zip: string;
  accessNotes: string;
  service: string;
  title: string;
  notes: string;
  priority: JobPriority;
  date: string;
  startTime: string;
  durationMinutes: number;
  /** Existing customer match when phone/email hits. */
  matchedCustomerId: string | null;
};

export type IntakeChatRole = "assistant" | "user" | "system";

export type IntakeChatMessage = {
  id: string;
  role: IntakeChatRole;
  body: string;
  createdAt: string;
};

export type IntakeCommitResult = {
  customer: Customer;
  job: Job;
  createdCustomer: boolean;
};

const SERVICE_HINTS: { pattern: RegExp; service: string; duration: number }[] = [
  { pattern: /\bhvac\b|\bair\s*condition|\bac\b|\bfurnace\b|\bthermostat\b/i, service: "HVAC", duration: 90 },
  { pattern: /\birrigat|\bsprinkler|\bvalve\b/i, service: "Irrigation", duration: 90 },
  { pattern: /\blawn\b|\bmow\b|\bedg(e|ing)\b|\bturf\b/i, service: "Lawn Care", duration: 60 },
  { pattern: /\bclean(?:ing)?\b|\bjanitor|\bcustodial\b/i, service: "Cleaning", duration: 90 },
  { pattern: /\belectric|\boutlet\b|\bpanel\b|\bwiring\b/i, service: "Electrical", duration: 90 },
  { pattern: /\bplumb|\bleak\b|\bdrain\b|\btoilet\b|\bwater\s*heater\b/i, service: "Plumbing", duration: 90 },
  { pattern: /\bfacilit(?:y|ies)\b|\bpunch\s*list\b|\bmaintenance\b/i, service: "Facilities", duration: 120 },
  { pattern: /\bassess(?:ment)?\b|\binspect/i, service: "Assessment", duration: 60 },
];

export function emptyIntakeDraft(partial?: Partial<IntakeDraft>): IntakeDraft {
  return {
    companyName: "",
    firstName: "",
    lastName: "",
    phone: "",
    email: "",
    customerType: "commercial",
    siteName: "",
    line1: "",
    line2: "",
    city: "",
    state: "CA",
    zip: "",
    accessNotes: "",
    service: "",
    title: "",
    notes: "",
    priority: "normal",
    date: todayIsoDate(),
    startTime: "09:00",
    durationMinutes: 60,
    matchedCustomerId: null,
    ...partial,
  };
}

export function intakeGreeting(): IntakeChatMessage {
  return {
    id: createId("msg"),
    role: "assistant",
    body: "Drop the service request in plain language — who called, where, what’s broken, and how urgent. I’ll draft the customer and job; you review before it hits Dispatch.",
    createdAt: new Date().toISOString(),
  };
}

function digitsPhone(raw: string): string {
  return raw.replace(/\D/g, "");
}

function extractPhone(text: string): string | null {
  const match = text.match(
    /(?:\+?1[-.\s]?)?(?:\(?\d{3}\)?[-.\s]?)\d{3}[-.\s]?\d{4}\b/,
  );
  if (!match) return null;
  return formatPhone(match[0]);
}

function extractEmail(text: string): string | null {
  const match = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  return match ? match[0].toLowerCase() : null;
}

function extractZip(text: string): string | null {
  const match = text.match(/\b(\d{5})(?:-\d{4})?\b/);
  return match ? match[1]! : null;
}

function extractPriority(text: string): JobPriority | null {
  if (/\b(emergency|urgent|asap|right\s*away|immediately)\b/i.test(text)) {
    return "urgent";
  }
  if (/\b(today|high\s*priority|priority|soon)\b/i.test(text)) {
    return "high";
  }
  if (/\b(whenever|flexible|low\s*priority|no\s*rush)\b/i.test(text)) {
    return "normal";
  }
  return null;
}

function extractService(text: string): { service: string; duration: number } | null {
  for (const hint of SERVICE_HINTS) {
    if (hint.pattern.test(text)) {
      return { service: hint.service, duration: hint.duration };
    }
  }
  return null;
}

function extractAddress(text: string): Partial<IntakeDraft> | null {
  // e.g. 900 Market St, San Francisco, CA 94102
  const full = text.match(
    /\b(\d{1,6}\s+[A-Za-z0-9.'\- ]+?(?:St|Street|Ave|Avenue|Blvd|Boulevard|Rd|Road|Dr|Drive|Way|Ln|Lane|Ct|Court|Pl|Place|Pkwy|Parkway)\.?)\s*,\s*([A-Za-z .'-]+)\s*,\s*([A-Z]{2})\s+(\d{5})(?:-\d{4})?\b/i,
  );
  if (full) {
    return {
      line1: full[1]!.replace(/\s+/g, " ").trim(),
      city: full[2]!.trim(),
      state: full[3]!.toUpperCase(),
      zip: full[4]!,
    };
  }

  const short = text.match(
    /\bat\s+(\d{1,6}\s+[A-Za-z0-9.'\- ]+?(?:St|Street|Ave|Avenue|Blvd|Boulevard|Rd|Road|Dr|Drive|Way|Ln|Lane|Ct|Court|Pl|Place))\b/i,
  );
  if (short) {
    return { line1: short[1]!.replace(/\s+/g, " ").trim() };
  }
  return null;
}

function extractPeople(text: string): Partial<IntakeDraft> {
  const patch: Partial<IntakeDraft> = {};

  const company =
    text.match(
      /\b(?:for|from|at|with)\s+([A-Z][A-Za-z0-9&.'\- ]{1,40}(?:LLC|Inc|Co|Corp|Partners|Facilities|Property|Properties|HVAC|Plumbing)?)\b/,
    ) ||
    text.match(
      /\b([A-Z][A-Za-z0-9&.'\-]+(?:\s+[A-Z][A-Za-z0-9&.'\-]+){0,3}\s+(?:LLC|Inc|Co|Corp|Partners|Facilities))\b/,
    );
  if (company) {
    patch.companyName = company[1]!.trim();
    patch.customerType = "commercial";
  }

  const named = text.match(
    /\b(?:caller|contact|customer|client|from)?\s*(?:is\s+)?([A-Z][a-z]+)\s+([A-Z][a-z]+)\b/,
  );
  if (named && !/^(San|Los|New|North|South|East|West)\b/.test(named[1]!)) {
    patch.firstName = named[1]!;
    patch.lastName = named[2]!;
  }

  const residential = /\b(homeowner|residential|home\s*owner|resident)\b/i.test(
    text,
  );
  if (residential) patch.customerType = "residential";

  return patch;
}

function inferTitle(draft: IntakeDraft, raw: string): string {
  if (draft.title.trim()) return draft.title;
  if (draft.service.trim()) {
    const urgency =
      draft.priority === "urgent"
        ? "Urgent "
        : draft.priority === "high"
          ? "Priority "
          : "";
    return `${urgency}${draft.service} request`.trim();
  }
  const clipped = raw.replace(/\s+/g, " ").trim().slice(0, 64);
  return clipped || "Intake service request";
}

export function findMatchingCustomer(draft: IntakeDraft): Customer | null {
  const { customers } = getCustomersSnapshot();
  const phoneDigits = digitsPhone(draft.phone);
  const email = draft.email.trim().toLowerCase();

  for (const customer of customers) {
    if (customer.archived) continue;
    if (phoneDigits.length >= 10) {
      const theirs = digitsPhone(customer.phone);
      if (theirs && theirs.slice(-10) === phoneDigits.slice(-10)) return customer;
    }
    if (email && customer.email.trim().toLowerCase() === email) return customer;
  }
  return null;
}

/** Merge heuristic extraction from a freeform utterance into the draft. */
export function extractIntakePatch(
  text: string,
  current: IntakeDraft,
): IntakeDraft {
  const patch: Partial<IntakeDraft> = {
    ...extractPeople(text),
    ...(extractAddress(text) ?? {}),
  };

  const phone = extractPhone(text);
  if (phone) patch.phone = phone;

  const email = extractEmail(text);
  if (email) patch.email = email;

  const zip = extractZip(text);
  if (zip && !patch.zip) patch.zip = zip;

  const priority = extractPriority(text);
  if (priority) patch.priority = priority;

  const service = extractService(text);
  if (service) {
    patch.service = service.service;
    patch.durationMinutes = service.duration;
  }

  // Capture leftover as notes if still empty or append snippet.
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (cleaned) {
    patch.notes = current.notes
      ? current.notes.includes(cleaned)
        ? current.notes
        : `${current.notes}\n${cleaned}`
      : cleaned;
  }

  const next = { ...current, ...patch };
  next.title = inferTitle(next, cleaned);
  if (!next.siteName.trim()) {
    next.siteName =
      next.customerType === "commercial"
        ? next.companyName.trim() || "Primary site"
        : "Residence";
  }

  const match = findMatchingCustomer(next);
  next.matchedCustomerId = match?.id ?? null;
  if (match) {
    if (!next.companyName.trim()) next.companyName = match.companyName;
    if (!next.firstName.trim()) next.firstName = match.firstName;
    if (!next.lastName.trim()) next.lastName = match.lastName;
    if (!next.phone.trim()) next.phone = match.phone;
    if (!next.email.trim()) next.email = match.email;
    next.customerType = match.customerType;
  }

  return next;
}

export function intakeMissingFields(draft: IntakeDraft): string[] {
  const missing: string[] = [];
  const hasPerson =
    Boolean(draft.firstName.trim() && draft.lastName.trim()) ||
    Boolean(draft.companyName.trim());
  if (!hasPerson) missing.push("who the customer is (name or company)");
  if (!draft.phone.trim() && !draft.email.trim()) {
    missing.push("a phone or email");
  }
  if (!draft.line1.trim()) missing.push("a service address");
  if (!draft.service.trim() && !draft.title.trim()) {
    missing.push("what service they need");
  }
  return missing;
}

export function intakeDraftReady(draft: IntakeDraft): boolean {
  return intakeMissingFields(draft).length === 0;
}

export function assistantReplyForDraft(
  draft: IntakeDraft,
  justExtracted: boolean,
): string {
  const missing = intakeMissingFields(draft);
  if (missing.length === 0) {
    const who =
      draft.companyName.trim() ||
      `${draft.firstName} ${draft.lastName}`.trim() ||
      "Customer";
    const where = [draft.line1, draft.city].filter(Boolean).join(", ");
    const matchNote = draft.matchedCustomerId
      ? " Matched an existing customer."
      : " Will create a new customer.";
    return `Draft looks ready for handoff.${matchNote} ${who} · ${draft.service || draft.title} · ${where || "site TBD"} · ${draft.priority} priority. Review the card, then send to Dispatch (unassigned pool).`;
  }

  if (!justExtracted) {
    return `Still need ${missing.join(", ")}.`;
  }

  const got: string[] = [];
  if (draft.service) got.push(draft.service);
  if (draft.line1) got.push(draft.line1);
  if (draft.phone) got.push(draft.phone);
  if (draft.firstName || draft.companyName) {
    got.push(draft.companyName || `${draft.firstName} ${draft.lastName}`.trim());
  }

  const gotLine = got.length ? `Got it — ${got.slice(0, 3).join(" · ")}. ` : "";
  return `${gotLine}Need ${missing.join(", ")} before we can hand off to Dispatch.`;
}

export function applyChatTurn(
  draft: IntakeDraft,
  userText: string,
): { draft: IntakeDraft; reply: string } {
  const next = extractIntakePatch(userText, draft);
  const reply = assistantReplyForDraft(next, true);
  return { draft: next, reply };
}

function siteKindFor(type: CustomerType): SiteKind {
  return type === "commercial" ? "commercial" : "residence";
}

/** Persist customer + unassigned job for today’s Dispatch pool. */
export function commitIntakeDraft(draft: IntakeDraft): IntakeCommitResult {
  const industries = getSettingsSnapshot().industries;
  const now = new Date().toISOString();
  const match = draft.matchedCustomerId
    ? getCustomersSnapshot().customers.find((c) => c.id === draft.matchedCustomerId)
    : findMatchingCustomer(draft);

  let customer: Customer;
  let createdCustomer = false;

  let preferredSiteId: string | null = null;

  if (match) {
    const existingSite =
      match.sites.find((s) => s.isPrimary) ?? match.sites[0] ?? null;

    const needsNewSite =
      Boolean(draft.line1.trim()) &&
      (!existingSite ||
        draft.line1.trim().toLowerCase() !==
          existingSite.line1.trim().toLowerCase());

    let sites = match.sites;

    if (needsNewSite || match.sites.length === 0) {
      const fresh = emptySite({
        isBilling: match.sites.length === 0,
        isPrimary: true,
        kind: siteKindFor(match.customerType),
      });
      fresh.name = draft.siteName.trim() || draft.line1.trim() || "Intake site";
      fresh.line1 = draft.line1.trim() || existingSite?.line1 || "";
      fresh.line2 = draft.line2.trim() || existingSite?.line2 || "";
      fresh.city = draft.city.trim() || existingSite?.city || "";
      fresh.state = draft.state.trim() || existingSite?.state || "CA";
      fresh.zip = draft.zip.trim() || existingSite?.zip || "";
      fresh.accessNotes =
        draft.accessNotes.trim() || existingSite?.accessNotes || "";
      sites =
        match.sites.length === 0
          ? [{ ...fresh, isBilling: true, isPrimary: true }]
          : [
              { ...fresh, isPrimary: true },
              ...match.sites.map((s) => ({ ...s, isPrimary: false })),
            ];
      preferredSiteId = fresh.id;
    } else if (
      existingSite &&
      draft.accessNotes.trim() &&
      !existingSite.accessNotes.trim()
    ) {
      sites = match.sites.map((s) =>
        s.id === existingSite.id
          ? { ...s, accessNotes: draft.accessNotes.trim() }
          : s,
      );
      preferredSiteId = existingSite.id;
    } else {
      preferredSiteId = existingSite?.id ?? null;
    }

    customer = {
      ...match,
      phone: draft.phone.trim() || match.phone,
      email: draft.email.trim() || match.email,
      hasJob: true,
      nextVisitAt: draft.date,
      sites,
      updatedAt: now,
      notes: draft.notes.trim()
        ? [
            {
              id: createId("note"),
              body: `Intake: ${draft.notes.trim()}`,
              createdAt: now,
              scope: "customer" as const,
              siteId: null,
            },
            ...match.notes,
          ]
        : match.notes,
    };
    upsertCustomer(customer);
  } else {
    createdCustomer = true;
    customer = emptyCustomer(industries);
    customer.companyName = draft.companyName.trim();
    customer.firstName = draft.firstName.trim();
    customer.lastName = draft.lastName.trim();
    customer.phone = formatPhone(draft.phone.trim());
    customer.email = draft.email.trim().toLowerCase();
    customer.customerType = draft.customerType;
    customer.deliveryPreference =
      draft.customerType === "commercial" ? "email" : "text";
    customer.tags = [
      ...suggestedTagsFor(draft.customerType, industries),
      "Intake",
    ];
    customer.hasJob = true;
    customer.nextVisitAt = draft.date;
    customer.createdAt = now;
    customer.updatedAt = now;

    const site = emptySite({
      isBilling: true,
      isPrimary: true,
      kind: siteKindFor(draft.customerType),
    });
    site.name =
      draft.siteName.trim() ||
      draft.companyName.trim() ||
      (draft.customerType === "residential" ? "Residence" : "Primary site");
    site.line1 = draft.line1.trim();
    site.line2 = draft.line2.trim();
    site.city = draft.city.trim();
    site.state = draft.state.trim() || "CA";
    site.zip = draft.zip.trim();
    site.accessNotes = draft.accessNotes.trim();
    customer.sites = [site];

    if (draft.notes.trim()) {
      customer.notes = [
        {
          id: createId("note"),
          body: `Intake: ${draft.notes.trim()}`,
          createdAt: now,
          scope: "customer",
          siteId: null,
        },
      ];
    }

    upsertCustomer(customer);
    preferredSiteId =
      customer.sites.find((s) => s.isPrimary)?.id ??
      customer.sites[0]?.id ??
      null;
  }

  const site =
    customer.sites.find((s) => s.id === preferredSiteId) ??
    customer.sites.find((s) => s.isPrimary) ??
    customer.sites[0] ??
    null;
  const address = site
    ? [site.line1, site.city, site.state, site.zip].filter(Boolean).join(", ")
    : draft.line1;

  const title =
    draft.title.trim() ||
    inferTitle(draft, draft.notes) ||
    "Intake service request";
  const service = draft.service.trim() || title;

  const job = emptyJob({
    kind: "job",
    title,
    service,
    customerId: customer.id,
    siteId: site?.id ?? null,
    address,
    crewId: null,
    assigneeId: null,
    date: draft.date || todayIsoDate(),
    startTime: draft.startTime || "09:00",
    durationMinutes: draft.durationMinutes || 60,
    status: "scheduled",
    priority: draft.priority,
    onDemand: draft.priority === "urgent" || draft.priority === "high",
    notes: draft.notes.trim(),
    accessNotes: draft.accessNotes.trim() || site?.accessNotes || "",
    internalNotes: "Created via Intake · awaiting human assign on Dispatch",
    sortOrder: sortOrderForStartTime(
      draft.date || todayIsoDate(),
      draft.startTime || "09:00",
    ),
  });

  upsertJob(job);

  return { customer, job, createdCustomer };
}
