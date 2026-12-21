import type { MembershipRole } from "@/lib/permissions";
import type { SupabaseClient } from "@supabase/supabase-js";

/** Per-request Flow context. Tools read org from here, never from model args. */
export type FlowContext = {
  orgId: string;
  userId: string;
  role: MembershipRole;
};

export const FLOW_CONTEXT_KEY = "flowContext";
export const FLOW_PENDING_QUOTE_KEY = "flowPendingQuote";
export const FLOW_THREAD_KEY = "flowThreadId";

export type FlowPendingQuote = {
  jobId: string;
  jobTitle: string;
};

/**
 * Drop any org the model tried to pass. Session org is the only org a tool may use.
 */
export function sessionOrgId(
  ctx: FlowContext,
  modelArgs: Record<string, unknown> | null | undefined,
): string {
  void modelArgs?.orgId;
  void modelArgs?.organizationId;
  void modelArgs?.organization_id;
  return ctx.orgId;
}

export function readFlowContext(requestContext: {
  get: (key: string) => unknown;
}): FlowContext {
  const raw = requestContext.get(FLOW_CONTEXT_KEY);
  if (!raw || typeof raw !== "object") {
    throw new Error("Flow context missing");
  }
  const ctx = raw as Partial<FlowContext>;
  if (!ctx.orgId || !ctx.userId || !ctx.role) {
    throw new Error("Flow context incomplete");
  }
  return { orgId: ctx.orgId, userId: ctx.userId, role: ctx.role };
}

export type FlowSupabase = Pick<SupabaseClient, "from">;
