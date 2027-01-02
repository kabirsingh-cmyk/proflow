import { NextResponse } from "next/server";
import { displayName, type Customer } from "@/lib/customers";
import {
  formatInvoiceNumber,
  invoiceAsSent,
  invoiceBalanceCents,
  invoiceTotalCents,
  type Invoice,
  type InvoiceSendChannel,
} from "@/lib/invoices";
import { mockNotifyProvider } from "@/lib/notify/providers/mock";
import { pushInvoiceToQuickBooks, type QuickBooksPushResult } from "@/lib/quickbooks/push";
import { renderInvoiceSentSms } from "@/lib/notify/sms-fields";
import { intuitEmailPayUrl } from "@/lib/notify/email-pay-url";
import { renderInvoiceSent } from "@/lib/notify/templates";
import { isOfficeOrAbove, parseMembershipRole } from "@/lib/permissions";
import { isResendKeyPresent } from "@/lib/resend/env";
import { sendResendEmail } from "@/lib/resend/send";
import { contactPreferenceAllowsText } from "@/lib/notify/sms-request";
import { intuitSmsPayUrl } from "@/lib/notify/sms-pay-url";
import {
  checkOrgCanSendCustomerMessages,
  MESSAGING_NOT_APPROVED_MESSAGE,
  MESSAGING_NOT_APPROVED_REASON,
} from "@/lib/notify/messaging-approval";
import { holdSmsSend, releaseSmsSendHold } from "@/lib/twilio/sms-guard";
import { isTwilioConfigured } from "@/lib/twilio/env";
import { getRequestOrigin } from "@/lib/supabase/origin";
import { sendTrackedTwilioSms } from "@/lib/twilio/delivery";
import { twilioFailureMessage } from "@/lib/twilio/send";
import { replyToForNotify } from "@/lib/inbound/reply-to-for-notify";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import {
  customerFromRows,
  invoiceFromRow,
  mergeInvoiceStaff,
  settingsFromJson,
} from "@/lib/workspace/mappers";
import { loadOneStaff, patchInvoiceStaff } from "@/lib/workspace/staff-rows";
import { invoiceWithCredits } from "@/lib/credit-memo-server";
import { customerRecordUrl } from "@/lib/customer-links";
import { invoiceSaveErrorMessage } from "@/lib/retention";
import { isJsonBodyTooLarge, jsonBodyTooLargePayload, readJsonBody } from "@/lib/json-body";

/** A claim older than this is treated as a crashed send and can be retaken. */
const CLAIM_TTL_MS = 2 * 60 * 1000;

type Row = Record<string, unknown>;

export type InvoiceSendResponse = {
  ok: boolean;
  /** Not sent because no provider is configured. */
  deferred: boolean;
  message: string;
  reason?: string;
  invoice: Invoice | null;
  /** The invoice going to QuickBooks after the send (null: not connected / not tried). */
  quickbooks?: Pick<QuickBooksPushResult, "outcome" | "message"> | null;
  /** What went out, for the browser's notify log. */
  sent?: {
    provider: "resend" | "mock" | "twilio";
    externalId?: string;
    to: string;
    subject: string;
    body: string;
  };
};

function reply(
  status: number,
  body: Omit<InvoiceSendResponse, "invoice" | "deferred"> &
    Partial<Pick<InvoiceSendResponse, "invoice" | "deferred">>,
) {
  return NextResponse.json(
    { invoice: null, deferred: false, ...body } satisfies InvoiceSendResponse,
    { status },
  );
}

/**
 * Send an invoice to its customer. Office+ only.
 *
 * Everything comes from the database, not the browser: the invoice, the
 * customer's email/phone, the shop name and the customer-messages switch.
 * The send is claimed first (send_started_at) so two clicks, tabs or office
 * users can't email the customer twice; the invoice is marked sent here and
 * returned for the browser to show.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  if (!isSupabaseConfigured()) {
    return reply(503, {
      ok: false,
      reason: "supabase_not_configured",
      message: "Sign in to a workspace to send invoices",
    });
  }

  const { id } = await context.params;
  let channel: InvoiceSendChannel = "email";
  // Bulk sends only mean drafts: refuse if it was sent meanwhile.
  let draftOnly = false;
  try {
    const body = (await readJsonBody(request)) as { channel?: unknown; draftOnly?: unknown };
    draftOnly = body.draftOnly === true;
    if (body.channel === "sms") channel = "sms";
    else if (body.channel !== undefined && body.channel !== "email") {
      return reply(400, { ok: false, reason: "bad_channel", message: "Unknown channel" });
    }
  } catch (error) {
    if (isJsonBodyTooLarge(error)) {
      return NextResponse.json(jsonBodyTooLargePayload(), { status: 413 });
    }
    // No body → email.
  }

  const sb = await createClient();
  const { data: userData } = await sb.auth.getUser();
  const user = userData?.user;
  if (!user) {
    return reply(401, { ok: false, reason: "not_signed_in", message: "Sign in to send invoices" });
  }

  // RLS limits this to invoices in the user's own orgs.
  const { data: invoiceRow, error: invoiceError } = await sb
    .from("invoices")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (invoiceError) {
    return reply(500, { ok: false, reason: "db_error", message: invoiceError.message });
  }
  if (!invoiceRow) {
    return reply(404, { ok: false, reason: "not_found", message: "Invoice not found" });
  }
  const orgId = String((invoiceRow as Row).organization_id);

  const [memberRes, orgRes] = await Promise.all([
    sb
      .from("organization_members")
      .select("role")
      .eq("user_id", user.id)
      .eq("organization_id", orgId),
    sb.from("organizations").select("name,settings").eq("id", orgId).maybeSingle(),
  ]);
  const isOffice = (memberRes.data ?? []).some((row) => {
    const role = parseMembershipRole((row as Row).role);
    return role !== null && isOfficeOrAbove(role);
  });
  if (!isOffice) {
    return reply(403, {
      ok: false,
      reason: "forbidden",
      message: "Only owners, admins, or office can send invoices",
    });
  }

  let invoiceStaff: Row | null = null;
  try {
    invoiceStaff = await loadOneStaff(sb, "invoice_staff", "invoice_id", id, orgId);
  } catch (error) {
    return reply(500, {
      ok: false,
      reason: "db_error",
      message: error instanceof Error ? error.message : "Could not load invoice notes",
    });
  }
  let invoice = await invoiceWithCredits(
    sb,
    orgId,
    invoiceFromRow(mergeInvoiceStaff(invoiceRow as Row, invoiceStaff)),
  );

  const settings = settingsFromJson((orgRes.data as Row | null)?.settings);
  const shop =
    settings.businessName?.trim() ||
    String((orgRes.data as Row | null)?.name ?? "").trim() ||
    "your service team";

  if (invoice.status === "void") {
    return reply(409, { ok: false, reason: "void", message: "Voided invoices can't be sent" });
  }
  if (invoice.status === "paid") {
    // Sending would flip it back to "sent".
    return reply(409, { ok: false, reason: "paid", message: "This invoice is already paid" });
  }
  if (invoice.lineItems.every((line) => !line.description.trim())) {
    return reply(400, {
      ok: false,
      reason: "no_lines",
      message: "Add at least one line before sending",
    });
  }

  let customer: Customer | null = null;
  if (invoice.customerId) {
    const { data: customerRow } = await sb
      .from("customers")
      .select("*")
      .eq("id", invoice.customerId)
      .eq("organization_id", orgId)
      .maybeSingle();
    if (customerRow) customer = customerFromRows(customerRow as Row, [], []);
  }
  if (
    channel === "sms" &&
    customer &&
    !contactPreferenceAllowsText(customer.contactPreference)
  ) {
    return reply(400, {
      ok: false,
      reason: "recipient_blocked",
      message: "Customer contact preference does not allow text",
    });
  }
  const to =
    channel === "sms" ? customer?.phone?.trim() || "" : customer?.email?.trim() || "";
  if (!to) {
    return reply(400, {
      ok: false,
      reason: "missing_recipient",
      message:
        channel === "sms"
          ? "Add a phone on the customer before sending"
          : "Add an email on the customer before sending",
    });
  }
  if (!settings.proflowSendsCustomerMessages) {
    return reply(409, {
      ok: false,
      reason: "proflow_messages_off",
      message: "Turn on customer messages in Business settings to send",
    });
  }
  const approval = await checkOrgCanSendCustomerMessages(sb, orgId);
  if (!approval.allowed) {
    if (approval.error) {
      return reply(500, {
        ok: false,
        reason: "guard_error",
        message: approval.error,
      });
    }
    return reply(403, {
      ok: false,
      reason: MESSAGING_NOT_APPROVED_REASON,
      message: MESSAGING_NOT_APPROVED_MESSAGE,
    });
  }

  // Claim: only one send per invoice at a time.
  const now = Date.now();
  let claim = sb
    .from("invoices")
    .update({ send_started_at: new Date(now).toISOString() })
    .eq("id", id)
    .eq("organization_id", orgId)
    .or(
      `send_started_at.is.null,send_started_at.lt.${new Date(now - CLAIM_TTL_MS).toISOString()}`,
    );
  if (draftOnly) claim = claim.eq("status", "draft");
  const { data: claimed, error: claimError } = await claim.select("id").maybeSingle();
  if (claimError) {
    return reply(500, { ok: false, reason: "db_error", message: claimError.message });
  }
  if (!claimed) {
    const alreadySent = draftOnly && invoice.status !== "draft";
    return reply(409, {
      ok: false,
      reason: alreadySent ? "already_sent" : "already_sending",
      message: alreadySent ? "Already sent" : "Already sending this invoice",
    });
  }

  let releaseFrozen = false;
  const releaseClaim = async () => {
    if (releaseFrozen) {
      await sb.rpc("unfreeze_release_send", { p_invoice_id: id });
      releaseFrozen = false;
    }
    await sb.from("invoices").update({ send_started_at: null }).eq("id", id).eq("organization_id", orgId);
  };

  // Freeze the draft release after the claim and before the customer message.
  // The emailed total is the frozen line and tax.
  if (invoice.isRetentionRelease && invoice.status === "draft") {
    const prepared = await sb.rpc("prepare_release_send", { p_invoice_id: id });
    if (prepared.error) {
      await releaseClaim();
      return reply(400, {
        ok: false,
        reason: "release_refused",
        message: invoiceSaveErrorMessage(prepared.error.message),
      });
    }
    if (prepared.data && typeof prepared.data === "object") {
      invoice = await invoiceWithCredits(
        sb,
        orgId,
        invoiceFromRow(mergeInvoiceStaff(prepared.data as Row, invoiceStaff)),
      );
    }
    releaseFrozen = true;
  }

  // QuickBooks first, so the email can carry its pay link. A failed push
  // doesn't stop the send: the invoice shows it and offers Retry.
  let pushed: QuickBooksPushResult | null = null;
  try {
    pushed = await pushInvoiceToQuickBooks(sb, orgId, id, { sending: true });
  } catch (err) {
    pushed = {
      outcome: "failed",
      message: err instanceof Error ? err.message : "Push to QuickBooks failed",
      invoice: null,
    };
  }
  const payUrl = intuitEmailPayUrl(pushed?.invoice?.qboInvoiceLink) ?? null;
  const quickbooks =
    pushed && pushed.outcome !== "skipped"
      ? {
          outcome: pushed.outcome,
          message:
            (pushed.outcome === "synced" || pushed.outcome === "mismatch") && !payUrl
              ? `${pushed.message} (no pay link — online payments may be off in QuickBooks)`
              : pushed.message,
        }
      : null;

  let live = false;
  const deferred = false;
  let sent: InvoiceSendResponse["sent"];
  const invoiceLink = await customerRecordUrl({
    origin: new URL(request.url).origin,
    organizationId: orgId,
    kind: "invoice",
    recordId: invoice.id,
  });
  if (!invoiceLink.ok) {
    await releaseClaim();
    return reply(500, {
      ok: false,
      reason: "link_failed",
      message: invoiceLink.error,
    });
  }
  const portalUrl = invoiceLink.url;

  if (channel === "sms") {
    const rendered = renderInvoiceSentSms({
      customerFirstName: customer?.firstName?.trim() || undefined,
      businessName: shop,
      invoiceNumber: formatInvoiceNumber(invoice.number),
      totalCents: invoiceTotalCents(invoice),
      balanceCents: invoiceBalanceCents(invoice),
      dueDate: invoice.dueDate,
      portalUrl,
      payUrl: intuitSmsPayUrl(payUrl),
    });
    if (!isTwilioConfigured()) {
      await releaseClaim();
      return reply(503, {
        ok: false,
        deferred: true,
        reason: "provider_not_configured",
        message: "Twilio is not configured — cannot send text",
      });
    }
    const held = await holdSmsSend(sb, {
      orgId,
      kind: "invoice_sent",
      entityId: invoice.id,
    });
    if (!held.ok) {
      await releaseClaim();
      if (held.reason === "already_sent") {
        return reply(409, {
          ok: false,
          reason: "already_sent",
          message: held.error,
        });
      }
      if (held.reason === "rate_limited") {
        return reply(429, {
          ok: false,
          reason: "rate_limited",
          message: held.error,
        });
      }
      return reply(500, {
        ok: false,
        reason: "guard_error",
        message: held.error,
      });
    }
    const result = await sendTrackedTwilioSms({
      to,
      body: rendered.body,
      organizationId: orgId,
      kind: "invoice_sent",
      entityId: invoice.id,
      callbackOrigin: getRequestOrigin(request),
    });
    if (!result.ok) {
      await releaseSmsSendHold(sb, held.hold);
      await releaseClaim();
      return reply(
        result.reason === "missing_from_number" ||
          result.reason === "provider_not_configured"
          ? 503
          : 502,
        {
          ok: false,
          reason: result.reason || "provider_error",
          message: twilioFailureMessage(result.reason, result.error),
        },
      );
    }
    live = true;
    sent = { provider: "twilio", externalId: result.id, to, ...rendered };
  } else {
    const rendered = renderInvoiceSent(invoice, customer, { portalUrl, payUrl, businessName: shop });
    if (isResendKeyPresent()) {
      // F4: Reply-To irt_…@inbound so customer replies land on the Exception desk.
      const replyTo = await replyToForNotify({
        kind: "invoice_sent",
        entityId: invoice.id,
        customerId: invoice.customerId || null,
        organizationId: orgId,
        sb,
      });
      const result = await sendResendEmail({
        to,
        subject: rendered.subject,
        text: rendered.body,
        fromDisplayName: shop,
        replyTo: replyTo ?? undefined,
        tags: [
          { name: "kind", value: "invoice_sent" },
          { name: "channel", value: "email" },
        ],
      });
      if (!result.ok) {
        await releaseClaim();
        return reply(result.reason === "missing_from_email" ? 503 : 502, {
          ok: false,
          reason: result.reason || "provider_error",
          message:
            result.reason === "missing_from_email"
              ? "Resend key is set but RESEND_FROM_EMAIL is missing"
              : result.error || "Could not send invoice email",
        });
      }
      live = true;
      sent = { provider: "resend", externalId: result.id, to, ...rendered };
    } else {
      const result = await mockNotifyProvider.send({
        kind: "invoice_sent",
        channel: "email",
        to,
        subject: rendered.subject,
        body: rendered.body,
        entityId: invoice.id,
        customerId: invoice.customerId || null,
        dedupeKey: `invoice_sent:${invoice.id}:${now.toString(36)}`,
        meta: {
          invoiceNumber: formatInvoiceNumber(invoice.number),
          totalCents: invoiceTotalCents(invoice),
          customerName: customer ? displayName(customer) : undefined,
        },
      });
      sent = { provider: "mock", externalId: result.externalId, to, ...rendered };
    }
  }

  // A release is marked only when the frozen lines and tax still match.
  // QuickBooks bookkeeping bumps version without changing that content, so
  // mark the version read after the push. Do not recalculate the release line.
  if (releaseFrozen) {
    const { data: afterPush, error: afterPushError } = await sb
      .from("invoices")
      .select("version")
      .eq("id", id)
      .eq("organization_id", orgId)
      .maybeSingle();
    const rawVersion = (afterPush as Row | null)?.version;
    const versionAfterPush =
      typeof rawVersion === "number" || typeof rawVersion === "string"
        ? Number(rawVersion)
        : NaN;
    if (afterPushError || !Number.isFinite(versionAfterPush)) {
      return reply(200, {
        ok: true,
        deferred,
        reason: "not_marked_sent",
        message: `Sent to ${to}, but the invoice couldn't be marked sent — refresh before sending again.`,
        sent,
      });
    }
    const next = invoiceAsSent(invoice, channel, { live, to });
    const marked = await sb.rpc("mark_invoice_sent_with_retention", {
      p_id: id,
      p_expected_version: versionAfterPush,
      p_sent_at: next.sentAt,
      p_sent_via: next.sentVia,
    });
    if (!marked.error && marked.data && typeof marked.data === "object") {
      try {
        await patchInvoiceStaff(sb, id, orgId, { activity: next.activity });
      } catch (error) {
        return reply(500, {
          ok: false,
          reason: "db_error",
          message: error instanceof Error ? error.message : "Invoice sent, but activity wasn't saved",
        });
      }
      const via =
        channel === "sms"
          ? "Twilio"
          : live
            ? "Resend"
            : "demo mock (no Resend key)";
      return reply(200, {
        ok: true,
        deferred,
        message: `Invoice ${channel === "sms" ? "texted" : "emailed"} via ${via} → ${to}`,
        invoice: invoiceFromRow(
          mergeInvoiceStaff(marked.data as Row, { ...(invoiceStaff ?? {}), activity: next.activity }),
        ),
        quickbooks,
        sent,
      });
    }
    // The message went out. Leave the freeze in place so the draft keeps the emailed amount.
    return reply(200, {
      ok: true,
      deferred,
      reason: "not_marked_sent",
      message: `Sent to ${to}, but the invoice couldn't be marked sent — refresh before sending again.`,
      sent,
    });
  }

  // Mark sent and release the claim. Re-read each try so a change saved
  // in the meantime isn't overwritten (version check, as browser saves do).
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const { data: fresh } = await sb
      .from("invoices")
      .select("*")
      .eq("id", id)
      .eq("organization_id", orgId)
      .maybeSingle();
    if (!fresh) break;
    let freshStaff: Row | null = null;
    try {
      freshStaff = await loadOneStaff(sb, "invoice_staff", "invoice_id", id, orgId);
    } catch {
      break;
    }
    const current = invoiceFromRow(mergeInvoiceStaff(fresh as Row, freshStaff));
    if (current.status === "void" || current.status === "paid") {
      return reply(200, {
        ok: true,
        deferred,
        reason: "not_marked_sent",
        message: `Sent to ${to}, but the invoice was ${
          current.status === "void" ? "voided" : "paid"
        } while it was sending, so it stays ${current.status}.`,
        sent,
      });
    }
    const next = invoiceAsSent(current, channel, { live, to });
    let saved: Row | null = null;
    if (current.jobId) {
      const marked = await sb.rpc("mark_invoice_sent_with_retention", {
        p_id: id,
        p_expected_version: current.version ?? 1,
        p_sent_at: next.sentAt,
        p_sent_via: next.sentVia,
      });
      if (marked.error) {
        break;
      }
      if (marked.data && typeof marked.data === "object") saved = marked.data as Row;
    } else {
      const updated = await sb
        .from("invoices")
        .update({
          status: next.status,
          sent_at: next.sentAt,
          sent_via: next.sentVia,
          paid_at: next.paidAt,
          send_started_at: null,
        })
        .eq("id", id)
        .eq("organization_id", orgId)
        .eq("version", current.version ?? 1)
        .select("*")
        .maybeSingle();
      if (updated.data) saved = updated.data as Row;
    }
    if (saved) {
      try {
        await patchInvoiceStaff(sb, id, orgId, { activity: next.activity });
      } catch (error) {
        return reply(500, {
          ok: false,
          reason: "db_error",
          message: error instanceof Error ? error.message : "Invoice sent, but activity wasn't saved",
        });
      }
      const via =
        channel === "sms"
          ? "Twilio"
          : live
            ? "Resend"
            : "demo mock (no Resend key)";
      return reply(200, {
        ok: true,
        deferred,
        message: `Invoice ${channel === "sms" ? "texted" : "emailed"} via ${via} → ${to}`,
        invoice: invoiceFromRow(
          mergeInvoiceStaff(saved as Row, { ...(freshStaff ?? {}), activity: next.activity }),
        ),
        quickbooks,
        sent,
      });
    }
  }

  // The message went out but the invoice couldn't be marked sent. Leave the
  // claim to expire rather than invite an immediate duplicate send.
  return reply(200, {
    ok: true,
    deferred,
    reason: "not_marked_sent",
    message: `Sent to ${to}, but the invoice couldn't be marked sent — refresh before sending again.`,
    sent,
  });
}
