import { createTool } from "@mastra/core/tools";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import {
  FLOW_CONTEXT_KEY,
  FLOW_PENDING_QUOTE_KEY,
  readFlowContext,
  type FlowContext,
} from "@/lib/flow/context";
import { flowToolRequiresApproval } from "@/lib/flow/levels";
import { assertJobAllowsPurchaseOrder } from "@/lib/flow/po-rules";
import { checkStock } from "@/lib/flow/stock";
import { findJobForQuote } from "@/lib/flow/server/quotes";
import {
  createDraftPurchaseOrder,
  previewDraftPurchaseOrder,
} from "@/lib/flow/server/purchase-orders";

function contextFromUnknown(raw: unknown): FlowContext {
  if (raw && typeof raw === "object" && "get" in raw) {
    return readFlowContext(raw as { get: (key: string) => unknown });
  }
  if (raw && typeof raw === "object") {
    const rec = raw as Record<string, unknown>;
    const nested = rec[FLOW_CONTEXT_KEY];
    if (nested) {
      return readFlowContext({
        get: (key) => (key === FLOW_CONTEXT_KEY ? nested : rec[key]),
      });
    }
  }
  throw new Error("Flow context missing");
}

export const checkStockTool = createTool({
  id: "check_stock",
  description:
    "Look up on-hand quantity for a part name or SKU across warehouse and trucks.",
  inputSchema: z.object({
    query: z.string().describe("Part name or SKU"),
    location: z.string().optional().describe("Optional location name or warehouse/truck"),
  }),
  execute: async (input, context) => {
    const ctx = readFlowContext(context.requestContext);
    const sb = await createClient();
    return checkStock(sb, ctx, input);
  },
});

export const createQuoteTool = createTool({
  id: "create_quote",
  description:
    "Queue a draft quote for a job. Call this when the user asks for a quote or agrees to one. The draft is built after you reply.",
  inputSchema: z.object({
    jobQuery: z.string().describe("Job id, title, customer, or other words that identify the job"),
  }),
  execute: async (input, context) => {
    const ctx = readFlowContext(context.requestContext);
    const sb = await createClient();
    const found = await findJobForQuote(sb, ctx, input.jobQuery);
    if (!found.ok) {
      return { queued: false, reason: found.reason, candidates: found.candidates ?? [] };
    }
    const jobId = String(found.job.id ?? "");
    const jobTitle = String(found.job.title || found.job.service || jobId);
    context.requestContext.set(FLOW_PENDING_QUOTE_KEY, { jobId, jobTitle });
    return {
      queued: true,
      jobId,
      jobTitle,
      reply: "On it — I'll message you when it's ready.",
    };
  },
});

const poInput = z.object({
  supplier: z.string().describe("Supplier name or id"),
  lines: z
    .array(
      z.object({
        item: z.string().describe("Inventory item id, SKU, or name"),
        qty: z.number().describe("Quantity to order"),
      }),
    )
    .min(1),
  jobId: z.string().optional(),
  exception: z
    .enum(["warranty", "stock"])
    .optional()
    .describe("Set only when the user explicitly says the PO is for warranty or stock"),
});

export const draftPurchaseOrderTool = createTool({
  id: "draft_purchase_order",
  description:
    "Prepare a draft purchase order. This pauses for approval and never marks the PO ordered.",
  inputSchema: poInput,
  requireApproval: flowToolRequiresApproval("draft_purchase_order"),
  beforeApproval: async (input, ctx) => {
    const flowCtx = contextFromUnknown(ctx.requestContext);
    const sb = await createClient();
    const preview = await previewDraftPurchaseOrder(sb, flowCtx, input);
    if (!preview.ok) {
      return { proceed: false as const, output: { ok: false, reason: preview.reason } };
    }
    const jobCheck = await assertJobAllowsPurchaseOrder(sb, flowCtx, {
      jobId: input.jobId,
      exception: input.exception,
    });
    if (!jobCheck.ok) {
      return { proceed: false as const, output: { ok: false, reason: jobCheck.reason } };
    }
    return;
  },
  execute: async (input, context) => {
    const ctx = readFlowContext(context.requestContext);
    const sb = await createClient();
    // Mastra only reaches execute after approval when requireApproval is set.
    return createDraftPurchaseOrder(sb, ctx, { ...input, approved: true });
  },
});

export const flowTools = {
  check_stock: checkStockTool,
  create_quote: createQuoteTool,
  draft_purchase_order: draftPurchaseOrderTool,
};
