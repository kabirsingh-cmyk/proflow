import { NextResponse } from "next/server";
import { requireOfficeForCreditMemo } from "@/lib/credit-memo-office";
import { loadCreditMemo } from "@/lib/credit-memo-server";
import { pushCreditMemoToQuickBooks } from "@/lib/quickbooks/credit-memo-push";

function reply(status: number, body: Record<string, unknown>) {
  return NextResponse.json(body, { status });
}

/**
 * Retry a credit memo push that failed. Nothing retries a failed push on its
 * own, so the office does it from the invoice.
 */
export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const gate = await requireOfficeForCreditMemo(
    id,
    "Sign in to retry QuickBooks",
    "Only owners, admins, or office can retry QuickBooks",
  );
  if (!gate.ok) return gate.response;

  const memo = await loadCreditMemo(gate.sb, gate.orgId, id);
  if (!memo) return reply(404, { ok: false, reason: "not_found", message: "Credit memo not found" });
  if (memo.qboPushState !== "failed") {
    return reply(409, {
      ok: false,
      reason: "not_failed",
      message: "This credit memo has no failed QuickBooks push to retry",
      creditMemo: memo,
    });
  }

  const { error } = await gate.sb
    .from("credit_memo_staff")
    .update({ qbo_push_state: "pending", updated_at: new Date().toISOString() })
    .eq("credit_memo_id", id)
    .eq("organization_id", gate.orgId)
    .eq("qbo_push_state", "failed");
  if (error) return reply(500, { ok: false, message: error.message });

  const pushed = await pushCreditMemoToQuickBooks(gate.sb, gate.orgId, id);
  const ok = pushed.outcome === "synced" || pushed.outcome === "mismatch" || pushed.outcome === "skipped";
  return reply(ok ? 200 : pushed.outcome === "busy" ? 409 : 502, {
    ok,
    message: pushed.message,
    creditMemo: pushed.creditMemo ?? (await loadCreditMemo(gate.sb, gate.orgId, id)),
    quickbooks: { outcome: pushed.outcome, message: pushed.message },
  });
}
