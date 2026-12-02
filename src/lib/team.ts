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
};

export type MemberHomeAddress = {
  line1: string;
  city: string;
  state: string;
  zip: string;
};

export type TeamMember = {
  id: string;
  fullName: string;
  /** Optional workplace title — Lead tech, Dispatcher, etc. */
  title: string;
  email: string;
  phone: string;
  photoDataUrl: string | null;
  homeAddress: MemberHomeAddress;
  /** SMS appointment updates consent (set on join in ProBase). */
  smsOptIn: boolean;
  roleId: BuiltInRoleId;
  status: MemberStatus;
  crewIds: string[];
  invitedAt: string | null;
  joinedAt: string | null;
  notes: string;
  createdAt: string;
  updatedAt: string;
};

export type TeamState = {
  members: TeamMember[];
  crews: Crew[];
  updatedAt: string | null;
};

export const TEAM_STORAGE_KEY = "proflow.team.v2";
export const TEAM_STORAGE_KEY_LEGACY = "proflow.team.v1";
export const TEAM_CHANGE_EVENT = "proflow-team-change";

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
  reviews: "Reviews",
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
      reviews: ["Request reviews", "View ratings"],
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
      reviews: ["Request reviews", "View ratings"],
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
      reviews: ["Request reviews", "View ratings"],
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
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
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
    name: "North Route",
    color: CREW_COLORS[0],
    startLocation: "1200 Industrial Pkwy, Oakland, CA 94607",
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
    name: "Bay Facilities",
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
    name: "Swing Shift",
    color: CREW_COLORS[2],
    startLocation: "412 Valencia St, San Francisco, CA 94103",
    endLocation: "",
    workStart: "12:00",
    workEnd: "20:00",
    workDays: [1, 2, 3, 4, 5, 6],
    memberIds: ["mem-riley", "mem-pending"],
    createdAt: seedAt,
    updatedAt: seedAt,
  },
];

export const DEFAULT_MEMBERS: TeamMember[] = [
  {
    id: "mem-owner",
    fullName: "Kabir Singh",
    title: "Owner",
    email: "kabir@proflow.demo",
    phone: "(415) 555-0100",
    photoDataUrl: null,
    homeAddress: {
      line1: "88 Pier Ave",
      city: "San Francisco",
      state: "CA",
      zip: "94111",
    },
    smsOptIn: true,
    roleId: "owner",
    status: "active",
    crewIds: ["crew-north"],
    invitedAt: null,
    joinedAt: "2026-09-01T16:00:00.000Z",
    notes: "Business owner — seed profile aligned with workspace settings.",
    createdAt: seedAt,
    updatedAt: seedAt,
  },
  {
    id: "mem-jordan",
    fullName: "Jordan Lee",
    title: "Office admin",
    email: "jordan@proflow.demo",
    phone: "(415) 555-0142",
    photoDataUrl: null,
    homeAddress: {
      line1: "210 Fell St",
      city: "San Francisco",
      state: "CA",
      zip: "94102",
    },
    smsOptIn: true,
    roleId: "admin",
    status: "active",
    crewIds: ["crew-north"],
    invitedAt: "2026-09-04T16:00:00.000Z",
    joinedAt: "2026-09-05T18:00:00.000Z",
    notes: "Runs office + dispatch for commercial accounts.",
    createdAt: seedAt,
    updatedAt: seedAt,
  },
  {
    id: "mem-alex",
    fullName: "Alex Rivera",
    title: "Operations manager",
    email: "alex@proflow.demo",
    phone: "(415) 555-0166",
    photoDataUrl: null,
    homeAddress: {
      line1: "900 Market St",
      city: "San Francisco",
      state: "CA",
      zip: "94102",
    },
    smsOptIn: true,
    roleId: "manager",
    status: "active",
    crewIds: ["crew-bay"],
    invitedAt: "2026-09-10T16:00:00.000Z",
    joinedAt: "2026-09-11T17:30:00.000Z",
    notes: "Cross-crew manager for facilities jobs.",
    createdAt: seedAt,
    updatedAt: seedAt,
  },
  {
    id: "mem-priya",
    fullName: "Priya Nair",
    title: "North Route lead",
    email: "priya@proflow.demo",
    phone: "(510) 555-0191",
    photoDataUrl: null,
    homeAddress: {
      line1: "1200 Industrial Pkwy",
      city: "Oakland",
      state: "CA",
      zip: "94607",
    },
    smsOptIn: true,
    roleId: "crew_chief",
    status: "active",
    crewIds: ["crew-north"],
    invitedAt: "2026-10-01T15:00:00.000Z",
    joinedAt: "2026-10-02T16:00:00.000Z",
    notes: "North Route lead — handles crew check-ins and site access.",
    createdAt: seedAt,
    updatedAt: seedAt,
  },
  {
    id: "mem-diego",
    fullName: "Diego Morales",
    title: "Field tech",
    email: "diego@proflow.demo",
    phone: "(650) 555-0128",
    photoDataUrl: null,
    homeAddress: {
      line1: "44 Castro St",
      city: "Mountain View",
      state: "CA",
      zip: "94041",
    },
    smsOptIn: true,
    roleId: "crew_standard",
    status: "active",
    crewIds: ["crew-bay"],
    invitedAt: "2026-10-08T15:00:00.000Z",
    joinedAt: "2026-10-09T19:00:00.000Z",
    notes: "",
    createdAt: seedAt,
    updatedAt: seedAt,
  },
  {
    id: "mem-sam",
    fullName: "Sam Okonkwo",
    title: "Field tech",
    email: "sam@proflow.demo",
    phone: "(408) 555-0174",
    photoDataUrl: null,
    homeAddress: {
      line1: "18 University Ave",
      city: "Palo Alto",
      state: "CA",
      zip: "94301",
    },
    smsOptIn: false,
    roleId: "crew_standard",
    status: "active",
    crewIds: ["crew-bay"],
    invitedAt: "2026-10-12T15:00:00.000Z",
    joinedAt: "2026-10-13T18:20:00.000Z",
    notes: "",
    createdAt: seedAt,
    updatedAt: seedAt,
  },
  {
    id: "mem-riley",
    fullName: "Riley Chen",
    title: "Seasonal helper",
    email: "riley@proflow.demo",
    phone: "(415) 555-0133",
    photoDataUrl: null,
    homeAddress: {
      line1: "412 Valencia St",
      city: "San Francisco",
      state: "CA",
      zip: "94103",
    },
    smsOptIn: true,
    roleId: "crew_limited",
    status: "active",
    crewIds: ["crew-swing"],
    invitedAt: "2026-11-02T16:00:00.000Z",
    joinedAt: "2026-11-03T17:00:00.000Z",
    notes: "Seasonal helper — limited contact visibility.",
    createdAt: seedAt,
    updatedAt: seedAt,
  },
  {
    id: "mem-pending",
    fullName: "Morgan Ellis",
    title: "",
    email: "morgan@proflow.demo",
    phone: "",
    photoDataUrl: null,
    homeAddress: emptyHomeAddress(),
    smsOptIn: false,
    roleId: "crew_standard",
    status: "pending",
    crewIds: ["crew-swing"],
    invitedAt: "2026-11-28T17:00:00.000Z",
    joinedAt: null,
    notes: "Invite sent — waiting to accept and finish phone, address, photo.",
    createdAt: seedAt,
    updatedAt: seedAt,
  },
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
    photoDataUrl: null,
    homeAddress: emptyHomeAddress(),
    smsOptIn: true,
    roleId: "crew_standard",
    status: "pending",
    crewIds: [],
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

function migrateHomeAddress(raw: unknown): MemberHomeAddress {
  if (!raw || typeof raw !== "object") return emptyHomeAddress();
  const address = raw as Record<string, unknown>;
  return {
    line1: typeof address.line1 === "string" ? address.line1 : "",
    city: typeof address.city === "string" ? address.city : "",
    state: typeof address.state === "string" ? address.state : "",
    zip: typeof address.zip === "string" ? address.zip : "",
  };
}

function migrateMember(raw: Record<string, unknown>): TeamMember {
  const roleId = (
    typeof raw.roleId === "string" && raw.roleId in ROLE_BY_ID
      ? raw.roleId
      : "crew_standard"
  ) as BuiltInRoleId;
  const status: MemberStatus =
    raw.status === "pending" || raw.status === "deactivated"
      ? raw.status
      : "active";
  return {
    id: typeof raw.id === "string" ? raw.id : id("mem"),
    fullName: typeof raw.fullName === "string" ? raw.fullName : "",
    title: typeof raw.title === "string" ? raw.title : "",
    email: typeof raw.email === "string" ? raw.email : "",
    phone: typeof raw.phone === "string" ? raw.phone : "",
    photoDataUrl:
      typeof raw.photoDataUrl === "string" ? raw.photoDataUrl : null,
    homeAddress: migrateHomeAddress(raw.homeAddress),
    smsOptIn: raw.smsOptIn == null ? true : Boolean(raw.smsOptIn),
    roleId,
    status,
    crewIds: Array.isArray(raw.crewIds)
      ? raw.crewIds.filter((item): item is string => typeof item === "string")
      : [],
    invitedAt: typeof raw.invitedAt === "string" ? raw.invitedAt : null,
    joinedAt: typeof raw.joinedAt === "string" ? raw.joinedAt : null,
    notes: typeof raw.notes === "string" ? raw.notes : "",
    createdAt:
      typeof raw.createdAt === "string" ? raw.createdAt : new Date().toISOString(),
    updatedAt:
      typeof raw.updatedAt === "string" ? raw.updatedAt : new Date().toISOString(),
  };
}

function migrateCrew(raw: Record<string, unknown>): Crew {
  const workDaysRaw = Array.isArray(raw.workDays) ? raw.workDays : [1, 2, 3, 4, 5];
  const workDays = workDaysRaw
    .map((day) => Number(day))
    .filter((day): day is WorkDay => day >= 0 && day <= 6) as WorkDay[];
  return {
    id: typeof raw.id === "string" ? raw.id : id("crew"),
    name: typeof raw.name === "string" ? raw.name : "Untitled crew",
    color: typeof raw.color === "string" ? raw.color : CREW_COLORS[0],
    startLocation: typeof raw.startLocation === "string" ? raw.startLocation : "",
    endLocation: typeof raw.endLocation === "string" ? raw.endLocation : "",
    workStart: typeof raw.workStart === "string" ? raw.workStart : "08:00",
    workEnd: typeof raw.workEnd === "string" ? raw.workEnd : "17:00",
    workDays: workDays.length ? workDays : [1, 2, 3, 4, 5],
    memberIds: Array.isArray(raw.memberIds)
      ? raw.memberIds.filter((item): item is string => typeof item === "string")
      : [],
    createdAt:
      typeof raw.createdAt === "string" ? raw.createdAt : new Date().toISOString(),
    updatedAt:
      typeof raw.updatedAt === "string" ? raw.updatedAt : new Date().toISOString(),
  };
}

function parseState(raw: string | null): TeamState {
  if (!raw) {
    return { members: DEFAULT_MEMBERS, crews: DEFAULT_CREWS, updatedAt: null };
  }
  try {
    const parsed = JSON.parse(raw) as Partial<TeamState> & {
      members?: Record<string, unknown>[];
      crews?: Record<string, unknown>[];
    };
    return {
      members: parsed.members?.map(migrateMember) ?? DEFAULT_MEMBERS,
      crews: parsed.crews?.map(migrateCrew) ?? DEFAULT_CREWS,
      updatedAt: parsed.updatedAt ?? null,
    };
  } catch {
    return { members: DEFAULT_MEMBERS, crews: DEFAULT_CREWS, updatedAt: null };
  }
}

const SERVER_SNAPSHOT: TeamState = {
  members: DEFAULT_MEMBERS,
  crews: DEFAULT_CREWS,
  updatedAt: null,
};

let cachedRaw: string | null = null;
let cachedState: TeamState = SERVER_SNAPSHOT;

export function getTeamSnapshot(): TeamState {
  if (typeof window === "undefined") {
    return SERVER_SNAPSHOT;
  }
  const raw =
    window.localStorage.getItem(TEAM_STORAGE_KEY) ??
    window.localStorage.getItem(TEAM_STORAGE_KEY_LEGACY);
  if (raw === cachedRaw) return cachedState;
  cachedRaw = raw;
  cachedState = parseState(raw);
  return cachedState;
}

export function getServerTeamSnapshot(): TeamState {
  return SERVER_SNAPSHOT;
}

export function subscribeTeam(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const handle = () => onStoreChange();
  window.addEventListener("storage", handle);
  window.addEventListener(TEAM_CHANGE_EVENT, handle);
  return () => {
    window.removeEventListener("storage", handle);
    window.removeEventListener(TEAM_CHANGE_EVENT, handle);
  };
}

function writeState(members: TeamMember[], crews: Crew[]): TeamState {
  const next: TeamState = {
    members,
    crews,
    updatedAt: new Date().toISOString(),
  };
  if (typeof window !== "undefined") {
    const raw = JSON.stringify(next);
    window.localStorage.setItem(TEAM_STORAGE_KEY, raw);
    cachedRaw = raw;
    cachedState = next;
    window.dispatchEvent(new Event(TEAM_CHANGE_EVENT));
  }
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
    email: member.email.trim().toLowerCase(),
    fullName: member.fullName.trim(),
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

export function inviteMember(input: {
  email: string;
  fullName: string;
  roleId: BuiltInRoleId;
  crewIds: string[];
}): TeamState {
  const now = new Date().toISOString();
  const member = emptyMember({
    email: input.email.trim().toLowerCase(),
    fullName: input.fullName.trim(),
    roleId: input.roleId === "owner" ? "admin" : input.roleId,
    status: "pending",
    crewIds: input.crewIds,
    invitedAt: now,
    joinedAt: null,
  });
  return upsertMember(member);
}

export function resendInvite(memberId: string): TeamState {
  const { members } = getTeamSnapshot();
  const member = members.find((item) => item.id === memberId);
  if (!member || member.status !== "pending") return getTeamSnapshot();
  return upsertMember({
    ...member,
    invitedAt: new Date().toISOString(),
  });
}

export function revokeInvite(memberId: string): TeamState {
  const state = getTeamSnapshot();
  const member = state.members.find((item) => item.id === memberId);
  if (!member || member.status !== "pending") return state;
  const members = state.members.filter((item) => item.id !== memberId);
  const crews = state.crews.map((crew) => ({
    ...crew,
    memberIds: crew.memberIds.filter((idValue) => idValue !== memberId),
  }));
  const synced = syncMembership(members, crews);
  return writeState(synced.members, synced.crews);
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

export function removeMember(memberId: string): TeamState {
  const state = getTeamSnapshot();
  const member = state.members.find((item) => item.id === memberId);
  if (!member || member.roleId === "owner") return state;
  const members = state.members.filter((item) => item.id !== memberId);
  const crews = state.crews.map((crew) => ({
    ...crew,
    memberIds: crew.memberIds.filter((idValue) => idValue !== memberId),
  }));
  const synced = syncMembership(members, crews);
  return writeState(synced.members, synced.crews);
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
  return writeState(synced.members, synced.crews);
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
