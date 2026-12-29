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
import { laterVisitNeedsInvoice } from "@/lib/invoices";
import { isOfficeOrAbove } from "@/lib/permissions";
import {
  cancelThisVisit,
  getScheduleSnapshot,
  todayIsoDate,
  upsertJob,
  type Job,
} from "@/lib/schedule";
import {
  agreementIsEnded,
  agreementPastEndDate,
  isOverageVisit,
  laterOverageVisitToFlag,
  visitDateInAgreementTerm,
  visitIsEarlierThan,
  type ServiceAgreement,
  type ServiceAgreementStatus,
} from "@/lib/service-agreements-core";
import {
  getWorkspaceState,
  loadVisitAgreementContext,
  workspaceUpsertServiceAgreement,
} from "@/lib/workspace/store";

function isRecurringCadence(kind: Job["recurrence"]): boolean {
  return kind === "weekly" || kind === "biweekly" || kind === "monthly";
}

export type { ServiceAgreement, ServiceAgreementStatus };
export {
  agreementIsEnded,
  agreementPastEndDate,
  isOverageVisit,
  migrateServiceAgreements,
  visitDateInAgreementTerm,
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

/** Office sessions may end agreements and cancel leftover visits. Portal and tech may not. */
export function canRunAgreementOfficeWrites(): boolean {
  const workspace = getWorkspaceState();
  if (workspace.portalOnly) return false;
  return isOfficeOrAbove(workspace.membershipRole);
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

function seriesIdForJob(job: Job): string | null {
  return job.seriesId || (isRecurringCadence(job.recurrence) ? job.id : null);
}

export function visitsUsedForAgreement(agreement: ServiceAgreement): number {
  if (!agreement.seriesId) return 0;
  return getScheduleSnapshot().jobs.filter(
    (job) =>
      job.kind === "job" &&
      job.status === "done" &&
      (job.seriesId === agreement.seriesId || job.id === agreement.seriesId) &&
      visitDateInAgreementTerm(job.date, agreement),
  ).length;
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
  changed: ServiceAgreement[],
): Customer {
  const next: Customer = {
    ...customer,
    agreements,
    updatedAt: nowIso(),
  };
  upsertCustomer(next);
  for (const agreement of changed) {
    workspaceUpsertServiceAgreement(agreement);
  }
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
    termStartDate: input.startDate,
    endDate: input.endDate,
    visitAllowance,
    status: today > input.endDate ? "ended" : "active",
    seriesId: input.seriesId,
    renewedAt: null,
    endedAt: today > input.endDate ? now : null,
    createdAt: now,
    updatedAt: now,
  };
  replaceCustomerAgreements(
    customer,
    [...(customer.agreements ?? []), agreement],
    [agreement],
  );
  if (agreement.status === "ended" && canRunAgreementOfficeWrites()) {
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
    [ended],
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
    termStartDate: today,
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
    [renewed],
  );
  return { ok: true, agreement: renewed };
}

/** Mark agreements ended when today is after the end date, then cancel leftover visits. Office only. */
export function syncExpiredServiceAgreements(today = todayIsoDate()): number {
  if (!canRunAgreementOfficeWrites()) return 0;
  let endedCount = 0;
  for (const customer of getCustomersSnapshot().customers) {
    const agreements = customer.agreements ?? [];
    if (!agreements.length) continue;
    const changed: ServiceAgreement[] = [];
    const now = nowIso();
    const next = agreements.map((agreement) => {
      if (!agreementPastEndDate(agreement, today)) return agreement;
      endedCount += 1;
      const ended: ServiceAgreement = {
        ...agreement,
        status: "ended" as const,
        endedAt: agreement.endedAt || now,
        updatedAt: now,
      };
      changed.push(ended);
      return ended;
    });
    if (!changed.length) continue;
    replaceCustomerAgreements(customer, next, changed);
    for (const agreement of changed) {
      cancelUnstartedFutureSeriesVisits(agreement.seriesId);
    }
  }
  return endedCount;
}

export function generateBlockReasonForSeries(
  seriesId: string | null | undefined,
): string | null {
  const agreement = agreementForSeries(seriesId);
  if (!agreement) return null;
  if (agreementIsEnded(agreement, todayIsoDate())) {
    return `Agreement “${agreement.name}” has ended — this series cannot add visits.`;
  }
  return null;
}

function visitIsOverage(job: Job): boolean {
  const agreement = agreementForSeries(seriesIdForJob(job));
  if (!agreement) return false;
  if (!visitDateInAgreementTerm(job.date, agreement)) return false;
  const seriesId = agreement.seriesId;
  const earlierDone = getScheduleSnapshot().jobs.filter(
    (item) =>
      item.kind === "job" &&
      item.status === "done" &&
      item.id !== job.id &&
      (item.seriesId === seriesId || item.id === seriesId) &&
      visitDateInAgreementTerm(item.date, agreement) &&
      visitIsEarlierThan(item, job),
  ).length;
  return isOverageVisit(earlierDone + 1, agreement.visitAllowance);
}

/** The visit counts toward an agreement's allowance, so it gets no invoice of its own. */
export function agreementCoversVisit(job: Job): boolean {
  const agreement = agreementForSeries(seriesIdForJob(job));
  return Boolean(
    agreement && visitDateInAgreementTerm(job.date, agreement) && !visitIsOverage(job),
  );
}

function liveInvoiceExists(job: Job): boolean {
  const { invoices } = getWorkspaceState();
  if (laterVisitNeedsInvoice(job, invoices)) return false;
  if (job.invoiceId) return true;
  return invoices.some(
    (invoice) => invoice.jobId === job.id && invoice.status !== "void",
  );
}

async function draftOverageInvoice(job: Job): Promise<{
  drafted: boolean;
  invoiceId: string | null;
  reason?: string;
}> {
  const { createOrOpenInvoiceForJob } = await import("@/lib/invoices");
  const result = await createOrOpenInvoiceForJob(job.id);
  if (!result.ok) {
    return {
      drafted: false,
      invoiceId: null,
      reason: result.reason,
    };
  }
  const latest = getScheduleSnapshot().jobs.find((item) => item.id === job.id);
  if (latest?.overageInvoicePending) {
    upsertJob({ ...latest, overageInvoicePending: false }, { skipFlow: true });
  }
  return {
    drafted: result.created,
    invoiceId: result.invoice.id,
  };
}

async function queueOrDraftOverageVisit(
  job: Job,
): Promise<{ drafted: boolean; invoiceId: string | null; reason?: string; queued?: boolean }> {
  if (!visitIsOverage(job)) {
    return { drafted: false, invoiceId: null };
  }
  if (liveInvoiceExists(job)) {
    if (job.overageInvoicePending) {
      upsertJob({ ...job, overageInvoicePending: false }, { skipFlow: true });
    }
    return { drafted: false, invoiceId: job.invoiceId };
  }
  // Techs cannot insert invoices (office+ RLS). Queue the draft for the office.
  if (!canRunAgreementOfficeWrites()) {
    if (!job.overageInvoicePending) {
      upsertJob({ ...job, overageInvoicePending: true }, { skipFlow: true });
    }
    return { drafted: false, invoiceId: null, queued: true };
  }
  return draftOverageInvoice(job);
}

/** Flag the first later done visit that is now past the allowance, if it has no invoice. */
async function recheckLaterOverageVisits(job: Job): Promise<void> {
  const agreement = agreementForSeries(seriesIdForJob(job));
  if (!agreement?.seriesId) return;
  if (!visitDateInAgreementTerm(job.date, agreement)) return;
  const seriesId = agreement.seriesId;
  const seriesDone = getScheduleSnapshot().jobs.filter(
    (item) =>
      item.kind === "job" &&
      item.status === "done" &&
      (item.seriesId === seriesId || item.id === seriesId) &&
      visitDateInAgreementTerm(item.date, agreement),
  );
  const later = laterOverageVisitToFlag(
    seriesDone.map((item) => ({
      id: item.id,
      date: item.date,
      status: item.status,
      hasInvoice: liveInvoiceExists(item),
    })),
    job,
    agreement.visitAllowance,
  );
  if (!later) return;
  const laterJob = getScheduleSnapshot().jobs.find((item) => item.id === later.id);
  if (!laterJob) return;
  await queueOrDraftOverageVisit(laterJob);
}

export async function maybeDraftOverageInvoiceForVisit(
  jobId: string,
): Promise<{ drafted: boolean; invoiceId: string | null; reason?: string; queued?: boolean }> {
  await loadVisitAgreementContext(jobId);
  const job = getScheduleSnapshot().jobs.find((item) => item.id === jobId);
  if (!job || job.kind !== "job" || job.status !== "done") {
    return { drafted: false, invoiceId: null };
  }
  const result = await queueOrDraftOverageVisit(job);
  await recheckLaterOverageVisits(job);
  return result;
}

let drainingOverage = false;

/** Office opens drafts for overage visits a tech completed. */
export async function drainOverageInvoiceQueue(): Promise<number> {
  if (!canRunAgreementOfficeWrites() || drainingOverage) return 0;
  drainingOverage = true;
  let drafted = 0;
  try {
    const pending = getScheduleSnapshot().jobs.filter(
      (job) => job.overageInvoicePending && job.kind === "job" && job.status === "done",
    );
    for (const job of pending) {
      await loadVisitAgreementContext(job.id);
      if (liveInvoiceExists(job)) {
        upsertJob({ ...job, overageInvoicePending: false }, { skipFlow: true });
        continue;
      }
      const result = await draftOverageInvoice(job);
      if (result.invoiceId) drafted += 1;
    }
  } finally {
    drainingOverage = false;
  }
  return drafted;
}

export function agreementSiteLabel(
  customer: Customer,
  siteId: string | null,
): string {
  if (!siteId) return "No site";
  const site = customer.sites.find((item) => item.id === siteId);
  return site?.name?.trim() || "Site";
}
