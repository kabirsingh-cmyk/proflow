/**
 * #14.1 AR chase drafts — rank overdue invoices (rules) + draft reminder copy (LLM).
 * Ranking is deterministic; only subject/body come from the model.
 */

import { runAi } from "@/lib/ai/run";
export { chasePriorityScore } from "@/lib/ai/invoice-chase-rank";

export const INVOICE_CHASE_PROMPT_VERSION = "invoice_chase_v1";

export type InvoiceChaseContext = {
  invoiceId: string;
  invoiceNumber: string;
  customerName: string;
  customerFirstName?: string | null;
  businessName?: string | null;
  balanceCents: number;
  totalCents: number;
  dueDate: string;
  daysOverdue: number;
  stage: number;
  /** Prior chase / send count for this invoice when known. */
  priorReminders?: number;
  /** Paid history signal: how many prior invoices this customer paid on time-ish. */
  customerPaidCount?: number;
  customerOverdueCount?: number;
};

export type InvoiceChaseDraft = {
  subject: string;
  body: string;
  tone: "friendly" | "firm" | "final";
  aiRunId: string | null;
  model: string;
};

export type InvoiceChaseResult =
  | ({ ok: true } & InvoiceChaseDraft)
  | { ok: false; reason: string; aiRunId: string | null };

const CHASE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    subject: { type: "string" },
    body: { type: "string" },
    tone: { type: "string", enum: ["friendly", "firm", "final"] },
  },
  required: ["subject", "body", "tone"],
} as const;

function toneForStage(stage: number): "friendly" | "firm" | "final" {
  if (stage >= 30) return "final";
  if (stage >= 14) return "firm";
  return "friendly";
}

/**
 * Draft a customer-facing past-due reminder. Never invents payment amounts —
 * uses the cents you pass.
 */
export async function draftInvoiceChase(opts: {
  organizationId: string;
  createdBy?: string | null;
  context: InvoiceChaseContext;
}): Promise<InvoiceChaseResult> {
  const ctx = opts.context;
  const suggestedTone = toneForStage(ctx.stage);
  const balance = (Math.max(0, ctx.balanceCents) / 100).toFixed(2);
  const total = (Math.max(0, ctx.totalCents) / 100).toFixed(2);

  const system = [
    "You draft short past-due invoice reminder emails for a trades / field-service shop.",
    "Output plain text only (no HTML, no markdown). Keep body under 140 words.",
    "Use the exact invoice number and dollar amounts provided — never invent figures.",
    "Tone: friendly (1–7d), firm (14d), final (30d+) unless the stage suggests otherwise.",
    "Always leave a door open: if they already paid, thank them and ask them to disregard.",
    "Sign off as the business name when provided. No threats, no legal jargon, no emojis.",
  ].join(" ");

  const result = await runAi({
    feature: "invoice_chase",
    promptVersion: INVOICE_CHASE_PROMPT_VERSION,
    organizationId: opts.organizationId,
    entityType: "invoice",
    entityId: ctx.invoiceId,
    createdBy: opts.createdBy ?? null,
    requireJson: true,
    temperature: 0.35,
    jsonSchema: {
      name: "invoice_chase_draft",
      description: "Past-due invoice reminder subject and body",
      schema: CHASE_SCHEMA as unknown as Record<string, unknown>,
      strict: true,
    },
    messages: [
      { role: "system", content: system },
      {
        role: "user",
        content: JSON.stringify({
          suggestedTone,
          invoiceNumber: ctx.invoiceNumber,
          customerName: ctx.customerName,
          customerFirstName: ctx.customerFirstName || null,
          businessName: ctx.businessName || null,
          balanceUsd: balance,
          totalUsd: total,
          dueDate: ctx.dueDate,
          daysOverdue: ctx.daysOverdue,
          stageDays: ctx.stage,
          priorReminders: ctx.priorReminders ?? 0,
          customerPaidCount: ctx.customerPaidCount ?? null,
          customerOverdueCount: ctx.customerOverdueCount ?? null,
        }),
      },
    ],
  });

  if (!result.ok) {
    return { ok: false, reason: result.reason, aiRunId: result.aiRunId };
  }

  const json = result.json || {};
  const subject =
    typeof json.subject === "string" ? json.subject.trim().slice(0, 180) : "";
  const body =
    typeof json.body === "string" ? json.body.trim().slice(0, 4000) : "";
  const toneRaw = typeof json.tone === "string" ? json.tone : suggestedTone;
  const tone: InvoiceChaseDraft["tone"] =
    toneRaw === "firm" || toneRaw === "final" || toneRaw === "friendly"
      ? toneRaw
      : suggestedTone;

  if (!subject || !body) {
    return {
      ok: false,
      reason: "empty_draft",
      aiRunId: result.aiRunId,
    };
  }

  return {
    ok: true,
    subject,
    body,
    tone,
    aiRunId: result.aiRunId,
    model: result.model,
  };
}
