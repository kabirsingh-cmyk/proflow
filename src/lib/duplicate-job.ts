/**
 * Pure “Duplicate job” clone (ProBase parity).
 * No path-alias imports so node:test can load this module directly.
 */

export type DuplicateJobLine = {
  id: string;
  priceBookItemId: string;
  name: string;
  description: string;
  quantity: number;
  unitCents: number;
  itemType: "labor" | "material" | "other";
};

export type DuplicateJobChecklistItem = {
  id: string;
  label: string;
  type: "checkbox" | "number" | "short_text";
  required: boolean;
  unit: string;
  sortOrder: number;
  checked: boolean;
  numberValue: number | null;
  textValue: string;
};

export type DuplicateJobChecklist = {
  id: string;
  templateId: string;
  templateName: string;
  attachedAt: string;
  items: DuplicateJobChecklistItem[];
};

/** Structural subset of Job — enough to clone plan fields. */
export type DuplicateJobSource = {
  id: string;
  kind: "job" | "stop" | "assessment";
  title: string;
  service: string;
  customerId: string | null;
  siteId: string | null;
  address: string;
  accessNotes: string;
  crewId: string | null;
  assigneeId: string | null;
  startTime: string;
  durationMinutes: number;
  priority: "normal" | "high" | "urgent";
  recurrence: "one_off" | "weekly" | "biweekly" | "monthly" | "on_demand";
  /** Present on series anchors and generated siblings. */
  seriesId?: string | null;
  recurrenceEndDate: string | null;
  visitBillingMode: "per_visit" | "manual";
  sortOrder: number;
  lat: number | null;
  lng: number | null;
  priceCents: number | null;
  billingType: "flat_rate" | "time_and_materials";
  priceBookLines: DuplicateJobLine[];
  onDemand: boolean;
  notes: string;
  internalNotes: string;
  attachedChecklists: DuplicateJobChecklist[];
};

export type DuplicatedJob = DuplicateJobSource & {
  seriesId: string | null;
  status: "scheduled";
  driveMinutes: null;
  liveEtaMinutes: null;
  liveEtaUpdatedAt: null;
  liveEtaStatus: null;
  rescheduledFrom: null;
  startedAt: null;
  pausedAt: null;
  onSiteAccumulatedMs: 0;
  visitNotes: "";
  customerReportNotes: "";
  checklistItems: { id: string; label: string; done: boolean }[];
  charges: [];
  beforePhotos: [];
  afterPhotos: [];
  invoiceId: null;
  completedAt: null;
  workOrderPhase: "open";
  currentVisitIndex: 1;
  visits: {
    index: 1;
    kind: "diagnose";
    status: "scheduled";
    date: string;
    startTime: string;
    durationMinutes: number;
    completedAt: null;
    outcome: null;
    notes: "";
    invoiceId: null;
  }[];
  partsRequestId: null;
  partsQuoteId: null;
  diagnoseNotes: "";
  date: string;
  createdAt: string;
  updatedAt: string;
};

export type DuplicateJobOptions = {
  /** Calendar day YYYY-MM-DD for the new visit. */
  date: string;
  /** Override clock / ids in tests. */
  now?: string;
  newId?: string;
};

/** Shown in UI + thrown/returned when a recurring series would be cloned. */
export const DUPLICATE_RECURRING_BLOCKED_MESSAGE =
  "Recurring jobs can’t be duplicated — that would start a second visit series and the customer would get double visits. Edit the existing series schedule, or create a new one-off job instead.";

function isRecurringSource(
  source: Pick<DuplicateJobSource, "recurrence" | "seriesId">,
): boolean {
  return (
    source.recurrence === "weekly" ||
    source.recurrence === "biweekly" ||
    source.recurrence === "monthly" ||
    Boolean(source.seriesId)
  );
}

/**
 * Human-readable reason the job cannot be duplicated, or null if allowed
 * (aside from date validation in `buildDuplicatedJob`).
 */
export function getDuplicateJobBlockReason(
  source: Pick<DuplicateJobSource, "kind" | "recurrence" | "seriesId">,
): string | null {
  if (source.kind === "stop") {
    return "Route stops can’t be duplicated — schedule a job instead.";
  }
  if (isRecurringSource(source)) {
    return DUPLICATE_RECURRING_BLOCKED_MESSAGE;
  }
  return null;
}

function newId(prefix: string): string {
  const clean = prefix.replace(/[^a-z0-9]+/gi, "").toLowerCase() || "id";
  const suffix =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().replace(/-/g, "")
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  return `${clean}_${suffix}`;
}

/**
 * Build a fresh scheduled job from an existing one.
 * Copies plan fields (customer/site, service, price book lines, billing,
 * duration, crew, access/job notes, checklist templates with blank answers).
 * Does **not** copy visit execution: completed visits, photos, charges,
 * timers, invoices/payments, parts requests, report notes, or unique ids.
 *
 * Recurring jobs / series members are refused (would create a second series).
 */
export function buildDuplicatedJob(
  source: DuplicateJobSource,
  opts: DuplicateJobOptions,
): DuplicatedJob | null {
  if (getDuplicateJobBlockReason(source)) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(opts.date)) return null;

  const now = opts.now ?? new Date().toISOString();
  const id = opts.newId ?? newId("job");
  const date = opts.date;
  const startTime = source.startTime || "09:00";
  const durationMinutes = source.durationMinutes || 60;
  const titleBase = source.title.trim() || source.service.trim() || "Job";

  return {
    id,
    kind: source.kind === "assessment" ? "assessment" : "job",
    title: `${titleBase} (copy)`,
    service: source.service,
    customerId: source.customerId,
    siteId: source.siteId,
    address: source.address,
    accessNotes: source.accessNotes,
    crewId: source.crewId,
    assigneeId: source.assigneeId,
    date,
    startTime,
    durationMinutes,
    status: "scheduled",
    priority: source.priority,
    recurrence: source.recurrence,
    seriesId: null,
    recurrenceEndDate: source.recurrenceEndDate,
    visitBillingMode: source.visitBillingMode,
    sortOrder: source.sortOrder,
    driveMinutes: null,
    liveEtaMinutes: null,
    liveEtaUpdatedAt: null,
    liveEtaStatus: null,
    lat: source.lat,
    lng: source.lng,
    priceCents: source.priceCents,
    billingType: source.billingType,
    priceBookLines: (source.priceBookLines || []).map((line) => ({
      ...line,
      id: newId("pbl"),
    })),
    onDemand: source.onDemand,
    rescheduledFrom: null,
    notes: source.notes,
    internalNotes: source.internalNotes,
    startedAt: null,
    pausedAt: null,
    onSiteAccumulatedMs: 0,
    visitNotes: "",
    customerReportNotes: "",
    checklistItems: [
      { id: "check-before", label: "Before photos", done: false },
      { id: "check-after", label: "After photos", done: false },
    ],
    attachedChecklists: (source.attachedChecklists || []).map((att) => ({
      id: newId("att"),
      templateId: att.templateId,
      templateName: att.templateName,
      attachedAt: now,
      items: att.items.map((item) => ({
        ...item,
        checked: false,
        numberValue: null,
        textValue: "",
      })),
    })),
    charges: [],
    beforePhotos: [],
    afterPhotos: [],
    invoiceId: null,
    completedAt: null,
    workOrderPhase: "open",
    currentVisitIndex: 1,
    visits: [
      {
        index: 1,
        kind: "diagnose",
        status: "scheduled",
        date,
        startTime,
        durationMinutes,
        completedAt: null,
        outcome: null,
        notes: "",
        invoiceId: null,
      },
    ],
    partsRequestId: null,
    partsQuoteId: null,
    diagnoseNotes: "",
    createdAt: now,
    updatedAt: now,
  };
}
