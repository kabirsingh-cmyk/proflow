/** Work requests — Jobber-style inbox. Assessment is optional and scheduled from the request. */

import {
  bookOnsiteVisit,
  emptyAssessment,
  getAssessment,
  upsertAssessment,
  type Assessment,
} from "@/lib/assessments";
import {
  displayName,
  getCustomersSnapshot,
  upsertCustomer,
  type Customer,
} from "@/lib/customers";
import { createEntityId } from "@/lib/ids";
import {
  cancelThisVisit,
  getJob,
  todayIsoDate,
  upsertJob,
} from "@/lib/schedule";
import { shopDateFromIso, shopToday } from "@/lib/request-intake";
import {
  getWorkspaceState,
  subscribeWorkspace,
  workspaceUpsertRequest,
} from "@/lib/workspace/store";

function requestToday(): string {
  try {
    return todayIsoDate();
  } catch {
    return shopToday();
  }
}

export type RequestLifecycle = "open" | "needs_approval" | "converted" | "archived";

export type RequestKind = "service" | "assessment";

export type RequestStatus =
  | "new"
  | "needs_approval"
  | "unscheduled"
  | "today"
  | "upcoming"
  | "overdue"
  | "assessment"
  | "converted"
  | "archived";

export type RequestHistoryEntry = {
  at: string;
  text: string;
};

export type ServiceRequest = {
  id: string;
  customerId: string;
  siteId: string;
  title: string;
  details: string;
  availability: string;
  referralSource: string;
  requestedOn: string;
  lifecycle: RequestLifecycle;
  /** Assessment is a kind of request. A linked assessment also marks the kind. */
  kind: RequestKind;
  assessmentId: string | null;
  quoteId: string | null;
  jobId: string | null;
  convertedAt: string | null;
  archivedAt: string | null;
  source: "manual" | "contact_form";
  history: RequestHistoryEntry[];
  createdAt: string;
  updatedAt: string;
};

export type RequestsState = {
  requests: ServiceRequest[];
  updatedAt: string | null;
};

export const REQUEST_STATUSES: { id: RequestStatus; label: string }[] = [
  { id: "new", label: "New" },
  { id: "needs_approval", label: "Needs approval" },
  { id: "unscheduled", label: "Unscheduled" },
  { id: "today", label: "Today" },
  { id: "upcoming", label: "Upcoming" },
  { id: "overdue", label: "Overdue" },
  { id: "assessment", label: "Assessment" },
  { id: "converted", label: "Converted" },
  { id: "archived", label: "Archived" },
];

export const REQUEST_AVAILABILITY = [
  "Any time",
  "Morning",
  "Afternoon",
  "Evening",
] as const;

export type DateFilter =
  | "all"
  | "last_week"
  | "last_30"
  | "last_month"
  | "this_year"
  | "last_12"
  | "custom";

const SERVER_SNAPSHOT: RequestsState = { requests: [], updatedAt: null };

let cachedRequestsRef: ServiceRequest[] | null = null;
let cachedRequestsUpdatedAt: string | null = null;
let cachedRequestsSnapshot: RequestsState = SERVER_SNAPSHOT;

function readStorage(): RequestsState {
  const ws = getWorkspaceState();
  if (
    cachedRequestsRef === ws.requests &&
    cachedRequestsUpdatedAt === ws.updatedAt
  ) {
    return cachedRequestsSnapshot;
  }
  cachedRequestsRef = ws.requests;
  cachedRequestsUpdatedAt = ws.updatedAt;
  cachedRequestsSnapshot = {
    requests: ws.requests,
    updatedAt: ws.updatedAt,
  };
  return cachedRequestsSnapshot;
}

export function getRequestsSnapshot(): RequestsState {
  return readStorage();
}

export function getServerRequestsSnapshot(): RequestsState {
  return SERVER_SNAPSHOT;
}

export function subscribeRequests(onStoreChange: () => void): () => void {
  return subscribeWorkspace(onStoreChange);
}

export function getRequest(id: string): ServiceRequest | undefined {
  return readStorage().requests.find((item) => item.id === id);
}

export function createRequestId(): string {
  return createEntityId("req");
}

export function emptyRequest(partial?: Partial<ServiceRequest>): ServiceRequest {
  const now = new Date().toISOString();
  const today = requestToday();
  return {
    id: createRequestId(),
    customerId: "",
    siteId: "",
    title: "",
    details: "",
    availability: "Any time",
    referralSource: "Phone",
    requestedOn: today,
    lifecycle: "open",
    kind: "service",
    assessmentId: null,
    quoteId: null,
    jobId: null,
    convertedAt: null,
    archivedAt: null,
    source: "manual",
    history: [{ at: today, text: "Request created internally" }],
    createdAt: now,
    updatedAt: now,
    ...partial,
  };
}

/** A new assessment is also an assessment request when none is linked yet. */
export function linkAssessmentRequest(assessment: Assessment): ServiceRequest {
  const existing = getRequestsSnapshot().requests.find(
    (request) => request.assessmentId === assessment.id,
  );
  if (existing) return existing;
  const next = emptyRequest({
    customerId: assessment.customerId,
    siteId: assessment.siteId,
    title:
      assessment.notes.trim() ||
      assessment.photoQuestion.trim() ||
      "Assessment",
    details: assessment.notes,
    kind: "assessment",
    assessmentId: assessment.id,
    requestedOn: assessment.createdAt.slice(0, 10),
    history: [{ at: assessment.createdAt.slice(0, 10), text: "Assessment" }],
  });
  upsertRequest(next);
  return next;
}

export function upsertRequest(request: ServiceRequest): RequestsState {
  const next = { ...request, updatedAt: new Date().toISOString() };
  workspaceUpsertRequest(next);
  return getRequestsSnapshot();
}

export function requestStatusLabel(status: RequestStatus): string {
  return REQUEST_STATUSES.find((item) => item.id === status)?.label ?? status;
}

export function canActOnRequest(request: ServiceRequest): boolean {
  return request.lifecycle !== "converted" && request.lifecycle !== "archived";
}

/** A request converts once. Later visits to the create screens must not convert it again. */
export function requestAlreadyConverted(request: ServiceRequest): boolean {
  return (
    request.lifecycle === "converted" ||
    request.lifecycle === "archived" ||
    Boolean(request.quoteId) ||
    Boolean(request.jobId)
  );
}

export function requestPrivateNote(request: ServiceRequest): string {
  return [request.details.trim(), request.availability.trim() ? `Availability: ${request.availability.trim()}` : ""]
    .filter(Boolean)
    .join("\n");
}

function visitIsDone(jobId: string | null | undefined): boolean {
  if (!jobId) return false;
  return getJob(jobId)?.status === "done";
}

function cancelScheduledVisit(assessment: Assessment): Assessment {
  const jobId = assessment.visitJobId;
  if (!jobId || visitIsDone(jobId)) return assessment;
  const job = getJob(jobId);
  if (job && job.status !== "cancelled") cancelThisVisit(jobId);
  return {
    ...assessment,
    visitJobId: null,
    visitDate: null,
    visitStartTime: null,
    visitDurationMinutes: null,
  };
}

/** List status. Calendar-relative values come from the linked assessment visit. */
export function requestDisplayStatus(
  request: ServiceRequest,
  assessment: Assessment | null | undefined,
  today = requestToday(),
): RequestStatus {
  if (request.lifecycle === "archived") return "archived";
  if (request.lifecycle === "converted") return "converted";
  if (request.lifecycle === "needs_approval") return "needs_approval";
  if (request.kind === "assessment" && (!assessment || assessment.status === "cancelled")) {
    return "assessment";
  }
  if (!assessment || assessment.status === "cancelled") return "new";
  if (assessment.status === "completed") return "assessment";
  const visitDate = assessment.visitDate;
  if (!visitDate) return "unscheduled";
  if (visitDate === today) return "today";
  if (visitDate > today) return "upcoming";
  return "overdue";
}

export function addDaysIso(iso: string, days: number): string {
  const [year, month, day] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return date.toISOString().slice(0, 10);
}

function mondayOfWeek(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  const weekday = date.getUTCDay();
  const offset = weekday === 0 ? 6 : weekday - 1;
  return addDaysIso(iso, -offset);
}

export function requestDateBounds(
  filter: DateFilter,
  today: string,
  customFrom = "",
  customTo = "",
): [string, string] | null {
  if (filter === "all") return null;
  if (filter === "last_week") {
    const thisMonday = mondayOfWeek(today);
    return [addDaysIso(thisMonday, -7), addDaysIso(thisMonday, -1)];
  }
  if (filter === "last_30") return [addDaysIso(today, -29), today];
  if (filter === "last_month") {
    const [year, month] = today.split("-").map(Number);
    const prevMonth = month === 1 ? 12 : month - 1;
    const prevYear = month === 1 ? year - 1 : year;
    const start = `${prevYear}-${String(prevMonth).padStart(2, "0")}-01`;
    const endDay = new Date(Date.UTC(prevYear, prevMonth, 0)).getUTCDate();
    const end = `${prevYear}-${String(prevMonth).padStart(2, "0")}-${String(endDay).padStart(2, "0")}`;
    return [start, end];
  }
  if (filter === "this_year") {
    const year = today.slice(0, 4);
    return [`${year}-01-01`, `${year}-12-31`];
  }
  if (filter === "last_12") return [addDaysIso(today, -364), today];
  if (filter === "custom") {
    if (!customFrom || !customTo) return null;
    return [customFrom, customTo];
  }
  return null;
}

export function createdOn(request: ServiceRequest): string {
  return shopDateFromIso(request.createdAt);
}

export function requestIsAssessment(request: ServiceRequest): boolean {
  return request.kind === "assessment" || Boolean(request.assessmentId);
}

/** Assessments stored without a request still appear as assessment requests. */
export function requestsWithAssessments(
  requests: ServiceRequest[],
  assessments: Assessment[],
): ServiceRequest[] {
  const linked = new Set(
    requests
      .map((request) => request.assessmentId)
      .filter((id): id is string => Boolean(id)),
  );
  const extras = assessments
    .filter((assessment) => !linked.has(assessment.id))
    .map((assessment) =>
      emptyRequest({
        id: `req-from-${assessment.id}`,
        customerId: assessment.customerId,
        siteId: assessment.siteId,
        title: assessment.notes.trim() || assessment.photoQuestion.trim() || "Assessment",
        details: assessment.notes,
        kind: "assessment",
        assessmentId: assessment.id,
        requestedOn: assessment.createdAt.slice(0, 10),
        createdAt: assessment.createdAt,
        updatedAt: assessment.updatedAt,
        history: [{ at: assessment.createdAt.slice(0, 10), text: "Assessment" }],
      }),
    );
  return [...requests, ...extras].map((request) =>
    requestIsAssessment(request) ? { ...request, kind: "assessment" } : request,
  );
}

export function filterRequests(
  requests: ServiceRequest[],
  assessments: Assessment[],
  statusFilter: RequestStatus | "all",
  dateFilter: DateFilter,
  today: string,
  customFrom = "",
  customTo = "",
  scope: { customerId?: string; siteId?: string; kind?: RequestKind | "all" } = {},
): ServiceRequest[] {
  const bounds = requestDateBounds(dateFilter, today, customFrom, customTo);
  const byId = new Map(assessments.map((item) => [item.id, item]));
  return requests.filter((request) => {
    if (scope.customerId && request.customerId !== scope.customerId) return false;
    if (scope.siteId && request.siteId !== scope.siteId) return false;
    if (scope.kind && scope.kind !== "all" && request.kind !== scope.kind) {
      return false;
    }
    const status = requestDisplayStatus(
      request,
      request.assessmentId ? byId.get(request.assessmentId) : null,
      today,
    );
    if (statusFilter !== "all" && status !== statusFilter) return false;
    if (bounds) {
      const created = createdOn(request);
      if (created < bounds[0] || created > bounds[1]) return false;
    }
    return true;
  });
}

export function requestOverviewCounts(
  requests: ServiceRequest[],
  assessments: Assessment[],
  today = requestToday(),
): Record<RequestStatus, number> {
  const counts = Object.fromEntries(
    REQUEST_STATUSES.map((item) => [item.id, 0]),
  ) as Record<RequestStatus, number>;
  const byId = new Map(assessments.map((item) => [item.id, item]));
  for (const request of requests) {
    const status = requestDisplayStatus(
      request,
      request.assessmentId ? byId.get(request.assessmentId) : null,
      today,
    );
    counts[status] += 1;
  }
  return counts;
}

export function requestMetrics(
  requests: ServiceRequest[],
  today = requestToday(),
): {
  last30: number;
  prev30: number;
  newTrend: number;
  rateLast: number;
  ratePrev: number;
  rateTrend: number;
} {
  const lastFrom = addDaysIso(today, -29);
  const prevFrom = addDaysIso(today, -59);
  const prevTo = addDaysIso(today, -30);
  const last = requests.filter((request) => {
    const created = createdOn(request);
    return created >= lastFrom && created <= today;
  });
  const prev = requests.filter((request) => {
    const created = createdOn(request);
    return created >= prevFrom && created <= prevTo;
  });
  const convertedLast = last.filter(
    (request) => request.lifecycle === "converted" && request.convertedAt,
  ).length;
  const convertedPrev = prev.filter(
    (request) => request.lifecycle === "converted" && request.convertedAt,
  ).length;
  const rateLast = last.length ? (convertedLast / last.length) * 100 : 0;
  const ratePrev = prev.length ? (convertedPrev / prev.length) * 100 : 0;
  const newTrend = prev.length ? ((last.length - prev.length) / prev.length) * 100 : 0;
  const rateTrend = ratePrev ? ((rateLast - ratePrev) / ratePrev) * 100 : 0;
  return {
    last30: last.length,
    prev30: prev.length,
    newTrend,
    rateLast,
    ratePrev,
    rateTrend,
  };
}

export {
  matchCustomerByContact,
  phoneDigits,
  planContactFormSubmit,
  type ContactFormInput,
  type ContactFormPlan,
  shopDateFromIso,
} from "@/lib/request-intake";

function appendHistory(
  request: ServiceRequest,
  text: string,
  today = requestToday(),
): ServiceRequest {
  return {
    ...request,
    history: [...request.history, { at: today, text }],
  };
}

function completeLinkedAssessment(request: ServiceRequest): void {
  if (!request.assessmentId) return;
  const assessment = getAssessment(request.assessmentId);
  if (!assessment || assessment.status === "completed") return;
  upsertAssessment({ ...assessment, status: "completed" });
}

export function scheduleRequestAssessment(input: {
  request: ServiceRequest;
  instructions: string;
  date: string;
  startTime: string;
  durationMinutes: number;
  crewId?: string | null;
  later: boolean;
}): ServiceRequest {
  const { request } = input;
  const existing = request.assessmentId
    ? getAssessment(request.assessmentId)
    : undefined;
  const draft =
    existing ??
    emptyAssessment({
      customerId: request.customerId,
      siteId: request.siteId,
      notes: input.instructions,
    });
  const withNotes = { ...draft, notes: input.instructions, siteId: request.siteId };
  let assessment: Assessment;
  if (input.later) {
    const cleared = cancelScheduledVisit(withNotes);
    assessment = {
      ...cleared,
      method: "onsite",
      status: visitIsDone(withNotes.visitJobId) ? withNotes.status : "draft",
      visitDate: visitIsDone(withNotes.visitJobId) ? withNotes.visitDate : null,
      visitStartTime: visitIsDone(withNotes.visitJobId) ? withNotes.visitStartTime : null,
      visitDurationMinutes: visitIsDone(withNotes.visitJobId)
        ? withNotes.visitDurationMinutes
        : null,
      visitJobId: visitIsDone(withNotes.visitJobId) ? withNotes.visitJobId : null,
    };
    upsertAssessment(assessment);
  } else if (withNotes.visitJobId && getJob(withNotes.visitJobId)) {
    const job = getJob(withNotes.visitJobId)!;
    if (job.status === "done") {
      assessment = withNotes;
    } else {
      upsertJob({
        ...job,
        date: input.date,
        startTime: input.startTime,
        durationMinutes: Math.max(15, input.durationMinutes),
        crewId: input.crewId ?? job.crewId,
        notes: input.instructions,
        status: job.status === "cancelled" ? "scheduled" : job.status,
      });
      assessment = {
        ...withNotes,
        method: "onsite",
        status: "visit_scheduled",
        visitDate: input.date,
        visitStartTime: input.startTime,
        visitDurationMinutes: input.durationMinutes,
      };
      upsertAssessment(assessment);
    }
  } else {
    assessment = bookOnsiteVisit({
      assessment: withNotes,
      date: input.date,
      startTime: input.startTime,
      durationMinutes: input.durationMinutes,
      crewId: input.crewId,
    });
  }
  const today = requestToday();
  const next = appendHistory(
    {
      ...request,
      kind: "assessment",
      assessmentId: assessment.id,
    },
    input.later
      ? "Assessment required, scheduled later"
      : "On-site assessment scheduled",
    today,
  );
  upsertRequest(next);
  return next;
}

export function markRequestAssessmentComplete(request: ServiceRequest): ServiceRequest {
  completeLinkedAssessment(request);
  const next = appendHistory(request, "Assessment marked complete");
  upsertRequest(next);
  return next;
}

export function convertRequestToQuote(
  request: ServiceRequest,
  quoteId: string,
): ServiceRequest {
  if (requestAlreadyConverted(request)) return request;
  completeLinkedAssessment(request);
  const today = requestToday();
  const next = appendHistory(
    {
      ...request,
      lifecycle: "converted",
      quoteId,
      jobId: null,
      convertedAt: new Date().toISOString(),
    },
    `Converted to quote`,
    today,
  );
  upsertRequest(next);
  return next;
}

export function convertRequestToJob(
  request: ServiceRequest,
  jobId: string,
): ServiceRequest {
  if (requestAlreadyConverted(request)) return request;
  completeLinkedAssessment(request);
  const customer = getCustomersSnapshot().customers.find(
    (item) => item.id === request.customerId,
  );
  if (customer && !customer.hasJob) {
    upsertCustomer({
      ...customer,
      hasJob: true,
      updatedAt: new Date().toISOString(),
    });
  }
  const today = requestToday();
  const next = appendHistory(
    {
      ...request,
      lifecycle: "converted",
      jobId,
      quoteId: request.quoteId,
      convertedAt: new Date().toISOString(),
    },
    `Converted to job`,
    today,
  );
  upsertRequest(next);
  return next;
}

export function archiveRequest(request: ServiceRequest): ServiceRequest {
  if (request.assessmentId) {
    const assessment = getAssessment(request.assessmentId);
    if (assessment) upsertAssessment(cancelScheduledVisit(assessment));
  }
  completeLinkedAssessment(request);
  const today = requestToday();
  const next = appendHistory(
    {
      ...request,
      lifecycle: "archived",
      archivedAt: new Date().toISOString(),
    },
    "Request archived. Work will not go ahead.",
    today,
  );
  upsertRequest(next);
  return next;
}

/** Reference text for convert screens. Callers must not copy this into line items. */
export function requestReferenceLines(request: ServiceRequest): string[] {
  return [
    request.title,
    request.details,
    request.availability ? `Availability: ${request.availability}` : "",
  ].filter(Boolean);
}

const seedAt = "2026-12-19T18:00:00.000Z";

export const DEFAULT_REQUESTS: ServiceRequest[] = [
  emptyRequest({
    id: "req-nguyen-pharmacy",
    customerId: "cus-nguyen",
    siteId: "site-nguyen-2",
    title: "Pharmacy cooler not holding setpoint",
    details:
      "Dedicated pharmacy cooler alarm overnight. Need someone to look before clinic hours if possible.",
    availability: "Morning",
    referralSource: "Contact form",
    requestedOn: "2026-12-19",
    source: "contact_form",
    history: [{ at: "2026-12-19", text: "Request created from contact form" }],
    createdAt: seedAt,
    updatedAt: seedAt,
  }),
  emptyRequest({
    id: "req-chen-server",
    customerId: "cus-chen",
    siteId: "site-chen-2",
    title: "Server-closet cooling review",
    details:
      "Split systems + dedicated server-closet cooling. Tenant reported high closet temps last week.",
    availability: "Afternoon",
    referralSource: "Phone",
    requestedOn: "2026-12-16",
    history: [{ at: "2026-12-16", text: "Request created internally" }],
    createdAt: "2026-12-16T18:00:00.000Z",
    updatedAt: "2026-12-16T18:00:00.000Z",
  }),
  emptyRequest({
    id: "req-ortiz-pump",
    customerId: "cus-ortiz",
    siteId: "site-ortiz-1",
    title: "Basement pump room humidity",
    details: "Facilities reported condensation on the basement mechanical walls this morning.",
    availability: "Any time",
    referralSource: "Phone",
    requestedOn: "2026-12-23",
    history: [{ at: "2026-12-23", text: "Request created internally" }],
    createdAt: "2026-12-23T16:00:00.000Z",
    updatedAt: "2026-12-23T16:00:00.000Z",
  }),
];

export function requestCustomer(request: ServiceRequest): Customer | undefined {
  return getCustomersSnapshot().customers.find(
    (customer) => customer.id === request.customerId,
  );
}

export function requestClientLabel(customer: Customer | undefined): string {
  return customer ? displayName(customer) : "Unknown customer";
}
