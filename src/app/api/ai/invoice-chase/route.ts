import { NextResponse } from "next/server";
import { enforceOpenAiRateLimit } from "@/lib/api-rate-limit";
import { openAiRouteFailure } from "@/lib/ai/openai-spend-cap";
import { isOpenAiConfigured } from "@/lib/ai/env";
import {
  chasePriorityScore,
  draftInvoiceChase,
} from "@/lib/ai/invoice-chase";
import {
  formatInvoiceNumber,
  invoiceBalanceCents,
  invoiceTotalCents,
  effectiveStatus,
  type Invoice,
} from "@/lib/invoices";
import {
  isOfficeOrAbove,
  parseMembershipRole,
  type MembershipRole,
} from "@/lib/permissions";
import { invoiceWithCredits } from "@/lib/credit-memo-server";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { isJsonBodyTooLarge, jsonBodyTooLargePayload, readJsonBody, readJsonBodyOrEmpty } from "@/lib/json-body";

type Body = {
  organizationId?: unknown;
  invoice?: unknown;
  daysOverdue?: unknown;
  stage?: unknown;
  priorReminders?: unknown;
  customerName?: unknown;
  customerFirstName?: unknown;
  businessName?: unknown;
  customerPaidCount?: unknown;
  customerOverdueCount?: unknown;
};

function asInvoice(raw: unknown): Invoice | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const id = typeof row.id === "string" ? row.id.trim() : "";
  if (!id) return null;
  return row as Invoice;
}

/**
 * Office+: draft past-due chase subject/body for an overdue invoice.
 * Ranking score is rules-only (returned for desk ordering).
 */
export async function POST(request: Request) {
  if (!isOpenAiConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        reason: "openai_key_missing",
        error: "OPENAI_API_KEY is not configured",
      },
      { status: 503 },
    );
  }

  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        reason: "supabase_not_configured",
        error: "Sign in to a workspace to draft chase copy",
      },
      { status: 503 },
    );
  }

  const sb = await createClient();
  const { data: userData } = await sb.auth.getUser();
  const user = userData?.user;
  if (!user) {
    return NextResponse.json(
      { ok: false, reason: "not_signed_in", error: "Sign in required" },
      { status: 401 },
    );
  }

  const limited = await enforceOpenAiRateLimit();
  if (limited) return limited;

  let body: Body = {};
  try {
    body = (await readJsonBody(request)) as Body;
  } catch (error) {
    if (isJsonBodyTooLarge(error)) {
      return NextResponse.json(jsonBodyTooLargePayload(), { status: 413 });
    }
    body = {};
  }

  const invoice = asInvoice(body.invoice);
  if (!invoice) {
    return NextResponse.json(
      { ok: false, reason: "invoice_required", error: "invoice required" },
      { status: 400 },
    );
  }

  const status = effectiveStatus(invoice);
  if (status !== "overdue" && status !== "sent") {
    return NextResponse.json(
      {
        ok: false,
        reason: "not_chaseable",
        error: `Invoice is ${status} — only unpaid invoices get chase drafts`,
      },
      { status: 400 },
    );
  }

  const requestedOrg =
    typeof body.organizationId === "string" ? body.organizationId.trim() : "";
  const { data: memberships, error: memErr } = await sb
    .from("organization_members")
    .select("organization_id, role")
    .eq("user_id", user.id);
  if (memErr) {
    return NextResponse.json(
      { ok: false, reason: "membership_lookup_failed", error: memErr.message },
      { status: 500 },
    );
  }

  const parsed: Array<{ organization_id: string; role: MembershipRole }> = [];
  for (const row of memberships ?? []) {
    const role = parseMembershipRole(row.role);
    if (!role) continue;
    parsed.push({ organization_id: row.organization_id as string, role });
  }
  if (!parsed.length) {
    return NextResponse.json(
      { ok: false, reason: "no_org", error: "No workspace membership" },
      { status: 401 },
    );
  }

  const pick =
    (requestedOrg
      ? parsed.find((m) => m.organization_id === requestedOrg)
      : null) ?? parsed[0]!;
  if (!isOfficeOrAbove(pick.role)) {
    return NextResponse.json(
      { ok: false, reason: "forbidden", error: "Office role required" },
      { status: 403 },
    );
  }

  const daysOverdue =
    typeof body.daysOverdue === "number" && Number.isFinite(body.daysOverdue)
      ? Math.max(1, Math.round(body.daysOverdue))
      : 1;
  const stage =
    typeof body.stage === "number" && Number.isFinite(body.stage)
      ? Math.round(body.stage)
      : daysOverdue >= 30
        ? 30
        : daysOverdue >= 14
          ? 14
          : daysOverdue >= 7
            ? 7
            : 1;
  const priorReminders =
    typeof body.priorReminders === "number" && Number.isFinite(body.priorReminders)
      ? Math.max(0, Math.round(body.priorReminders))
      : 0;
  const credited = await invoiceWithCredits(sb, pick.organization_id, invoice);
  const balanceCents = invoiceBalanceCents(credited);
  if (balanceCents <= 0) {
    return NextResponse.json(
      { ok: false, reason: "nothing_due", error: "Nothing is due now on this invoice" },
      { status: 409 },
    );
  }
  const totalCents = invoiceTotalCents(invoice);
  const priority = chasePriorityScore({
    daysOverdue,
    balanceCents,
    stage,
    priorReminders,
  });

  const drafted = await draftInvoiceChase({
    organizationId: pick.organization_id,
    createdBy: user.id,
    context: {
      invoiceId: invoice.id,
      invoiceNumber: formatInvoiceNumber(invoice.number),
      customerName:
        typeof body.customerName === "string" && body.customerName.trim()
          ? body.customerName.trim()
          : "Customer",
      customerFirstName:
        typeof body.customerFirstName === "string"
          ? body.customerFirstName
          : null,
      businessName:
        typeof body.businessName === "string" ? body.businessName : null,
      balanceCents,
      totalCents,
      dueDate: invoice.dueDate,
      daysOverdue,
      stage,
      priorReminders,
      customerPaidCount:
        typeof body.customerPaidCount === "number"
          ? body.customerPaidCount
          : undefined,
      customerOverdueCount:
        typeof body.customerOverdueCount === "number"
          ? body.customerOverdueCount
          : undefined,
    },
  });

  if (!drafted.ok) {
    const mapped = openAiRouteFailure(drafted.reason, drafted.reason);
    return NextResponse.json(
      {
        ok: false,
        reason: drafted.reason,
        error: mapped.error,
        aiRunId: drafted.aiRunId,
        priority,
      },
      { status: mapped.status },
    );
  }

  return NextResponse.json({
    ok: true,
    subject: drafted.subject,
    body: drafted.body,
    tone: drafted.tone,
    priority,
    aiRunId: drafted.aiRunId,
    model: drafted.model,
  });
}
