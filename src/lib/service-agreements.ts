/**
 * Service agreements — commercial record on the customer.
 * The recurring series is only the calendar rule; the agreement is why it exists.
 */

import {
  getCustomersSnapshot,
  upsertCustomer,
  type Customer,
} from "@/lib/customers";
import { createEntityId } from "@/lib/ids";
import {
  cancelThisVisit,
  getScheduleSnapshot,
  todayIsoDate,
  upsertJob,
  type Job,
} from "@/lib/schedule";
import {
  agreementPastEndDate,
  isOverageVisit,
  type ServiceAgreement,
  type ServiceAgreementStatus,
} from "@/lib/service-agreements-core";
function isRecurringCadence(kind: Job["recurrence"]): boolean {
  return kind === "weekly" || kind === "biweekly" || kind === "monthly";
}

export type { ServiceAgreement, ServiceAgreementStatus };
export {
  agreementPastEndDate,
  isOverageVisit,
  migrateServiceAgreements,
  visitsUsedLabel,
} from "@/lib/service-agreements-core";

export type RecurringSeriesOption = {
  seriesId: string;
  customerId: string;
  siteId: string | null;
  title: string;
  recurrence: Job["recurrence"];
};

function nowIso(): string {
  return new Date().toISOString();
}

function allAgreements(): ServiceAgreement[] {
  return getCustomersSnapshot().customers.flatMap(
    (customer) => customer.agreements ?? [],
  );
}

export function agreementsForCustomer(customerId: string): ServiceAgreement[] {
  const customer = getCustomersSnapshot().customers.find(
    (item) => item.id === customerId,
  );
  return [...(customer?.agreements ?? [])].sort((a, b) =>
    a.createdAt.localeCompare(b.createdAt),
  );
}

export function agreementForSeries(
  seriesId: string | null | undefined,
): ServiceAgreement | null {
  if (!seriesId) return null;
  return allAgreements().find((item) => item.seriesId === seriesId) ?? null;
}

export function completedVisitsInSeries(seriesId: string | null | undefined): number {
  if (!seriesId) return 0;
  return getScheduleSnapshot().jobs.filter(
    (job) =>
      job.kind === "job" &&
      job.status === "done" &&
      (job.seriesId === seriesId || job.id === seriesId),
  ).length;
}

export function visitsUsedForAgreement(agreement: ServiceAgreement): number {
  return completedVisitsInSeries(agreement.seriesId);
}

function seriesJobs(seriesId: string): Job[] {
  return getScheduleSnapshot().jobs.filter(
    (job) =>
      job.kind === "job" && (job.seriesId === seriesId || job.id === seriesId),
  );
}

function stampSeriesIdentity(seriesId: string) {
  for (const job of seriesJobs(seriesId)) {
    if (job.seriesId === seriesId) continue;
    upsertJob({ ...job, seriesId }, { skipFlow: true });
  }
}

/** Unstarted future visits: scheduled or rescheduled, never started. */
export function isUnstartedFutureVisit(job: Job, today = todayIsoDate()): boolean {
  if (job.date < today) return false;
  if (job.startedAt || job.completedAt) return false;
  return job.status === "scheduled" || job.status === "rescheduled";
}

export function cancelUnstartedFutureSeriesVisits(seriesId: string | null): number {
  if (!seriesId) return 0;
  const today = todayIsoDate();
  let cancelled = 0;
  for (const job of seriesJobs(seriesId)) {
    if (!isUnstartedFutureVisit(job, today)) continue;
    cancelThisVisit(job.id);
    cancelled += 1;
  }
  return cancelled;
}

function replaceCustomerAgreements(
  customer: Customer,
  agreements: ServiceAgreement[],
): Customer {
  const next: Customer = {
    ...customer,
    agreements,
    updatedAt: nowIso(),
  };
  upsertCustomer(next);
  return next;
}

function findCustomerForAgreement(
  agreementId: string,
): { customer: Customer; agreement: ServiceAgreement } | null {
  for (const customer of getCustomersSnapshot().customers) {
    const agreement = (customer.agreements ?? []).find(
      (item) => item.id === agreementId,
    );
    if (agreement) return { customer, agreement };
  }
  return null;
}

function seriesTakenByOther(
  seriesId: string,
  exceptAgreementId?: string,
): boolean {
  return allAgreements().some(
    (item) => item.seriesId === seriesId && item.id !== exceptAgreementId,
  );
}

export function listRecurringSeriesForCustomer(
  customerId: string,
): RecurringSeriesOption[] {
  const jobs = getScheduleSnapshot().jobs.filter(
    (job) =>
      job.customerId === customerId &&
      job.kind === "job" &&
      (isRecurringCadence(job.recurrence) || Boolean(job.seriesId)),
  );
  const bySeries = new Map<string, RecurringSeriesOption>();
  for (const job of jobs) {
    const seriesId = job.seriesId || job.id;
    if (bySeries.has(seriesId)) continue;
    const anchor =
      jobs.find((item) => item.id === seriesId) ||
      jobs.find((item) => (item.seriesId || item.id) === seriesId) ||
      job;
    bySeries.set(seriesId, {
      seriesId,
      customerId,
      siteId: anchor.siteId,
      title: anchor.title,
      recurrence: anchor.recurrence,
    });
  }
  return [...bySeries.values()].sort((a, b) => a.title.localeCompare(b.title));
}

export function seriesTakenAgreement(
  seriesId: string,
  exceptAgreementId?: string,
): ServiceAgreement | null {
  return (
    allAgreements().find(
      (item) => item.seriesId === seriesId && item.id !== exceptAgreementId,
    ) ?? null
  );
}

export type AgreementWriteResult =
  | { ok: true; agreement: ServiceAgreement }
  | { ok: false; reason: string };

export function createServiceAgreement(input: {
  customerId: string;
  name: string;
  siteId: string | null;
  startDate: string;
  endDate: string;
  visitAllowance: number;
  seriesId: string | null;
}): AgreementWriteResult {
  const customer = getCustomersSnapshot().customers.find(
    (item) => item.id === input.customerId,
  );
  if (!customer) return { ok: false, reason: "Customer not found" };
  const name = input.name.trim();
  if (!name) return { ok: false, reason: "Name the agreement" };
  if (!input.siteId) return { ok: false, reason: "Pick a site" };
  if (!customer.sites.some((site) => site.id === input.siteId)) {
    return { ok: false, reason: "Pick one of this customer's sites" };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.startDate)) {
    return { ok: false, reason: "Start date is required" };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.endDate)) {
    return { ok: false, reason: "End date is required" };
  }
  if (input.endDate < input.startDate) {
    return { ok: false, reason: "End date must be on or after the start date" };
  }
  const visitAllowance = Math.max(0, Math.round(input.visitAllowance));
  if (visitAllowance < 1) {
    return { ok: false, reason: "Visit allowance must be at least 1" };
  }
  if (!input.seriesId) {
    return { ok: false, reason: "Pick a recurring series" };
  }
  const series = listRecurringSeriesForCustomer(customer.id).find(
    (item) => item.seriesId === input.seriesId,
  );
  if (!series) {
    return { ok: false, reason: "Pick one of this customer's recurring series" };
  }
  if (seriesTakenByOther(input.seriesId)) {
    return { ok: false, reason: "That series already belongs to an agreement" };
  }

  stampSeriesIdentity(input.seriesId);

  const now = nowIso();
  const today = todayIsoDate();
  const agreement: ServiceAgreement = {
    id: createEntityId("agr"),
    customerId: customer.id,
    name,
    siteId: input.siteId,
    startDate: input.startDate,
    endDate: input.endDate,
    visitAllowance,
    status: today > input.endDate ? "ended" : "active",
    seriesId: input.seriesId,
    renewedAt: null,
    endedAt: today > input.endDate ? now : null,
    createdAt: now,
    updatedAt: now,
  };
  replaceCustomerAgreements(customer, [...(customer.agreements ?? []), agreement]);
  if (agreement.status === "ended") {
    cancelUnstartedFutureSeriesVisits(agreement.seriesId);
  }
  return { ok: true, agreement };
}

export function endServiceAgreement(agreementId: string): AgreementWriteResult {
  syncExpiredServiceAgreements();
  const found = findCustomerForAgreement(agreementId);
  if (!found) return { ok: false, reason: "Agreement not found" };
  if (found.agreement.status === "ended") {
    return { ok: true, agreement: found.agreement };
  }
  const now = nowIso();
  const ended: ServiceAgreement = {
    ...found.agreement,
    status: "ended",
    endedAt: now,
    updatedAt: now,
  };
  replaceCustomerAgreements(
    found.customer,
    (found.customer.agreements ?? []).map((item) =>
      item.id === ended.id ? ended : item,
    ),
  );
  cancelUnstartedFutureSeriesVisits(ended.seriesId);
  return { ok: true, agreement: ended };
}

export function renewServiceAgreement(
  agreementId: string,
  input: { endDate: string; visitAllowance: number },
): AgreementWriteResult {
  syncExpiredServiceAgreements();
  const found = findCustomerForAgreement(agreementId);
  if (!found) return { ok: false, reason: "Agreement not found" };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.endDate)) {
    return { ok: false, reason: "New end date is required" };
  }
  if (input.endDate < found.agreement.startDate) {
    return { ok: false, reason: "End date must be on or after the start date" };
  }
  const today = todayIsoDate();
  if (input.endDate < today) {
    return { ok: false, reason: "Renewal end date must be today or later" };
  }
  const visitAllowance = Math.max(0, Math.round(input.visitAllowance));
  if (visitAllowance < 1) {
    return { ok: false, reason: "Visit allowance must be at least 1" };
  }
  const now = nowIso();
  const renewed: ServiceAgreement = {
    ...found.agreement,
    endDate: input.endDate,
    visitAllowance,
    status: "active",
    endedAt: null,
    renewedAt: now,
    updatedAt: now,
  };
  replaceCustomerAgreements(
    found.customer,
    (found.customer.agreements ?? []).map((item) =>
      item.id === renewed.id ? renewed : item,
    ),
  );
  return { ok: true, agreement: renewed };
}

/** Mark agreements ended when today is after the end date, then cancel leftover visits. */
export function syncExpiredServiceAgreements(today = todayIsoDate()): number {
  let endedCount = 0;
  for (const customer of getCustomersSnapshot().customers) {
    const agreements = customer.agreements ?? [];
    if (!agreements.length) continue;
    let changed = false;
    const now = nowIso();
    const next = agreements.map((agreement) => {
      if (!agreementPastEndDate(agreement, today)) return agreement;
      changed = true;
      endedCount += 1;
      return {
        ...agreement,
        status: "ended" as const,
        endedAt: agreement.endedAt || now,
        updatedAt: now,
      };
    });
    if (!changed) continue;
    replaceCustomerAgreements(customer, next);
    for (const agreement of next) {
      if (agreement.status === "ended") {
        cancelUnstartedFutureSeriesVisits(agreement.seriesId);
      }
    }
  }
  return endedCount;
}

export function generateBlockReasonForSeries(
  seriesId: string | null | undefined,
): string | null {
  syncExpiredServiceAgreements();
  const agreement = agreementForSeries(seriesId);
  if (!agreement) return null;
  if (agreement.status === "ended") {
    return `Agreement “${agreement.name}” has ended — this series cannot add visits.`;
  }
  return null;
}

export async function maybeDraftOverageInvoiceForVisit(
  jobId: string,
): Promise<{ drafted: boolean; invoiceId: string | null; reason?: string }> {
  syncExpiredServiceAgreements();
  const job = getScheduleSnapshot().jobs.find((item) => item.id === jobId);
  if (!job || job.kind !== "job" || job.status !== "done") {
    return { drafted: false, invoiceId: null };
  }
  const seriesId = job.seriesId || (isRecurringCadence(job.recurrence) ? job.id : null);
  const agreement = agreementForSeries(seriesId);
  if (!agreement) return { drafted: false, invoiceId: null };
  const used = completedVisitsInSeries(seriesId);
  if (!isOverageVisit(used, agreement.visitAllowance)) {
    return { drafted: false, invoiceId: null };
  }
  const { createOrOpenInvoiceForJob } = await import("@/lib/invoices");
  const result = await createOrOpenInvoiceForJob(job.id);
  if (!result.ok) {
    return {
      drafted: false,
      invoiceId: null,
      reason: result.reason,
    };
  }
  return {
    drafted: result.created,
    invoiceId: result.invoice.id,
  };
}

export function agreementSiteLabel(
  customer: Customer,
  siteId: string | null,
): string {
  if (!siteId) return "No site";
  const site = customer.sites.find((item) => item.id === siteId);
  return site?.name?.trim() || "Site";
}
