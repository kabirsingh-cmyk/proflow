import {
  getWorkspaceState,
  subscribeWorkspace,
  workspaceSaveSettings,
} from "@/lib/workspace/store";

import type { Industry } from "@/lib/industries";
import {
  DEFAULT_INVOICE_FOLLOWUPS,
  DEFAULT_QUOTE_FOLLOWUPS,
  normalizeFollowUpAutomations,
  normalizeVisitReminderDaysBefore,
  type FollowUpAutomation,
} from "@/lib/automations";
import {
  DEFAULT_PARTS_MARKUP_TIERS,
  normalizePartsMarkupTiers,
  type PartsMarkupTier,
} from "@/lib/parts-markup";
import {
  normalizeQuoteFeePackLines,
  type QuoteFeePackLine,
} from "@/lib/quote-fee-pack";

export type { PartsMarkupTier } from "@/lib/parts-markup";
export type { FollowUpAutomation } from "@/lib/automations";
export type { QuoteFeePackLine } from "@/lib/quote-fee-pack";
export {
  DEFAULT_PARTS_MARKUP_TIERS,
  createPartsMarkupTierId,
  formatTierBand,
  normalizePartsMarkupTiers,
  sellFromPartsMarkup,
  tierForCost,
} from "@/lib/parts-markup";
export {
  STARTER_QUOTE_FEE_PACK_LINES,
  createQuoteFeePackLineId,
  emptyQuoteFeePackLine,
  normalizeQuoteFeePackLines,
  pricedQuoteFeePackLines,
  zeroRateQuoteFeePackLines,
} from "@/lib/quote-fee-pack";

export type MapsApp = "google" | "apple";
export type PaymentTerms = "upon_receipt" | "net_7" | "net_15" | "net_30" | "custom";
export type DriveBuffer = "none" | "25" | "50";
export type TipMode = "off" | "suggested" | "custom_only";
export type OverdueAt =
  | "12:00"
  | "13:00"
  | "14:00"
  | "15:00"
  | "16:00"
  | "17:00"
  | "18:00"
  | "19:00"
  | "20:00"
  | "21:00"
  | "22:00"
  | "23:00"
  | "midnight";

export type LicenseEntry = {
  id: string;
  name: string;
  number: string;
  expires: string;
  details: string;
};

export type WorkspaceSettings = {
  // My Profile
  ownerName: string;
  ownerEmail: string;
  ownerPhone: string;
  ownerPhotoDataUrl: string | null;
  mapsApp: MapsApp;
  smsNotifications: boolean;
  pushNotifications: boolean;

  // Business profile
  businessName: string;
  businessAddress: string;
  businessPhone: string;
  businessEmail: string;
  website: string;
  logoDataUrl: string | null;

  // Industries
  industries: Industry[];

  // Licenses
  licenses: LicenseEntry[];

  // Contact form
  contactFormEnabled: boolean;
  contactFormSlug: string;
  contactFormButtonColor: string;
  contactFormServicesShown: number;
  contactFormServicesTotal: number;
  contactFormLeadsReceived: number;

  // Invoice settings
  /**
   * Hourly labor rate for time & materials invoices, in cents. Null until
   * the shop sets it — T&M invoices with labor are blocked until then
   * (no silent default rate). Customers can override it.
   */
  laborRateCents: number | null;
  paymentTerms: PaymentTerms;
  customDueDays: number;
  nextInvoiceNumber: number;
  lateFeeEnabled: boolean;
  lateFeePercent: number;
  lateFeeGraceDays: number;
  showOverdueToCustomers: boolean;
  requireRatingBeforePay: boolean;
  tipMode: TipMode;

  // Quote terms
  quoteTerms: string;

  /**
   * Org fee pack — reusable quote lines (Labor / Travel / Fuel / Processing).
   * Not stamped onto new quotes; one-click add from the quote draft.
   */
  quoteFeePackLines: QuoteFeePackLine[];


  // Scheduling
  timezone: string;
  overdueAt: OverdueAt;
  driveTimeBuffer: DriveBuffer;
  autoOptimizeRoutes: boolean;
  showUpcomingVisitsOnCustomerPages: boolean;

  // Customer messages
  proflowSendsCustomerMessages: boolean;
  messageTemplatesTotal: number;
  messageTemplatesCustomized: number;
  /** Transactional notify bus — per-event toggles (mock/console until Resend/Twilio). */
  notifyVisitReminder: boolean;
  notifyEnRoute: boolean;
  notifyInvoiceDue: boolean;

  /**
   * Productized Automations (Jobber-style follow-up rules). Feeds Exception
   * propose stages + default Confirm copy — not a second approvals inbox.
   */
  quoteFollowupAutomations: FollowUpAutomation[];
  invoiceFollowupAutomations: FollowUpAutomation[];
  /** 0 = day-of visit reminder; 1–14 = days before the visit date. */
  visitReminderDaysBefore: number;

  // Materials
  materialsCount: number;

  /**
   * Parts rate card — tiered markup on cost → suggested sell (item page +
   * catalogize). Org-scoped; shop-editable in Business settings.
   */
  partsMarkupEnabled: boolean;
  partsMarkupTiers: PartsMarkupTier[];

  /**
   * #6 target gross margin on price-book sell (basis points).
   * Null → app default 4000 (40%). Stored in organizations.settings JSON.
   */
  targetMarginBps: number | null;

  // Payments
  stripeConnected: boolean;
  venmoEnabled: boolean;
  venmoUsername: string;
  cashAppEnabled: boolean;
  cashAppTag: string;
  paypalEnabled: boolean;
  paypalHandle: string;

  // Meta
  howItWorksDismissed: boolean;
  /**
   * Jobber-style first-run wizard. Existing orgs / demo / join-invite default
   * complete; only freshly bootstrapped owner orgs start false.
   */
  onboardingComplete: boolean;
  updatedAt: string | null;
};

export const SETTINGS_STORAGE_KEY = "proflow.settings.v1";
export const SETTINGS_CHANGE_EVENT = "proflow-settings-change";

export const TIMEZONE_OPTIONS = [
  "America/Los_Angeles",
  "America/Denver",
  "America/Chicago",
  "America/New_York",
  "America/Phoenix",
  "America/Anchorage",
  "Pacific/Honolulu",
  "UTC",
] as const;

export const OVERDUE_AT_OPTIONS: { value: OverdueAt; label: string }[] = [
  { value: "12:00", label: "12:00 PM" },
  { value: "13:00", label: "1:00 PM" },
  { value: "14:00", label: "2:00 PM" },
  { value: "15:00", label: "3:00 PM" },
  { value: "16:00", label: "4:00 PM" },
  { value: "17:00", label: "5:00 PM" },
  { value: "18:00", label: "6:00 PM" },
  { value: "19:00", label: "7:00 PM" },
  { value: "20:00", label: "8:00 PM" },
  { value: "21:00", label: "9:00 PM (default)" },
  { value: "22:00", label: "10:00 PM" },
  { value: "23:00", label: "11:00 PM" },
  { value: "midnight", label: "Midnight" },
];

export const DEFAULT_SETTINGS: WorkspaceSettings = {
  ownerName: "Greg Edwards",
  ownerEmail: "greg@edwardshvac.demo",
  ownerPhone: "(415) 555-0142",
  ownerPhotoDataUrl: null,
  mapsApp: "google",
  smsNotifications: true,
  pushNotifications: false,

  businessName: "Edwards Commercial HVAC",
  businessAddress: "1840 Industrial Blvd, Oakland, CA 94607",
  businessPhone: "(510) 555-0198",
  businessEmail: "hello@edwardshvac.demo",
  website: "https://edwardshvac.demo",
  logoDataUrl: null,

  industries: ["HVAC"],

  licenses: [
    {
      id: "lic-1",
      name: "C-20 HVAC contractor license",
      number: "C20-88421",
      expires: "2027-06-30",
      details: "State of California · GL $2M / $4M aggregate",
    },
  ],

  contactFormEnabled: false,
  contactFormSlug: "edwards-hvac",
  contactFormButtonColor: "#18181B",
  contactFormServicesShown: 5,
  contactFormServicesTotal: 6,
  contactFormLeadsReceived: 2,

  laborRateCents: null,
  paymentTerms: "net_7",
  customDueDays: 45,
  nextInvoiceNumber: 321,
  lateFeeEnabled: false,
  lateFeePercent: 8,
  lateFeeGraceDays: 0,
  showOverdueToCustomers: true,
  requireRatingBeforePay: false,
  tipMode: "suggested",

  quoteTerms:
    "This quote is valid for 30 days. Work begins after written acceptance. Customer is responsible for rooftop/mechanical-room access, badges, and any required permits unless otherwise noted.",

  quoteFeePackLines: [],

  timezone: "America/Los_Angeles",

  overdueAt: "21:00",
  driveTimeBuffer: "25",
  autoOptimizeRoutes: false,
  showUpcomingVisitsOnCustomerPages: true,

  proflowSendsCustomerMessages: true,
  messageTemplatesTotal: 8,
  messageTemplatesCustomized: 1,
  notifyVisitReminder: true,
  notifyEnRoute: true,
  notifyInvoiceDue: true,

  quoteFollowupAutomations: DEFAULT_QUOTE_FOLLOWUPS.map((r) => ({ ...r })),
  invoiceFollowupAutomations: DEFAULT_INVOICE_FOLLOWUPS.map((r) => ({ ...r })),
  visitReminderDaysBefore: 0,

  materialsCount: 7,

  partsMarkupEnabled: true,
  partsMarkupTiers: DEFAULT_PARTS_MARKUP_TIERS.map((t) => ({ ...t })),
  targetMarginBps: null,

  stripeConnected: true,
  venmoEnabled: true,
  venmoUsername: "edwards-hvac",
  cashAppEnabled: true,
  cashAppTag: "EdwardsHVAC",
  paypalEnabled: true,
  paypalHandle: "edwardshvac",

  howItWorksDismissed: false,
  onboardingComplete: true,
  updatedAt: null,
};

/** Fresh owner org — no Edwards demo bleed, wizard still open. */
export function blankWorkspaceSettings(
  partial: Partial<WorkspaceSettings> = {},
): WorkspaceSettings {
  return {
    ...DEFAULT_SETTINGS,
    ownerName: "",
    ownerEmail: "",
    ownerPhone: "",
    ownerPhotoDataUrl: null,
    businessName: "",
    businessAddress: "",
    businessPhone: "",
    businessEmail: "",
    website: "",
    logoDataUrl: null,
    industries: [],
    licenses: [],
    contactFormEnabled: false,
    contactFormSlug: "jobsflow",
    contactFormButtonColor: "#0c1f1c",
    contactFormServicesShown: 0,
    contactFormServicesTotal: 0,
    contactFormLeadsReceived: 0,
    nextInvoiceNumber: 1001,
    stripeConnected: false,
    venmoEnabled: false,
    venmoUsername: "",
    cashAppEnabled: false,
    cashAppTag: "",
    paypalEnabled: false,
    paypalHandle: "",
    howItWorksDismissed: false,
    onboardingComplete: false,
    updatedAt: new Date().toISOString(),
    ...partial,
  };
}

function parseSettings(raw: string | null): WorkspaceSettings {
  if (!raw) return DEFAULT_SETTINGS;
  try {
    const parsed = JSON.parse(raw) as Partial<WorkspaceSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      industries: parsed.industries ?? DEFAULT_SETTINGS.industries,
      licenses: parsed.licenses ?? DEFAULT_SETTINGS.licenses,
      partsMarkupEnabled:
        typeof parsed.partsMarkupEnabled === "boolean"
          ? parsed.partsMarkupEnabled
          : DEFAULT_SETTINGS.partsMarkupEnabled,
      partsMarkupTiers: normalizePartsMarkupTiers(parsed.partsMarkupTiers),
      targetMarginBps: parseTargetMarginBps(parsed.targetMarginBps),
      quoteFeePackLines: normalizeQuoteFeePackLines(parsed.quoteFeePackLines),
      quoteFollowupAutomations: normalizeFollowUpAutomations(
        parsed.quoteFollowupAutomations,
        "quote",
      ),
      invoiceFollowupAutomations: normalizeFollowUpAutomations(
        parsed.invoiceFollowupAutomations,
        "invoice",
      ),
      visitReminderDaysBefore: normalizeVisitReminderDaysBefore(
        parsed.visitReminderDaysBefore,
      ),
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

/** A usable hourly rate in cents, or null. */
export function parseLaborRateCents(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value > 0
    ? value
    : null;
}

/** Target margin in basis points, or null (use default). */
export function parseTargetMarginBps(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const n = Math.round(value);
  if (n < 500 || n > 9000) return null;
  return n;
}

export function getSettingsSnapshot(): WorkspaceSettings {
  if (typeof window === "undefined") return DEFAULT_SETTINGS;
  const ws = getWorkspaceState();
  if (ws.ready) return ws.settings;
  return DEFAULT_SETTINGS;
}

export function getServerSettingsSnapshot(): WorkspaceSettings {
  return DEFAULT_SETTINGS;
}

export function subscribeSettings(onStoreChange: () => void): () => void {
  return subscribeWorkspace(onStoreChange);
}

export function saveSettings(
  patch: Partial<WorkspaceSettings>,
): WorkspaceSettings {
  const current = getSettingsSnapshot();
  const next: WorkspaceSettings = {
    ...current,
    ...patch,
    updatedAt: new Date().toISOString(),
  };
  workspaceSaveSettings(next);
  return next;
}

export function normalizeWebsite(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return "";
  try {
    const withProtocol = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;
    const url = new URL(withProtocol);
    [
      "fbclid",
      "gclid",
      "utm_source",
      "utm_medium",
      "utm_campaign",
      "utm_term",
      "utm_content",
    ].forEach((key) => url.searchParams.delete(key));
    const query = url.searchParams.toString();
    return `${url.origin}${url.pathname}${query ? `?${query}` : ""}${url.hash}`;
  } catch {
    return trimmed;
  }
}

export function formatSavedAt(iso: string | null): string {
  if (!iso) return "Not saved yet";
  try {
    return new Intl.DateTimeFormat("en-US", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "America/Los_Angeles",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function initialsFromName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "PF";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ""}${parts[1][0] ?? ""}`.toUpperCase();
}

export function createLicenseId(): string {
  return `lic-${Math.random().toString(36).slice(2, 9)}`;
}

export function readImageAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("Could not read file"));
    };
    reader.onerror = () => reject(new Error("Could not read file"));
    reader.readAsDataURL(file);
  });
}
