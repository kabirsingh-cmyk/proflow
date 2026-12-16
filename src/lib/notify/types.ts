/** Transactional customer notify — event bus types. */

export type NotifyEventKind =
  | "visit_reminder"
  | "en_route"
  | "invoice_due"
  | "invoice_sent"
  | "portal_invite"
  | "team_invite"
  | "invoice_followup"
  | "quote_followup"
  | "quote_sent"
  | "timesheet_nudge"
  | "service_report";

export type NotifyChannel = "email" | "sms";

export type NotifyProviderId = "mock" | "resend" | "twilio";

export type NotifySkipReason =
  | "workspace_disabled"
  | "event_disabled"
  | "missing_recipient"
  | "already_sent"
  | "provider_not_configured"
  | "missing_from_email"
  | "provider_error"
  | "proflow_messages_off";

export type NotifyMessage = {
  kind: NotifyEventKind;
  channel: NotifyChannel;
  /** Email address or E.164 / display phone. */
  to: string;
  subject: string;
  body: string;
  /**
   * Structured allowlisted slots for email. Required when the browser posts
   * to `/api/notify/email` (server re-renders; free-form subject/body rejected).
   */
  fields?: Record<string, unknown>;
  /** Job id or invoice id. */
  entityId: string;
  customerId: string | null;
  /** Idempotency key: kind + entityId + optional day bucket. */
  dedupeKey: string;
  meta?: Record<string, unknown>;
};

export type NotifySendResult = {
  ok: boolean;
  provider: NotifyProviderId;
  skipped?: boolean;
  reason?: NotifySkipReason | string;
  externalId?: string;
};

export type NotifySentEntry = {
  id: string;
  at: string;
  kind: NotifyEventKind;
  channel: NotifyChannel;
  provider: NotifyProviderId;
  to: string;
  subject: string;
  body: string;
  entityId: string;
  customerId: string | null;
  dedupeKey: string;
  ok: boolean;
  skipped: boolean;
  reason?: string;
  externalId?: string;
};

export type NotifyEventToggles = {
  visitReminder: boolean;
  enRoute: boolean;
  invoiceDue: boolean;
};

export const NOTIFY_EVENT_LABELS: Record<NotifyEventKind, string> = {
  visit_reminder: "Visit reminder",
  en_route: "En route / on my way",
  invoice_due: "Invoice due",
  invoice_sent: "Invoice sent",
  portal_invite: "Portal invite",
  team_invite: "Team invite poke",
  invoice_followup: "Overdue invoice follow-up",
  quote_followup: "Quote follow-up",
  quote_sent: "Quote sent",
  timesheet_nudge: "Timesheet nudge (tech)",
  service_report: "Service report",
};

export const DEFAULT_NOTIFY_TOGGLES: NotifyEventToggles = {
  visitReminder: true,
  enRoute: true,
  invoiceDue: true,
};
