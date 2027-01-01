import type { Assessment } from "@/lib/assessments";
import type { RequestHistoryEntry, RequestLifecycle, ServiceRequest } from "@/lib/requests";
import { migrateCustomFieldValues } from "@/lib/custom-fields";
import {
  alignCustomerTypeTags,
  type AdditionalContact,
  type CardOnFile,
  type Customer,
  type CustomerNote,
  type Site,
} from "@/lib/customers";
import type { PaymentTerms } from "@/lib/settings";
import {
  migrateServiceAgreement,
  type ServiceAgreement,
} from "@/lib/service-agreements-core";
import type { Invoice } from "@/lib/invoices";
import type { CreditMemo, CreditMemoLine, CreditMemoStatus } from "@/lib/credit-memos";
import { parseInvoicePaymentMethod, type InvoicePayment } from "@/lib/payments";
import {
  parseQuoteApprovalMethod,
  parseQuoteApprovedVia,
} from "@/lib/quote-approval";
import { parseQuoteKind } from "@/lib/change-orders";
import { parseQuoteTier, type Quote } from "@/lib/quotes";
import { ensureJobVisits, type Job } from "@/lib/schedule";
import {
  normalizeFollowUpAutomations,
  normalizeVisitReminderDaysBefore,
} from "@/lib/automations";
import type { WorkspaceSettings } from "@/lib/settings";
import {
  blankWorkspaceSettings,
  parseLaborRateCents,
  parseTargetMarginBps,
} from "@/lib/settings";
import { normalizePartsMarkupTiers } from "@/lib/parts-markup";
import { normalizeQuoteFeePackLines } from "@/lib/quote-fee-pack";

import type { Crew, TeamMember } from "@/lib/team";
import { migrateJobPriceBookLines } from "@/lib/price-book";

type Row = Record<string, unknown>;

function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function num(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function bool(value: unknown, fallback = false): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function iso(value: unknown): string | null {
  if (typeof value !== "string" || !value) return null;
  return value;
}

function dateStr(value: unknown): string | null {
  if (typeof value !== "string" || !value) return null;
  return value.slice(0, 10);
}

export function customerFromRows(
  row: Row,
  sites: Site[],
  notes: CustomerNote[],
  agreements: ServiceAgreement[] = [],
): Customer {
  const customerType =
    String(row.customer_type ?? "")
      .trim()
      .toLowerCase() === "residential"
      ? "residential"
      : "commercial";
  return {
    id: str(row.id),
    companyName: str(row.company_name),
    customerType,
    firstName: str(row.first_name),
    lastName: str(row.last_name),
    phone: str(row.phone),
    email: str(row.email),
    contactPreference:
      row.contact_preference === "calls" ||
      row.contact_preference === "text" ||
      row.contact_preference === "none"
        ? row.contact_preference
        : null,
    deliveryPreference: row.delivery_preference === "text" ? "text" : "email",
    tags: alignCustomerTypeTags(
      Array.isArray(row.tags)
        ? row.tags.filter((t): t is string => typeof t === "string")
        : [],
      customerType,
    ),
    archived: bool(row.archived),
    fromImport: bool(row.from_import),
    hasJob: bool(row.has_job),
    lastVisitAt: iso(row.last_visit_at),
    nextVisitAt: iso(row.next_visit_at),
    unpaidCents: num(row.unpaid_cents),
    authUserId: typeof row.auth_user_id === "string" ? row.auth_user_id : null,
    laborRateCents: parseLaborRateCents(row.labor_rate_cents),
    customFieldValues: migrateCustomFieldValues(row.custom_field_values),
    sites,
    notes,
    agreements,
    ...customerProfileFromStaff(row.profile),
    createdAt: str(row.created_at, new Date().toISOString()),
    updatedAt: str(row.updated_at, new Date().toISOString()),
    version: num(row.version, 1),
    staffVersion: num(row.staff_version, 1),
  };
}

function paymentTermsOf(raw: unknown): PaymentTerms | null {
  if (
    raw === "upon_receipt" ||
    raw === "net_7" ||
    raw === "net_15" ||
    raw === "net_30" ||
    raw === "custom"
  ) {
    return raw;
  }
  return null;
}

function stringList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter(Boolean);
}

function additionalContactsOf(raw: unknown): AdditionalContact[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    if (typeof row.id !== "string" || !row.id) return [];
    return [
      {
        id: row.id,
        name: str(row.name),
        role: str(row.role),
        phone: str(row.phone),
        email: str(row.email),
      },
    ];
  });
}

function cardOnFileOf(raw: unknown): CardOnFile | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const last4 = str(row.last4).replace(/\D/g, "").slice(-4);
  if (last4.length !== 4) return null;
  return {
    brand: str(row.brand, "Card"),
    last4,
    expMonth: num(row.expMonth, num(row.exp_month, 0)),
    expYear: num(row.expYear, num(row.exp_year, 0)),
  };
}

export function customerProfileFromStaff(raw: unknown): Pick<
  Customer,
  | "extraPhones"
  | "extraEmails"
  | "additionalContacts"
  | "paymentTerms"
  | "customDueDays"
  | "parentCustomerId"
  | "billToParent"
  | "cardOnFile"
> {
  const profile =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    extraPhones: stringList(profile.extraPhones ?? profile.extra_phones),
    extraEmails: stringList(profile.extraEmails ?? profile.extra_emails),
    additionalContacts: additionalContactsOf(
      profile.additionalContacts ?? profile.additional_contacts,
    ),
    paymentTerms: paymentTermsOf(profile.paymentTerms ?? profile.payment_terms),
    customDueDays:
      typeof profile.customDueDays === "number"
        ? profile.customDueDays
        : typeof profile.custom_due_days === "number"
          ? profile.custom_due_days
          : null,
    parentCustomerId:
      typeof profile.parentCustomerId === "string"
        ? profile.parentCustomerId
        : typeof profile.parent_customer_id === "string"
          ? profile.parent_customer_id
          : null,
    billToParent: bool(profile.billToParent ?? profile.bill_to_parent),
    cardOnFile: cardOnFileOf(profile.cardOnFile ?? profile.card_on_file),
  };
}

export function customerProfileToStaff(customer: Customer): Record<string, unknown> {
  return {
    extraPhones: customer.extraPhones ?? [],
    extraEmails: customer.extraEmails ?? [],
    additionalContacts: customer.additionalContacts ?? [],
    paymentTerms: customer.paymentTerms ?? null,
    customDueDays: customer.customDueDays ?? null,
    parentCustomerId: customer.parentCustomerId ?? null,
    billToParent: customer.billToParent === true,
    cardOnFile: customer.cardOnFile ?? null,
  };
}

export function agreementFromRow(row: Row): ServiceAgreement | null {
  return migrateServiceAgreement(row, str(row.customer_id));
}

export function agreementToRow(
  agreement: ServiceAgreement,
  organizationId: string,
): Row {
  return {
    id: agreement.id,
    organization_id: organizationId,
    customer_id: agreement.customerId,
    site_id: agreement.siteId,
    name: agreement.name,
    start_date: agreement.startDate,
    term_start_date: agreement.termStartDate || agreement.startDate,
    end_date: agreement.endDate,
    visit_allowance: agreement.visitAllowance,
    status: agreement.status,
    series_id: agreement.seriesId,
    renewed_at: agreement.renewedAt,
    ended_at: agreement.endedAt,
    created_at: agreement.createdAt,
    updated_at: agreement.updatedAt,
  };
}

export function siteFromRow(row: Row): Site {
  return {
    id: str(row.id),
    name: str(row.name),
    kind:
      row.kind === "residence" ||
      row.kind === "condo" ||
      row.kind === "rental" ||
      row.kind === "commercial" ||
      row.kind === "retail" ||
      row.kind === "other"
        ? row.kind
        : "other",
    line1: str(row.line1),
    line2: str(row.line2),
    city: str(row.city),
    state: str(row.state),
    zip: str(row.zip),
    country: str(row.country, "US"),
    isPrimary: bool(row.is_primary),
    isBilling: bool(row.is_billing),
    lockedGate: bool(row.locked_gate),
    dogOnSite: bool(row.dog_on_site),
    accessNotes: str(row.access_notes),
    note: str(row.note),
    lat: typeof row.lat === "number" && Number.isFinite(row.lat) ? row.lat : null,
    lng: typeof row.lng === "number" && Number.isFinite(row.lng) ? row.lng : null,
    placeId: typeof row.place_id === "string" ? row.place_id : null,
    version: num(row.version, 1),
    staffVersion: num(row.staff_version, 1),
  };
}

export function noteFromRow(row: Row): CustomerNote {
  return {
    id: str(row.id),
    body: str(row.body),
    createdAt: str(row.created_at, new Date().toISOString()),
    scope: row.scope === "site" ? "site" : "customer",
    siteId: typeof row.site_id === "string" ? row.site_id : null,
    version: num(row.version, 1),
  };
}

/** Staff-only customer fields. Portal SELECT on customers does not include these. */
export function customerStaffToRow(
  customer: Customer,
  organizationId: string,
): Row {
  return {
    customer_id: customer.id,
    organization_id: organizationId,
    tags: customer.tags,
    custom_field_values: customer.customFieldValues ?? {},
    profile: customerProfileToStaff(customer),
    updated_at: new Date().toISOString(),
  };
}

export function mergeCustomerStaff(row: Row, staff: Row | null | undefined): Row {
  if (!staff) return row;
  return {
    ...row,
    tags: staff.tags,
    custom_field_values: staff.custom_field_values,
    profile: staff.profile,
    staff_version: staff.version,
  };
}

export function customerToRow(customer: Customer, organizationId: string): Row {
  return {
    id: customer.id,
    organization_id: organizationId,
    company_name: customer.companyName,
    customer_type: customer.customerType,
    first_name: customer.firstName,
    last_name: customer.lastName,
    phone: customer.phone,
    email: customer.email,
    contact_preference: customer.contactPreference,
    delivery_preference: customer.deliveryPreference,
    archived: customer.archived,
    from_import: customer.fromImport,
    has_job: customer.hasJob,
    last_visit_at: customer.lastVisitAt,
    next_visit_at: customer.nextVisitAt,
    unpaid_cents: customer.unpaidCents,
    auth_user_id: customer.authUserId,
    labor_rate_cents: customer.laborRateCents ?? null,
    created_at: customer.createdAt,
    updated_at: customer.updatedAt,
  };
}

export function siteToRow(
  site: Site,
  customerId: string,
  organizationId: string,
  sortIndex: number,
): Row {
  return {
    id: site.id,
    organization_id: organizationId,
    customer_id: customerId,
    name: site.name,
    kind: site.kind,
    line1: site.line1,
    line2: site.line2,
    city: site.city,
    state: site.state,
    zip: site.zip,
    country: site.country,
    is_primary: site.isPrimary,
    is_billing: site.isBilling,
    locked_gate: site.lockedGate,
    dog_on_site: site.dogOnSite,
    lat: site.lat,
    lng: site.lng,
    place_id: site.placeId,
    sort_index: sortIndex,
    updated_at: new Date().toISOString(),
  };
}

export function siteStaffToRow(
  site: Site,
  organizationId: string,
): Row {
  return {
    site_id: site.id,
    organization_id: organizationId,
    access_notes: site.accessNotes,
    note: site.note,
    updated_at: new Date().toISOString(),
  };
}

export function mergeSiteStaff(row: Row, staff: Row | null | undefined): Row {
  if (!staff) return row;
  return {
    ...row,
    access_notes: staff.access_notes,
    note: staff.note,
    staff_version: staff.version,
  };
}

export function noteToRow(
  note: CustomerNote,
  customerId: string,
  organizationId: string,
): Row {
  return {
    id: note.id,
    organization_id: organizationId,
    customer_id: customerId,
    body: note.body,
    scope: note.scope,
    site_id: note.siteId,
    created_at: note.createdAt,
  };
}

export function crewFromRow(row: Row): Crew {
  return {
    id: str(row.id),
    name: str(row.name),
    color: str(row.color, "#1f7a68"),
    startLocation: str(row.start_location),
    endLocation: str(row.end_location),
    workStart: str(row.work_start, "08:00"),
    workEnd: str(row.work_end, "17:00"),
    workDays: Array.isArray(row.work_days)
      ? row.work_days
          .map((d) => Number(d))
          .filter((d): d is 0 | 1 | 2 | 3 | 4 | 5 | 6 => d >= 0 && d <= 6)
      : [1, 2, 3, 4, 5],
    memberIds: Array.isArray(row.member_ids)
      ? row.member_ids.filter((id): id is string => typeof id === "string")
      : [],
    createdAt: str(row.created_at, new Date().toISOString()),
    updatedAt: str(row.updated_at, new Date().toISOString()),
    version: num(row.version, 1),
  };
}

export function crewToRow(crew: Crew, organizationId: string): Row {
  return {
    id: crew.id,
    organization_id: organizationId,
    name: crew.name,
    color: crew.color,
    start_location: crew.startLocation,
    end_location: crew.endLocation,
    work_start: crew.workStart,
    work_end: crew.workEnd,
    work_days: crew.workDays,
    member_ids: crew.memberIds,
    created_at: crew.createdAt,
    updated_at: crew.updatedAt,
  };
}

export function memberFromRow(row: Row): TeamMember {
  const home =
    row.home_address && typeof row.home_address === "object"
      ? (row.home_address as Record<string, unknown>)
      : {};
  return {
    id: str(row.id),
    fullName: str(row.full_name),
    title: str(row.title),
    email: str(row.email),
    phone: str(row.phone),
    secondaryPhone: str(row.secondary_phone),
    preferredContact:
      row.preferred_contact === "call" ||
      row.preferred_contact === "text" ||
      row.preferred_contact === "email"
        ? row.preferred_contact
        : "text",
    photoDataUrl: typeof row.photo_data_url === "string" ? row.photo_data_url : null,
    homeAddress: {
      line1: str(home.line1),
      city: str(home.city),
      state: str(home.state),
      zip: str(home.zip),
    },
    smsOptIn: row.sms_opt_in == null ? true : bool(row.sms_opt_in, true),
    employeeId: str(row.employee_id),
    employmentType:
      row.employment_type === "w2" ||
      row.employment_type === "1099" ||
      row.employment_type === "owner" ||
      row.employment_type === "other"
        ? row.employment_type
        : "w2",
    employmentStatus:
      row.employment_status === "full_time" ||
      row.employment_status === "part_time" ||
      row.employment_status === "seasonal" ||
      row.employment_status === "on_call"
        ? row.employment_status
        : "full_time",
    hireDate: dateStr(row.hire_date),
    skills: Array.isArray(row.skills)
      ? row.skills.filter((s): s is string => typeof s === "string")
      : [],
    credentials: Array.isArray(row.credentials) ? (row.credentials as TeamMember["credentials"]) : [],
    availabilityDays: Array.isArray(row.availability_days)
      ? row.availability_days
          .map((d) => Number(d))
          .filter((d): d is 0 | 1 | 2 | 3 | 4 | 5 | 6 => d >= 0 && d <= 6)
      : [1, 2, 3, 4, 5],
    preferredShift:
      row.preferred_shift === "morning" ||
      row.preferred_shift === "day" ||
      row.preferred_shift === "evening" ||
      row.preferred_shift === "flexible"
        ? row.preferred_shift
        : "day",
    maxJobsPerDay:
      typeof row.max_jobs_per_day === "number" ? row.max_jobs_per_day : null,
    payType:
      row.pay_type === "hourly" ||
      row.pay_type === "salary" ||
      row.pay_type === "piece" ||
      row.pay_type === "none"
        ? row.pay_type
        : "none",
    payRateCents: typeof row.pay_rate_cents === "number" ? row.pay_rate_cents : null,
    payNotes: str(row.pay_notes),
    vehicleLabel: str(row.vehicle_label),
    equipmentNotes: str(row.equipment_notes),
    emergencyName: str(row.emergency_name),
    emergencyPhone: str(row.emergency_phone),
    emergencyRelation: str(row.emergency_relation),
    activity: Array.isArray(row.activity) ? (row.activity as TeamMember["activity"]) : [],
    roleId:
      row.role_id === "owner" ||
      row.role_id === "admin" ||
      row.role_id === "manager" ||
      row.role_id === "crew_chief" ||
      row.role_id === "crew_standard" ||
      row.role_id === "crew_limited"
        ? row.role_id
        : "crew_standard",
    status:
      row.status === "pending" || row.status === "deactivated"
        ? row.status
        : "active",
    crewIds: Array.isArray(row.crew_ids)
      ? row.crew_ids.filter((id): id is string => typeof id === "string")
      : [],
    authUserId:
      typeof row.auth_user_id === "string" ? row.auth_user_id : null,
    invitedAt: iso(row.invited_at),
    joinedAt: iso(row.joined_at),
    notes: str(row.notes),
    createdAt: str(row.created_at, new Date().toISOString()),
    updatedAt: str(row.updated_at, new Date().toISOString()),
    version: num(row.version, 1),
  };
}

export function memberToRow(member: TeamMember, organizationId: string): Row {
  return {
    id: member.id,
    organization_id: organizationId,
    full_name: member.fullName,
    title: member.title,
    email: member.email,
    phone: member.phone,
    secondary_phone: member.secondaryPhone,
    preferred_contact: member.preferredContact,
    photo_data_url: member.photoDataUrl,
    home_address: member.homeAddress,
    sms_opt_in: member.smsOptIn,
    employee_id: member.employeeId,
    employment_type: member.employmentType,
    employment_status: member.employmentStatus,
    hire_date: member.hireDate,
    skills: member.skills,
    credentials: member.credentials,
    availability_days: member.availabilityDays,
    preferred_shift: member.preferredShift,
    max_jobs_per_day: member.maxJobsPerDay,
    pay_type: member.payType,
    pay_rate_cents: member.payRateCents,
    pay_notes: member.payNotes,
    vehicle_label: member.vehicleLabel,
    equipment_notes: member.equipmentNotes,
    emergency_name: member.emergencyName,
    emergency_phone: member.emergencyPhone,
    emergency_relation: member.emergencyRelation,
    activity: member.activity,
    role_id: member.roleId,
    status: member.status,
    crew_ids: member.crewIds,
    auth_user_id: member.authUserId,
    invited_at: member.invitedAt,
    joined_at: member.joinedAt,
    notes: member.notes,
    created_at: member.createdAt,
    updated_at: member.updatedAt,
  };
}

export function jobFromRow(row: Row): Job {
  const job = ensureJobVisits({
    id: str(row.id),
    kind:
      row.kind === "stop" || row.kind === "assessment" ? row.kind : "job",
    title: str(row.title),
    service: str(row.service),
    customerId: typeof row.customer_id === "string" ? row.customer_id : null,
    siteId: typeof row.site_id === "string" ? row.site_id : null,
    address: str(row.address),
    crewId: typeof row.crew_id === "string" ? row.crew_id : null,
    assigneeId: typeof row.assignee_id === "string" ? row.assignee_id : null,
    date: dateStr(row.date) || new Date().toISOString().slice(0, 10),
    startTime: str(row.start_time, "09:00"),
    durationMinutes: num(row.duration_minutes, 60),
    status:
      row.status === "en_route" ||
      row.status === "in_progress" ||
      row.status === "paused" ||
      row.status === "done" ||
      row.status === "cancelled" ||
      row.status === "rescheduled"
        ? row.status
        : "scheduled",
    priority:
      row.priority === "high" || row.priority === "urgent"
        ? row.priority
        : "normal",
    recurrence:
      row.recurrence === "weekly" ||
      row.recurrence === "biweekly" ||
      row.recurrence === "monthly" ||
      row.recurrence === "on_demand"
        ? row.recurrence
        : "one_off",
    seriesId: typeof row.series_id === "string" ? row.series_id : null,
    recurrenceEndDate: dateStr(row.recurrence_end_date),
    visitBillingMode:
      row.visit_billing_mode === "manual" ? "manual" : "per_visit",
    sortOrder: num(row.sort_order, 100),
    driveMinutes: typeof row.drive_minutes === "number" ? row.drive_minutes : null,
    liveEtaMinutes:
      typeof row.live_eta_minutes === "number" ? row.live_eta_minutes : null,
    liveEtaUpdatedAt: iso(row.live_eta_updated_at),
    liveEtaStatus:
      row.live_eta_status === "ok" || row.live_eta_status === "unavailable"
        ? row.live_eta_status
        : null,
    lat: typeof row.lat === "number" ? row.lat : null,
    lng: typeof row.lng === "number" ? row.lng : null,
    priceCents: typeof row.price_cents === "number" ? row.price_cents : null,
    retentionBps: typeof row.retention_bps === "number" ? row.retention_bps : 0,
    billingType:
      row.billing_type === "flat_rate" ? "flat_rate" : "time_and_materials",
    priceBookLines: migrateJobPriceBookLines(row.price_book_lines),
    activity: Array.isArray(row.activity)
      ? (row.activity as Job["activity"])
      : [],
    onDemand: bool(row.on_demand),
    rescheduledFrom: dateStr(row.rescheduled_from),
    notes: str(row.notes),
    internalNotes: str(row.internal_notes),
    accessNotes: str(row.access_notes),
    startedAt: iso(row.started_at),
    pausedAt: iso(row.paused_at),
    onSiteAccumulatedMs: num(row.on_site_accumulated_ms),
    visitNotes: str(row.visit_notes),
    customerReportNotes: str(row.customer_report_notes),
    checklistItems: Array.isArray(row.checklist_items)
      ? (row.checklist_items as Job["checklistItems"])
      : [],
    attachedChecklists: Array.isArray(row.attached_checklists)
      ? (row.attached_checklists as Job["attachedChecklists"])
      : [],
    customFieldValues: migrateCustomFieldValues(row.custom_field_values),
    // Techs read charges without amounts.
    charges: Array.isArray(row.charges)
      ? (row.charges as Job["charges"]).map((charge) => ({
          ...charge,
          amountCents: charge.amountCents ?? 0,
        }))
      : [],
    beforePhotos: Array.isArray(row.before_photos)
      ? (row.before_photos as Job["beforePhotos"])
      : [],
    afterPhotos: Array.isArray(row.after_photos)
      ? (row.after_photos as Job["afterPhotos"])
      : [],
    invoiceId: typeof row.invoice_id === "string" ? row.invoice_id : null,
    overageInvoicePending: bool(row.overage_invoice_pending),
    completedAt: iso(row.completed_at),
    workOrderPhase:
      row.work_order_phase === "parts_running" ||
      row.work_order_phase === "parts_ready" ||
      row.work_order_phase === "return_scheduled" ||
      row.work_order_phase === "completed" ||
      row.work_order_phase === "cancelled" ||
      row.work_order_phase === "open"
        ? row.work_order_phase
        : "open",
    currentVisitIndex:
      typeof row.current_visit_index === "number" && row.current_visit_index >= 1
        ? Math.min(5, Math.round(row.current_visit_index))
        : 1,
    visits: Array.isArray(row.visits) ? (row.visits as Job["visits"]) : [],
    partsRequestId:
      typeof row.parts_request_id === "string" ? row.parts_request_id : null,
    partsQuoteId:
      typeof row.parts_quote_id === "string" ? row.parts_quote_id : null,
    diagnoseNotes: str(row.diagnose_notes),
    createdAt: str(row.created_at, new Date().toISOString()),
    updatedAt: str(row.updated_at, new Date().toISOString()),
  });
  // Job's type lives with scheduling. The loaded version rides on the object.
  return Object.assign(job, { version: num(row.version, 1) });
}

export function jobToRow(job: Job, organizationId: string): Row {
  return {
    id: job.id,
    organization_id: organizationId,
    kind: job.kind,
    title: job.title,
    service: job.service,
    customer_id: job.customerId,
    site_id: job.siteId,
    address: job.address,
    crew_id: job.crewId,
    assignee_id: job.assigneeId,
    date: job.date,
    start_time: job.startTime,
    duration_minutes: job.durationMinutes,
    status: job.status,
    priority: job.priority,
    recurrence: job.recurrence,
    series_id: job.seriesId,
    recurrence_end_date: job.recurrenceEndDate,
    visit_billing_mode: job.visitBillingMode ?? "per_visit",
    sort_order: job.sortOrder,
    drive_minutes: job.driveMinutes,
    live_eta_minutes: job.liveEtaMinutes,
    live_eta_updated_at: job.liveEtaUpdatedAt,
    live_eta_status: job.liveEtaStatus,
    lat: job.lat,
    lng: job.lng,
    price_cents: job.priceCents,
    billing_type: job.billingType ?? "time_and_materials",
    price_book_lines: job.priceBookLines ?? [],
    on_demand: job.onDemand,
    rescheduled_from: job.rescheduledFrom,
    notes: job.notes,
    started_at: job.startedAt,
    paused_at: job.pausedAt,
    on_site_accumulated_ms: job.onSiteAccumulatedMs,
    customer_report_notes: job.customerReportNotes,
    checklist_items: job.checklistItems,
    attached_checklists: job.attachedChecklists ?? [],
    charges: job.charges,
    before_photos: job.beforePhotos,
    after_photos: job.afterPhotos,
    invoice_id: job.invoiceId,
    overage_invoice_pending: Boolean(job.overageInvoicePending),
    completed_at: job.completedAt,
    work_order_phase: job.workOrderPhase ?? "open",
    current_visit_index: job.currentVisitIndex ?? 1,
    visits: (job.visits ?? []).map((visit) => ({
      index: visit.index,
      kind: visit.kind,
      status: visit.status,
      date: visit.date,
      startTime: visit.startTime,
      durationMinutes: visit.durationMinutes,
      completedAt: visit.completedAt,
      outcome: visit.outcome,
      invoiceId: visit.invoiceId,
      stretches: visit.stretches ?? [],
      ...(visit.onSiteMs !== undefined ? { onSiteMs: visit.onSiteMs } : {}),
      ...(visit.beforePhotos ? { beforePhotos: visit.beforePhotos } : {}),
      ...(visit.afterPhotos ? { afterPhotos: visit.afterPhotos } : {}),
      ...(visit.customerReportNotes !== undefined
        ? { customerReportNotes: visit.customerReportNotes }
        : {}),
      ...(visit.bookLineIds ? { bookLineIds: visit.bookLineIds } : {}),
      ...(visit.diagnosticOnly ? { diagnosticOnly: true } : {}),
      ...(visit.attachedChecklists
        ? { attachedChecklists: visit.attachedChecklists }
        : {}),
    })),
    parts_request_id: job.partsRequestId,
    parts_quote_id: job.partsQuoteId,
    created_at: job.createdAt,
    updated_at: job.updatedAt,
  };
}

export function jobStaffToRow(job: Job, organizationId: string): Row {
  const visitSlotNotes: Record<string, string> = {};
  for (const visit of job.visits ?? []) {
    visitSlotNotes[String(visit.index)] = visit.notes ?? "";
  }
  return {
    job_id: job.id,
    organization_id: organizationId,
    internal_notes: job.internalNotes,
    visit_notes: job.visitNotes,
    diagnose_notes: job.diagnoseNotes ?? "",
    access_notes: job.accessNotes,
    activity: job.activity ?? [],
    custom_field_values: job.customFieldValues ?? {},
    visit_slot_notes: visitSlotNotes,
    updated_at: new Date().toISOString(),
  };
}

export function mergeJobStaff(row: Row, staff: Row | null | undefined): Row {
  if (!staff) return row;
  const slotNotes =
    staff.visit_slot_notes && typeof staff.visit_slot_notes === "object"
      ? (staff.visit_slot_notes as Record<string, unknown>)
      : {};
  const visits = Array.isArray(row.visits)
    ? row.visits.map((visit) => {
        if (!visit || typeof visit !== "object") return visit;
        const record = visit as Record<string, unknown>;
        const key = String(record.index ?? "");
        const notes = slotNotes[key];
        return {
          ...record,
          notes: typeof notes === "string" ? notes : "",
        };
      })
    : row.visits;
  return {
    ...row,
    internal_notes: staff.internal_notes,
    visit_notes: staff.visit_notes,
    diagnose_notes: staff.diagnose_notes,
    access_notes: staff.access_notes,
    activity: staff.activity,
    custom_field_values: staff.custom_field_values,
    visits,
  };
}

export function quoteFromRow(row: Row): Quote {
  return {
    id: str(row.id),
    number: num(row.number, 1),
    customerId: str(row.customer_id),
    siteId: str(row.site_id),
    status:
      row.status === "sent" ||
      row.status === "accepted" ||
      row.status === "declined" ||
      row.status === "expired" ||
      row.status === "void"
        ? row.status
        : "draft",
    title: str(row.title, "New quote"),
    services: Array.isArray(row.services)
      ? (row.services as Quote["services"]).map((service) => ({
          ...service,
          optional: service?.optional === true,
          itemType:
            service?.itemType === "material" || service?.itemType === "other"
              ? service.itemType
              : "labor",
          scheduleNote:
            typeof service?.scheduleNote === "string" ? service.scheduleNote : "",
          priceBookItemId:
            typeof service?.priceBookItemId === "string"
              ? service.priceBookItemId
              : null,
          tier: parseQuoteTier(service?.tier),
        }))
      : [],
    customerMessage: str(row.customer_message),
    privateNotes: str(row.private_notes),
    terms: str(row.terms),
    validUntil: dateStr(row.valid_until),
    depositCents: num(row.deposit_cents),
    taxRateBps: num(row.tax_rate_bps, 875),
    sentVia: row.sent_via === "sms" || row.sent_via === "email" ? row.sent_via : null,
    kind: parseQuoteKind(row.kind),
    jobId: typeof row.job_id === "string" ? row.job_id : null,
    parentQuoteId:
      typeof row.parent_quote_id === "string" ? row.parent_quote_id : null,
    changeOrderNumber:
      typeof row.change_order_number === "number"
        ? row.change_order_number
        : null,
    convertedJobId:
      typeof row.converted_job_id === "string" ? row.converted_job_id : null,
    sentAt: iso(row.sent_at),
    acceptedAt: iso(row.accepted_at),
    declinedAt: iso(row.declined_at),
    approvedVia: parseQuoteApprovedVia(row.approved_via),
    // Office-only fields are not columns on quotes. Portal SELECT returns the
    // whole quotes row, so these stay null unless an office approval row is merged.
    approvedByUserId: null,
    approvedMethod: null,
    approvedByName: null,
    approvalNote: null,
    recordedByName: null,
    activity: Array.isArray(row.activity) ? (row.activity as Quote["activity"]) : [],
    customFieldValues: migrateCustomFieldValues(row.custom_field_values),
    createdAt: str(row.created_at, new Date().toISOString()),
    updatedAt: str(row.updated_at, new Date().toISOString()),
    version: num(row.version, 1),
    staffVersion: num(row.staff_version, 1),
  };
}

export function quoteToRow(quote: Quote, organizationId: string): Row {
  return {
    id: quote.id,
    organization_id: organizationId,
    number: quote.number,
    customer_id: quote.customerId,
    site_id: quote.siteId,
    status: quote.status,
    title: quote.title,
    services: quote.services,
    customer_message: quote.customerMessage,
    terms: quote.terms,
    valid_until: quote.validUntil,
    deposit_cents: quote.depositCents,
    tax_rate_bps: quote.taxRateBps,
    sent_via: quote.sentVia,
    kind: quote.kind === "change_order" ? "change_order" : "quote",
    job_id: quote.kind === "change_order" ? quote.jobId ?? null : null,
    parent_quote_id:
      quote.kind === "change_order" ? quote.parentQuoteId ?? null : null,
    change_order_number:
      quote.kind === "change_order" ? quote.changeOrderNumber ?? null : null,
    converted_job_id: quote.convertedJobId,
    sent_at: quote.sentAt,
    accepted_at: quote.acceptedAt,
    declined_at: quote.declinedAt,
    approved_via: quote.approvedVia,
    created_at: quote.createdAt,
    updated_at: quote.updatedAt,
  };
}

export function quoteStaffToRow(quote: Quote, organizationId: string): Row {
  return {
    quote_id: quote.id,
    organization_id: organizationId,
    private_notes: quote.privateNotes,
    activity: quote.activity,
    custom_field_values: quote.customFieldValues ?? {},
    updated_at: new Date().toISOString(),
  };
}

export function mergeQuoteStaff(row: Row, staff: Row | null | undefined): Row {
  if (!staff) return row;
  return {
    ...row,
    private_notes: staff.private_notes,
    activity: staff.activity,
    custom_field_values: staff.custom_field_values,
    staff_version: staff.version,
  };
}

export function applyOfficeApprovalRow(quote: Quote, row: Row | null): Quote {
  if (!row) return quote;
  return {
    ...quote,
    approvedByUserId:
      typeof row.approved_by_user_id === "string"
        ? row.approved_by_user_id
        : null,
    approvedMethod: parseQuoteApprovalMethod(row.approved_method),
    approvedByName:
      typeof row.approved_by_name === "string" ? row.approved_by_name : null,
    approvalNote:
      typeof row.approval_note === "string" ? row.approval_note : null,
    recordedByName:
      typeof row.recorded_by_name === "string" ? row.recorded_by_name : null,
  };
}

export function invoiceFromRow(row: Row): Invoice {
  const createdAt = str(row.created_at, new Date().toISOString());
  const activity = Array.isArray(row.activity)
    ? (row.activity as Invoice["activity"])
    : [{ id: `iact_${str(row.id)}`, at: createdAt, label: "Created" }];
  return {
    id: str(row.id),
    number: num(row.number, 1),
    customerId: str(row.customer_id),
    siteId: typeof row.site_id === "string" ? row.site_id : null,
    jobId: typeof row.job_id === "string" ? row.job_id : null,
    changeOrderId:
      typeof row.change_order_id === "string" ? row.change_order_id : null,
    ...(num(row.visit_index, 1) > 1 ? { visitIndex: num(row.visit_index, 1) } : {}),
    ...(Array.isArray(row.billed_job_items)
      ? { billedJobItems: row.billed_job_items as string[] }
      : {}),
    status:
      row.status === "sent" ||
      row.status === "paid" ||
      row.status === "overdue" ||
      row.status === "void"
        ? row.status
        : "draft",
    issueDate: dateStr(row.issue_date) || new Date().toISOString().slice(0, 10),
    dueDate: dateStr(row.due_date) || new Date().toISOString().slice(0, 10),
    lineItems: Array.isArray(row.line_items)
      ? (row.line_items as Invoice["lineItems"])
      : [],
    taxRateBps: num(row.tax_rate_bps, 875),
    taxCents: typeof row.tax_cents === "number" ? row.tax_cents : null,
    notes: str(row.notes),
    memo: str(row.memo),
    sentVia:
      row.sent_via === "sms" || row.sent_via === "email" ? row.sent_via : null,
    sentAt: iso(row.sent_at),
    paidAt: iso(row.paid_at),
    paymentMethod:
      row.payment_method === "stripe" ||
      row.payment_method === "venmo" ||
      row.payment_method === "cashapp" ||
      row.payment_method === "paypal" ||
      row.payment_method === "zelle" ||
      row.payment_method === "cash" ||
      row.payment_method === "check" ||
      row.payment_method === "manual"
        ? row.payment_method
        : null,
    paymentIntentId:
      typeof row.payment_intent_id === "string" ? row.payment_intent_id : null,
    activity,
    createdAt,
    updatedAt: str(row.updated_at, new Date().toISOString()),
    amountPaidCents: num(row.amount_paid_cents, 0),
    version: num(row.version, 1),
    qboInvoiceId: typeof row.qbo_invoice_id === "string" ? row.qbo_invoice_id : null,
    qboSyncToken: typeof row.qbo_sync_token === "string" ? row.qbo_sync_token : null,
    qboPushState:
      row.qbo_push_state === "pushing" ||
      row.qbo_push_state === "pending" ||
      row.qbo_push_state === "synced" ||
      row.qbo_push_state === "mismatch" ||
      row.qbo_push_state === "failed"
        ? row.qbo_push_state
        : null,
    qboPushError: typeof row.qbo_push_error === "string" ? row.qbo_push_error : null,
    qboInvoiceLink: typeof row.qbo_invoice_link === "string" ? row.qbo_invoice_link : null,
    remindersPausedAt: iso(row.reminders_paused_at),
    remindersPausedReason:
      typeof row.reminders_paused_reason === "string"
        ? row.reminders_paused_reason
        : null,
    retentionBps: typeof row.retention_bps === "number" ? row.retention_bps : 0,
    retentionSnapshotted: row.retention_snapshotted === true,
    isRetentionRelease: row.is_retention_release === true,
    retentionReleaseBasis:
      row.retention_release_basis === "percent" || row.retention_release_basis === "fixed"
        ? row.retention_release_basis
        : null,
    retentionReleaseBps:
      typeof row.retention_release_bps === "number" ? row.retention_release_bps : null,
    retentionReleaseCents:
      typeof row.retention_release_cents === "number" ? row.retention_release_cents : null,
    retentionReleaseNumber:
      typeof row.retention_release_number === "number" ? row.retention_release_number : null,
  };
}

export function paymentFromRow(row: Row): InvoicePayment {
  return {
    id: str(row.id),
    invoiceId: str(row.invoice_id),
    method: parseInvoicePaymentMethod(row.method) ?? "check",
    amountCents: num(row.amount_cents, 0),
    receivedOn: dateStr(row.received_on) ?? "",
    reference: str(row.reference),
    source: row.source === "quickbooks" ? "quickbooks" : "jobsflow",
    qboPushState:
      row.qbo_push_state === "pending" ||
      row.qbo_push_state === "pushing" ||
      row.qbo_push_state === "synced" ||
      row.qbo_push_state === "failed"
        ? row.qbo_push_state
        : null,
    qboPushError: typeof row.qbo_push_error === "string" && row.qbo_push_error ? row.qbo_push_error : null,
    createdAt: str(row.created_at),
    updatedAt: str(row.updated_at),
  };
}

export function invoiceToRow(invoice: Invoice, organizationId: string): Row {
  return {
    id: invoice.id,
    organization_id: organizationId,
    number: invoice.number,
    customer_id: invoice.customerId,
    site_id: invoice.siteId,
    job_id: invoice.jobId,
    change_order_id: invoice.changeOrderId ?? null,
    status: invoice.status,
    issue_date: invoice.issueDate,
    due_date: invoice.dueDate,
    line_items: invoice.lineItems,
    tax_rate_bps: invoice.taxRateBps,
    tax_cents: invoice.taxCents ?? null,
    memo: invoice.memo,
    sent_via: invoice.sentVia,
    sent_at: invoice.sentAt,
    paid_at: invoice.paidAt,
    payment_method: invoice.paymentMethod,
    payment_intent_id: invoice.paymentIntentId,
    created_at: invoice.createdAt,
    updated_at: invoice.updatedAt,
    reminders_paused_at: invoice.remindersPausedAt ?? null,
    // create_invoice reads these from the RPC payload and stores them on invoice_staff.
    notes: invoice.notes,
    activity: invoice.activity,
    reminders_paused_reason: invoice.remindersPausedReason ?? null,
  };
}

/** Columns that stay on public.invoices. Staff fields go to invoice_staff. */
export function invoiceTableRow(invoice: Invoice, organizationId: string): Row {
  const row = invoiceToRow(invoice, organizationId);
  delete row.notes;
  delete row.activity;
  delete row.reminders_paused_reason;
  return row;
}

export function invoiceStaffToRow(
  invoice: Invoice,
  organizationId: string,
): Row {
  return {
    invoice_id: invoice.id,
    organization_id: organizationId,
    notes: invoice.notes,
    activity: invoice.activity,
    qbo_push_error: invoice.qboPushError ?? null,
    reminders_paused_reason: invoice.remindersPausedReason ?? null,
    updated_at: new Date().toISOString(),
  };
}

export function mergeInvoiceStaff(row: Row, staff: Row | null | undefined): Row {
  if (!staff) return row;
  return {
    ...row,
    notes: staff.notes,
    activity: staff.activity,
    qbo_push_error: staff.qbo_push_error,
    reminders_paused_reason: staff.reminders_paused_reason,
  };
}

export function assessmentFromRow(row: Row): Assessment {
  return {
    id: str(row.id),
    customerId: str(row.customer_id),
    siteId: str(row.site_id),
    status:
      row.status === "waiting_on_customer" ||
      row.status === "visit_scheduled" ||
      row.status === "completed" ||
      row.status === "cancelled"
        ? row.status
        : "draft",
    method: row.method === "photos" || row.method === "onsite" ? row.method : null,
    photoQuestion: str(row.photo_question),
    photoLinkToken:
      typeof row.photo_link_token === "string" ? row.photo_link_token : null,
    photoLinkCreatedAt: iso(row.photo_link_created_at),
    visitJobId: typeof row.visit_job_id === "string" ? row.visit_job_id : null,
    visitDate: dateStr(row.visit_date),
    visitStartTime:
      typeof row.visit_start_time === "string" ? row.visit_start_time : null,
    visitDurationMinutes:
      typeof row.visit_duration_minutes === "number"
        ? row.visit_duration_minutes
        : null,
    notes: str(row.notes),
    quoteId: typeof row.quote_id === "string" ? row.quote_id : null,
    customerPhotos: Array.isArray(row.customer_photos)
      ? row.customer_photos.flatMap((item) => {
          if (!item || typeof item !== "object") return [];
          const photo = item as Record<string, unknown>;
          if (typeof photo.id !== "string" || typeof photo.path !== "string") {
            return [];
          }
          return [
            {
              id: photo.id,
              label: str(photo.label, "Photo"),
              createdAt: str(photo.createdAt, str(photo.created_at)),
              path: photo.path,
              url: typeof photo.url === "string" ? photo.url : null,
            },
          ];
        })
      : [],
    customerReply: str(row.customer_reply),
    createdAt: str(row.created_at, new Date().toISOString()),
    updatedAt: str(row.updated_at, new Date().toISOString()),
  };
}

export function assessmentToRow(
  assessment: Assessment,
  organizationId: string,
): Row {
  return {
    id: assessment.id,
    organization_id: organizationId,
    customer_id: assessment.customerId,
    site_id: assessment.siteId,
    status: assessment.status,
    method: assessment.method,
    photo_question: assessment.photoQuestion,
    photo_link_token: assessment.photoLinkToken,
    photo_link_created_at: assessment.photoLinkCreatedAt,
    visit_job_id: assessment.visitJobId,
    visit_date: assessment.visitDate,
    visit_start_time: assessment.visitStartTime,
    visit_duration_minutes: assessment.visitDurationMinutes,
    notes: assessment.notes,
    quote_id: assessment.quoteId,
    created_at: assessment.createdAt,
    updated_at: assessment.updatedAt,
  };
}

function requestLifecycle(raw: unknown): RequestLifecycle {
  if (
    raw === "needs_approval" ||
    raw === "converted" ||
    raw === "archived"
  ) {
    return raw;
  }
  return "open";
}

function requestHistory(raw: unknown): RequestHistoryEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    if (typeof row.text !== "string") return [];
    return [{ at: str(row.at), text: row.text }];
  });
}

export function requestFromRow(row: Row): ServiceRequest {
  return {
    id: str(row.id),
    customerId: str(row.customer_id),
    siteId: str(row.site_id),
    title: str(row.title),
    details: str(row.details),
    availability: str(row.availability, "Any time"),
    referralSource: str(row.referral_source),
    requestedOn: dateStr(row.requested_on) ?? str(row.requested_on).slice(0, 10),
    lifecycle: requestLifecycle(row.lifecycle),
    kind:
      row.kind === "assessment" || typeof row.assessment_id === "string"
        ? "assessment"
        : "service",
    assessmentId: typeof row.assessment_id === "string" ? row.assessment_id : null,
    quoteId: typeof row.quote_id === "string" ? row.quote_id : null,
    jobId: typeof row.job_id === "string" ? row.job_id : null,
    convertedAt: iso(row.converted_at),
    archivedAt: iso(row.archived_at),
    source: row.source === "contact_form" ? "contact_form" : "manual",
    history: requestHistory(row.history),
    createdAt: str(row.created_at, new Date().toISOString()),
    updatedAt: str(row.updated_at, new Date().toISOString()),
    version: num(row.version, 1),
  };
}

export function requestToRow(
  request: ServiceRequest,
  organizationId: string,
): Row {
  return {
    id: request.id,
    organization_id: organizationId,
    customer_id: request.customerId,
    site_id: request.siteId,
    title: request.title,
    details: request.details,
    availability: request.availability,
    referral_source: request.referralSource,
    requested_on: request.requestedOn,
    lifecycle: request.lifecycle,
    kind: request.kind === "assessment" || request.assessmentId ? "assessment" : "service",
    assessment_id: request.assessmentId,
    quote_id: request.quoteId,
    job_id: request.jobId,
    converted_at: request.convertedAt,
    archived_at: request.archivedAt,
    source: request.source,
    history: request.history,
    created_at: request.createdAt,
    updated_at: request.updatedAt,
  };
}

export function settingsFromJson(raw: unknown): WorkspaceSettings {
  const empty = blankWorkspaceSettings({ updatedAt: null });
  // Existing orgs often omit this flag. needsOnboarding() treats only an
  // explicit false as unfinished, which is how brand-new owner bootstrap writes it.
  const loadedOnboardingComplete = (partial: Partial<WorkspaceSettings>) =>
    typeof partial.onboardingComplete === "boolean"
      ? partial.onboardingComplete
      : true;
  if (!raw || typeof raw !== "object") {
    return { ...empty, onboardingComplete: true };
  }
  const partial = raw as Partial<WorkspaceSettings>;
  return {
    ...empty,
    ...partial,
    onboardingComplete: loadedOnboardingComplete(partial),
    industries: partial.industries ?? empty.industries,
    licenses: partial.licenses ?? empty.licenses,
    laborRateCents: parseLaborRateCents(partial.laborRateCents),
    partsMarkupEnabled:
      typeof partial.partsMarkupEnabled === "boolean"
        ? partial.partsMarkupEnabled
        : empty.partsMarkupEnabled,
    partsMarkupTiers: normalizePartsMarkupTiers(partial.partsMarkupTiers),
    targetMarginBps: parseTargetMarginBps(partial.targetMarginBps),
    quoteFeePackLines: normalizeQuoteFeePackLines(partial.quoteFeePackLines),
    quoteFollowupAutomations: normalizeFollowUpAutomations(
      partial.quoteFollowupAutomations,
      "quote",
    ),
    invoiceFollowupAutomations: normalizeFollowUpAutomations(
      partial.invoiceFollowupAutomations,
      "invoice",
    ),
    visitReminderDaysBefore: normalizeVisitReminderDaysBefore(
      partial.visitReminderDaysBefore,
    ),
  };
}

function creditMemoStatus(raw: unknown): CreditMemoStatus {
  return raw === "issued" || raw === "void" ? raw : "draft";
}

/** Customer-safe row, plus staff fields when the caller could read them. */
export function creditMemoFromRow(row: Row, staff?: Row | null): CreditMemo {
  const lines = Array.isArray(row.line_items) ? (row.line_items as CreditMemoLine[]) : [];
  const activityRaw = staff && Array.isArray(staff.activity) ? staff.activity : row.activity;
  return {
    id: str(row.id),
    number: num(row.number, 1),
    customerId: str(row.customer_id),
    invoiceId: typeof row.invoice_id === "string" ? row.invoice_id : null,
    jobId: typeof row.job_id === "string" ? row.job_id : null,
    changeOrderId: typeof row.change_order_id === "string" ? row.change_order_id : null,
    status: creditMemoStatus(row.status),
    lineItems: lines,
    taxRateBps: num(row.tax_rate_bps, 0),
    memo: str(row.memo),
    notes: staff ? str(staff.notes) : "",
    issuedAt: iso(row.issued_at),
    voidedAt: iso(row.voided_at),
    activity: Array.isArray(activityRaw) ? (activityRaw as CreditMemo["activity"]) : [],
    version: num(row.version, 1),
    qboId: staff && typeof staff.qbo_id === "string" ? staff.qbo_id : null,
    qboSyncToken:
      staff && typeof staff.qbo_sync_token === "string" ? staff.qbo_sync_token : null,
    qboPushState:
      staff?.qbo_push_state === "pushing" ||
      staff?.qbo_push_state === "pending" ||
      staff?.qbo_push_state === "synced" ||
      staff?.qbo_push_state === "mismatch" ||
      staff?.qbo_push_state === "failed"
        ? staff.qbo_push_state
        : null,
    qboPushError:
      staff && typeof staff.qbo_push_error === "string" ? staff.qbo_push_error : null,
    createdAt: str(row.created_at, new Date().toISOString()),
    updatedAt: str(row.updated_at, new Date().toISOString()),
  };
}
