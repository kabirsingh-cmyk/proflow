/**
 * Load the job, invoice, quote, customer, invite, or team member for an
 * email notify and build recipient + template fields from those rows.
 * Uses the caller's Supabase client so RLS scopes the read.
 */

import {
  buildEnRouteLateCandidate,
} from "@/lib/backoffice/en-route-build";
import type { Customer } from "@/lib/customers";
import {
  invoiceBalanceCents,
  invoiceTotalCents,
  formatInvoiceNumber,
  isoDateDiffDays,
  todayIsoDate,
  type Invoice,
} from "@/lib/invoices";
import {
  formatQuoteNumber,
  quoteHasTiers,
  quoteOptionalServices,
  quoteTotalCents,
  type Quote,
} from "@/lib/quotes";
import { enRouteClaimId, type Job } from "@/lib/schedule";
import type { TeamMember } from "@/lib/team";
import { TEAM_MEMBER_PUBLIC_COLUMNS } from "@/lib/team-pay";
import {
  customerFromRows,
  invoiceFromRow,
  jobFromRow,
  memberFromRow,
  quoteFromRow,
  settingsFromJson,
} from "@/lib/workspace/mappers";
import { invoiceWithCredits } from "@/lib/credit-memo-server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { parseAndRenderNotifyEmail } from "@/lib/notify/email-fields";
import {
  customerContactAllowsEmail,
  type TrustedEmailRequest,
} from "@/lib/notify/email-notify-request";
import { readOfficeInviteToken } from "@/lib/notify/email-invite-token";
import { intuitEmailPayUrl } from "@/lib/notify/email-pay-url";
import type { NotifyMessage } from "@/lib/notify/types";
import { customerRecordUrl, quoteTitleForSend } from "@/lib/customer-links";

type Row = Record<string, unknown>;

export type TrustedEmailResult =
  | {
      message: NotifyMessage;
      organizationId: string;
      shopDisplayName: string;
      claimEntityId?: string;
    }
  | { error: string; status?: number };

function looksLikeEmail(to: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to) && to.length <= 320;
}

function shopName(orgRow: Row | null): string {
  const settings = settingsFromJson(orgRow?.settings);
  return (
    settings.businessName?.trim() ||
    String(orgRow?.name ?? "").trim() ||
    "your service team"
  );
}

function portalLoginUrl(origin: string, nextPath = "/portal"): string {
  return `${origin.replace(/\/$/, "")}/login?next=${encodeURIComponent(nextPath)}`;
}

function customerFirstName(customer: Customer | null): string | undefined {
  const first = customer?.firstName?.trim();
  return first || undefined;
}

async function loadOrg(
  sb: SupabaseClient,
  orgId: string,
): Promise<{ shop: string; settings: ReturnType<typeof settingsFromJson> } | { error: string }> {
  // Techs send the job emails, and those have no prices, so read none.
  const { data: orgRow, error } = await sb
    .from("organizations_no_prices")
    .select("name,settings")
    .eq("id", orgId)
    .maybeSingle();
  if (error) return { error: error.message };
  const row = (orgRow as Row | null) ?? null;
  return { shop: shopName(row), settings: settingsFromJson(row?.settings) };
}

async function loadCustomer(
  sb: SupabaseClient,
  orgId: string,
  customerId: string | null | undefined,
): Promise<Customer | null | { error: string }> {
  if (!customerId) return null;
  const { data, error } = await sb
    .from("customers_no_prices")
    .select("*")
    .eq("id", customerId)
    .eq("organization_id", orgId)
    .maybeSingle();
  if (error) return { error: error.message };
  if (!data) return null;
  return customerFromRows(data as Row, [], []);
}

function customerEmailOrError(
  customer: Customer | null,
): { to: string; customer: Customer } | { error: string } {
  if (!customer) return { error: "Customer not found" };
  if (!customerContactAllowsEmail(customer.contactPreference)) {
    return { error: "Customer contact preference does not allow email" };
  }
  const to = customer.email.trim();
  if (!to || !looksLikeEmail(to)) {
    return { error: "Add an email on the customer before sending" };
  }
  return { to, customer };
}

function renderedMessage(input: {
  kind: TrustedEmailRequest["kind"];
  to: string;
  fields: Record<string, unknown>;
  entityId: string;
  customerId: string | null;
  dedupeKey?: string;
}): NotifyMessage | { error: string } {
  const rendered = parseAndRenderNotifyEmail({
    kind: input.kind,
    to: input.to,
    fields: input.fields,
  });
  if ("error" in rendered) return { error: rendered.error };
  return {
    kind: input.kind,
    channel: "email",
    to: input.to,
    subject: rendered.subject,
    body: rendered.body,
    entityId: input.entityId,
    customerId: input.customerId,
    dedupeKey:
      input.dedupeKey?.trim() ||
      `${input.kind}:${input.entityId}:${Date.now().toString(36)}`,
    fields: input.fields,
  };
}

function formatStartLabel(startTime: string): string {
  const match = /^(\d{2}):(\d{2})$/.exec(startTime.trim());
  if (!match) return startTime.trim() || "scheduled time";
  const hour = Number(match[1]);
  const minute = match[2];
  const suffix = hour >= 12 ? "PM" : "AM";
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  return minute === "00" ? `${hour12} ${suffix}` : `${hour12}:${minute} ${suffix}`;
}

async function resolveJobEmail(
  sb: SupabaseClient,
  request: TrustedEmailRequest,
  origin: string,
): Promise<TrustedEmailResult> {
  const { data: jobRow, error: jobError } = await sb
    .from("jobs_no_prices")
    .select("*")
    .eq("id", request.entityId)
    .maybeSingle();
  if (jobError) return { error: jobError.message, status: 500 };
  if (!jobRow) return { error: "Job not found", status: 404 };

  const job: Job = jobFromRow(jobRow as Row);
  if (job.kind === "stop") {
    return { error: "Stops do not get customer email", status: 400 };
  }
  const orgId = String((jobRow as Row).organization_id);
  const org = await loadOrg(sb, orgId);
  if ("error" in org) return { error: org.error, status: 500 };

  const customerLoad = await loadCustomer(sb, orgId, job.customerId);
  if (customerLoad && "error" in customerLoad) {
    return { error: customerLoad.error, status: 500 };
  }
  const recipient = customerEmailOrError(customerLoad);
  if ("error" in recipient) return { error: recipient.error, status: 400 };

  if (request.kind === "visit_reminder") {
    if (job.kind !== "job" && job.kind !== "assessment") {
      return { error: "This visit cannot get a reminder", status: 400 };
    }
    if (job.status !== "scheduled" && job.status !== "en_route") {
      return { error: "Visit is not scheduled", status: 409 };
    }
    const fields = {
      customerFirstName: customerFirstName(recipient.customer),
      businessName: org.shop,
      service: (job.service || job.title || "your visit").trim(),
      date: job.date,
      startTime: job.startTime || undefined,
      address: job.address || undefined,
    };
    const message = renderedMessage({
      kind: "visit_reminder",
      to: recipient.to,
      fields,
      entityId: job.id,
      customerId: recipient.customer.id,
      dedupeKey: request.dedupeKey,
    });
    if ("error" in message) return message;
    return { message, organizationId: orgId, shopDisplayName: org.shop };
  }

  if (request.kind === "en_route") {
    if (job.status !== "en_route") {
      return { error: "Job is not en route", status: 409 };
    }
    const late =
      request.variant === "late_update"
        ? buildEnRouteLateCandidate(
            {
              id: job.id,
              date: job.date,
              startTime: job.startTime,
              durationMinutes: job.durationMinutes,
              liveEtaMinutes: job.liveEtaMinutes,
              liveEtaStatus: job.liveEtaStatus,
              status: job.status,
            },
            { timeZone: org.settings.timezone || "America/Los_Angeles" },
          )
        : null;
    if (request.variant === "late_update" && !late) {
      return { error: "Job is not late enough for an ETA update", status: 409 };
    }
    const eta =
      job.liveEtaStatus === "ok" && typeof job.liveEtaMinutes === "number"
        ? Math.max(1, Math.round(job.liveEtaMinutes))
        : null;
    const fields =
      request.variant === "late_update" && late
        ? {
            variant: "late_update" as const,
            customerFirstName: customerFirstName(recipient.customer),
            businessName: org.shop,
            service: (job.service || job.title || "your visit").trim(),
            etaMinutes: eta ?? 1,
            scheduledStart: formatStartLabel(job.startTime),
            minutesLate: late.minutesLate,
          }
        : {
            variant: "standard" as const,
            customerFirstName: customerFirstName(recipient.customer),
            businessName: org.shop,
            service: (job.service || job.title || "your visit").trim(),
            address: job.address || undefined,
            etaMinutes: eta,
          };
    const message = renderedMessage({
      kind: "en_route",
      to: recipient.to,
      fields,
      entityId: job.id,
      customerId: recipient.customer.id,
      dedupeKey: request.dedupeKey,
    });
    if ("error" in message) return message;
    return {
      message,
      organizationId: orgId,
      shopDisplayName: org.shop,
      claimEntityId:
        request.variant === "late_update"
          ? job.id
          : enRouteClaimId(job.id, job.currentVisitIndex),
    };
  }

  // service_report
  if (job.kind !== "job") {
    return { error: "Assessments and stops don't get a service report", status: 400 };
  }
  const reportNotes = (job.customerReportNotes || "").trim();
  if (!reportNotes) {
    return { error: "Add customer notes before sending the service report", status: 400 };
  }
  const fields = {
    customerFirstName: customerFirstName(recipient.customer),
    businessName: org.shop,
    service: (job.service || job.title || "your visit").trim(),
    reportNotes,
    date: job.date?.trim() || undefined,
    afterPhotoCount: (job.afterPhotos || []).length,
    portalUrl: "",
  };
  const reportLink = await customerRecordUrl({
    origin,
    organizationId: orgId,
    kind: "job",
    recordId: job.id,
  });
  if (!reportLink.ok) {
    return { error: reportLink.error, status: 500 };
  }
  fields.portalUrl = reportLink.url;
  const message = renderedMessage({
    kind: "service_report",
    to: recipient.to,
    fields,
    entityId: job.id,
    customerId: recipient.customer.id,
    dedupeKey:
      request.dedupeKey?.trim() ||
      `service_report:${job.id}:${Date.now().toString(36)}`,
  });
  if ("error" in message) return message;
  return { message, organizationId: orgId, shopDisplayName: org.shop };
}

async function resolveInvoiceEmail(
  sb: SupabaseClient,
  request: TrustedEmailRequest,
  origin: string,
): Promise<TrustedEmailResult> {
  const { data: invoiceRow, error } = await sb
    .from("invoices")
    .select("*")
    .eq("id", request.entityId)
    .maybeSingle();
  if (error) return { error: error.message, status: 500 };
  if (!invoiceRow) return { error: "Invoice not found", status: 404 };

  const orgId = String((invoiceRow as Row).organization_id);
  const invoice: Invoice = await invoiceWithCredits(
    sb,
    orgId,
    invoiceFromRow(invoiceRow as Row),
  );
  const org = await loadOrg(sb, orgId);
  if ("error" in org) return { error: org.error, status: 500 };

  if (invoice.status === "draft" || invoice.status === "void") {
    return { error: "This invoice cannot be emailed", status: 409 };
  }
  if (request.kind !== "invoice_sent" && invoice.status === "paid") {
    return { error: "This invoice is already paid", status: 409 };
  }
  if (
    (request.kind === "invoice_due" || request.kind === "invoice_followup") &&
    invoice.remindersPausedAt
  ) {
    return { error: "Reminders are paused on this invoice", status: 409 };
  }

  const customerLoad = await loadCustomer(sb, orgId, invoice.customerId);
  if (customerLoad && "error" in customerLoad) {
    return { error: customerLoad.error, status: 500 };
  }
  const recipient = customerEmailOrError(customerLoad);
  if ("error" in recipient) return { error: recipient.error, status: 400 };

  const timeZone = org.settings.timezone || "America/Los_Angeles";
  const today = todayIsoDate(timeZone);
  const base = {
    customerFirstName: customerFirstName(recipient.customer),
    businessName: org.shop,
    invoiceNumber: formatInvoiceNumber(invoice.number),
    totalCents: invoiceTotalCents(invoice),
    balanceCents: invoiceBalanceCents(invoice),
    dueDate: invoice.dueDate,
  };

  let fields: Record<string, unknown>;
  if (request.kind === "invoice_sent") {
    const payUrl = intuitEmailPayUrl(invoice.qboInvoiceLink);
    const link = await customerRecordUrl({
      origin,
      organizationId: orgId,
      kind: "invoice",
      recordId: invoice.id,
    });
    if (!link.ok) return { error: link.error, status: 500 };
    fields = {
      ...base,
      memo: invoice.memo?.trim() || undefined,
      portalUrl: link.url,
      ...(payUrl ? { payUrl } : {}),
    };
  } else if (request.kind === "invoice_followup") {
    if (invoice.dueDate >= today) {
      return { error: "Invoice is not overdue", status: 409 };
    }
    const daysPastDue = Math.max(1, isoDateDiffDays(invoice.dueDate, today));
    fields = {
      ...base,
      daysPastDue,
      ...(request.customSubject && request.customBody
        ? {
            customSubject: request.customSubject,
            customBody: request.customBody,
          }
        : {}),
    };
  } else {
    fields = base;
  }

  const message = renderedMessage({
    kind: request.kind,
    to: recipient.to,
    fields,
    entityId: invoice.id,
    customerId: recipient.customer.id,
    dedupeKey: request.dedupeKey,
  });
  if ("error" in message) return message;
  return { message, organizationId: orgId, shopDisplayName: org.shop };
}

async function resolveQuoteEmail(
  sb: SupabaseClient,
  request: TrustedEmailRequest,
  origin: string,
): Promise<TrustedEmailResult> {
  const { data: quoteRow, error } = await sb
    .from("quotes")
    .select("*")
    .eq("id", request.entityId)
    .maybeSingle();
  if (error) return { error: error.message, status: 500 };
  if (!quoteRow) return { error: "Quote not found", status: 404 };

  const quote: Quote = quoteFromRow(quoteRow as Row);
  const orgId = String((quoteRow as Row).organization_id);
  const org = await loadOrg(sb, orgId);
  if ("error" in org) return { error: org.error, status: 500 };

  if (quote.services.length === 0) {
    return { error: "Add at least one line before sending", status: 400 };
  }
  if (quote.status === "void" || quote.status === "declined") {
    return { error: "This quote cannot be emailed", status: 409 };
  }
  if (request.kind === "quote_followup" && quote.status === "draft") {
    return { error: "Quote has not been sent", status: 409 };
  }

  const customerLoad = await loadCustomer(sb, orgId, quote.customerId);
  if (customerLoad && "error" in customerLoad) {
    return { error: customerLoad.error, status: 500 };
  }
  const recipient = customerEmailOrError(customerLoad);
  if ("error" in recipient) return { error: recipient.error, status: 400 };

  const timeZone = org.settings.timezone || "America/Los_Angeles";
  const today = todayIsoDate(timeZone);
  const sentOn = quote.sentAt
    ? (() => {
        try {
          return new Intl.DateTimeFormat("en-CA", { timeZone }).format(
            new Date(quote.sentAt),
          );
        } catch {
          return quote.sentAt.slice(0, 10);
        }
      })()
    : undefined;

  let quoteSentUrl: string | undefined;
  if (request.kind === "quote_sent") {
    const link = await customerRecordUrl({
      origin,
      organizationId: orgId,
      kind: "quote",
      recordId: quote.id,
    });
    if (!link.ok) return { error: link.error, status: 500 };
    quoteSentUrl = link.url;
  }

  const fields =
    request.kind === "quote_sent"
      ? {
          customerFirstName: customerFirstName(recipient.customer),
          businessName: org.shop,
          quoteNumber: formatQuoteNumber(quote.number),
          title: quoteTitleForSend(quote.title),
          totalCents: quoteTotalCents(quote, "required"),
          totalIsFrom: quoteHasTiers(quote),
          depositCents: quote.depositCents > 0 ? quote.depositCents : undefined,
          hasOptionals: quoteOptionalServices(quote).length > 0,
          customerMessage: quote.customerMessage?.trim() || undefined,
          validUntil: quote.validUntil || undefined,
          portalUrl: quoteSentUrl,
        }
      : {
          customerFirstName: customerFirstName(recipient.customer),
          businessName: org.shop,
          quoteNumber: formatQuoteNumber(quote.number),
          title: quote.title.trim() || "your project",
          totalCents: quoteTotalCents(quote, "required"),
          totalIsFrom: quoteHasTiers(quote),
          sentOn,
          validUntilLapsed:
            quote.validUntil && quote.validUntil < today
              ? quote.validUntil
              : undefined,
          ...(request.customSubject && request.customBody
            ? {
                customSubject: request.customSubject,
                customBody: request.customBody,
              }
            : {}),
        };

  const message = renderedMessage({
    kind: request.kind,
    to: recipient.to,
    fields,
    entityId: quote.id,
    customerId: recipient.customer.id,
    dedupeKey: request.dedupeKey,
  });
  if ("error" in message) return message;
  return { message, organizationId: orgId, shopDisplayName: org.shop };
}

async function resolvePortalInvite(
  sb: SupabaseClient,
  request: TrustedEmailRequest,
  origin: string,
): Promise<TrustedEmailResult> {
  const { data: customerRow, error } = await sb
    .from("customers")
    .select("*")
    .eq("id", request.entityId)
    .maybeSingle();
  if (error) return { error: error.message, status: 500 };
  if (!customerRow) return { error: "Customer not found", status: 404 };

  const orgId = String((customerRow as Row).organization_id);
  const org = await loadOrg(sb, orgId);
  if ("error" in org) return { error: org.error, status: 500 };
  const customer = customerFromRows(customerRow as Row, [], []);
  const recipient = customerEmailOrError(customer);
  if ("error" in recipient) return { error: recipient.error, status: 400 };

  const fields = {
    portalUrl: portalLoginUrl(origin),
    customerName:
      `${customer.firstName} ${customer.lastName}`.trim() ||
      customer.companyName.trim() ||
      undefined,
    businessName: org.shop,
  };
  const message = renderedMessage({
    kind: "portal_invite",
    to: recipient.to,
    fields,
    entityId: customer.id,
    customerId: customer.id,
    dedupeKey: request.dedupeKey,
  });
  if ("error" in message) return message;
  return { message, organizationId: orgId, shopDisplayName: org.shop };
}

async function loadOpenInvite(
  sb: SupabaseClient,
  orgId: string,
  input: { inviteId?: string; memberId?: string; email?: string },
): Promise<
  | { id: string; email: string; fullName: string; token: string; teamMemberId: string | null }
  | { error: string; status?: number }
> {
  let query = sb
    .from("organization_invites")
    .select("id, email, full_name, team_member_id, expires_at, accepted_at, revoked_at")
    .eq("organization_id", orgId)
    .is("accepted_at", null)
    .is("revoked_at", null)
    .gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false })
    .limit(1);
  if (input.inviteId) query = query.eq("id", input.inviteId);
  else if (input.memberId && input.email) {
    query = query.or(
      `team_member_id.eq.${input.memberId},email.eq.${input.email}`,
    );
  } else if (input.memberId) {
    query = query.eq("team_member_id", input.memberId);
  } else {
    return { error: "Invite not found", status: 404 };
  }
  const { data, error } = await query;
  if (error) return { error: error.message, status: 500 };
  const row = Array.isArray(data) ? (data[0] as Row | undefined) : undefined;
  if (!row) return { error: "No open invite for this teammate", status: 404 };
  const email = String(row.email ?? "").trim();
  if (!email || !looksLikeEmail(email)) {
    return { error: "Invite is missing an email or token", status: 400 };
  }
  const tokenRead = await readOfficeInviteToken(
    sb,
    input.inviteId
      ? { inviteId: input.inviteId }
      : {
          memberId:
            input.memberId ||
            (typeof row.team_member_id === "string" ? row.team_member_id : undefined),
          email,
        },
  );
  if ("error" in tokenRead) {
    return { error: tokenRead.error, status: 400 };
  }
  const token = tokenRead.token;
  return {
    id: String(row.id),
    email,
    fullName: String(row.full_name ?? "").trim(),
    token,
    teamMemberId:
      typeof row.team_member_id === "string" ? row.team_member_id : null,
  };
}

async function resolveTeamInvite(
  sb: SupabaseClient,
  request: TrustedEmailRequest,
  origin: string,
): Promise<TrustedEmailResult> {
  const uuid =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      request.entityId,
    );

  let orgId = "";
  let member: TeamMember | null = null;
  if (!uuid) {
    const { data: memberRow, error } = await sb
      .from("team_members")
      .select(TEAM_MEMBER_PUBLIC_COLUMNS)
      .eq("id", request.entityId)
      .maybeSingle();
    if (error) return { error: error.message, status: 500 };
    if (!memberRow) return { error: "Team member not found", status: 404 };
    member = memberFromRow(memberRow as unknown as Row);
    orgId = String((memberRow as unknown as Row).organization_id);
  }

  let invite:
    | {
        id: string;
        email: string;
        fullName: string;
        token: string;
        teamMemberId: string | null;
      }
    | { error: string; status?: number };
  if (uuid) {
    const { data: inviteRow, error } = await sb
      .from("organization_invites")
      .select("id, organization_id, email, full_name, team_member_id, expires_at, accepted_at, revoked_at")
      .eq("id", request.entityId)
      .maybeSingle();
    if (error) return { error: error.message, status: 500 };
    if (!inviteRow) return { error: "Invite not found", status: 404 };
    orgId = String((inviteRow as Row).organization_id);
    invite = await loadOpenInvite(sb, orgId, { inviteId: request.entityId });
  } else {
    invite = await loadOpenInvite(sb, orgId, {
      memberId: member?.id,
      email: member?.email.trim().toLowerCase(),
    });
  }
  if ("error" in invite) return invite;

  const org = await loadOrg(sb, orgId);
  if ("error" in org) return { error: org.error, status: 500 };

  const fields = {
    inviteUrl: `${origin.replace(/\/$/, "")}/signup?invite=${encodeURIComponent(invite.token)}`,
    inviteeName: invite.fullName || member?.fullName || undefined,
    orgName: org.shop,
  };
  const message = renderedMessage({
    kind: "team_invite",
    to: invite.email,
    fields,
    entityId: invite.teamMemberId || member?.id || invite.id,
    customerId: null,
    dedupeKey: request.dedupeKey,
  });
  if ("error" in message) return message;
  return { message, organizationId: orgId, shopDisplayName: org.shop };
}

async function resolveTimesheetNudge(
  sb: SupabaseClient,
  request: TrustedEmailRequest,
): Promise<TrustedEmailResult> {
  const periodStart = request.periodStart!;
  const periodEnd = request.periodEnd!;
  const { data: memberRow, error } = await sb
    .from("team_members")
    .select(TEAM_MEMBER_PUBLIC_COLUMNS)
    .eq("id", request.entityId)
    .maybeSingle();
  if (error) return { error: error.message, status: 500 };
  if (!memberRow) return { error: "Team member not found", status: 404 };

  const member = memberFromRow(memberRow as unknown as Row);
  const orgId = String((memberRow as unknown as Row).organization_id);
  const to = member.email.trim();
  if (!to || !looksLikeEmail(to)) {
    return { error: "Team member has no email", status: 400 };
  }

  const { data: entries, error: entryError } = await sb
    .from("timesheet_entries")
    .select("hours, status, work_date, member_id")
    .eq("organization_id", orgId)
    .eq("member_id", member.id)
    .eq("status", "draft")
    .gte("work_date", periodStart)
    .lte("work_date", periodEnd);
  if (entryError) return { error: entryError.message, status: 500 };
  const drafts = entries ?? [];
  if (drafts.length === 0) {
    return { error: "No draft timesheet entries for that week", status: 409 };
  }
  const hours =
    Math.round(
      drafts.reduce((sum, row) => sum + (Number((row as Row).hours) || 0), 0) *
        100,
    ) / 100;

  const org = await loadOrg(sb, orgId);
  if ("error" in org) return { error: org.error, status: 500 };

  const fields = {
    memberName: member.fullName,
    businessName: org.shop,
    periodStart,
    periodEnd,
    entryCount: drafts.length,
    hours,
  };
  const message = renderedMessage({
    kind: "timesheet_nudge",
    to,
    fields,
    entityId: member.id,
    customerId: null,
    dedupeKey: request.dedupeKey,
  });
  if ("error" in message) return message;
  return { message, organizationId: orgId, shopDisplayName: org.shop };
}

export async function resolveTrustedEmail(
  sb: SupabaseClient,
  request: TrustedEmailRequest,
  origin: string,
): Promise<TrustedEmailResult> {
  switch (request.kind) {
    case "visit_reminder":
    case "en_route":
    case "service_report":
      return resolveJobEmail(sb, request, origin);
    case "invoice_due":
    case "invoice_sent":
    case "invoice_followup":
      return resolveInvoiceEmail(sb, request, origin);
    case "quote_sent":
    case "quote_followup":
      return resolveQuoteEmail(sb, request, origin);
    case "portal_invite":
      return resolvePortalInvite(sb, request, origin);
    case "team_invite":
      return resolveTeamInvite(sb, request, origin);
    case "timesheet_nudge":
      return resolveTimesheetNudge(sb, request);
    default:
      return { error: "Invalid notify kind", status: 400 };
  }
}
