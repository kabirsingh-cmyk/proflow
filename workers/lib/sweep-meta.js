/**
 * Sweep catalog + event map — keep in sync with
 * src/lib/backoffice/sweep-meta.ts (shared Exception rulebook).
 */

export const SWEEP_NAMES = [
  "invoice_ready",
  "invoice_followup",
  "invoice_underbill",
  "quote_followup",
  "quote_lines",
  "quote_from_assessment",
  "en_route_notify",
  "timesheet_submit",
  "parts_po_hint",
  "parts_job_pick",
  "parts_return_visit_unlock",
  "parts_catalogize",
  "price_margin_drift",
  "expense_categorize",
  "expense_job_cost_gap",
];

/** flow_events.kind → sweeps to re-run via /api/backoffice/cron */
export const KIND_TO_SWEEPS = {
  "job.completed": ["invoice_ready", "expense_job_cost_gap"],
  "invoice.created": ["invoice_ready", "invoice_underbill", "expense_job_cost_gap"],
  "invoice.sent": ["invoice_followup", "invoice_underbill", "expense_job_cost_gap"],
  "invoice.paid": ["invoice_followup", "invoice_underbill"],
  "invoice.voided": ["invoice_ready", "invoice_followup", "invoice_underbill"],
  "quote.sent": ["quote_followup"],
  "quote.accepted": ["quote_followup", "parts_return_visit_unlock"],
  "quote.declined": ["quote_followup"],
  "quote.voided": ["quote_followup"],
  "quote.created": ["quote_lines", "parts_catalogize"],
  "assessment.created": ["quote_from_assessment"],
  "assessment.booked": ["quote_from_assessment"],
  "job.en_route": ["en_route_notify"],
  "timesheet.submitted": ["timesheet_submit"],
  "timesheet.approved": ["timesheet_submit"],
  "timesheet.locked": ["timesheet_submit"],
  "job.created": ["parts_job_pick"],
  "job.updated": ["parts_job_pick"],
  "expense.created": ["expense_categorize", "expense_job_cost_gap"],
  "expense.updated": ["expense_categorize", "expense_job_cost_gap"],
};
