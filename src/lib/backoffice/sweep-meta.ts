/**
 * Shared Exception propose sweep catalog — one map for worker cron + Ask AI.
 * Fingerprints / eligibility live in ai-candidates.ts (single rulebook).
 */

import type {
  BackofficeProposalType,
  BackofficeSkill,
} from "@/lib/backoffice/types";

/** Stable sweep ids (event map + cron). */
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
] as const;

export type SweepName = (typeof SWEEP_NAMES)[number];

export type SweepMeta = {
  type: BackofficeProposalType;
  skill: BackofficeSkill;
};

export const SWEEP_META: Record<SweepName, SweepMeta> = {
  invoice_ready: { type: "invoice.ready_propose", skill: "invoice" },
  invoice_followup: { type: "invoice.followup_propose", skill: "invoice" },
  invoice_underbill: { type: "invoice.underbill_flag", skill: "invoice" },
  quote_followup: { type: "quote.followup_propose", skill: "quote" },
  quote_lines: { type: "quote.lines_propose", skill: "quote" },
  quote_from_assessment: {
    type: "quote.from_assessment_propose",
    skill: "quote",
  },
  en_route_notify: { type: "en_route.notify_propose", skill: "en_route" },
  timesheet_submit: { type: "timesheet.submit_propose", skill: "timesheet" },
  parts_po_hint: { type: "parts.po_hint_propose", skill: "parts" },
  parts_job_pick: { type: "parts.job_pick_propose", skill: "parts" },
  parts_return_visit_unlock: {
    type: "parts.return_visit_unlock_propose",
    skill: "parts",
  },
  parts_catalogize: { type: "parts.catalogize_propose", skill: "parts" },
  price_margin_drift: { type: "price.margin_drift", skill: "price" },
  expense_categorize: {
    type: "expense.categorize_propose",
    skill: "expense",
  },
  expense_job_cost_gap: {
    type: "expense.job_cost_gap_flag",
    skill: "expense",
  },
};

/** flow_events.kind → sweeps to re-run (same as former workers/lib/events.js). */
export const KIND_TO_SWEEPS: Record<string, SweepName[]> = {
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

export function isSweepName(value: string): value is SweepName {
  return (SWEEP_NAMES as readonly string[]).includes(value);
}

export function typesForSweeps(names: SweepName[]): BackofficeProposalType[] {
  return [...new Set(names.map((n) => SWEEP_META[n].type))];
}
