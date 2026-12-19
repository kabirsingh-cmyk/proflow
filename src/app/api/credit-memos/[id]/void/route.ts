import { NextResponse } from "next/server";
import { requireOfficeForCreditMemo } from "@/lib/credit-memo-office";
import { loadCreditMemo } from "@/lib/credit-memo-server";
import {
  creditMemoAppliedInQuickBooks,
  pushCreditMemoToQuickBooks,
} from "@/lib/quickbooks/credit-memo-push";
import { createEntityId } from "@/lib/ids";

function reply(status: number, body: Record<string, unknown>) {
  return NextResponse.json(body, { status });
}

/**
 * Void a credit memo. If it was pushed, void it in QuickBooks too.
 * Refuse when QuickBooks already applied it to a payment.
 */
export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const gate = await requireOfficeForCreditMemo(
    id,
    "Sign in to void a credit memo",
    "Only owners, admins, or office can void a credit memo",
  );
  if (!gate.ok) return gate.response;

  const memo = await loadCreditMemo(gate.sb, gate.orgId, id);
  if (!memo) return reply(404, { ok: false, reason: "not_found", message: "Credit memo not found" });
  if (memo.status === "void") {
    return reply(409, { ok: false, reason: "already_void", message: "This credit memo is already void" });
  }

  if (memo.qboId) {
    try {
      if (await creditMemoAppliedInQuickBooks(gate.sb, gate.orgId, memo)) {
        return reply(409, {
          ok: false,
          reason: "applied_in_quickbooks",
          message:
            "QuickBooks already applied this credit memo to a payment. Unapply it in QuickBooks before voiding it.",
          creditMemo: memo,
        });
      }
    } catch (error) {
      return reply(502, {
        ok: false,
        reason: "quickbooks_error",
        message: error instanceof Error ? error.message : "Could not check QuickBooks",
      });
    }
  }

  const { data: updated, error } = await gate.sb
    .from("credit_memos")
    .update({ status: "void", voided_at: new Date().toISOString() })
    .eq("id", id)
    .eq("organization_id", gate.orgId)
    .neq("status", "void")
    .select("id")
    .maybeSingle();
  if (error) return reply(500, { ok: false, message: error.message });
  if (!updated) {
    return reply(409, { ok: false, reason: "already_void", message: "This credit memo is already void" });
  }

  await gate.sb
    .from("credit_memo_staff")
    .update({
      activity: [
        ...memo.activity,
        { id: createEntityId("cmact"), at: new Date().toISOString(), label: "Credit memo voided" },
      ],
      updated_at: new Date().toISOString(),
    })
    .eq("credit_memo_id", id)
    .eq("organization_id", gate.orgId);

  let quickbooks: { outcome: string; message: string } | null = null;
  if (memo.qboId || memo.qboPushState) {
    const pushed = await pushCreditMemoToQuickBooks(gate.sb, gate.orgId, id);
    quickbooks = { outcome: pushed.outcome, message: pushed.message };
    if (pushed.outcome === "failed") {
      return reply(502, {
        ok: false,
        reason: "quickbooks_void_failed",
        message: pushed.message,
        creditMemo: await loadCreditMemo(gate.sb, gate.orgId, id),
        quickbooks,
      });
    }
  }

  return reply(200, {
    ok: true,
    message: "Credit memo voided",
    creditMemo: await loadCreditMemo(gate.sb, gate.orgId, id),
    quickbooks,
  });
}
