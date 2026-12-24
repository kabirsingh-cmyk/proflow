/** Assessments — Visit the Property First (photos or on-site). */

import {
  displayName,
  getCustomersSnapshot,
  siteCoords,
  siteLabel,
  type Customer,
  type Site,
} from "@/lib/customers";
import {
  SITE_COORDS,
  addDaysIso,
  emptyJob,
  formatDayShort,
  formatTime,
  sortOrderForStartTime,
  todayIsoDate,
  upsertJob,
  type Job,
} from "@/lib/schedule";

import {
  getWorkspaceState,
  subscribeWorkspace,
  workspaceDeleteAssessment,
  workspaceDeleteRequest,
  workspaceUpsertAssessment,
  workspaceUpsertRequest,
} from "@/lib/workspace/store";
import { createEntityId } from "@/lib/ids";

export type AssessmentStatus =
  | "draft"
  | "waiting_on_customer"
  | "visit_scheduled"
  | "completed"
  | "cancelled";

export type AssessmentMethod = "photos" | "onsite";

export type Assessment = {
  id: string;
  customerId: string;
  siteId: string;
  status: AssessmentStatus;
  method: AssessmentMethod | null;
  /** Question shown on the customer photo-upload link. */
  photoQuestion: string;
  /** Opaque token used in the shareable link (local stub). */
  photoLinkToken: string | null;
  photoLinkCreatedAt: string | null;
  /** Calendar stop created when on-site is booked. */
  visitJobId: string | null;
  visitDate: string | null;
  visitStartTime: string | null;
  visitDurationMinutes: number | null;
  notes: string;
  /** Draft quote created via Backoffice quote.from_assessment_propose. */
  quoteId: string | null;
  /** Photos the customer sent through the photo link. */
  customerPhotos: {
    id: string;
    label: string;
    createdAt: string;
    path: string;
    url?: string | null;
  }[];
  /** Note the customer sent with those photos. */
  customerReply: string;
  createdAt: string;
  updatedAt: string;
};

export type AssessmentsState = {
  assessments: Assessment[];
  updatedAt: string | null;
};

export const ASSESSMENTS_STORAGE_KEY = "proflow.assessments.v2";
export const ASSESSMENTS_STORAGE_KEY_LEGACY = "proflow.assessments.v1";

export const ASSESSMENT_STATUS_LABELS: Record<AssessmentStatus, string> = {
  draft: "Draft",
  waiting_on_customer: "Waiting on customer",
  visit_scheduled: "Visit scheduled",
  completed: "Completed",
  cancelled: "Cancelled",
};

export const VISIT_DURATIONS = [30, 45, 60] as const;

function id(prefix: string): string {
  return createEntityId(prefix);
}

export function createAssessmentId(): string {
  return id("asm");
}

export function createPhotoToken(): string {
  return id("lnk");
}

export function emptyAssessment(
  partial?: Partial<Assessment>,
): Assessment {
  const now = new Date().toISOString();
  return {
    id: createAssessmentId(),
    customerId: "",
    siteId: "",
    status: "draft",
    method: null,
    photoQuestion: "",
    photoLinkToken: null,
    photoLinkCreatedAt: null,
    visitJobId: null,
    visitDate: null,
    visitStartTime: null,
    visitDurationMinutes: null,
    notes: "",
    quoteId: null,
    customerPhotos: [],
    customerReply: "",
    createdAt: now,
    updatedAt: now,
    ...partial,
  };
}

const seedAt = "2026-12-02T20:00:00.000Z";

export const DEFAULT_ASSESSMENTS: Assessment[] = [
  emptyAssessment({
    id: "asm-nguyen-photos",
    customerId: "cus-nguyen",
    siteId: "site-nguyen-1",
    status: "waiting_on_customer",
    method: "photos",
    photoQuestion:
      "Can you send a few pictures of the rooftop RTUs, curb flashings, and the VAV boxes in the OR wing?",
    photoLinkToken: "lnk-nguyen-demo",
    photoLinkCreatedAt: seedAt,
    createdAt: seedAt,
    updatedAt: seedAt,
  }),
  emptyAssessment({
    id: "asm-nguyen-onsite",
    customerId: "cus-nguyen",
    siteId: "site-nguyen-2",
    status: "visit_scheduled",
    method: "onsite",
    visitJobId: "job-asm-nguyen-onsite",
    visitDate: "2026-12-03",
    visitStartTime: "09:00",
    visitDurationMinutes: 30,
    notes: "Seeded on-site Assessment for outpatient heat-pump / pharmacy cooler scope.",
    createdAt: seedAt,
    updatedAt: seedAt,
  }),
];

/** Empty until the workspace is ready. Demo rows stay on DEFAULT_ASSESSMENTS for deliberate seed paths. */
const SERVER_SNAPSHOT: AssessmentsState = {
  assessments: [],
  updatedAt: null,
};

let cachedAssessmentsSnapshot: AssessmentsState | null = null;
let cachedAssessmentsUpdatedAt: string | null = null;
let cachedAssessmentsRef: Assessment[] | null = null;

function readStorage(): AssessmentsState {
  if (typeof window === "undefined") {
    return SERVER_SNAPSHOT;
  }
  const ws = getWorkspaceState();
  if (ws.ready) {
    if (
      cachedAssessmentsSnapshot &&
      cachedAssessmentsUpdatedAt === ws.updatedAt &&
      cachedAssessmentsRef === ws.assessments
    ) {
      return cachedAssessmentsSnapshot;
    }
    cachedAssessmentsUpdatedAt = ws.updatedAt;
    cachedAssessmentsRef = ws.assessments;
    cachedAssessmentsSnapshot = {
      assessments: ws.assessments,
      updatedAt: ws.updatedAt,
    };
    return cachedAssessmentsSnapshot;
  }
  return SERVER_SNAPSHOT;
}

export function getAssessmentsSnapshot(): AssessmentsState {
  return readStorage();
}

export function getServerAssessmentsSnapshot(): AssessmentsState {
  return SERVER_SNAPSHOT;
}

export function subscribeAssessments(onStoreChange: () => void): () => void {
  return subscribeWorkspace(onStoreChange);
}

export function getAssessment(id: string): Assessment | undefined {
  return readStorage().assessments.find((item) => item.id === id);
}

export function upsertAssessment(assessment: Assessment): AssessmentsState {
  const existed = Boolean(getAssessment(assessment.id));
  const now = new Date().toISOString();
  const next = { ...assessment, updatedAt: now };
  workspaceUpsertAssessment(next);
  if (!existed) {
    void import("@/lib/flow").then(({ flowEmitAssessmentCreated }) =>
      flowEmitAssessmentCreated(next),
    );
  }
  return getAssessmentsSnapshot();
}

/** Requests created by linking this assessment start with that history line. */
function requestCreatedForAssessment(history: Array<{ text: string }>): boolean {
  return history[0]?.text === "Assessment";
}

export function deleteAssessment(id: string): AssessmentsState {
  for (const request of getWorkspaceState().requests) {
    if (request.assessmentId !== id) continue;
    if (requestCreatedForAssessment(request.history)) {
      workspaceDeleteRequest(request.id);
      continue;
    }
    workspaceUpsertRequest({
      ...request,
      assessmentId: null,
      kind: "service",
      updatedAt: new Date().toISOString(),
    });
  }
  workspaceDeleteAssessment(id);
  return getAssessmentsSnapshot();
}

export function assessmentCustomer(
  assessment: Assessment,
): Customer | undefined {
  return getCustomersSnapshot().customers.find(
    (customer) => customer.id === assessment.customerId,
  );
}

export function assessmentSite(assessment: Assessment): Site | undefined {
  const customer = assessmentCustomer(assessment);
  return customer?.sites.find((site) => site.id === assessment.siteId);
}

export function photoLinkUrl(assessment: Assessment): string | null {
  if (!assessment.photoLinkToken) return null;
  if (typeof window === "undefined") {
    return `/assessments/${assessment.id}/customer-upload?t=${assessment.photoLinkToken}`;
  }
  return `${window.location.origin}/assessments/${assessment.id}/customer-upload?t=${assessment.photoLinkToken}`;
}

export function smsPhotoDraft(assessment: Assessment): string {
  const customer = assessmentCustomer(assessment);
  const name = customer ? displayName(customer).split("·")[0].trim() : "there";
  const first = name.split(" ")[0] || "there";
  const link = photoLinkUrl(assessment) || "[link]";
  const question =
    assessment.photoQuestion.trim() ||
    "Please send a few photos of the property.";
  return `Hi ${first} — ${question} Upload here: ${link}`;
}

export function openAssessments(assessments: Assessment[]): Assessment[] {
  return assessments.filter(
    (item) =>
      item.status === "draft" ||
      item.status === "waiting_on_customer" ||
      item.status === "visit_scheduled",
  );
}

export function groupOpenAssessments(assessments: Assessment[]): {
  waiting: Assessment[];
  scheduled: Assessment[];
  draft: Assessment[];
} {
  const open = openAssessments(assessments);
  return {
    waiting: open.filter((item) => item.status === "waiting_on_customer"),
    scheduled: open.filter((item) => item.status === "visit_scheduled"),
    draft: open.filter((item) => item.status === "draft"),
  };
}

export function assessmentListMeta(assessment: Assessment): string {
  if (assessment.status === "visit_scheduled" && assessment.visitDate) {
    const when = [
      `Visit ${formatDayShort(assessment.visitDate)}`,
      assessment.visitStartTime
        ? formatTime(assessment.visitStartTime)
        : null,
      assessment.visitDurationMinutes
        ? `${assessment.visitDurationMinutes} minutes`
        : null,
    ]
      .filter(Boolean)
      .join(" · ");
    return when;
  }
  if (assessment.status === "waiting_on_customer") {
    const asked = assessment.photoLinkCreatedAt || assessment.updatedAt;
    try {
      const label = new Intl.DateTimeFormat("en-US", {
        month: "short",
        day: "numeric",
        timeZone: "America/Los_Angeles",
      }).format(new Date(asked));
      return `Asked · ${label}`;
    } catch {
      return "Asked · waiting on photos";
    }
  }
  return ASSESSMENT_STATUS_LABELS[assessment.status];
}

export function siteSummaryLine(site: Site | undefined): string {
  if (!site) return "No site selected";
  return siteLabel(site);
}

/** Create assessment + calendar Assessment stop; returns updated assessment. */
export function bookOnsiteVisit(input: {
  assessment: Assessment;
  date: string;
  startTime: string;
  durationMinutes: number;
  crewId?: string | null;
}): Assessment {
  const { assessment, date, startTime, durationMinutes, crewId } = input;
  const site = assessmentSite(assessment);
  const coords = site
    ? siteCoords(site, SITE_COORDS)
    : assessment.siteId
      ? SITE_COORDS[assessment.siteId]
      : undefined;
  const job: Job = emptyJob({
    kind: "assessment",
    title: "Assessment",
    service: "Assessment",
    customerId: assessment.customerId || null,
    siteId: assessment.siteId || null,
    address: site
      ? [site.line1, site.city, site.state].filter(Boolean).join(", ")
      : "",
    accessNotes: site?.accessNotes || "",
    crewId: crewId ?? null,
    assigneeId: null,
    date,
    startTime,
    durationMinutes: Math.max(15, durationMinutes),
    priceCents: 0,
    recurrence: "one_off",
    onDemand: false,
    lat: coords?.lat ?? null,
    lng: coords?.lng ?? null,
    notes: assessment.notes,
    sortOrder: sortOrderForStartTime(date, startTime),
  });
  upsertJob(job);

  const next: Assessment = {
    ...assessment,
    method: "onsite",
    status: "visit_scheduled",
    visitJobId: job.id,
    visitDate: date,
    visitStartTime: startTime,
    visitDurationMinutes: durationMinutes,
    updatedAt: new Date().toISOString(),
  };
  upsertAssessment(next);
  void import("@/lib/flow").then(({ flowEmitAssessmentBooked }) =>
    flowEmitAssessmentBooked(next),
  );
  return next;
}

/** Mark photos requested + mint share link. */
export function publishPhotoAsk(
  assessment: Assessment,
  question: string,
): Assessment {
  const now = new Date().toISOString();
  const next: Assessment = {
    ...assessment,
    method: "photos",
    status: "waiting_on_customer",
    photoQuestion: question.trim(),
    photoLinkToken: assessment.photoLinkToken || createPhotoToken(),
    photoLinkCreatedAt: now,
    updatedAt: now,
  };
  upsertAssessment(next);
  return next;
}

export function defaultVisitDate(): string {
  return addDaysIso(todayIsoDate(), 1);
}
