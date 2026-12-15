import type { BackofficeProposal } from "@/lib/backoffice/types";
import { emitFlowEventAsync } from "@/lib/flow/bus";
import type { FlowEventKind } from "@/lib/flow/types";

type JobLike = {
  id: string;
  title?: string;
  service?: string;
  status?: string;
  customerId?: string | null;
  date?: string;
  kind?: string;
};

type QuoteLike = {
  id: string;
  number?: number;
  title?: string;
  status?: string;
  customerId?: string;
  convertedJobId?: string | null;
};

type InvoiceLike = {
  id: string;
  number?: number;
  status?: string;
  customerId?: string;
  jobId?: string | null;
};

type AssessmentLike = {
  id: string;
  customerId?: string;
  status?: string;
  visitJobId?: string | null;
};

function jobLabel(job: JobLike): string {
  return (job.title || job.service || "Job").trim() || "Job";
}

function quoteLabel(quote: QuoteLike): string {
  const num =
    typeof quote.number === "number" ? `Q-${quote.number}` : "Quote";
  const title = quote.title?.trim();
  return title && title !== "New quote" ? `${num} · ${title}` : num;
}

function invoiceLabel(invoice: InvoiceLike): string {
  return typeof invoice.number === "number"
    ? `INV-${invoice.number}`
    : "Invoice";
}

export function flowEmitJobCreated(job: JobLike): void {
  if (job.kind === "stop") return;
  emitFlowEventAsync({
    kind: "job.created",
    entityType: "job",
    entityId: job.id,
    summary: `Created ${jobLabel(job)}`,
    related: { customerId: job.customerId ?? null, jobId: job.id },
    payload: {
      status: job.status ?? "scheduled",
      date: job.date ?? null,
      kind: job.kind ?? "job",
      title: jobLabel(job),
    },
  });
}

export function flowEmitJobRescheduled(
  job: JobLike,
  fromDate: string,
  toDate: string,
  opts?: { fromTime?: string; toTime?: string },
): void {
  if (job.kind === "stop") return;
  const fromTime = opts?.fromTime?.trim() || null;
  const toTime = opts?.toTime?.trim() || null;
  let range: string;
  if (fromTime && toTime) {
    range =
      fromDate === toDate
        ? `${fromTime} → ${toTime}`
        : `${fromDate} ${fromTime} → ${toDate} ${toTime}`;
  } else {
    range = `${fromDate} → ${toDate}`;
  }
  emitFlowEventAsync({
    kind: "job.rescheduled",
    entityType: "job",
    entityId: job.id,
    summary: `Rescheduled ${jobLabel(job)} (${range})`,
    related: { customerId: job.customerId ?? null, jobId: job.id },
    payload: {
      fromDate,
      toDate,
      fromTime,
      toTime,
      title: jobLabel(job),
    },
  });
}

export function flowEmitSeriesGenerated(
  job: JobLike,
  opts: { seriesId: string; createdCount: number; recurrence?: string | null },
): void {
  if (job.kind === "stop") return;
  if (opts.createdCount <= 0) return;
  emitFlowEventAsync({
    kind: "job.series_generated",
    entityType: "job",
    entityId: job.id,
    summary: `Generated ${opts.createdCount} upcoming visit${
      opts.createdCount === 1 ? "" : "s"
    } · ${jobLabel(job)}`,
    related: { customerId: job.customerId ?? null, jobId: job.id },
    payload: {
      seriesId: opts.seriesId,
      createdCount: opts.createdCount,
      recurrence: opts.recurrence ?? null,
      title: jobLabel(job),
    },
  });
}

const STATUS_KIND: Record<string, FlowEventKind> = {
  en_route: "job.en_route",
  in_progress: "job.started",
  paused: "job.paused",
  done: "job.completed",
  cancelled: "job.cancelled",
};

export function flowEmitJobStatus(
  job: JobLike,
  status: string,
  opts?: { resumed?: boolean; previousStatus?: string | null },
): void {
  if (job.kind === "stop") return;
  let kind: FlowEventKind | null = null;
  if (opts?.resumed) kind = "job.resumed";
  else kind = STATUS_KIND[status] ?? null;
  if (!kind) return;

  const labels: Record<string, string> = {
    "job.en_route": "En route",
    "job.started": "Started visit",
    "job.paused": "Paused visit",
    "job.resumed": "Resumed visit",
    "job.completed": "Completed visit",
    "job.cancelled": "Cancelled visit",
  };

  emitFlowEventAsync({
    kind,
    entityType: "job",
    entityId: job.id,
    summary: `${labels[kind] || kind} · ${jobLabel(job)}`,
    related: { customerId: job.customerId ?? null, jobId: job.id },
    payload: {
      status,
      previousStatus: opts?.previousStatus ?? null,
      title: jobLabel(job),
      date: job.date ?? null,
    },
  });
}

export function flowEmitQuoteCreated(quote: QuoteLike): void {
  emitFlowEventAsync({
    kind: "quote.created",
    entityType: "quote",
    entityId: quote.id,
    summary: `Created ${quoteLabel(quote)}`,
    related: {
      customerId: quote.customerId ?? null,
      quoteId: quote.id,
    },
    payload: {
      number: quote.number ?? null,
      status: quote.status ?? "draft",
      title: quote.title ?? null,
    },
  });
}

export function flowEmitQuoteStatus(
  quote: QuoteLike,
  kind: Extract<
    FlowEventKind,
    "quote.sent" | "quote.accepted" | "quote.declined" | "quote.voided"
  >,
): void {
  const verb =
    kind === "quote.sent"
      ? "Sent"
      : kind === "quote.accepted"
        ? "Accepted"
        : kind === "quote.declined"
          ? "Declined"
          : "Voided";
  emitFlowEventAsync({
    kind,
    entityType: "quote",
    entityId: quote.id,
    summary: `${verb} ${quoteLabel(quote)}`,
    related: {
      customerId: quote.customerId ?? null,
      quoteId: quote.id,
      jobId: quote.convertedJobId ?? null,
    },
    payload: {
      number: quote.number ?? null,
      status: quote.status ?? null,
      title: quote.title ?? null,
    },
  });
}

export function flowEmitInvoiceCreated(invoice: InvoiceLike): void {
  emitFlowEventAsync({
    kind: "invoice.created",
    entityType: "invoice",
    entityId: invoice.id,
    summary: `Created ${invoiceLabel(invoice)}`,
    related: {
      customerId: invoice.customerId ?? null,
      invoiceId: invoice.id,
      jobId: invoice.jobId ?? null,
    },
    payload: {
      number: invoice.number ?? null,
      status: invoice.status ?? "draft",
    },
  });
}

export function flowEmitInvoiceStatus(
  invoice: InvoiceLike,
  kind: Extract<
    FlowEventKind,
    "invoice.sent" | "invoice.paid" | "invoice.voided"
  >,
): void {
  const verb =
    kind === "invoice.sent"
      ? "Sent"
      : kind === "invoice.paid"
        ? "Paid"
        : "Voided";
  emitFlowEventAsync({
    kind,
    entityType: "invoice",
    entityId: invoice.id,
    summary: `${verb} ${invoiceLabel(invoice)}`,
    related: {
      customerId: invoice.customerId ?? null,
      invoiceId: invoice.id,
      jobId: invoice.jobId ?? null,
    },
    payload: {
      number: invoice.number ?? null,
      status: invoice.status ?? null,
    },
  });
}

export function flowEmitAssessmentCreated(assessment: AssessmentLike): void {
  emitFlowEventAsync({
    kind: "assessment.created",
    entityType: "assessment",
    entityId: assessment.id,
    summary: "Created assessment",
    related: {
      customerId: assessment.customerId ?? null,
      assessmentId: assessment.id,
    },
    payload: { status: assessment.status ?? "draft" },
  });
}

export function flowEmitAssessmentBooked(assessment: AssessmentLike): void {
  emitFlowEventAsync({
    kind: "assessment.booked",
    entityType: "assessment",
    entityId: assessment.id,
    summary: "Booked onsite assessment visit",
    related: {
      customerId: assessment.customerId ?? null,
      assessmentId: assessment.id,
      jobId: assessment.visitJobId ?? null,
    },
    payload: { status: assessment.status ?? "visit_scheduled" },
  });
}

type TimesheetLike = {
  id: string;
  memberId?: string | null;
  jobId?: string | null;
  hours?: number;
  workDate?: string;
  status?: string;
  source?: string;
};

export function flowEmitTimesheetCreated(entry: TimesheetLike): void {
  const hours =
    typeof entry.hours === "number" ? `${entry.hours}h` : "time";
  emitFlowEventAsync({
    kind: "timesheet.created",
    entityType: "timesheet",
    entityId: entry.id,
    summary: `Logged ${hours} timesheet${
      entry.source === "manual" ? " (manual)" : ""
    }`,
    related: { jobId: entry.jobId ?? null },
    payload: {
      memberId: entry.memberId ?? null,
      jobId: entry.jobId ?? null,
      hours: entry.hours ?? null,
      workDate: entry.workDate ?? null,
      status: entry.status ?? "draft",
      source: entry.source ?? null,
    },
  });
}

export function flowEmitTimesheetStatus(
  entry: TimesheetLike,
  kind: Extract<
    FlowEventKind,
    "timesheet.submitted" | "timesheet.approved" | "timesheet.locked"
  >,
): void {
  const verb =
    kind === "timesheet.submitted"
      ? "Submitted"
      : kind === "timesheet.approved"
        ? "Approved"
        : "Locked";
  const hours =
    typeof entry.hours === "number" ? `${entry.hours}h` : "timesheet";
  emitFlowEventAsync({
    kind,
    entityType: "timesheet",
    entityId: entry.id,
    summary: `${verb} ${hours}`,
    related: { jobId: entry.jobId ?? null },
    payload: {
      memberId: entry.memberId ?? null,
      jobId: entry.jobId ?? null,
      hours: entry.hours ?? null,
      workDate: entry.workDate ?? null,
      status: entry.status ?? null,
      source: entry.source ?? null,
    },
  });
}

type ExpenseLike = {
  id: string;
  vendor?: string;
  totalCents?: number;
  category?: string;
  jobId?: string | null;
  status?: string;
};

export function flowEmitExpenseCreated(expense: ExpenseLike): void {
  const vendor = expense.vendor?.trim() || "Expense";
  emitFlowEventAsync({
    kind: "expense.created",
    entityType: "expense",
    entityId: expense.id,
    summary: `Expense saved — ${vendor}`,
    related: {
      jobId: expense.jobId ?? null,
      expenseId: expense.id,
    },
    payload: {
      vendor: expense.vendor ?? null,
      totalCents: expense.totalCents ?? null,
      category: expense.category ?? null,
      jobId: expense.jobId ?? null,
      status: expense.status ?? null,
    },
  });
}

export function flowEmitExpenseUpdated(expense: ExpenseLike): void {
  const vendor = expense.vendor?.trim() || "Expense";
  emitFlowEventAsync({
    kind: "expense.updated",
    entityType: "expense",
    entityId: expense.id,
    summary: `Expense updated — ${vendor}`,
    related: {
      jobId: expense.jobId ?? null,
      expenseId: expense.id,
    },
    payload: {
      vendor: expense.vendor ?? null,
      totalCents: expense.totalCents ?? null,
      category: expense.category ?? null,
      jobId: expense.jobId ?? null,
      status: expense.status ?? null,
    },
  });
}

export function flowEmitBackofficeProposal(opts: {
  kind: Extract<
    FlowEventKind,
    | "backoffice.proposal.created"
    | "backoffice.proposal.confirmed"
    | "backoffice.proposal.rejected"
    | "backoffice.proposal.expired"
  >;
  proposal: BackofficeProposal;
  summary: string;
}): void {
  emitFlowEventAsync({
    kind: opts.kind,
    entityType: "proposal",
    entityId: opts.proposal.id,
    summary: opts.summary,
    source: "agent",
    payload: {
      proposalId: opts.proposal.id,
      skill: opts.proposal.skill,
      type: opts.proposal.type,
      status: opts.proposal.status,
      fingerprint: opts.proposal.fingerprint,
      reason: opts.proposal.reason,
      confidence: opts.proposal.confidence,
      entityType: opts.proposal.entityType,
      linkedEntityId: opts.proposal.entityId,
      orgId: opts.proposal.orgId,
    },
  });
}
