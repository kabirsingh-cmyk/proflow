import { createEntityId } from "@/lib/ids";
import { renderTeamInviteEmail } from "@/lib/notify/email-fields";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import {
  getWorkspaceState,
  subscribeWorkspace,
  workspaceDeleteCrew,
  workspaceDeleteMember,
  workspaceReplaceTeam,
} from "@/lib/workspace/store";
import { membershipAccessForRole } from "@/lib/team-remove";
import { ensureTechStockLocations } from "@/lib/inventory";

/** Team roster, crews, and role stubs — ProBase-parity surface for 5–30 tech crews. */

export type MemberStatus = "active" | "pending" | "deactivated";

export type BuiltInRoleId =
  | "owner"
  | "admin"
  | "manager"
  | "crew_chief"
  | "crew_standard"
  | "crew_limited";

export type PermissionGroup =
  | "jobs"
  | "sales"
  | "customers"
  | "in_job"
  | "money"
  | "reviews"
  | "business"
  | "team";

export type RoleDefinition = {
  id: BuiltInRoleId;
  name: string;
  description: string;
  /** Field roles only act on their own crews; managers/admins/owner act across all. */
  allCrews: boolean;
  protected: boolean;
  permissions: Record<PermissionGroup, string[]>;
};

export type WorkDay = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export type Crew = {
  id: string;
  name: string;
  color: string;
  startLocation: string;
  endLocation: string;
  workStart: string;
  workEnd: string;
  workDays: WorkDay[];
  memberIds: string[];
  createdAt: string;
  updatedAt: string;
  version?: number;
};

export type MemberHomeAddress = {
  line1: string;
  city: string;
  state: string;
  zip: string;
};

export type PreferredContact = "call" | "text" | "email";
export type EmploymentType = "w2" | "1099" | "owner" | "other";
export type EmploymentStatus = "full_time" | "part_time" | "seasonal" | "on_call";
export type PreferredShift = "morning" | "day" | "evening" | "flexible";
export type PayType = "hourly" | "salary" | "piece" | "none";
export type ActivityKind =
  | "joined"
  | "invite_sent"
  | "role_change"
  | "crew_change"
  | "deactivated"
  | "reactivated"
  | "completed_visit"
  | "note"
  | "other";

export type MemberCredential = {
  id: string;
  name: string;
  number: string;
  expires: string;
  details: string;
};

export type MemberActivity = {
  id: string;
  at: string;
  kind: ActivityKind;
  summary: string;
};

export type TeamMember = {
  id: string;
  fullName: string;
  /** Optional workplace title — Lead tech, Dispatcher, etc. */
  title: string;
  email: string;
  phone: string;
  secondaryPhone: string;
  preferredContact: PreferredContact;
  photoDataUrl: string | null;
  homeAddress: MemberHomeAddress;
  /** SMS appointment updates consent (set on join in ProBase). */
  smsOptIn: boolean;
  employeeId: string;
  employmentType: EmploymentType;
  employmentStatus: EmploymentStatus;
  hireDate: string | null;
  skills: string[];
  credentials: MemberCredential[];
  availabilityDays: WorkDay[];
  preferredShift: PreferredShift;
  maxJobsPerDay: number | null;
  payType: PayType;
  /** Cents — hourly rate or annual salary depending on payType. */
  payRateCents: number | null;
  payNotes: string;
  vehicleLabel: string;
  equipmentNotes: string;
  emergencyName: string;
  emergencyPhone: string;
  emergencyRelation: string;
  activity: MemberActivity[];
  roleId: BuiltInRoleId;
  status: MemberStatus;
  crewIds: string[];
  /** Linked Supabase Auth user once invite is accepted. */
  authUserId: string | null;
  invitedAt: string | null;
  joinedAt: string | null;
  notes: string;
  createdAt: string;
  updatedAt: string;
  version?: number;
};

export type TeamState = {
  members: TeamMember[];
  crews: Crew[];
  updatedAt: string | null;
};

export const TEAM_STORAGE_KEY = "proflow.team.v4";
export const TEAM_STORAGE_KEY_LEGACY = "proflow.team.v3";
export const TEAM_STORAGE_KEY_LEGACY_V1 = "proflow.team.v2";
export const TEAM_STORAGE_KEY_LEGACY_V0 = "proflow.team.v1";

export const SKILL_SUGGESTIONS = [
  "HVAC",
  "Electrical",
  "Plumbing",
  "Facilities",
  "Commercial",
  "Residential",
  "Preventive maintenance",
  "Installs",
  "Diagnostics",
  "Dispatch",
] as const;

export const EMPLOYMENT_TYPE_LABELS: Record<EmploymentType, string> = {
  w2: "W-2 employee",
  "1099": "1099 contractor",
  owner: "Owner",
  other: "Other",
};

export const EMPLOYMENT_STATUS_LABELS: Record<EmploymentStatus, string> = {
  full_time: "Full-time",
  part_time: "Part-time",
  seasonal: "Seasonal",
  on_call: "On-call",
};

export const SHIFT_LABELS: Record<PreferredShift, string> = {
  morning: "Morning",
  day: "Day",
  evening: "Evening",
  flexible: "Flexible",
};

export const PAY_TYPE_LABELS: Record<PayType, string> = {
  hourly: "Hourly",
  salary: "Salary",
  piece: "Piece / job",
  none: "Not tracked",
};

export const CONTACT_PREF_LABELS: Record<PreferredContact, string> = {
  call: "Prefers calls",
  text: "Prefers texts",
  email: "Prefers email",
};

export const CREW_COLORS = [
  "#1f7a68",
  "#c45c26",
  "#2f5d9f",
  "#7a4a00",
  "#5b3d8f",
  "#0f5c4c",
  "#8a2f4b",
  "#3d6b2f",
] as const;

export const PERMISSION_GROUP_LABELS: Record<PermissionGroup, string> = {
  jobs: "Jobs & scheduling",
  sales: "Sales pipeline",
  customers: "Customers & sites",
  in_job: "In-job records",
  money: "Money",
  reviews: "Service ratings",
  business: "Business config",
  team: "Team & crews",
};

export const BUILT_IN_ROLES: RoleDefinition[] = [
  {
    id: "owner",
    name: "Owner",
    description: "Full access. Protected — cannot be demoted or deactivated.",
    allCrews: true,
    protected: true,
    permissions: {
      jobs: ["View / edit / create / delete", "Dispatch", "Optimize routes"],
      sales: ["Quotes", "Assessments", "Leads"],
      customers: ["Full customer book", "Contact info", "Sites"],
      in_job: ["Notes", "Photos", "Checklists", "Complete visits"],
      money: ["Invoices", "Payments", "Margins", "Export"],
      reviews: ["View ratings"],
      business: ["Profile", "Payments", "Industries", "Delete business"],
      team: ["Invite", "Roles", "Crews", "Transfer ownership"],
    },
  },
  {
    id: "admin",
    name: "Admin",
    description: "Everything except owner-only protections.",
    allCrews: true,
    protected: false,
    permissions: {
      jobs: ["View / edit / create / delete", "Dispatch", "Optimize routes"],
      sales: ["Quotes", "Assessments", "Leads"],
      customers: ["Full customer book", "Contact info", "Sites"],
      in_job: ["Notes", "Photos", "Checklists", "Complete visits"],
      money: ["Invoices", "Payments", "Margins"],
      reviews: ["View ratings"],
      business: ["Profile", "Payments", "Industries"],
      team: ["Invite", "Roles", "Crews"],
    },
  },
  {
    id: "manager",
    name: "Manager",
    description: "Acts across all crews — catalog, pricing, and money.",
    allCrews: true,
    protected: false,
    permissions: {
      jobs: ["View / edit / create", "Optimize routes"],
      sales: ["Quotes", "Assessments", "Leads"],
      customers: ["Full customer book", "Contact info", "Sites"],
      in_job: ["Notes", "Photos", "Checklists", "Complete visits"],
      money: ["Invoices", "Payments", "Catalog pricing"],
      reviews: ["View ratings"],
      business: ["Service catalog"],
      team: ["View roster", "Assign crews"],
    },
  },
  {
    id: "crew_chief",
    name: "Crew Chief",
    description: "Senior lead for a single crew — edit jobs and manage that crew.",
    allCrews: false,
    protected: false,
    permissions: {
      jobs: ["View / edit own crew", "Complete visits"],
      sales: ["Quotes", "Leads"],
      customers: ["Contact info", "Sites (own crew)"],
      in_job: ["Notes", "Photos", "Checklists"],
      money: ["Send invoice", "Record in-person payment"],
      reviews: ["Send service report"],
      business: [],
      team: ["Manage own crew members"],
    },
  },
  {
    id: "crew_standard",
    name: "Crew Member · Standard",
    description: "Everyday field tech — end-to-end job work without margins.",
    allCrews: false,
    protected: false,
    permissions: {
      jobs: ["View / create own crew", "Complete visits"],
      sales: ["Quotes", "Leads"],
      customers: ["Contact info", "Sites (own crew)"],
      in_job: ["Notes", "Photos", "Checklists"],
      money: ["Send invoice", "Record in-person payment (price only)"],
      reviews: ["Send service report"],
      business: [],
      team: [],
    },
  },
  {
    id: "crew_limited",
    name: "Crew Member · Limited",
    description: "Junior / subcontractor — no customer contact or money.",
    allCrews: false,
    protected: false,
    permissions: {
      jobs: ["View assigned", "Complete visits"],
      sales: ["Create leads"],
      customers: ["Name + address only"],
      in_job: ["Notes", "Photos", "Checklists"],
      money: [],
      reviews: ["Send service report"],
      business: [],
      team: [],
    },
  },
];

const ROLE_BY_ID = Object.fromEntries(
  BUILT_IN_ROLES.map((role) => [role.id, role]),
) as Record<BuiltInRoleId, RoleDefinition>;

function id(prefix: string): string {
  return createEntityId(prefix);
}

export function createId(prefix: string): string {
  return id(prefix);
}

export function roleOf(roleId: BuiltInRoleId): RoleDefinition {
  return ROLE_BY_ID[roleId] ?? ROLE_BY_ID.crew_standard;
}

export function roleLabel(roleId: BuiltInRoleId): string {
  return roleOf(roleId).name;
}

export function memberDisplayName(member: Pick<TeamMember, "fullName" | "email">): string {
  const name = member.fullName.trim();
  return name || member.email || "Unnamed member";
}

export function memberInitials(member: Pick<TeamMember, "fullName" | "email">): string {
  const name = member.fullName.trim();
  if (name) {
    const parts = name.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase();
    }
    return name.slice(0, 2).toUpperCase();
  }
  return (member.email.trim().slice(0, 2) || "?").toUpperCase();
}

export function emptyHomeAddress(): MemberHomeAddress {
  return { line1: "", city: "", state: "", zip: "" };
}

export function formatHomeAddress(address: MemberHomeAddress): string {
  const street = address.line1.trim();
  const region = [
    address.city.trim(),
    [address.state.trim(), address.zip.trim()].filter(Boolean).join(" "),
  ]
    .filter(Boolean)
    .join(", ");
  if (street && region) return `${street} · ${region}`;
  return street || region || "No home address";
}

export function hasHomeAddress(address: MemberHomeAddress): boolean {
  return Boolean(
    address.line1.trim() ||
      address.city.trim() ||
      address.state.trim() ||
      address.zip.trim(),
  );
}

export function formatPhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  const ten =
    digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
  if (ten.length !== 10) return raw.trim();
  return `(${ten.slice(0, 3)}) ${ten.slice(3, 6)}-${ten.slice(6)}`;
}

export function statusLabel(status: MemberStatus): string {
  if (status === "pending") return "Pending";
  if (status === "deactivated") return "Deactivated";
  return "Active";
}

export function uniqueSkills(skills: string[]): string[] {
  const seen = new Set<string>();
  const next: string[] = [];
  for (const skill of skills) {
    const cleaned = skill.trim();
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    next.push(cleaned);
  }
  return next;
}

export function emptyCredential(): MemberCredential {
  return {
    id: id("cred"),
    name: "",
    number: "",
    expires: "",
    details: "",
  };
}

export function formatPay(member: Pick<TeamMember, "payType" | "payRateCents">): string {
  if (member.payType === "none" || member.payRateCents == null) return "Not tracked";
  const amount = member.payRateCents / 100;
  const money = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: member.payType === "hourly" ? 2 : 0,
  }).format(amount);
  if (member.payType === "hourly") return `${money}/hr`;
  if (member.payType === "salary") return `${money}/yr`;
  if (member.payType === "piece") return `${money}/job`;
  return money;
}

export function activityKindLabel(kind: ActivityKind): string {
  switch (kind) {
    case "joined":
      return "Joined";
    case "invite_sent":
      return "Invite";
    case "role_change":
      return "Role";
    case "crew_change":
      return "Crew";
    case "deactivated":
      return "Deactivated";
    case "reactivated":
      return "Reactivated";
    case "completed_visit":
      return "Visit";
    case "note":
      return "Note";
    default:
      return "Update";
  }
}

const DAY_LABELS = ["S", "M", "T", "W", "T", "F", "S"] as const;

export function workDaysLabel(days: WorkDay[]): string {
  if (days.length === 7) return "Every day";
  if (
    days.length === 5 &&
    [1, 2, 3, 4, 5].every((day) => days.includes(day as WorkDay))
  ) {
    return "Mon–Fri";
  }
  return days
    .slice()
    .sort((a, b) => a - b)
    .map((day) => DAY_LABELS[day])
    .join(" ");
}

export function formatWorkHours(crew: Pick<Crew, "workStart" | "workEnd">): string {
  if (!crew.workEnd) return `${crew.workStart} · no set end`;
  return `${crew.workStart}–${crew.workEnd}`;
}

export function nextCrewColor(existing: Crew[]): string {
  const used = new Set(existing.map((crew) => crew.color));
  return CREW_COLORS.find((color) => !used.has(color)) ?? CREW_COLORS[0];
}

const seedAt = "2026-12-01T20:00:00.000Z";

export const DEFAULT_CREWS: Crew[] = [
  {
    id: "crew-north",
    name: "East Bay Plant",
    color: CREW_COLORS[0],
    startLocation: "1840 Industrial Blvd, Oakland, CA 94607",
    endLocation: "",
    workStart: "07:30",
    workEnd: "16:30",
    workDays: [1, 2, 3, 4, 5],
    memberIds: ["mem-owner", "mem-jordan", "mem-priya"],
    createdAt: seedAt,
    updatedAt: seedAt,
  },
  {
    id: "crew-bay",
    name: "Peninsula RTU",
    color: CREW_COLORS[1],
    startLocation: "88 Pier Ave, San Francisco, CA 94111",
    endLocation: "88 Pier Ave, San Francisco, CA 94111",
    workStart: "08:00",
    workEnd: "17:00",
    workDays: [1, 2, 3, 4, 5],
    memberIds: ["mem-alex", "mem-diego", "mem-sam"],
    createdAt: seedAt,
    updatedAt: seedAt,
  },
  {
    id: "crew-swing",
    name: "After-Hours Callout",
    color: CREW_COLORS[2],
    startLocation: "1840 Industrial Blvd, Oakland, CA 94607",
    endLocation: "",
    workStart: "12:00",
    workEnd: "20:00",
    workDays: [1, 2, 3, 4, 5, 6],
    memberIds: ["mem-riley", "mem-pending"],
    createdAt: seedAt,
    updatedAt: seedAt,
  },
];

function memberSeed(
  partial: Omit<TeamMember, "createdAt" | "updatedAt" | "authUserId"> &
    Partial<Pick<TeamMember, "createdAt" | "updatedAt" | "authUserId">>,
): TeamMember {
  return {
    authUserId: null,
    createdAt: seedAt,
    updatedAt: seedAt,
    ...partial,
  };
}

export const DEFAULT_MEMBERS: TeamMember[] = [
  memberSeed({
    id: "mem-owner",
    fullName: "Greg Edwards",
    title: "Owner · Master tech",
    email: "greg@edwardshvac.demo",
    phone: "(415) 555-0100",
    secondaryPhone: "(415) 555-0199",
    preferredContact: "email",
    photoDataUrl: null,
    homeAddress: {
      line1: "1840 Industrial Blvd",
      city: "Oakland",
      state: "CA",
      zip: "94607",
    },
    smsOptIn: true,
    employeeId: "EH-001",
    employmentType: "owner",
    employmentStatus: "full_time",
    hireDate: "2026-09-01",
    skills: ["HVAC", "Dispatch", "Commercial", "Diagnostics"],
    credentials: [
      {
        id: "cred-owner-biz",
        name: "C-20 HVAC contractor",
        number: "C20-88421",
        expires: "2027-12-31",
        details: "State of California",
      },
      {
        id: "cred-owner-epa",
        name: "EPA 608 Universal",
        number: "EPA-608-1102",
        expires: "2028-06-01",
        details: "Active",
      },
    ],
    availabilityDays: [1, 2, 3, 4, 5],
    preferredShift: "day",
    maxJobsPerDay: null,
    payType: "none",
    payRateCents: null,
    payNotes: "Owner draw — not field payroll",
    vehicleLabel: "Office / float · Sprinter",
    equipmentNotes: "Laptop + Stripe terminal + recovery machine in shop",
    emergencyName: "Dana Edwards",
    emergencyPhone: "(415) 555-0111",
    emergencyRelation: "Spouse",
    activity: [
      {
        id: "act-owner-1",
        at: "2026-09-01T16:00:00.000Z",
        kind: "joined",
        summary: "Created the Jobsflow workspace for Edwards Commercial HVAC",
      },
    ],
    roleId: "owner",
    status: "active",
    crewIds: ["crew-north"],
    invitedAt: null,
    joinedAt: "2026-09-01T16:00:00.000Z",
    notes:
      "Primary demo user — Greg Edwards. Seed profile aligned with workspace settings.",
  }),
  memberSeed({
    id: "mem-jordan",
    fullName: "Jordan Lee",
    title: "Office admin · Dispatch",
    email: "jordan@edwardshvac.demo",
    phone: "(415) 555-0142",
    secondaryPhone: "",
    preferredContact: "email",
    photoDataUrl: null,
    homeAddress: {
      line1: "210 Fell St",
      city: "San Francisco",
      state: "CA",
      zip: "94102",
    },
    smsOptIn: true,
    employeeId: "EH-002",
    employmentType: "w2",
    employmentStatus: "full_time",
    hireDate: "2026-09-05",
    skills: ["Dispatch", "Commercial", "HVAC"],
    credentials: [],
    availabilityDays: [1, 2, 3, 4, 5],
    preferredShift: "day",
    maxJobsPerDay: null,
    payType: "salary",
    payRateCents: 7800000,
    payNotes: "Office salary; OT not typical",
    vehicleLabel: "",
    equipmentNotes: "Desk phone + shared dispatch board",
    emergencyName: "Casey Lee",
    emergencyPhone: "(415) 555-0140",
    emergencyRelation: "Sibling",
    activity: [
      {
        id: "act-jordan-1",
        at: "2026-09-04T16:00:00.000Z",
        kind: "invite_sent",
        summary: "Invited as Admin",
      },
      {
        id: "act-jordan-2",
        at: "2026-09-05T18:00:00.000Z",
        kind: "joined",
        summary: "Accepted invite and finished profile",
      },
    ],
    roleId: "admin",
    status: "active",
    crewIds: ["crew-north"],
    invitedAt: "2026-09-04T16:00:00.000Z",
    joinedAt: "2026-09-05T18:00:00.000Z",
    notes: "Runs office + dispatch for Greg’s commercial HVAC accounts.",
  }),
  memberSeed({
    id: "mem-alex",
    fullName: "Alex Rivera",
    title: "Operations manager",
    email: "alex@edwardshvac.demo",
    phone: "(415) 555-0166",
    secondaryPhone: "(415) 555-0167",
    preferredContact: "call",
    photoDataUrl: null,
    homeAddress: {
      line1: "900 Market St",
      city: "San Francisco",
      state: "CA",
      zip: "94102",
    },
    smsOptIn: true,
    employeeId: "EH-003",
    employmentType: "w2",
    employmentStatus: "full_time",
    hireDate: "2026-09-11",
    skills: ["HVAC", "Commercial", "Preventive maintenance", "Dispatch"],
    credentials: [
      {
        id: "cred-alex-cpr",
        name: "CPR / First Aid",
        number: "CPR-4412",
        expires: "2027-06-01",
        details: "Red Cross",
      },
    ],
    availabilityDays: [1, 2, 3, 4, 5],
    preferredShift: "flexible",
    maxJobsPerDay: 8,
    payType: "salary",
    payRateCents: 9200000,
    payNotes: "",
    vehicleLabel: "Van 3 · Ford Transit",
    equipmentNotes: "Tablet + ladder rack + manometer kit",
    emergencyName: "M. Rivera",
    emergencyPhone: "(415) 555-0160",
    emergencyRelation: "Partner",
    activity: [
      {
        id: "act-alex-1",
        at: "2026-09-11T17:30:00.000Z",
        kind: "joined",
        summary: "Joined as Manager",
      },
      {
        id: "act-alex-2",
        at: "2026-11-18T19:00:00.000Z",
        kind: "crew_change",
        summary: "Assigned to Peninsula RTU crew oversight",
      },
    ],
    roleId: "manager",
    status: "active",
    crewIds: ["crew-bay"],
    invitedAt: "2026-09-10T16:00:00.000Z",
    joinedAt: "2026-09-11T17:30:00.000Z",
    notes: "Cross-crew manager for commercial HVAC jobs.",
  }),
  memberSeed({
    id: "mem-priya",
    fullName: "Priya Nair",
    title: "East Bay Plant lead",
    email: "priya@edwardshvac.demo",
    phone: "(510) 555-0191",
    secondaryPhone: "(510) 555-0192",
    preferredContact: "text",
    photoDataUrl: null,
    homeAddress: {
      line1: "1200 Industrial Pkwy",
      city: "Oakland",
      state: "CA",
      zip: "94607",
    },
    smsOptIn: true,
    employeeId: "EH-014",
    employmentType: "w2",
    employmentStatus: "full_time",
    hireDate: "2026-10-02",
    skills: [
      "HVAC",
      "Electrical",
      "Commercial",
      "Residential",
      "Diagnostics",
      "Installs",
    ],
    credentials: [
      {
        id: "cred-priya-epa",
        name: "EPA 608 Universal",
        number: "EPA-608-9921",
        expires: "2028-03-15",
        details: "Active",
      },
      {
        id: "cred-priya-dl",
        name: "Class C license",
        number: "CA-D-441902",
        expires: "2029-01-01",
        details: "Clean MVR as of Oct 2026",
      },
      {
        id: "cred-priya-ins",
        name: "Liability cert on file",
        number: "GL-22091",
        expires: "2027-09-30",
        details: "Vendor COI copy in Drive",
      },
    ],
    availabilityDays: [1, 2, 3, 4, 5],
    preferredShift: "morning",
    maxJobsPerDay: 6,
    payType: "hourly",
    payRateCents: 4250,
    payNotes: "Lead premium +$3 after 90 days",
    vehicleLabel: "Van 1 · Sprinter · #N-14",
    equipmentNotes:
      "Recovery machine, manometers, stocked fittings kit, ladder, PPE tote",
    emergencyName: "Raj Nair",
    emergencyPhone: "(510) 555-0188",
    emergencyRelation: "Spouse",
    activity: [
      {
        id: "act-priya-1",
        at: "2026-10-01T15:00:00.000Z",
        kind: "invite_sent",
        summary: "Invited as Crew Chief",
      },
      {
        id: "act-priya-2",
        at: "2026-10-02T16:00:00.000Z",
        kind: "joined",
        summary: "Accepted invite · East Bay Plant",
      },
      {
        id: "act-priya-3",
        at: "2026-11-12T22:10:00.000Z",
        kind: "completed_visit",
        summary: "Completed Ortiz Facilities — rooftop RTU #3 PM (stub)",
      },
      {
        id: "act-priya-4",
        at: "2026-11-28T18:40:00.000Z",
        kind: "completed_visit",
        summary: "Completed Bayview Clinics — MERV filter route (stub)",
      },
      {
        id: "act-priya-5",
        at: "2026-12-01T17:00:00.000Z",
        kind: "note",
        summary: "Office: confirmed roof badge renewed for Broadway RTUs",
      },
    ],
    roleId: "crew_chief",
    status: "active",
    crewIds: ["crew-north"],
    invitedAt: "2026-10-01T15:00:00.000Z",
    joinedAt: "2026-10-02T16:00:00.000Z",
    notes:
      "East Bay Plant lead — chillers, RTUs, badges, and commercial roof access.",
  }),
  memberSeed({
    id: "mem-diego",
    fullName: "Diego Morales",
    title: "Field tech",
    email: "diego@edwardshvac.demo",
    phone: "(650) 555-0128",
    secondaryPhone: "",
    preferredContact: "text",
    photoDataUrl: null,
    homeAddress: {
      line1: "44 Castro St",
      city: "Mountain View",
      state: "CA",
      zip: "94041",
    },
    smsOptIn: true,
    employeeId: "EH-021",
    employmentType: "w2",
    employmentStatus: "full_time",
    hireDate: "2026-10-09",
    skills: ["HVAC", "Commercial", "Preventive maintenance", "Diagnostics"],
    credentials: [
      {
        id: "cred-diego-plumb",
        name: "EPA 608 Type II",
        number: "PA-1182",
        expires: "2027-08-01",
        details: "",
      },
    ],
    availabilityDays: [1, 2, 3, 4, 5],
    preferredShift: "day",
    maxJobsPerDay: 7,
    payType: "hourly",
    payRateCents: 3600,
    payNotes: "",
    vehicleLabel: "Van 2 · ProMaster · #B-07",
    equipmentNotes: "Recovery machine, gauges, filter stock, PPE",
    emergencyName: "L. Morales",
    emergencyPhone: "(650) 555-0120",
    emergencyRelation: "Parent",
    activity: [
      {
        id: "act-diego-1",
        at: "2026-10-09T19:00:00.000Z",
        kind: "joined",
        summary: "Joined Peninsula RTU",
      },
      {
        id: "act-diego-2",
        at: "2026-11-20T21:00:00.000Z",
        kind: "completed_visit",
        summary: "Completed Telegraph chiller lockout punch (stub)",
      },
    ],
    roleId: "crew_standard",
    status: "active",
    crewIds: ["crew-bay"],
    invitedAt: "2026-10-08T15:00:00.000Z",
    joinedAt: "2026-10-09T19:00:00.000Z",
    notes: "",
  }),
  memberSeed({
    id: "mem-sam",
    fullName: "Sam Okonkwo",
    title: "Field tech",
    email: "sam@edwardshvac.demo",
    phone: "(408) 555-0174",
    secondaryPhone: "",
    preferredContact: "call",
    photoDataUrl: null,
    homeAddress: {
      line1: "18 University Ave",
      city: "Palo Alto",
      state: "CA",
      zip: "94301",
    },
    smsOptIn: false,
    employeeId: "EH-022",
    employmentType: "w2",
    employmentStatus: "full_time",
    hireDate: "2026-10-13",
    skills: ["HVAC", "Electrical", "Installs", "Commercial"],
    credentials: [],
    availabilityDays: [1, 2, 3, 4, 5],
    preferredShift: "day",
    maxJobsPerDay: 6,
    payType: "hourly",
    payRateCents: 3800,
    payNotes: "",
    vehicleLabel: "Van 4 · Transit · #B-11",
    equipmentNotes: "Meter kit, fish tape, PPE",
    emergencyName: "Ada Okonkwo",
    emergencyPhone: "(408) 555-0170",
    emergencyRelation: "Spouse",
    activity: [
      {
        id: "act-sam-1",
        at: "2026-10-13T18:20:00.000Z",
        kind: "joined",
        summary: "Joined Peninsula RTU",
      },
    ],
    roleId: "crew_standard",
    status: "active",
    crewIds: ["crew-bay"],
    invitedAt: "2026-10-12T15:00:00.000Z",
    joinedAt: "2026-10-13T18:20:00.000Z",
    notes: "",
  }),
  memberSeed({
    id: "mem-riley",
    fullName: "Riley Chen",
    title: "Apprentice tech",
    email: "riley@edwardshvac.demo",
    phone: "(415) 555-0133",
    secondaryPhone: "",
    preferredContact: "text",
    photoDataUrl: null,
    homeAddress: {
      line1: "412 Valencia St",
      city: "San Francisco",
      state: "CA",
      zip: "94103",
    },
    smsOptIn: true,
    employeeId: "EH-031",
    employmentType: "1099",
    employmentStatus: "seasonal",
    hireDate: "2026-11-03",
    skills: ["HVAC", "Installs", "Commercial"],
    credentials: [],
    availabilityDays: [1, 2, 3, 4, 5, 6],
    preferredShift: "evening",
    maxJobsPerDay: 4,
    payType: "hourly",
    payRateCents: 2800,
    payNotes: "Seasonal through March",
    vehicleLabel: "Rides with Swing Shift van",
    equipmentNotes: "Shared kit — no personal van",
    emergencyName: "Pat Chen",
    emergencyPhone: "(415) 555-0130",
    emergencyRelation: "Parent",
    activity: [
      {
        id: "act-riley-1",
        at: "2026-11-03T17:00:00.000Z",
        kind: "joined",
        summary: "Joined as Limited · After-Hours Callout",
      },
    ],
    roleId: "crew_limited",
    status: "active",
    crewIds: ["crew-swing"],
    invitedAt: "2026-11-02T16:00:00.000Z",
    joinedAt: "2026-11-03T17:00:00.000Z",
    notes: "Apprentice — limited contact visibility on after-hours callouts.",
  }),
  memberSeed({
    id: "mem-pending",
    fullName: "Morgan Ellis",
    title: "",
    email: "morgan@edwardshvac.demo",
    phone: "",
    secondaryPhone: "",
    preferredContact: "text",
    photoDataUrl: null,
    homeAddress: emptyHomeAddress(),
    smsOptIn: false,
    employeeId: "",
    employmentType: "w2",
    employmentStatus: "full_time",
    hireDate: null,
    skills: ["HVAC"],
    credentials: [],
    availabilityDays: [1, 2, 3, 4, 5],
    preferredShift: "flexible",
    maxJobsPerDay: 5,
    payType: "hourly",
    payRateCents: 3400,
    payNotes: "Offer pending accept",
    vehicleLabel: "",
    equipmentNotes: "",
    emergencyName: "",
    emergencyPhone: "",
    emergencyRelation: "",
    activity: [
      {
        id: "act-pending-1",
        at: "2026-11-28T17:00:00.000Z",
        kind: "invite_sent",
        summary: "Invite sent · Crew Member · Standard · After-Hours Callout",
      },
    ],
    roleId: "crew_standard",
    status: "pending",
    crewIds: ["crew-swing"],
    invitedAt: "2026-11-28T17:00:00.000Z",
    joinedAt: null,
    notes:
      "Invite sent — waiting to accept. Admin can copy/email-poke the invite link from Team.",
  }),
  // Solo field techs — no crew membership; Dispatch shell lanes
  memberSeed({
    id: "mem-casey",
    fullName: "Casey Holt",
    title: "Solo tech · HVAC",
    email: "casey@edwardshvac.demo",
    phone: "(415) 555-0181",
    secondaryPhone: "",
    preferredContact: "text",
    photoDataUrl: null,
    homeAddress: {
      line1: "55 Mission St",
      city: "San Francisco",
      state: "CA",
      zip: "94105",
    },
    smsOptIn: true,
    employeeId: "EH-041",
    employmentType: "w2",
    employmentStatus: "full_time",
    hireDate: "2026-10-20",
    skills: ["HVAC", "Diagnostics", "Commercial", "Residential"],
    credentials: [
      {
        id: "cred-casey-epa",
        name: "EPA 608 Universal",
        number: "EPA-608-7710",
        expires: "2028-01-15",
        details: "Active",
      },
    ],
    availabilityDays: [1, 2, 3, 4, 5],
    preferredShift: "morning",
    maxJobsPerDay: 5,
    payType: "hourly",
    payRateCents: 4100,
    payNotes: "Solo premium",
    vehicleLabel: "Van 6 · Transit · #S-02",
    equipmentNotes: "Solo HVAC kit + recovery machine",
    emergencyName: "J. Holt",
    emergencyPhone: "(415) 555-0180",
    emergencyRelation: "Sibling",
    activity: [
      {
        id: "act-casey-1",
        at: "2026-10-20T18:00:00.000Z",
        kind: "joined",
        summary: "Joined as solo field tech",
      },
    ],
    roleId: "crew_standard",
    status: "active",
    crewIds: [],
    invitedAt: "2026-10-19T16:00:00.000Z",
    joinedAt: "2026-10-20T18:00:00.000Z",
    notes: "Runs alone — Dispatch assigns to individual, not a crew.",
  }),
  memberSeed({
    id: "mem-nova",
    fullName: "Nova Park",
    title: "Solo tech · Electrical",
    email: "nova@edwardshvac.demo",
    phone: "(510) 555-0155",
    secondaryPhone: "",
    preferredContact: "call",
    photoDataUrl: null,
    homeAddress: {
      line1: "330 Grand Ave",
      city: "Oakland",
      state: "CA",
      zip: "94610",
    },
    smsOptIn: true,
    employeeId: "EH-042",
    employmentType: "1099",
    employmentStatus: "full_time",
    hireDate: "2026-11-01",
    skills: ["Electrical", "Installs", "Commercial", "Diagnostics"],
    credentials: [],
    availabilityDays: [1, 2, 3, 4, 5],
    preferredShift: "day",
    maxJobsPerDay: 6,
    payType: "hourly",
    payRateCents: 3950,
    payNotes: "1099 contractor — solo",
    vehicleLabel: "Van 7 · ProMaster · #S-05",
    equipmentNotes: "Meter kit, fish tape, PPE",
    emergencyName: "S. Park",
    emergencyPhone: "(510) 555-0150",
    emergencyRelation: "Partner",
    activity: [
      {
        id: "act-nova-1",
        at: "2026-11-01T17:30:00.000Z",
        kind: "joined",
        summary: "Joined as solo electrical tech",
      },
    ],
    roleId: "crew_standard",
    status: "active",
    crewIds: [],
    invitedAt: "2026-10-30T16:00:00.000Z",
    joinedAt: "2026-11-01T17:30:00.000Z",
    notes: "Solo electrical — no crew lane.",
  }),
  memberSeed({
    id: "mem-theo",
    fullName: "Theo Vargas",
    title: "Solo tech · Controls / hydronics",
    email: "theo@edwardshvac.demo",
    phone: "(650) 555-0198",
    secondaryPhone: "",
    preferredContact: "text",
    photoDataUrl: null,
    homeAddress: {
      line1: "12 Castro St",
      city: "Mountain View",
      state: "CA",
      zip: "94041",
    },
    smsOptIn: true,
    employeeId: "EH-043",
    employmentType: "w2",
    employmentStatus: "part_time",
    hireDate: "2026-11-12",
    skills: ["HVAC", "Diagnostics", "Commercial"],
    credentials: [
      {
        id: "cred-theo-plumb",
        name: "Hydronics / boiler cert",
        number: "PJ-4401",
        expires: "2028-06-01",
        details: "",
      },
    ],
    availabilityDays: [1, 2, 3, 5],
    preferredShift: "flexible",
    maxJobsPerDay: 4,
    payType: "hourly",
    payRateCents: 3700,
    payNotes: "Part-time solo",
    vehicleLabel: "Van 8 · NV200 · #S-09",
    equipmentNotes: "Recovery machine, gauges, filter stock, PPE",
    emergencyName: "M. Vargas",
    emergencyPhone: "(650) 555-0190",
    emergencyRelation: "Parent",
    activity: [
      {
        id: "act-theo-1",
        at: "2026-11-12T19:00:00.000Z",
        kind: "joined",
        summary: "Joined as solo hydronics / controls tech",
      },
    ],
    roleId: "crew_limited",
    status: "active",
    crewIds: [],
    invitedAt: "2026-11-11T16:00:00.000Z",
    joinedAt: "2026-11-12T19:00:00.000Z",
    notes: "Part-time solo hydronics for overflow Dispatch.",
  }),
];

export function emptyMember(
  defaults: Partial<TeamMember> = {},
): TeamMember {
  const now = new Date().toISOString();
  return {
    id: id("mem"),
    fullName: "",
    title: "",
    email: "",
    phone: "",
    secondaryPhone: "",
    preferredContact: "text",
    photoDataUrl: null,
    homeAddress: emptyHomeAddress(),
    smsOptIn: true,
    employeeId: "",
    employmentType: "w2",
    employmentStatus: "full_time",
    hireDate: null,
    skills: [],
    credentials: [],
    availabilityDays: [1, 2, 3, 4, 5],
    preferredShift: "day",
    maxJobsPerDay: 6,
    payType: "hourly",
    payRateCents: null,
    payNotes: "",
    vehicleLabel: "",
    equipmentNotes: "",
    emergencyName: "",
    emergencyPhone: "",
    emergencyRelation: "",
    activity: [
      {
        id: id("act"),
        at: now,
        kind: "invite_sent",
        summary: "Invitation created",
      },
    ],
    roleId: "crew_standard",
    status: "pending",
    crewIds: [],
    authUserId: null,
    invitedAt: now,
    joinedAt: null,
    notes: "",
    createdAt: now,
    updatedAt: now,
    ...defaults,
  };
}

export function emptyCrew(existing: Crew[] = []): Crew {
  const now = new Date().toISOString();
  return {
    id: id("crew"),
    name: "",
    color: nextCrewColor(existing),
    startLocation: "",
    endLocation: "",
    workStart: "08:00",
    workEnd: "17:00",
    workDays: [1, 2, 3, 4, 5],
    memberIds: [],
    createdAt: now,
    updatedAt: now,
  };
}

/** Empty until the workspace is ready. Demo rows stay on DEFAULT_MEMBERS / DEFAULT_CREWS. */
const SERVER_SNAPSHOT: TeamState = {
  members: [],
  crews: [],
  updatedAt: null,
};

let cachedTeamSnapshot: TeamState | null = null;
let cachedTeamUpdatedAt: string | null = null;
let cachedMembersRef: TeamMember[] | null = null;
let cachedCrewsRef: Crew[] | null = null;

export function getTeamSnapshot(): TeamState {
  if (typeof window === "undefined") {
    return SERVER_SNAPSHOT;
  }
  const ws = getWorkspaceState();
  if (ws.ready) {
    if (
      cachedTeamSnapshot &&
      cachedTeamUpdatedAt === ws.updatedAt &&
      cachedMembersRef === ws.members &&
      cachedCrewsRef === ws.crews
    ) {
      return cachedTeamSnapshot;
    }
    cachedTeamUpdatedAt = ws.updatedAt;
    cachedMembersRef = ws.members;
    cachedCrewsRef = ws.crews;
    cachedTeamSnapshot = {
      members: ws.members,
      crews: ws.crews,
      updatedAt: ws.updatedAt,
    };
    return cachedTeamSnapshot;
  }
  return SERVER_SNAPSHOT;
}

export function getServerTeamSnapshot(): TeamState {
  return SERVER_SNAPSHOT;
}

export function subscribeTeam(onStoreChange: () => void): () => void {
  return subscribeWorkspace(onStoreChange);
}

function writeState(members: TeamMember[], crews: Crew[]): TeamState {
  const next: TeamState = {
    members,
    crews,
    updatedAt: new Date().toISOString(),
  };
  workspaceReplaceTeam(members, crews);
  return next;
}

function syncMembership(
  members: TeamMember[],
  crews: Crew[],
): { members: TeamMember[]; crews: Crew[] } {
  const memberMap = new Map(members.map((member) => [member.id, member]));
  const nextCrews = crews.map((crew) => ({
    ...crew,
    memberIds: crew.memberIds.filter((memberId) => {
      const member = memberMap.get(memberId);
      return Boolean(member) && member!.status !== "deactivated";
    }),
  }));
  const crewMembership = new Map<string, string[]>();
  for (const crew of nextCrews) {
    for (const memberId of crew.memberIds) {
      const list = crewMembership.get(memberId) ?? [];
      list.push(crew.id);
      crewMembership.set(memberId, list);
    }
  }
  const nextMembers = members.map((member) => {
    if (member.status === "deactivated") {
      return { ...member, crewIds: [] };
    }
    if (roleOf(member.roleId).allCrews) {
      return { ...member, crewIds: nextCrews.map((crew) => crew.id) };
    }
    return {
      ...member,
      crewIds: crewMembership.get(member.id) ?? [],
    };
  });
  return { members: nextMembers, crews: nextCrews };
}

export function upsertMember(member: TeamMember): TeamState {
  const state = getTeamSnapshot();
  const members = [...state.members];
  const index = members.findIndex((item) => item.id === member.id);
  const nextMember: TeamMember = {
    ...member,
    phone: formatPhone(member.phone),
    secondaryPhone: formatPhone(member.secondaryPhone),
    emergencyPhone: formatPhone(member.emergencyPhone),
    email: member.email.trim().toLowerCase(),
    fullName: member.fullName.trim(),
    skills: uniqueSkills(member.skills),
    updatedAt: new Date().toISOString(),
  };
  if (index >= 0) members[index] = nextMember;
  else members.unshift(nextMember);

  const crews = state.crews.map((crew) => {
    const shouldBelong = nextMember.crewIds.includes(crew.id);
    const has = crew.memberIds.includes(nextMember.id);
    if (shouldBelong && !has) {
      return { ...crew, memberIds: [...crew.memberIds, nextMember.id] };
    }
    if (!shouldBelong && has) {
      return {
        ...crew,
        memberIds: crew.memberIds.filter((idValue) => idValue !== nextMember.id),
      };
    }
    return crew;
  });

  const synced = syncMembership(members, crews);
  return writeState(synced.members, synced.crews);
}

export type InviteMemberResult = {
  state: TeamState;
  inviteUrl: string | null;
  membershipRole: string | null;
  expiresAt: string | null;
  error: string | null;
};

/** Session cache so Copy link / Email poke work without rotating the token. */
const inviteLinkCache = new Map<
  string,
  { token: string; membershipRole: string | null; expiresAt: string | null }
>();

function inviteOrigin(): string {
  return typeof window !== "undefined" ? window.location.origin : "";
}

function inviteUrlFromToken(token: string | null | undefined): string | null {
  if (!token) return null;
  return `${inviteOrigin()}/signup?invite=${token}`;
}

function cacheInviteLink(
  memberId: string,
  token: string,
  membershipRole: string | null,
  expiresAt: string | null,
) {
  inviteLinkCache.set(memberId, { token, membershipRole, expiresAt });
}

function clearCachedInviteLink(memberId: string) {
  inviteLinkCache.delete(memberId);
}

export function peekCachedInviteLink(memberId: string): {
  inviteUrl: string | null;
  membershipRole: string | null;
} {
  const cached = inviteLinkCache.get(memberId);
  return {
    inviteUrl: inviteUrlFromToken(cached?.token),
    membershipRole: cached?.membershipRole ?? null,
  };
}

function readInviteRow(data: unknown): {
  token: string | null;
  membershipRole: string | null;
  expiresAt: string | null;
} {
  const row = Array.isArray(data) ? data[0] : data;
  if (!row || typeof row !== "object") {
    return { token: null, membershipRole: null, expiresAt: null };
  }
  const record = row as Record<string, unknown>;
  return {
    token: typeof record.token === "string" ? record.token : null,
    membershipRole:
      typeof record.membership_role === "string"
        ? record.membership_role
        : null,
    expiresAt:
      typeof record.expires_at === "string" ? record.expires_at : null,
  };
}

function recordInviteActivity(
  member: TeamMember,
  summary: string,
): TeamMember {
  const now = new Date().toISOString();
  return {
    ...member,
    invitedAt: member.invitedAt ?? now,
    updatedAt: now,
    activity: [
      {
        id: id("act"),
        at: now,
        kind: "invite_sent",
        summary,
      },
      ...member.activity,
    ],
  };
}

export function buildInviteEmailContent(input: {
  toEmail: string;
  inviteUrl: string;
  inviteeName?: string;
  orgName?: string | null;
}): { subject: string; body: string } {
  // Shared with /api/notify/email — keep invite copy in one place.
  return renderTeamInviteEmail(
    {
      inviteUrl: input.inviteUrl,
      inviteeName: input.inviteeName,
      orgName: input.orgName || undefined,
    },
    input.toEmail,
  );
}

/** Prefill a local mail draft — opens the admin's mail app. */
export function buildInviteMailto(input: {
  toEmail: string;
  inviteUrl: string;
  inviteeName?: string;
  orgName?: string | null;
}): string {
  const { subject, body } = buildInviteEmailContent(input);
  return `mailto:${encodeURIComponent(input.toEmail.trim())}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

/** Live Resend send for pending team invites (office poke). */
export async function sendTeamInviteEmail(input: {
  member: TeamMember;
  inviteUrl: string;
  orgName?: string | null;
}): Promise<{ ok: boolean; message: string }> {
  const toEmail = input.member.email.trim();
  if (!toEmail) {
    return { ok: false, message: "Invitee needs an email address" };
  }
  const fields = {
    inviteUrl: input.inviteUrl,
    inviteeName: input.member.fullName,
    orgName: input.orgName || undefined,
  };
  const content = buildInviteEmailContent({
    toEmail,
    ...fields,
  });
  const { emitNotify } = await import("@/lib/notify/bus");
  const result = await emitNotify({
    kind: "team_invite",
    channel: "email",
    to: toEmail,
    subject: content.subject,
    body: content.body,
    fields,
    entityId: input.member.id,
    customerId: null,
    dedupeKey: `team_invite:${input.member.id}:${Date.now().toString(36)}`,
    force: true,
    meta: {
      inviteUrl: input.inviteUrl,
      orgName: input.orgName || undefined,
      shopDisplayName: input.orgName || undefined,
    },
  });
  if (result.ok) {
    const via =
      result.provider === "resend" ? "Resend" : "demo mock (no Resend key)";
    return { ok: true, message: `Invite emailed via ${via}` };
  }
  return {
    ok: false,
    message:
      result.reason === "missing_from_email"
        ? "Resend key is set but RESEND_FROM_EMAIL is missing"
        : result.reason === "proflow_messages_off"
          ? "Turn on customer messages in Business settings to send"
          : result.reason || "Could not send invite email",
  };
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

async function createInviteToken(input: {
  email: string;
  fullName: string;
  roleId: BuiltInRoleId;
  crewIds: string[];
  teamMemberId: string;
}): Promise<{
  token: string | null;
  membershipRole: string | null;
  expiresAt: string | null;
  error: string | null;
  offlineDemo: boolean;
}> {
  const roleId = input.roleId === "owner" ? "admin" : input.roleId;

  if (!isSupabaseConfigured() || !getWorkspaceState().orgId) {
    return {
      token: null,
      membershipRole: null,
      expiresAt: null,
      error:
        "Sign in to a live Jobsflow workspace to create membership invites. Local preview cannot mint invite links.",
      offlineDemo: true,
    };
  }

  try {
    const sb = createClient();
    const { data, error } = await sb.rpc("create_organization_invite", {
      p_email: input.email.trim().toLowerCase(),
      p_full_name: input.fullName.trim(),
      p_team_role_id: roleId,
      p_crew_ids: input.crewIds,
      p_team_member_id: input.teamMemberId,
    });
    if (error) throw error;
    const parsed = readInviteRow(data);
    if (parsed.token) {
      cacheInviteLink(
        input.teamMemberId,
        parsed.token,
        parsed.membershipRole,
        parsed.expiresAt,
      );
    }
    return {
      token: parsed.token,
      membershipRole: parsed.membershipRole,
      expiresAt: parsed.expiresAt,
      error: parsed.token ? null : "Invite created but no token returned",
      offlineDemo: false,
    };
  } catch (err) {
    return {
      token: null,
      membershipRole: null,
      expiresAt: null,
      error:
        err instanceof Error
          ? err.message
          : "Could not create Auth invite token",
      offlineDemo: false,
    };
  }
}

/** True when this roster person still needs a signup/confirm invite. */
export function needsAccountInvite(member: TeamMember): boolean {
  return (
    !member.authUserId &&
    member.status !== "deactivated" &&
    member.roleId !== "owner"
  );
}

/** Peek the open invite link without rotating the token. */
export async function peekInviteLink(
  memberId: string,
): Promise<InviteMemberResult> {
  const state = getTeamSnapshot();
  const member = state.members.find((item) => item.id === memberId);
  if (!member || !needsAccountInvite(member)) {
    return {
      state,
      inviteUrl: null,
      membershipRole: null,
      expiresAt: null,
      error: "No invite available for that member",
    };
  }

  const cached = inviteLinkCache.get(memberId);
  if (cached?.token) {
    return {
      state,
      inviteUrl: inviteUrlFromToken(cached.token),
      membershipRole: cached.membershipRole,
      expiresAt: cached.expiresAt,
      error: null,
    };
  }

  if (!isSupabaseConfigured() || !getWorkspaceState().orgId) {
    return {
      state,
      inviteUrl: null,
      membershipRole: null,
      expiresAt: null,
      error: null,
    };
  }

  try {
    const sb = createClient();
    const email = member.email.trim().toLowerCase();
    const { data, error } = await sb.rpc("office_invite_link_token", {
      p_member_id: memberId,
      p_email: email,
    });
    if (error) throw error;
    const row = Array.isArray(data) ? data[0] : data;
    const token = row && typeof row.token === "string" ? row.token : null;
    const membershipRole =
      row && typeof row.membership_role === "string"
        ? row.membership_role
        : null;
    const expiresAt =
      row && typeof row.expires_at === "string" ? row.expires_at : null;
    if (token) {
      cacheInviteLink(memberId, token, membershipRole, expiresAt);
    }
    return {
      state,
      inviteUrl: inviteUrlFromToken(token),
      membershipRole,
      expiresAt,
      error: null,
    };
  } catch (err) {
    return {
      state,
      inviteUrl: null,
      membershipRole: null,
      expiresAt: null,
      error:
        err instanceof Error ? err.message : "Could not load invite link",
    };
  }
}

export async function inviteMember(input: {
  email: string;
  fullName: string;
  roleId: BuiltInRoleId;
  crewIds: string[];
}): Promise<InviteMemberResult> {
  const now = new Date().toISOString();
  const roleId = input.roleId === "owner" ? "admin" : input.roleId;
  const email = input.email.trim().toLowerCase();
  const pending = getTeamSnapshot().members.find(
    (item) => item.status === "pending" && item.email === email,
  );
  const member = pending
    ? {
        ...pending,
        email,
        fullName: input.fullName.trim() || pending.fullName,
        roleId,
        crewIds: input.crewIds,
        invitedAt: now,
        activity: [
          {
            id: id("act"),
            at: now,
            kind: "invite_sent" as const,
            summary: "Invitation retried — share the invite link so they can join",
          },
          ...pending.activity,
        ],
      }
    : emptyMember({
        email,
        fullName: input.fullName.trim(),
        roleId,
        status: "pending",
        crewIds: input.crewIds,
        invitedAt: now,
        joinedAt: null,
        activity: [
          {
            id: id("act"),
            at: now,
            kind: "invite_sent",
            summary: "Invitation created — share the invite link so they can join",
          },
        ],
      });
  const state = upsertMember(member);
  void ensureTechStockLocations();
  const created = await createInviteToken({
    email: member.email,
    fullName: member.fullName,
    roleId,
    crewIds: input.crewIds,
    teamMemberId: member.id,
  });

  return {
    state,
    inviteUrl: inviteUrlFromToken(created.token),
    membershipRole: created.membershipRole,
    expiresAt: created.expiresAt,
    error: created.error,
  };
}

/**
 * Add a person to the roster for scheduling/dispatch without minting an invite.
 * They stay active (assignable) until deactivated. Optional invite is a follow-up.
 */
export function addTechnician(input: {
  fullName: string;
  email?: string;
  phone?: string;
  roleId?: BuiltInRoleId;
  crewIds?: string[];
  title?: string;
}): { state: TeamState; member: TeamMember; error: string | null } {
  const fullName = input.fullName.trim();
  if (!fullName) {
    return {
      state: getTeamSnapshot(),
      member: emptyMember(),
      error: "Name is required",
    };
  }
  const roleId =
    input.roleId === "owner" || !input.roleId
      ? "crew_standard"
      : input.roleId;
  const email = (input.email ?? "").trim().toLowerCase();
  if (email && !email.includes("@")) {
    return {
      state: getTeamSnapshot(),
      member: emptyMember(),
      error: "Enter a valid email or leave it blank",
    };
  }
  if (email) {
    const duplicate = getTeamSnapshot().members.find(
      (item) =>
        item.email === email &&
        (item.status === "active" || item.status === "pending"),
    );
    if (duplicate) {
      return {
        state: getTeamSnapshot(),
        member: emptyMember(),
        error:
          "A person with that email is already on the roster (active or pending)",
      };
    }
  }
  const now = new Date().toISOString();
  const member = emptyMember({
    fullName,
    email,
    phone: input.phone ?? "",
    title: input.title?.trim() ?? "",
    roleId,
    status: "active",
    crewIds: input.crewIds ?? [],
    invitedAt: null,
    joinedAt: null,
    authUserId: null,
    activity: [
      {
        id: id("act"),
        at: now,
        kind: "joined",
        summary:
          "Added to roster for scheduling — send an invite when they should sign in",
      },
    ],
  });
  const state = upsertMember(member);
  void ensureTechStockLocations();
  return { state, member, error: null };
}

/**
 * Mint or refresh invite for an existing roster person (pending or active).
 * Keeps active status so they stay schedulable before they accept.
 * Does not create a duplicate member — fixes the old resend path.
 */
export async function refreshInvite(
  memberId: string,
): Promise<InviteMemberResult> {
  const { members } = getTeamSnapshot();
  const member = members.find((item) => item.id === memberId);
  if (!member || !needsAccountInvite(member)) {
    return {
      state: getTeamSnapshot(),
      inviteUrl: null,
      membershipRole: null,
      expiresAt: null,
      error: "No invite available for that member",
    };
  }
  if (!member.email.trim()) {
    return {
      state: getTeamSnapshot(),
      inviteUrl: null,
      membershipRole: null,
      expiresAt: null,
      error: "Add an email on this person before sending an invite",
    };
  }

  const created = await createInviteToken({
    email: member.email,
    fullName: member.fullName,
    roleId: member.roleId,
    crewIds: member.crewIds,
    teamMemberId: member.id,
  });

  const next = recordInviteActivity(
    member,
    created.offlineDemo
      ? "Invite blocked — need a signed-in live workspace"
      : member.status === "active"
        ? "Confirm link created — they stay on the schedule until they accept"
        : "Invite link refreshed — copy or email poke from Team",
  );
  const state = upsertMember(next);

  return {
    state,
    inviteUrl: inviteUrlFromToken(created.token),
    membershipRole: created.membershipRole,
    expiresAt: created.expiresAt,
    error: created.error,
  };
}

export type RevokeInviteResult = {
  state: TeamState;
  error: string | null;
  revokedInDb: boolean;
};

async function revokeInviteInDb(member: TeamMember): Promise<{
  ok: boolean;
  error: string | null;
  offlineDemo: boolean;
}> {
  if (!isSupabaseConfigured() || !getWorkspaceState().orgId) {
    return {
      ok: false,
      error: null,
      offlineDemo: true,
    };
  }
  try {
    const response = await fetch("/api/team/revoke", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-jobsflow-org-id": getWorkspaceState().orgId || "",
      },
      body: JSON.stringify({
        orgId: getWorkspaceState().orgId,
        teamMemberId: member.id,
        email: member.email.trim().toLowerCase() || null,
      }),
    });
    const body = (await response.json().catch(() => ({}))) as {
      error?: string;
    };
    if (!response.ok) {
      throw new Error(body.error || "Could not revoke invite in the database");
    }
    return { ok: true, error: null, offlineDemo: false };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : "Could not revoke invite in the database",
      offlineDemo: false,
    };
  }
}

/**
 * Revoke open DB invites (owner/admin RPC) then clear local invite state.
 * Active person-first rows stay on the roster; pending invite-first rows are removed.
 */
export async function revokeInvite(
  memberId: string,
): Promise<RevokeInviteResult> {
  const state = getTeamSnapshot();
  const member = state.members.find((item) => item.id === memberId);
  if (!member || !needsAccountInvite(member)) {
    return { state, error: null, revokedInDb: false };
  }

  const db = await revokeInviteInDb(member);
  if (!db.ok && !db.offlineDemo && db.error) {
    return { state: getTeamSnapshot(), error: db.error, revokedInDb: false };
  }

  inviteLinkCache.delete(memberId);

  // Person-first active rows stay on the roster; only drop invite markers.
  if (member.status === "active") {
    const now = new Date().toISOString();
    const next = upsertMember({
      ...member,
      invitedAt: null,
      updatedAt: now,
      activity: [
        {
          id: id("act"),
          at: now,
          kind: "note",
          summary: db.ok
            ? "Invite revoked — person kept on roster"
            : "Invite markers cleared locally — sign in to revoke live invites",
        },
        ...member.activity,
      ],
    });
    return { state: next, error: null, revokedInDb: db.ok };
  }

  const members = state.members.filter((item) => item.id !== memberId);
  const crews = state.crews.map((crew) => ({
    ...crew,
    memberIds: crew.memberIds.filter((idValue) => idValue !== memberId),
  }));
  const synced = syncMembership(members, crews);
  workspaceDeleteMember(memberId);
  writeState(synced.members, synced.crews);
  return {
    state: getTeamSnapshot(),
    error: null,
    revokedInDb: db.ok,
  };
}

export function setMemberStatus(
  memberId: string,
  status: Exclude<MemberStatus, "pending">,
): TeamState {
  const state = getTeamSnapshot();
  const member = state.members.find((item) => item.id === memberId);
  if (!member || member.roleId === "owner") return state;
  const nextMember: TeamMember = {
    ...member,
    status,
    crewIds: status === "deactivated" ? [] : member.crewIds,
    updatedAt: new Date().toISOString(),
  };
  const members = state.members.map((item) =>
    item.id === memberId ? nextMember : item,
  );
  const crews =
    status === "deactivated"
      ? state.crews.map((crew) => ({
          ...crew,
          memberIds: crew.memberIds.filter((idValue) => idValue !== memberId),
          updatedAt: new Date().toISOString(),
        }))
      : state.crews;
  const synced = syncMembership(members, crews);
  return writeState(synced.members, synced.crews);
}

export type TeamActionResult = {
  state: TeamState;
  error: string | null;
  inviteUrl: string | null;
};

async function postTeamAction(
  path: string,
  body: Record<string, unknown>,
): Promise<{ ok: boolean; error: string | null; token: string | null; inviteUrl: string | null }> {
  const orgId = getWorkspaceState().orgId;
  const response = await fetch(path, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-jobsflow-org-id": orgId || "",
    },
    body: JSON.stringify({ orgId, ...body }),
  });
  const payload = (await response.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
    token?: string;
    inviteUrl?: string;
  };
  if (!response.ok || payload.ok === false) {
    return {
      ok: false,
      error: payload.error || "Could not update this person.",
      token: null,
      inviteUrl: null,
    };
  }
  return {
    ok: true,
    error: null,
    token: typeof payload.token === "string" ? payload.token : null,
    inviteUrl:
      typeof payload.inviteUrl === "string"
        ? payload.inviteUrl
        : inviteUrlFromToken(payload.token),
  };
}

function dropMemberFromRoster(memberId: string): TeamState {
  const state = getTeamSnapshot();
  const members = state.members.filter((item) => item.id !== memberId);
  const crews = state.crews.map((crew) => ({
    ...crew,
    memberIds: crew.memberIds.filter((idValue) => idValue !== memberId),
  }));
  const synced = syncMembership(members, crews);
  return writeState(synced.members, synced.crews);
}

export async function removeMember(memberId: string): Promise<TeamActionResult> {
  const state = getTeamSnapshot();
  const member = state.members.find((item) => item.id === memberId);
  if (!member || member.roleId === "owner") {
    return { state, error: null, inviteUrl: null };
  }
  const orgId = getWorkspaceState().orgId;
  if (orgId && isSupabaseConfigured()) {
    try {
      const result = await postTeamAction("/api/team/remove", { memberId });
      if (!result.ok) {
        return { state: getTeamSnapshot(), error: result.error, inviteUrl: null };
      }
    } catch (err) {
      return {
        state: getTeamSnapshot(),
        error: err instanceof Error ? err.message : "Could not remove member.",
        inviteUrl: null,
      };
    }
  }
  return { state: dropMemberFromRoster(memberId), error: null, inviteUrl: null };
}

export async function deactivateMember(memberId: string): Promise<TeamActionResult> {
  const state = getTeamSnapshot();
  const member = state.members.find((item) => item.id === memberId);
  if (!member || member.roleId === "owner") {
    return { state, error: null, inviteUrl: null };
  }
  const orgId = getWorkspaceState().orgId;
  if (orgId && isSupabaseConfigured()) {
    try {
      const result = await postTeamAction("/api/team/deactivate", { memberId });
      if (!result.ok) {
        return { state: getTeamSnapshot(), error: result.error, inviteUrl: null };
      }
    } catch (err) {
      return {
        state: getTeamSnapshot(),
        error: err instanceof Error ? err.message : "Could not deactivate member.",
        inviteUrl: null,
      };
    }
  }
  return {
    state: setMemberStatus(memberId, "deactivated"),
    error: null,
    inviteUrl: null,
  };
}

export async function reactivateMember(memberId: string): Promise<TeamActionResult> {
  const state = getTeamSnapshot();
  const member = state.members.find((item) => item.id === memberId);
  if (!member || member.roleId === "owner") {
    return { state, error: null, inviteUrl: null };
  }
  if (!member.authUserId) {
    const next = {
      state: setMemberStatus(memberId, "active"),
      error: null,
      inviteUrl: null,
    };
    void ensureTechStockLocations();
    return next;
  }
  const orgId = getWorkspaceState().orgId;
  if (!(orgId && isSupabaseConfigured())) {
    return {
      state,
      error: "Sign in to a live Jobsflow workspace to invite this person back.",
      inviteUrl: null,
    };
  }
  try {
    const result = await postTeamAction("/api/team/reactivate", { memberId });
    if (!result.ok) {
      return { state: getTeamSnapshot(), error: result.error, inviteUrl: null };
    }
    if (result.token) {
      cacheInviteLink(
        memberId,
        result.token,
        membershipAccessForRole(member.roleId),
        null,
      );
    }
    void ensureTechStockLocations();
    return {
      state: getTeamSnapshot(),
      error: null,
      inviteUrl: result.inviteUrl,
    };
  } catch (err) {
    return {
      state: getTeamSnapshot(),
      error: err instanceof Error ? err.message : "Could not reactivate member.",
      inviteUrl: null,
    };
  }
}

export function roleChoicesForActor(
  currentRoleId: BuiltInRoleId,
  actorRole: string | null | undefined,
): BuiltInRoleId[] {
  return BUILT_IN_ROLES.filter((role) => {
    if (role.id === "owner") return currentRoleId === "owner";
    if (actorRole === "owner") return true;
    return membershipAccessForRole(role.id) === membershipAccessForRole(currentRoleId);
  }).map((role) => role.id);
}

export async function saveMember(member: TeamMember): Promise<TeamActionResult> {
  const previous = getTeamSnapshot().members.find((item) => item.id === member.id);
  const orgId = getWorkspaceState().orgId;
  if (previous && orgId && isSupabaseConfigured()) {
    const emailChanged =
      previous.email.trim().toLowerCase() !== member.email.trim().toLowerCase();
    const roleChanged = previous.roleId !== member.roleId;
    const openInvite =
      !previous.authUserId &&
      previous.roleId !== "owner" &&
      (previous.status === "pending" || Boolean(previous.invitedAt));
    if (openInvite && (emailChanged || roleChanged)) {
      try {
        const result = await postTeamAction("/api/team/reinvite", {
          memberId: member.id,
          email: member.email,
          roleId: member.roleId,
          fullName: member.fullName,
          crewIds: member.crewIds,
        });
        const token =
          result.token ?? result.inviteUrl?.split("invite=")[1] ?? null;
        if (!result.ok || !token) {
          clearCachedInviteLink(member.id);
          return {
            state: getTeamSnapshot(),
            error: result.error || "Could not create a new invite.",
            inviteUrl: null,
          };
        }
        cacheInviteLink(
          member.id,
          token,
          membershipAccessForRole(member.roleId),
          null,
        );
        const state = upsertMember(member);
        return { state, error: null, inviteUrl: result.inviteUrl };
      } catch (err) {
        clearCachedInviteLink(member.id);
        return {
          state: getTeamSnapshot(),
          error: err instanceof Error ? err.message : "Could not create a new invite.",
          inviteUrl: null,
        };
      }
    }
    if (
      previous.status === "deactivated" &&
      previous.authUserId &&
      (emailChanged || roleChanged)
    ) {
      try {
        const result = await postTeamAction("/api/team/correct", {
          memberId: member.id,
          email: member.email,
          roleId: member.roleId,
        });
        if (!result.ok) {
          clearCachedInviteLink(member.id);
          return { state: getTeamSnapshot(), error: result.error, inviteUrl: null };
        }
        clearCachedInviteLink(member.id);
        return { state: upsertMember(member), error: null, inviteUrl: null };
      } catch (err) {
        clearCachedInviteLink(member.id);
        return {
          state: getTeamSnapshot(),
          error: err instanceof Error ? err.message : "Could not update this person.",
          inviteUrl: null,
        };
      }
    }
    if (
      previous.authUserId &&
      roleChanged &&
      membershipAccessForRole(previous.roleId) !== membershipAccessForRole(member.roleId)
    ) {
      try {
        const result = await postTeamAction("/api/team/role", {
          memberId: member.id,
          roleId: member.roleId,
        });
        if (!result.ok) {
          return { state: getTeamSnapshot(), error: result.error, inviteUrl: null };
        }
      } catch (err) {
        return {
          state: getTeamSnapshot(),
          error: err instanceof Error ? err.message : "Could not update role.",
          inviteUrl: null,
        };
      }
    }
  }
  return { state: upsertMember(member), error: null, inviteUrl: null };
}

export function upsertCrew(crew: Crew): TeamState {
  const state = getTeamSnapshot();
  const crews = [...state.crews];
  const index = crews.findIndex((item) => item.id === crew.id);
  const nextCrew: Crew = {
    ...crew,
    name: crew.name.trim() || "Untitled crew",
    updatedAt: new Date().toISOString(),
  };
  if (index >= 0) crews[index] = nextCrew;
  else crews.unshift(nextCrew);

  const members = state.members.map((member) => {
    const shouldBelong = nextCrew.memberIds.includes(member.id);
    const has = member.crewIds.includes(nextCrew.id);
    if (shouldBelong && !has) {
      return { ...member, crewIds: [...member.crewIds, nextCrew.id] };
    }
    if (!shouldBelong && has) {
      return {
        ...member,
        crewIds: member.crewIds.filter((idValue) => idValue !== nextCrew.id),
      };
    }
    return member;
  });

  const synced = syncMembership(members, crews);
  return writeState(synced.members, synced.crews);
}

export function deleteCrew(crewId: string, reassignToCrewId?: string): TeamState {
  const state = getTeamSnapshot();
  if (state.crews.length <= 1) return state;
  const target = state.crews.find((crew) => crew.id === crewId);
  if (!target) return state;

  const reassignId =
    reassignToCrewId && reassignToCrewId !== crewId
      ? reassignToCrewId
      : state.crews.find((crew) => crew.id !== crewId)?.id;

  let crews = state.crews.filter((crew) => crew.id !== crewId);
  if (reassignId) {
    crews = crews.map((crew) => {
      if (crew.id !== reassignId) return crew;
      const merged = new Set([...crew.memberIds, ...target.memberIds]);
      return {
        ...crew,
        memberIds: [...merged],
        updatedAt: new Date().toISOString(),
      };
    });
  }

  const members = state.members.map((member) => {
    if (!member.crewIds.includes(crewId)) return member;
    const without = member.crewIds.filter((idValue) => idValue !== crewId);
    return {
      ...member,
      crewIds: reassignId ? [...new Set([...without, reassignId])] : without,
      updatedAt: new Date().toISOString(),
    };
  });

  const synced = syncMembership(members, crews);
  workspaceDeleteCrew(crewId);
  writeState(synced.members, synced.crews);
  return getTeamSnapshot();
}

export type MemberFilter = "active" | "pending" | "deactivated" | "all";

export function filterMembers(
  members: TeamMember[],
  query: string,
  filter: MemberFilter,
): TeamMember[] {
  const q = query.trim().toLowerCase();
  return members
    .filter((member) => {
      if (filter !== "all" && member.status !== filter) return false;
      if (!q) return true;
      const haystack = [
        member.fullName,
        member.email,
        member.phone,
        roleLabel(member.roleId),
        member.notes,
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    })
    .sort((a, b) => {
      const rank = (status: MemberStatus) =>
        status === "pending" ? 0 : status === "active" ? 1 : 2;
      const byStatus = rank(a.status) - rank(b.status);
      if (byStatus !== 0) return byStatus;
      return memberDisplayName(a).localeCompare(memberDisplayName(b));
    });
}

export function crewsForMember(
  member: TeamMember,
  crews: Crew[],
): Crew[] {
  if (roleOf(member.roleId).allCrews) return crews;
  return crews.filter((crew) => member.crewIds.includes(crew.id));
}

export function membersForCrew(
  crew: Crew,
  members: TeamMember[],
): TeamMember[] {
  return members.filter((member) => crew.memberIds.includes(member.id));
}

/** Active field techs with no crew membership — Dispatch solo lanes. */
export function soloFieldTechs(
  members: TeamMember[],
  crews: Crew[],
): TeamMember[] {
  const onCrew = new Set(crews.flatMap((crew) => crew.memberIds));
  return members
    .filter((member) => {
      if (member.status !== "active") return false;
      if (roleOf(member.roleId).allCrews) return false;
      if (onCrew.has(member.id)) return false;
      return member.crewIds.length === 0;
    })
    .sort((a, b) =>
      memberDisplayName(a).localeCompare(memberDisplayName(b)),
    );
}

export function countByRole(
  members: TeamMember[],
  roleId: BuiltInRoleId,
): number {
  return members.filter(
    (member) => member.roleId === roleId && member.status !== "deactivated",
  ).length;
}

export function formatShortDate(iso: string | null): string {
  if (!iso) return "—";
  try {
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: "America/Los_Angeles",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}
