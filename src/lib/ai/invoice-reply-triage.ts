/**
 * #14.2 Dispute triage — classify inbound customer replies to invoices.
 * Propose→confirm only. Never auto-pause reminders (D9). Never auto-reply.
 */

import { runAi } from "@/lib/ai/run";

export const INVOICE_REPLY_TRIAGE_FEATURE = "invoice_reply_triage";
export const INVOICE_REPLY_TRIAGE_PROMPT_VERSION = "invoice_reply_triage_v1";

export const REPLY_TRIAGE_CLASSES = [
  "paid_already",
  "dispute_amount",
  "dispute_work",
  "asks_for_copy",
  "promise_to_pay",
  "other",
] as const;

export type ReplyTriageClass = (typeof REPLY_TRIAGE_CLASSES)[number];

export type ReplyTriageProposedAction =
  | "pause_reminders"
  | "check_payment"
  | "send_copy"
  | "flag_call"
  | "acknowledge";

export type ReplyTriageResultPayload = {
  classification: ReplyTriageClass;
  summary: string;
  claimedPaidDate: string | null;
  claimedMethod: string | null;
  promiseDate: string | null;
  amountNote: string | null;
  proposedAction: ReplyTriageProposedAction;
  priority: number;
};

export type ReplyTriageResult =
  | ({ ok: true; aiRunId: string | null; model: string } & ReplyTriageResultPayload)
  | { ok: false; reason: string; aiRunId: string | null };

const TRIAGE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    classification: {
      type: "string",
      enum: [...REPLY_TRIAGE_CLASSES],
    },
    summary: { type: "string" },
    /** YYYY-MM-DD or empty string when unknown (strict schema — no null). */
    claimed_paid_date: { type: "string" },
    claimed_method: { type: "string" },
    promise_date: { type: "string" },
    amount_note: { type: "string" },
  },
  required: [
    "classification",
    "summary",
    "claimed_paid_date",
    "claimed_method",
    "promise_date",
    "amount_note",
  ],
} as const;

function optionalDateOrText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, 120) : null;
}

function isClass(value: unknown): value is ReplyTriageClass {
  return (
    typeof value === "string" &&
    (REPLY_TRIAGE_CLASSES as readonly string[]).includes(value)
  );
}

function proposedActionFor(
  classification: ReplyTriageClass,
): ReplyTriageProposedAction {
  switch (classification) {
    case "paid_already":
      return "pause_reminders";
    case "promise_to_pay":
      return "pause_reminders";
    case "dispute_amount":
    case "dispute_work":
      return "flag_call";
    case "asks_for_copy":
      return "send_copy";
    default:
      return "acknowledge";
  }
}

/** Higher = surface first on Exception desk. paid_already is always urgent (D9). */
export function triagePriority(classification: ReplyTriageClass): number {
  switch (classification) {
    case "paid_already":
      return 100;
    case "dispute_work":
      return 80;
    case "dispute_amount":
      return 75;
    case "promise_to_pay":
      return 60;
    case "asks_for_copy":
      return 40;
    default:
      return 20;
  }
}

/**
 * Classify one inbound reply. Structured JSON only; unparseable = failure.
 */
export async function classifyInvoiceReply(opts: {
  organizationId: string;
  invoiceId: string;
  invoiceNumber: string;
  customerName: string;
  balanceCents: number;
  subject: string;
  bodyText: string;
  fromEmail: string;
  createdBy?: string | null;
}): Promise<ReplyTriageResult> {
  const balance = (Math.max(0, opts.balanceCents) / 100).toFixed(2);
  const system = [
    "You classify customer email replies about a field-service invoice.",
    "Pick exactly one classification.",
    "paid_already: customer claims they already paid (extract date/method when stated).",
    "dispute_amount: wrong total / unexpected charges.",
    "dispute_work: work quality / not done / wrong visit.",
    "asks_for_copy: wants another invoice PDF or copy.",
    "promise_to_pay: will pay later (extract promised date when stated).",
    "other: anything else (thanks, questions, out of office, etc.).",
    "summary: one short sentence for an office clerk (no HTML).",
    "Dates as YYYY-MM-DD when clear, else null. Never invent payment amounts.",
    "Do not draft a reply. Classification only.",
  ].join(" ");

  const result = await runAi({
    feature: INVOICE_REPLY_TRIAGE_FEATURE,
    promptVersion: INVOICE_REPLY_TRIAGE_PROMPT_VERSION,
    organizationId: opts.organizationId,
    entityType: "invoice",
    entityId: opts.invoiceId,
    createdBy: opts.createdBy ?? "inbound",
    requireJson: true,
    temperature: 0.1,
    jsonSchema: {
      name: "invoice_reply_triage",
      description: "Classify a customer reply about an invoice",
      schema: TRIAGE_SCHEMA as unknown as Record<string, unknown>,
      strict: true,
    },
    messages: [
      { role: "system", content: system },
      {
        role: "user",
        content: JSON.stringify({
          invoiceNumber: opts.invoiceNumber,
          customerName: opts.customerName,
          balanceUsd: balance,
          fromEmail: opts.fromEmail,
          subject: opts.subject,
          body: opts.bodyText.slice(0, 6000),
        }),
      },
    ],
  });

  if (!result.ok) {
    return {
      ok: false,
      reason: result.reason,
      aiRunId: result.aiRunId,
    };
  }

  const parsed = result.json;
  if (!parsed || !isClass(parsed.classification)) {
    return {
      ok: false,
      reason: "schema_fail",
      aiRunId: result.aiRunId,
    };
  }

  const classification = parsed.classification;
  const summary =
    typeof parsed.summary === "string" && parsed.summary.trim()
      ? parsed.summary.trim().slice(0, 400)
      : `Customer reply classified as ${classification}`;

  return {
    ok: true,
    aiRunId: result.aiRunId,
    model: result.model,
    classification,
    summary,
    claimedPaidDate: optionalDateOrText(parsed.claimed_paid_date),
    claimedMethod: optionalDateOrText(parsed.claimed_method),
    promiseDate: optionalDateOrText(parsed.promise_date),
    amountNote: optionalDateOrText(parsed.amount_note),
    proposedAction: proposedActionFor(classification),
    priority: triagePriority(classification),
  };
}
