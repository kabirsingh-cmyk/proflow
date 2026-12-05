/** Transactional customer notify — event bus types. */

export type NotifyEventKind =
  | "visit_reminder"
  | "en_route"
  | "invoice_due";

export type NotifyChannel = "email" | "sms";

export type NotifyProviderId = "mock" | "resend" | "twilio";

export type NotifySkipReason =
  | "workspace_disabled"
  | "event_disabled"
  | "missing_recipient"
  | "already_sent"
  | "provider_not_configured"
  | "proflow_messages_off";

export type NotifyMessage = {
  kind: NotifyEventKind;
  channel: NotifyChannel;
  /** Email address or E.164 / display phone. */
  to: string;
  subject: string;
  body: string;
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
};

export const DEFAULT_NOTIFY_TOGGLES: NotifyEventToggles = {
  visitReminder: true,
  enRoute: true,
  invoiceDue: true,
};
