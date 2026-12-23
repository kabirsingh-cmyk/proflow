/**
 * Membership capability gates.
 * Source of truth: `organization_members.role` (owner | admin | office | tech).
 * Catalog roles in `BUILT_IN_ROLES` remain roster display — not what *you* can do.
 */

export type MembershipRole = "owner" | "admin" | "office" | "tech";

export const MEMBERSHIP_ROLES: MembershipRole[] = [
  "owner",
  "admin",
  "office",
  "tech",
];

export const MEMBERSHIP_ROLE_LABELS: Record<MembershipRole, string> = {
  owner: "Owner",
  admin: "Admin",
  office: "Office",
  tech: "Field tech",
};

/** Fine-grained capabilities used by nav, pages, and dangerous actions. */
export type Capability =
  | "nav.home"
  | "nav.schedule"
  | "nav.dispatch"
  | "nav.jobs"
  | "nav.assessments"
  | "nav.quotes"
  | "nav.sales"
  | "nav.invoices"
  | "nav.inventory"
  | "nav.expenses"
  | "nav.parts"
  | "nav.checklists"
  | "nav.priceBook"
  | "nav.timesheets"
  | "nav.activity"
  | "nav.insights"
  | "nav.customers"
  | "nav.team"
  | "nav.help"
  | "nav.profile"
  | "settings.business"
  | "settings.payments"
  | "settings.integrations"
  | "action.inviteMembers"
  | "action.manageTeam"
  | "action.archiveCustomers"
  | "action.editPayRates"
  | "action.exportRecords"
  | "action.editPriceBook"
  | "action.invoiceMoney"
  | "action.completeVisitInvoice"
  | "action.createJobs"
  | "action.inventoryWarehouse"
  | "action.expensesManage"
  | "action.approveTimesheets"
  | "action.viewJobMargins";

const ALL: Capability[] = [
  "nav.home",
  "nav.schedule",
  "nav.dispatch",
  "nav.jobs",
  "nav.assessments",
  "nav.quotes",
  "nav.sales",
  "nav.invoices",
  "nav.inventory",
  "nav.expenses",
  "nav.parts",
  "nav.checklists",
  "nav.priceBook",
  "nav.timesheets",
  "nav.activity",
  "nav.insights",
  "nav.customers",
  "nav.team",
  "nav.help",
  "nav.profile",
  "settings.business",
  "settings.payments",
  "settings.integrations",
  "action.inviteMembers",
  "action.manageTeam",
  "action.archiveCustomers",
  "action.editPayRates",
  "action.exportRecords",
  "action.editPriceBook",
  "action.invoiceMoney",
  "action.completeVisitInvoice",
  "action.createJobs",
  "action.inventoryWarehouse",
  "action.expensesManage",
  "action.approveTimesheets",
  "action.viewJobMargins",
];

const TECH_CAPS: Capability[] = [
  "nav.home",
  "nav.schedule",
  "nav.jobs",
  "nav.parts",
  "nav.checklists",
  "nav.inventory",
  "nav.expenses",
  "nav.timesheets",
  "nav.customers",
  "nav.help",
  "nav.profile",
];

const OFFICE_CAPS: Capability[] = ALL.filter(
  (cap) =>
    // Invites, pay rates, and record export stay owner/admin
    // (invite RPC + payroll / customer-book sensitivity).
    cap !== "action.inviteMembers" &&
    cap !== "action.editPayRates" &&
    cap !== "action.exportRecords",
);

const ROLE_CAPS: Record<MembershipRole, ReadonlySet<Capability>> = {
  owner: new Set(ALL),
  admin: new Set(ALL),
  office: new Set(OFFICE_CAPS),
  tech: new Set(TECH_CAPS),
};

export function parseMembershipRole(raw: unknown): MembershipRole | null {
  if (raw === "owner" || raw === "admin" || raw === "office" || raw === "tech") {
    return raw;
  }
  return null;
}

export function membershipRoleLabel(role: MembershipRole | null): string {
  if (!role) return "Unknown";
  return MEMBERSHIP_ROLE_LABELS[role];
}

export function can(
  role: MembershipRole | null | undefined,
  capability: Capability,
): boolean {
  // Local preview / unsigned: treat as owner so demos stay usable.
  if (!role) return true;
  return ROLE_CAPS[role].has(capability);
}

export function cannot(
  role: MembershipRole | null | undefined,
  capability: Capability,
): boolean {
  return !can(role, capability);
}

export function isOfficeOrAbove(role: MembershipRole | null | undefined): boolean {
  return role === "owner" || role === "admin" || role === "office" || !role;
}

export function isAdminOrOwner(role: MembershipRole | null | undefined): boolean {
  return role === "owner" || role === "admin" || !role;
}

export function isFieldTech(role: MembershipRole | null | undefined): boolean {
  return role === "tech";
}

/** Map a pathname to the capability that unlocks it (null = always allowed). */
export function capabilityForPath(pathname: string): Capability | null {
  if (
    pathname.startsWith("/login") ||
    pathname.startsWith("/signup") ||
    pathname.startsWith("/auth") ||
    pathname.startsWith("/portal")
  ) {
    return null;
  }
  if (pathname === "/" || pathname === "") return "nav.home";
  if (pathname.startsWith("/schedule")) return "nav.schedule";
  if (pathname === "/jobs") return null;
  if (pathname.startsWith("/jobs")) return "nav.jobs";
  if (pathname.startsWith("/assessments")) return "nav.assessments";
  if (pathname.startsWith("/quotes")) return "nav.quotes";
  if (pathname.startsWith("/f/") || pathname.startsWith("/api/f/")) return null;
  if (pathname.startsWith("/requests")) return "nav.sales";
  if (pathname.startsWith("/sales")) return "nav.sales";
  if (pathname.startsWith("/payments")) return "nav.invoices";
  if (pathname.startsWith("/invoices")) return "nav.invoices";
  if (pathname.startsWith("/inventory")) return "nav.inventory";
  if (pathname.startsWith("/expenses")) return "nav.expenses";
  if (pathname === "/time" || pathname.startsWith("/time/")) return null;
  if (pathname === "/items" || pathname.startsWith("/items/")) return null;
  if (pathname.startsWith("/parts-requests")) return "nav.parts";
  if (pathname.startsWith("/checklists")) return "nav.checklists";
  if (pathname.startsWith("/price-book")) return "nav.priceBook";
  if (pathname.startsWith("/timesheets")) return "nav.timesheets";
  if (pathname.startsWith("/activity")) return "nav.activity";
  if (pathname.startsWith("/insights")) return "nav.insights";
  if (pathname.startsWith("/customers")) return "nav.customers";
  if (pathname.startsWith("/support")) return "nav.customers";
  if (pathname.startsWith("/team")) return "nav.team";
  if (pathname.startsWith("/help")) return "nav.help";
  if (pathname.startsWith("/profile")) return "nav.profile";
  if (pathname.startsWith("/custom-fields")) return "settings.business";
  if (pathname.startsWith("/integrations")) return "settings.integrations";
  return null;
}

export function deniedCopy(capability: Capability): {
  title: string;
  body: string;
} {
  switch (capability) {
    case "nav.invoices":
    case "action.invoiceMoney":
    case "action.completeVisitInvoice":
      return {
        title: "Invoices are office-only",
        body: "Field techs finish the visit; office drafts and collects on invoices.",
      };
    case "nav.quotes":
    case "nav.assessments":
    case "nav.sales":
      return {
        title: "Sales pipeline is office-only",
        body: "Assessments and quotes stay with dispatch / office — ask them to send you the job.",
      };
    case "nav.priceBook":
    case "action.editPriceBook":
      return {
        title: "Price book is locked",
        body: "Only office, admin, and owner can view or edit flat rates.",
      };
    case "nav.team":
    case "action.inviteMembers":
    case "action.manageTeam":
      return {
        title: "Team admin is locked",
        body: "Invites and roster admin are limited to owners and admins.",
      };
    case "nav.dispatch":
      return {
        title: "Dispatch is office-only",
        body: "Use Schedule and Jobs for your day. Dispatch stays with the office.",
      };
    case "nav.activity":
      return {
        title: "Flow activity is office-only",
        body: "The automation event log is for office and admins watching the job loop.",
      };
    case "nav.insights":
      return {
        title: "Insights is office-only",
        body: "Shop metrics — jobs, invoiced, AR, margins — stay with office and owners.",
      };
    case "settings.business":
    case "settings.payments":
    case "settings.integrations":
      return {
        title: "Business settings are locked",
        body: "Payments, QuickBooks, and shop profile are managed by office or owners.",
      };
    case "action.archiveCustomers":
      return {
        title: "Cannot archive customers",
        body: "Archiving the customer book is an office action.",
      };
    case "action.editPayRates":
      return {
        title: "Pay rates are locked",
        body: "Only owners and admins can edit member pay.",
      };
    case "action.exportRecords":
      return {
        title: "Export is locked",
        body: "Only owners and admins can download the customer book.",
      };
    case "action.approveTimesheets":
      return {
        title: "Timesheet approval is office-only",
        body: "Field techs submit their own drafts; office approves and locks for pay-period prep.",
      };
    case "action.viewJobMargins":
      return {
        title: "Job margins are office-only",
        body: "Labor vs invoice margin stays with office and admins — not on the tech job loop.",
      };
    case "action.createJobs":
      return {
        title: "Dispatch creates jobs",
        body: "Field techs run assigned visits — office books new jobs and stops.",
      };
    case "action.inventoryWarehouse":
      return {
        title: "Warehouse is office-only",
        body: "Receive, counts, and fulfill stay with the shop. Techs consume from their truck.",
      };
    case "nav.expenses":
      return {
        title: "Expenses are locked",
        body: "Receipt capture stays with field and office roles that can open Expenses.",
      };
    case "action.expensesManage":
      return {
        title: "Expense admin is office-only",
        body: "Voiding and QuickBooks stub actions stay with office and owners.",
      };
    default:
      return {
        title: "You don’t have access",
        body: "Your membership role doesn’t include this surface. Ask an owner or admin if you need it.",
      };
  }
}
