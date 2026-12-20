import {
  displayName,
  emptyCustomer,
  emptySite,
  upsertCustomer,
  type Customer,
} from "@/lib/customers";
import {
  emptyJob,
  todayIsoDate,
  upsertJob,
  type Job,
} from "@/lib/schedule";
import {
  blankWorkspaceSettings,
  getSettingsSnapshot,
  saveSettings,
  type WorkspaceSettings,
} from "@/lib/settings";
import { type WorkspaceState } from "@/lib/workspace/store";

export type OnboardingStepId = "company" | "team" | "firstWork" | "done";

export const ONBOARDING_STEPS: {
  id: OnboardingStepId;
  label: string;
}[] = [
  { id: "company", label: "Company" },
  { id: "team", label: "Team" },
  { id: "firstWork", label: "First job" },
  { id: "done", label: "Day board" },
];

export function needsOnboarding(workspace: WorkspaceState): boolean {
  if (!workspace.ready || !workspace.orgId) return false;
  if (workspace.portalOnly || workspace.supportActive) return false;
  const role = workspace.membershipRole;
  if (role !== "owner" && role !== "admin") return false;
  return workspace.settings.onboardingComplete === false;
}

export function markOnboardingComplete(
  patch: Partial<WorkspaceSettings> = {},
): WorkspaceSettings {
  return saveSettings({
    ...patch,
    onboardingComplete: true,
  });
}

export function saveCompanyStep(input: {
  businessName: string;
  businessPhone: string;
  businessAddress: string;
  ownerName: string;
  /** Hourly labor rate as typed, in dollars. */
  laborRate: string;
}): WorkspaceSettings {
  const name = input.businessName.trim();
  if (!name) {
    throw new Error("Company name is required");
  }
  const laborRateCents = Math.round(
    Number(input.laborRate.trim().replace(/^\$/, "")) * 100,
  );
  if (!Number.isFinite(laborRateCents) || laborRateCents <= 0 || laborRateCents > 1_000_000) {
    throw new Error("Enter your hourly labor rate, like 125");
  }
  return saveSettings({
    laborRateCents,
    businessName: name,
    businessPhone: input.businessPhone.trim(),
    businessAddress: input.businessAddress.trim(),
    ownerName: input.ownerName.trim(),
  });
}

/** Minimal sample so the day board isn't empty after "Try a demo job". */
export function seedOnboardingDemoJob(): { customer: Customer; job: Job } {
  const settings = getSettingsSnapshot();
  const customer = emptyCustomer(settings.industries);
  customer.customerType = "commercial";
  customer.companyName = "Harbor View Offices";
  customer.firstName = "Maya";
  customer.lastName = "Chen";
  customer.phone = "(415) 555-0188";
  customer.email = "maya@harborview.demo";
  customer.hasJob = true;
  customer.sites = [
    emptySite({
      isBilling: true,
      isPrimary: true,
      kind: "commercial",
    }),
  ];
  customer.sites[0]!.name = "Main lobby";
  customer.sites[0]!.line1 = "88 Embarcadero";
  customer.sites[0]!.city = "San Francisco";
  customer.sites[0]!.state = "CA";
  customer.sites[0]!.zip = "94105";

  upsertCustomer(customer);

  const site = customer.sites[0]!;
  const job = emptyJob({
    title: "Rooftop RTU checkup",
    service: "Preventive maintenance",
    customerId: customer.id,
    siteId: site.id,
    address: `${site.line1}, ${site.city}, ${site.state} ${site.zip}`,
    date: todayIsoDate(settings.timezone),
    startTime: "10:00",
    durationMinutes: 90,
    notes: "Demo job from first-run onboarding — edit or delete anytime.",
    lat: site.lat,
    lng: site.lng,
  });
  upsertJob(job);

  return { customer, job };
}

export function createFirstCustomerAndJob(input: {
  companyOrName: string;
  phone: string;
  email: string;
  jobTitle: string;
  addressLine?: string;
}): { customer: Customer; job: Job } {
  const label = input.companyOrName.trim();
  if (!label) throw new Error("Customer name is required");
  const title = input.jobTitle.trim() || "Service visit";
  const settings = getSettingsSnapshot();

  const parts = label.split(/\s+/);
  const looksLikePerson = parts.length >= 2 && !label.includes(",");
  const customer = emptyCustomer(settings.industries);
  if (looksLikePerson) {
    customer.customerType = "residential";
    customer.firstName = parts[0] ?? "";
    customer.lastName = parts.slice(1).join(" ");
    customer.companyName = "";
  } else {
    customer.customerType = "commercial";
    customer.companyName = label;
    customer.firstName = "";
    customer.lastName = "";
  }
  customer.phone = input.phone.trim();
  customer.email = input.email.trim();
  customer.hasJob = true;
  customer.sites = [
    emptySite({
      isBilling: true,
      isPrimary: true,
      kind: customer.customerType === "commercial" ? "commercial" : "residence",
    }),
  ];
  if (input.addressLine?.trim()) {
    customer.sites[0]!.line1 = input.addressLine.trim();
    customer.sites[0]!.name =
      customer.customerType === "commercial" ? "Primary site" : "Home";
  }

  upsertCustomer(customer);

  const site = customer.sites[0]!;
  const address = [site.line1, site.city, site.state, site.zip]
    .filter(Boolean)
    .join(", ");
  const job = emptyJob({
    title,
    service: title,
    customerId: customer.id,
    siteId: site.id,
    address:
      address ||
      `${displayName(customer)} — add a site address when you have it`,
    date: todayIsoDate(settings.timezone),
    startTime: "09:00",
    durationMinutes: 60,
  });
  upsertJob(job);
  return { customer, job };
}

export function dayBoardPath(): string {
  const tz = getSettingsSnapshot().timezone;
  return `/jobs?view=day&date=${todayIsoDate(tz)}`;
}

export function initialBlankSettingsForOrg(input: {
  businessName: string;
  ownerName?: string;
  ownerEmail?: string;
}): WorkspaceSettings {
  return blankWorkspaceSettings({
    businessName: input.businessName.trim() || "Jobsflow workspace",
    ownerName: input.ownerName?.trim() || "",
    ownerEmail: input.ownerEmail?.trim() || "",
    onboardingComplete: false,
  });
}

/** True when this session should land in the wizard after auth. */
export function shouldEnterOnboardingAfterAuth(
  workspace: WorkspaceState,
  joinedExisting: boolean,
): boolean {
  if (joinedExisting) return false;
  return needsOnboarding(workspace);
}
