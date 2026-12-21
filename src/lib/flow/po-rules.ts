import { sessionOrgId, type FlowContext, type FlowSupabase } from "@/lib/flow/context";

export type PoException = "warranty" | "stock";

export type PoJobCheck =
  | { ok: true }
  | { ok: false; reason: string };

/**
 * A PO tied to a job needs an approved (accepted) quote, unless the user
 * explicitly says the work is warranty or stock.
 */
export async function assertJobAllowsPurchaseOrder(
  sb: FlowSupabase,
  ctx: FlowContext,
  opts: {
    jobId?: string | null;
    exception?: PoException | null;
    orgId?: unknown;
  },
): Promise<PoJobCheck> {
  const orgId = sessionOrgId(ctx, opts as Record<string, unknown>);
  const jobId = opts.jobId?.trim() ?? "";
  if (!jobId) return { ok: true };
  if (opts.exception === "warranty" || opts.exception === "stock") {
    return { ok: true };
  }

  const jobRes = await sb
    .from("jobs")
    .select("id, title")
    .eq("organization_id", orgId)
    .eq("id", jobId)
    .maybeSingle();
  if (jobRes.error) return { ok: false, reason: jobRes.error.message };
  if (!jobRes.data) {
    return { ok: false, reason: "That job is not in this shop." };
  }

  const quotesRes = await sb
    .from("quotes")
    .select("id, status, converted_job_id, job_id")
    .eq("organization_id", orgId)
    .eq("status", "accepted");
  if (quotesRes.error) return { ok: false, reason: quotesRes.error.message };

  const approved = ((quotesRes.data ?? []) as Array<Record<string, unknown>>).some(
    (row) => row.converted_job_id === jobId || row.job_id === jobId,
  );
  if (!approved) {
    return {
      ok: false,
      reason:
        "This job has no approved quote. Say it is warranty or stock if you still want a draft PO.",
    };
  }
  return { ok: true };
}

/** Writes for an Approve-level tool happen only after a person approves. */
export function assertApprovedWrite(approved: boolean): void {
  if (!approved) {
    throw new Error("draft_purchase_order cannot write before approval");
  }
}
