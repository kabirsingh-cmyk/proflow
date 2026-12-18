/** Pure helpers for service agreements — safe for unit tests. */

export type ServiceAgreementStatus = "active" | "ended";

export type ServiceAgreement = {
  id: string;
  customerId: string;
  name: string;
  siteId: string | null;
  startDate: string;
  /** First day of the current term. Create uses startDate; renew sets today. */
  termStartDate: string;
  endDate: string;
  visitAllowance: number;
  status: ServiceAgreementStatus;
  seriesId: string | null;
  /** Set when the office renews with a new end date and allowance. */
  renewedAt: string | null;
  endedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(value: unknown): value is string {
  return typeof value === "string" && ISO_DATE.test(value);
}

export function normalizeAgreementStatus(raw: unknown): ServiceAgreementStatus {
  return raw === "ended" ? "ended" : "active";
}

export function migrateServiceAgreement(
  raw: Record<string, unknown>,
  customerId: string,
): ServiceAgreement | null {
  const id = typeof raw.id === "string" ? raw.id : "";
  if (!id) return null;
  const startDate = isIsoDate(raw.startDate)
    ? raw.startDate
    : isIsoDate(raw.start_date)
      ? raw.start_date
      : "";
  const endDate = isIsoDate(raw.endDate)
    ? raw.endDate
    : isIsoDate(raw.end_date)
      ? raw.end_date
      : "";
  if (!startDate || !endDate) return null;
  const termStartDate = isIsoDate(raw.termStartDate)
    ? raw.termStartDate
    : isIsoDate(raw.term_start_date)
      ? raw.term_start_date
      : startDate;
  const allowanceRaw = raw.visitAllowance ?? raw.visit_allowance;
  const visitAllowance =
    typeof allowanceRaw === "number" && Number.isFinite(allowanceRaw)
      ? Math.max(0, Math.round(allowanceRaw))
      : 0;
  return {
    id,
    customerId:
      typeof raw.customerId === "string"
        ? raw.customerId
        : typeof raw.customer_id === "string"
          ? raw.customer_id
          : customerId,
    name: typeof raw.name === "string" ? raw.name : "",
    siteId:
      typeof raw.siteId === "string"
        ? raw.siteId
        : typeof raw.site_id === "string"
          ? raw.site_id
          : null,
    startDate,
    termStartDate,
    endDate,
    visitAllowance,
    status: normalizeAgreementStatus(raw.status),
    seriesId:
      typeof raw.seriesId === "string" && raw.seriesId
        ? raw.seriesId
        : typeof raw.series_id === "string" && raw.series_id
          ? raw.series_id
          : null,
    renewedAt:
      typeof raw.renewedAt === "string"
        ? raw.renewedAt
        : typeof raw.renewed_at === "string"
          ? raw.renewed_at
          : null,
    endedAt:
      typeof raw.endedAt === "string"
        ? raw.endedAt
        : typeof raw.ended_at === "string"
          ? raw.ended_at
          : null,
    createdAt:
      typeof raw.createdAt === "string"
        ? raw.createdAt
        : typeof raw.created_at === "string"
          ? raw.created_at
          : new Date().toISOString(),
    updatedAt:
      typeof raw.updatedAt === "string"
        ? raw.updatedAt
        : typeof raw.updated_at === "string"
          ? raw.updated_at
          : new Date().toISOString(),
  };
}

export function migrateServiceAgreements(
  raw: unknown,
  customerId: string,
): ServiceAgreement[] {
  if (!Array.isArray(raw)) return [];
  const next: ServiceAgreement[] = [];
  const seenSeries = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const agreement = migrateServiceAgreement(
      item as Record<string, unknown>,
      customerId,
    );
    if (!agreement) continue;
    if (agreement.seriesId) {
      if (seenSeries.has(agreement.seriesId)) continue;
      seenSeries.add(agreement.seriesId);
    }
    next.push(agreement);
  }
  return next;
}

/** Inclusive end date: the agreement stays active through that calendar day. */
export function agreementPastEndDate(
  agreement: Pick<ServiceAgreement, "endDate" | "status">,
  today: string,
): boolean {
  return agreement.status === "active" && today > agreement.endDate;
}

export function visitsUsedLabel(used: number, allowance: number): string {
  return `${used} of ${allowance}`;
}

export function isOverageVisit(usedAfterComplete: number, allowance: number): boolean {
  return usedAfterComplete > allowance;
}

/** Earlier means an earlier visit date, then a lower id on the same date. */
export function visitIsEarlierThan(
  visit: { id: string; date: string },
  current: { id: string; date: string },
): boolean {
  if (visit.date !== current.date) return visit.date < current.date;
  return visit.id < current.id;
}

export type OverageVisitRef = {
  id: string;
  date: string;
  status: string;
  hasInvoice: boolean;
};

/**
 * After `completed` turns done, the first later done visit that is past the
 * allowance. Later means a later date, or the same date and a higher id.
 * Returns null when that visit already has an invoice, so it is not flagged.
 */
export function laterOverageVisitToFlag(
  visits: OverageVisitRef[],
  completed: { id: string; date: string },
  allowance: number,
): OverageVisitRef | null {
  const done = visits.filter((visit) => visit.status === "done");
  const later = done
    .filter((visit) => visitIsEarlierThan(completed, visit))
    .sort((a, b) =>
      a.date === b.date ? a.id.localeCompare(b.id) : a.date.localeCompare(b.date),
    );
  for (const visit of later) {
    const earlierDone = done.filter(
      (other) => other.id !== visit.id && visitIsEarlierThan(other, visit),
    ).length;
    if (!isOverageVisit(earlierDone + 1, allowance)) continue;
    return visit.hasInvoice ? null : visit;
  }
  return null;
}

export function agreementTermStart(
  agreement: Pick<ServiceAgreement, "startDate" | "termStartDate">,
): string {
  return agreement.termStartDate || agreement.startDate;
}

/** Done visits count only when the visit date falls in the current term, inclusive. */
export function visitDateInAgreementTerm(
  jobDate: string,
  agreement: Pick<ServiceAgreement, "startDate" | "termStartDate" | "endDate">,
): boolean {
  const termStart = agreementTermStart(agreement);
  return jobDate >= termStart && jobDate <= agreement.endDate;
}

/** Ended in the record, or today is after the inclusive end date. Does not write. */
export function agreementIsEnded(
  agreement: Pick<ServiceAgreement, "endDate" | "status">,
  today: string,
): boolean {
  return agreement.status === "ended" || today > agreement.endDate;
}
