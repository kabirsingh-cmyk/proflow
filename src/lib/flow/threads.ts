import { createEntityId } from "@/lib/ids";
import type { FlowContext } from "@/lib/flow/context";
import {
  flowResourceId,
  getFlowAgent,
  messageText,
} from "@/lib/flow/runtime";

export type FlowThreadMessage = {
  id: string;
  role: string;
  text: string;
  createdAt: string;
};

export type FlowPendingApproval = {
  id: string;
  runId: string;
  toolCallId: string;
  toolName: string;
  summary: string;
  args: unknown;
};

export async function ensureFlowThread(
  ctx: FlowContext,
  threadId?: string | null,
): Promise<string> {
  const agent = getFlowAgent();
  const memory = await agent.getMemory();
  if (!memory) throw new Error("Flow memory is not configured");
  const resourceId = flowResourceId(ctx);
  if (threadId) {
    const existing = await memory.getThreadById({ threadId });
    if (!existing || existing.resourceId !== resourceId) {
      throw new Error("Thread not found");
    }
    return existing.id;
  }
  const created = await memory.createThread({
    resourceId,
    threadId: createEntityId("flow"),
    title: "Flow",
    metadata: { orgId: ctx.orgId, userId: ctx.userId },
  });
  return created.id;
}

export async function readFlowThread(ctx: FlowContext, threadId: string) {
  const agent = getFlowAgent();
  const memory = await agent.getMemory();
  if (!memory) throw new Error("Flow memory is not configured");
  const resourceId = flowResourceId(ctx);
  const thread = await memory.getThreadById({ threadId });
  if (!thread || thread.resourceId !== resourceId) {
    return null;
  }
  const recalled = await memory.recall({
    threadId,
    resourceId,
    perPage: false,
    orderBy: { field: "createdAt", direction: "ASC" },
  });
  const messages: FlowThreadMessage[] = (recalled.messages ?? [])
    .filter((message) => message.role === "user" || message.role === "assistant")
    .map((message) => ({
      id: message.id,
      role: message.role,
      text: messageText(message),
      createdAt:
        message.createdAt instanceof Date
          ? message.createdAt.toISOString()
          : String(message.createdAt ?? ""),
    }))
    .filter((message) => message.text.trim().length > 0);

  const pendingApprovals = await listPendingApprovals(threadId, resourceId);
  return { threadId, messages, pendingApprovals };
}

export async function listPendingApprovals(
  threadId: string,
  resourceId: string,
): Promise<FlowPendingApproval[]> {
  const agent = getFlowAgent();
  const { runs } = await agent.listSuspendedRuns({ threadId, resourceId });
  const pending: FlowPendingApproval[] = [];
  for (const run of runs) {
    for (const call of run.toolCalls ?? []) {
      if (!call.requiresApproval) continue;
      const toolCallId = call.toolCallId || run.runId;
      const args = call.args;
      pending.push({
        id: `${run.runId}__${toolCallId}`,
        runId: run.runId,
        toolCallId,
        toolName: call.toolName || "draft_purchase_order",
        summary: approvalSummary(args),
        args,
      });
    }
  }
  return pending;
}

function approvalSummary(args: unknown): string {
  if (!args || typeof args !== "object") return "Draft PO — Approve / Reject";
  const row = args as { supplier?: unknown; lines?: unknown };
  const supplier = typeof row.supplier === "string" ? row.supplier : "supplier";
  const count = Array.isArray(row.lines) ? row.lines.length : 0;
  return `Draft PO to ${supplier}, ${count} line${count === 1 ? "" : "s"} — Approve / Reject`;
}

export function parseApprovalId(id: string): { runId: string; toolCallId: string } | null {
  const split = id.indexOf("__");
  if (split <= 0) return null;
  return { runId: id.slice(0, split), toolCallId: id.slice(split + 2) };
}
