import { NextResponse } from "next/server";
import { requireOfficeForCreditMemo } from "@/lib/credit-memo-office";
import { loadCreditMemo } from "@/lib/credit-memo-server";
import {
  creditMemoTotalCents,
  formatCreditMemoNumber,
} from "@/lib/credit-memos";
import { formatMoney } from "@/lib/invoices";
import { customerFromRows, settingsFromJson } from "@/lib/workspace/mappers";
import { checkOrgCanSendCustomerMessages } from "@/lib/notify/messaging-approval";
import { isResendKeyPresent } from "@/lib/resend/env";
import { sendResendEmail } from "@/lib/resend/send";
import { mockNotifyProvider } from "@/lib/notify/providers/mock";
import { createEntityId } from "@/lib/ids";
import { isJsonBodyTooLarge, jsonBodyTooLargePayload, readJsonBody, readJsonBodyOrEmpty } from "@/lib/json-body";

type Row = Record<string, unknown>;

function reply(status: number, body: Record<string, unknown>) {
  return NextResponse.json(body, { status });
}

/**
 * Email an issued credit memo to the customer's email on file.
 * The address never comes from the request body.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  // Ignore any address the caller might send. The customer record is the only recipient.
  try {
    await readJsonBody(request);
  } catch (error) {
    if (isJsonBodyTooLarge(error)) {
      return NextResponse.json(jsonBodyTooLargePayload(), { status: 413 });
    }
    // No body is fine.
  }

  const gate = await requireOfficeForCreditMemo(
    id,
    "Sign in to send a credit memo",
    "Only owners, admins, or office can send a credit memo",
  );
  if (!gate.ok) return gate.response;

  const memo = await loadCreditMemo(gate.sb, gate.orgId, id);
  if (!memo) return reply(404, { ok: false, message: "Credit memo not found" });
  if (memo.status !== "issued") {
    return reply(409, { ok: false, message: "Issue the credit memo before sending it" });
  }

  const [{ data: customerRow }, { data: orgRow }] = await Promise.all([
    gate.sb
      .from("customers")
      .select("*")
      .eq("id", memo.customerId)
      .eq("organization_id", gate.orgId)
      .maybeSingle(),
    gate.sb.from("organizations").select("name, settings").eq("id", gate.orgId).maybeSingle(),
  ]);
  const customer = customerRow ? customerFromRows(customerRow as Row, [], []) : null;
  const to = customer?.email?.trim() || "";
  if (!to) {
    return reply(400, {
      ok: false,
      reason: "missing_recipient",
      message: "Add an email on the customer before sending",
    });
  }
  const settings = settingsFromJson((orgRow as Row | null)?.settings);
  if (!settings.proflowSendsCustomerMessages) {
    return reply(409, {
      ok: false,
      message: "Turn on customer messages in Business settings to send",
    });
  }
  const approval = await checkOrgCanSendCustomerMessages(gate.sb, gate.orgId);
  if (!approval.allowed) {
    return reply(403, { ok: false, message: "Customer messages are not approved for this shop" });
  }

  const shop =
    settings.businessName?.trim() ||
    String((orgRow as Row | null)?.name ?? "").trim() ||
    "your service team";
  const number = formatCreditMemoNumber(memo.number);
  const amount = formatMoney(creditMemoTotalCents(memo));
  const subject = `Credit memo ${number} from ${shop}`;
  const body = [
    `Hi ${customer?.firstName?.trim() || "there"},`,
    "",
    `Here's credit memo ${number} from ${shop} for ${amount}.`,
    memo.memo.trim() ? "" : null,
    memo.memo.trim() ? memo.memo.trim() : null,
    "",
    "You can see it in your customer portal.",
    "",
    `— ${shop}`,
  ]
    .filter((line) => line !== null)
    .join("\n");

  if (isResendKeyPresent()) {
    const result = await sendResendEmail({
      to,
      subject,
      text: body,
      fromDisplayName: shop,
      tags: [
        { name: "kind", value: "credit_memo_sent" },
        { name: "channel", value: "email" },
      ],
    });
    if (!result.ok) {
      return reply(502, { ok: false, message: result.error || "Could not send the credit memo" });
    }
  } else {
    await mockNotifyProvider.send({
      kind: "invoice_sent",
      channel: "email",
      to,
      subject,
      body,
      entityId: memo.id,
      customerId: memo.customerId,
      dedupeKey: `credit_memo_sent:${memo.id}`,
    });
  }

  await gate.sb
    .from("credit_memo_staff")
    .update({
      activity: [
        ...memo.activity,
        {
          id: createEntityId("cmact"),
          at: new Date().toISOString(),
          label: `Credit memo emailed to ${to}`,
        },
      ],
      updated_at: new Date().toISOString(),
    })
    .eq("credit_memo_id", id)
    .eq("organization_id", gate.orgId);

  return reply(200, {
    ok: true,
    message: `Credit memo sent to ${to}`,
    to,
  });
}
