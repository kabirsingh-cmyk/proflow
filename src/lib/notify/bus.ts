import type { Customer } from "@/lib/customers";
import { getSettingsSnapshot } from "@/lib/settings";
import { resolveNotifyProvider } from "@/lib/notify/providers";
import {
  appendNotifySent,
  createNotifySentId,
  hasNotifyDedupeKey,
} from "@/lib/notify/sent-log";
import type {
  NotifyChannel,
  NotifyEventKind,
  NotifyEventToggles,
  NotifyMessage,
  NotifySendResult,
  NotifySentEntry,
  NotifySkipReason,
} from "@/lib/notify/types";
import { DEFAULT_NOTIFY_TOGGLES } from "@/lib/notify/types";
import { getWorkspaceState } from "@/lib/workspace/store";

export type EmitNotifyInput = {
  kind: NotifyEventKind;
  channel: NotifyChannel;
  to: string;
  subject: string;
  body: string;
  /**
   * Allowlisted template slots for live email via `/api/notify/email`.
   * Required for channel=email (server rejects free-form subject/body).
   */
  fields?: Record<string, unknown>;
  entityId: string;
  customerId: string | null;
  dedupeKey: string;
  meta?: Record<string, unknown>;
  /** When true, skip already-sent dedupe check. */
  force?: boolean;
};

export type EmitNotifyResult = NotifySendResult & {
  entry: NotifySentEntry | null;
};

function togglesFromSettings(): NotifyEventToggles {
  const s = getSettingsSnapshot();
  return {
    visitReminder: s.notifyVisitReminder ?? DEFAULT_NOTIFY_TOGGLES.visitReminder,
    enRoute: s.notifyEnRoute ?? DEFAULT_NOTIFY_TOGGLES.enRoute,
    invoiceDue: s.notifyInvoiceDue ?? DEFAULT_NOTIFY_TOGGLES.invoiceDue,
  };
}

function eventEnabled(kind: NotifyEventKind, toggles: NotifyEventToggles): boolean {
  // Office-initiated sends (invites, confirmed Backoffice follow-ups / nudges)
  // are not gated by the automatic transactional event toggles.
  if (
    kind === "portal_invite" ||
    kind === "team_invite" ||
    kind === "invoice_followup" ||
    kind === "invoice_sent" ||
    kind === "quote_followup" ||
    kind === "quote_sent" ||
    kind === "timesheet_nudge" ||
    kind === "service_report"
  ) {
    return true;
  }
  if (kind === "visit_reminder") return toggles.visitReminder;
  if (kind === "en_route") return toggles.enRoute;
  return toggles.invoiceDue;
}

function skipResult(
  reason: NotifySkipReason,
  message: NotifyMessage,
): EmitNotifyResult {
  const entry: NotifySentEntry = {
    id: createNotifySentId(),
    at: new Date().toISOString(),
    kind: message.kind,
    channel: message.channel,
    provider: "mock",
    to: message.to,
    subject: message.subject,
    body: message.body,
    entityId: message.entityId,
    customerId: message.customerId,
    dedupeKey: message.dedupeKey,
    ok: false,
    skipped: true,
    reason,
  };
  appendNotifySent(entry);
  return { ok: false, provider: "mock", skipped: true, reason, entry };
}

/**
 * Core bus entry — respects workspace + per-event toggles, dedupes, then
 * hands off to the active provider (email mock/console or live Resend; SMS Twilio).
 */
export async function emitNotify(
  input: EmitNotifyInput,
): Promise<EmitNotifyResult> {
  const settings = getSettingsSnapshot();
  // Only stamp shop From from a ready client workspace — avoid demo defaults.
  const shopFromSettings =
    typeof window !== "undefined" && getWorkspaceState().ready
      ? settings.businessName?.trim() || null
      : null;
  const hasShopMeta = Boolean(
    (typeof input.meta?.shopDisplayName === "string" &&
      input.meta.shopDisplayName.trim()) ||
      (typeof input.meta?.businessName === "string" &&
        input.meta.businessName.trim()) ||
      (typeof input.meta?.orgName === "string" && input.meta.orgName.trim()),
  );
  const meta = {
    ...(input.meta || {}),
    ...(shopFromSettings && !hasShopMeta
      ? { shopDisplayName: shopFromSettings }
      : {}),
  };

  const message: NotifyMessage = {
    kind: input.kind,
    channel: input.channel,
    to: input.to.trim(),
    subject: input.subject,
    body: input.body,
    fields: input.fields,
    entityId: input.entityId,
    customerId: input.customerId,
    dedupeKey: input.dedupeKey,
    meta: Object.keys(meta).length ? meta : undefined,
  };
  const officeInvite =
    message.kind === "portal_invite" ||
    message.kind === "team_invite" ||
    message.kind === "timesheet_nudge";
  // Office-initiated invites and internal tech nudges are not customer
  // messages, so the customer-messages master switch doesn't block them.
  if (!officeInvite && !settings.proflowSendsCustomerMessages) {
    return skipResult("proflow_messages_off", message);
  }

  if (!eventEnabled(message.kind, togglesFromSettings())) {
    return skipResult("event_disabled", message);
  }

  if (!message.to) {
    return skipResult("missing_recipient", message);
  }

  if (!input.force && hasNotifyDedupeKey(message.dedupeKey)) {
    return skipResult("already_sent", message);
  }

  const provider = resolveNotifyProvider(message.channel);
  const result = await provider.send(message);

  const entry: NotifySentEntry = {
    id: createNotifySentId(),
    at: new Date().toISOString(),
    kind: message.kind,
    channel: message.channel,
    provider: result.provider,
    to: message.to,
    subject: message.subject,
    body: message.body,
    entityId: message.entityId,
    customerId: message.customerId,
    dedupeKey: message.dedupeKey,
    ok: result.ok,
    skipped: Boolean(result.skipped),
    reason: result.reason,
    externalId: result.externalId,
  };
  appendNotifySent(entry);
  return { ...result, entry };
}

/** Pick email vs SMS from customer delivery preference. */
export function channelForCustomer(customer: Customer | null): NotifyChannel {
  if (!customer) return "email";
  return customer.deliveryPreference === "text" ? "sms" : "email";
}

export function recipientForCustomer(
  customer: Customer | null,
  channel: NotifyChannel,
): string {
  if (!customer) return "";
  return channel === "sms" ? customer.phone.trim() : customer.email.trim();
}

export function todayBucket(timeZone = "America/Los_Angeles"): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}
