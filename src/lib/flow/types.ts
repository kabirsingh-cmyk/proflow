/**
 * Flow automation event bus — named domain events for the ServiceFlow
 * "Flow" layer (jobs / quotes / invoices / assessments). Distinct from
 * transactional customer notify (`@/lib/notify`).
 */

export type FlowEntityType =
  | "job"
  | "quote"
  | "invoice"
  | "assessment"
  | "customer"
  | "parts_request"
  | "timesheet"
  | "expense"
  | "proposal";

/** Named events agents / workflows subscribe to. */
export type FlowEventKind =
  | "job.created"
  | "job.rescheduled"
  | "job.series_generated"
  | "job.en_route"
  | "job.started"
  | "job.paused"
  | "job.resumed"
  | "job.completed"
  | "job.cancelled"
  | "quote.created"
  | "quote.sent"
  | "quote.accepted"
  | "quote.declined"
  | "quote.voided"
  | "invoice.created"
  | "invoice.sent"
  | "invoice.paid"
  | "invoice.voided"
  | "assessment.created"
  | "assessment.booked"
  | "timesheet.created"
  | "timesheet.submitted"
  | "timesheet.approved"
  | "timesheet.locked"
  | "expense.created"
  | "expense.updated"
  | "backoffice.proposal.created"
  | "backoffice.proposal.confirmed"
  | "backoffice.proposal.rejected"
  | "backoffice.proposal.expired";

export type FlowEventSource = "app" | "agent" | "system";

export type FlowEvent = {
  id: string;
  at: string;
  kind: FlowEventKind;
  entityType: FlowEntityType;
  entityId: string;
  /** Optional related ids (customer, job, quote, invoice). */
  related: {
    customerId?: string | null;
    jobId?: string | null;
    quoteId?: string | null;
    invoiceId?: string | null;
    assessmentId?: string | null;
    expenseId?: string | null;
  };
  /** Short human summary for the office activity feed. */
  summary: string;
  /** Structured payload for agents (status before/after, amounts, etc.). */
  payload: Record<string, unknown>;
  source: FlowEventSource;
  organizationId: string | null;
  /**
   * Verified-write flag — true once the durable log read-back confirms
   * the event (local always; remote when Postgres is available).
   */
  verified: boolean;
  verifiedAt: string | null;
  /** Remote persist outcome (null until attempted / not configured). */
  remotePersisted: boolean | null;
};

export type EmitFlowInput = {
  kind: FlowEventKind;
  entityType: FlowEntityType;
  entityId: string;
  summary: string;
  related?: FlowEvent["related"];
  payload?: Record<string, unknown>;
  source?: FlowEventSource;
};

export type EmitFlowResult = {
  event: FlowEvent;
  /** True when local durable log read-back confirmed the write. */
  verified: boolean;
};

export const FLOW_EVENT_LABELS: Record<FlowEventKind, string> = {
  "job.created": "Job created",
  "job.rescheduled": "Job rescheduled",
  "job.series_generated": "Recurring visits generated",
  "job.en_route": "En route",
  "job.started": "Visit started",
  "job.paused": "Visit paused",
  "job.resumed": "Visit resumed",
  "job.completed": "Visit completed",
  "job.cancelled": "Visit cancelled",
  "quote.created": "Quote created",
  "quote.sent": "Quote sent",
  "quote.accepted": "Quote accepted",
  "quote.declined": "Quote declined",
  "quote.voided": "Quote voided",
  "invoice.created": "Invoice created",
  "invoice.sent": "Invoice sent",
  "invoice.paid": "Invoice paid",
  "invoice.voided": "Invoice voided",
  "assessment.created": "Assessment created",
  "assessment.booked": "Assessment booked",
  "timesheet.created": "Timesheet created",
  "timesheet.submitted": "Timesheet submitted",
  "timesheet.approved": "Timesheet approved",
  "timesheet.locked": "Timesheet locked",
  "expense.created": "Expense created",
  "expense.updated": "Expense updated",
  "backoffice.proposal.created": "Backoffice proposal",
  "backoffice.proposal.confirmed": "Proposal confirmed",
  "backoffice.proposal.rejected": "Proposal rejected",
  "backoffice.proposal.expired": "Proposal expired",
};

export const FLOW_ENTITY_LABELS: Record<FlowEntityType, string> = {
  job: "Job",
  quote: "Quote",
  invoice: "Invoice",
  assessment: "Assessment",
  customer: "Customer",
  parts_request: "Parts request",
  timesheet: "Timesheet",
  expense: "Expense",
  proposal: "Proposal",
};
