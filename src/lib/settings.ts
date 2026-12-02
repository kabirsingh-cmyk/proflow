import type { Industry } from "@/lib/industries";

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
  contactFormShowGoogleReviews: boolean;
  contactFormButtonColor: string;
  contactFormServicesShown: number;
  contactFormServicesTotal: number;
  contactFormLeadsReceived: number;

  // Invoice settings
  paymentTerms: PaymentTerms;
  customDueDays: number;
  nextInvoiceNumber: number;
  lateFeeEnabled: boolean;
  lateFeePercent: number;
  lateFeeGraceDays: number;
  showOverdueToCustomers: boolean;
  requireRatingBeforePay: boolean;
  tipMode: TipMode;
  askGoogleReview: boolean;

  // Quote terms
  quoteTerms: string;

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

  // Materials
  materialsCount: number;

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
  ownerName: "Alex Rivera",
  ownerEmail: "alex@greenlinecrew.com",
  ownerPhone: "(415) 555-0142",
  ownerPhotoDataUrl: null,
  mapsApp: "google",
  smsNotifications: true,
  pushNotifications: false,

  businessName: "Greenline Crew",
  businessAddress: "1840 Mission St, San Francisco, CA 94103",
  businessPhone: "(415) 555-0198",
  businessEmail: "hello@greenlinecrew.com",
  website: "https://greenlinecrew.com",
  logoDataUrl: null,

  industries: ["Lawn Care", "Landscaping"],

  licenses: [
    {
      id: "lic-1",
      name: "General liability insurance",
      number: "GL-44821",
      expires: "2027-06-30",
      details: "Coverage $1M / $2M aggregate",
    },
  ],

  contactFormEnabled: false,
  contactFormSlug: "greenline-crew",
  contactFormShowGoogleReviews: false,
  contactFormButtonColor: "#18181B",
  contactFormServicesShown: 5,
  contactFormServicesTotal: 6,
  contactFormLeadsReceived: 2,

  paymentTerms: "net_7",
  customDueDays: 45,
  nextInvoiceNumber: 320,
  lateFeeEnabled: false,
  lateFeePercent: 8,
  lateFeeGraceDays: 0,
  showOverdueToCustomers: false,
  requireRatingBeforePay: false,
  tipMode: "suggested",
  askGoogleReview: false,

  quoteTerms:
    "This quote is valid for 30 days. Work begins after written acceptance. Customer is responsible for site access and any required permits unless otherwise noted.",

  timezone: "America/Los_Angeles",
  overdueAt: "21:00",
  driveTimeBuffer: "25",
  autoOptimizeRoutes: false,
  showUpcomingVisitsOnCustomerPages: true,

  proflowSendsCustomerMessages: true,
  messageTemplatesTotal: 8,
  messageTemplatesCustomized: 1,

  materialsCount: 7,

  stripeConnected: false,
  venmoEnabled: false,
  venmoUsername: "",
  cashAppEnabled: false,
  cashAppTag: "",
  paypalEnabled: false,
  paypalHandle: "",

  howItWorksDismissed: false,
  updatedAt: null,
};

let cachedRaw: string | null | undefined;
let cachedSettings: WorkspaceSettings = DEFAULT_SETTINGS;

function parseSettings(raw: string | null): WorkspaceSettings {
  if (!raw) return DEFAULT_SETTINGS;
  try {
    const parsed = JSON.parse(raw) as Partial<WorkspaceSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      industries: parsed.industries ?? DEFAULT_SETTINGS.industries,
      licenses: parsed.licenses ?? DEFAULT_SETTINGS.licenses,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function getSettingsSnapshot(): WorkspaceSettings {
  if (typeof window === "undefined") return DEFAULT_SETTINGS;
  const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
  if (raw === cachedRaw) return cachedSettings;
  cachedRaw = raw;
  cachedSettings = parseSettings(raw);
  return cachedSettings;
}

export function getServerSettingsSnapshot(): WorkspaceSettings {
  return DEFAULT_SETTINGS;
}

export function subscribeSettings(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const handle = () => onStoreChange();
  window.addEventListener("storage", handle);
  window.addEventListener(SETTINGS_CHANGE_EVENT, handle);
  return () => {
    window.removeEventListener("storage", handle);
    window.removeEventListener(SETTINGS_CHANGE_EVENT, handle);
  };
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

  if (typeof window !== "undefined") {
    const raw = JSON.stringify(next);
    window.localStorage.setItem(SETTINGS_STORAGE_KEY, raw);
    cachedRaw = raw;
    cachedSettings = next;
    window.dispatchEvent(new Event(SETTINGS_CHANGE_EVENT));
  }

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
