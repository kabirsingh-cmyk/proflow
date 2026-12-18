/**
 * Office copy for failed outbound texts. Safe to import from the browser.
 * Kind lists stay local so unit tests can import this file without path aliases.
 */

export type SmsNotifyKind =
  | "visit_reminder"
  | "en_route"
  | "invoice_due"
  | "invoice_sent"
  | "quote_sent"
  | "service_report";

const JOB_KINDS: SmsNotifyKind[] = [
  "visit_reminder",
  "en_route",
  "service_report",
];

const INVOICE_KINDS: SmsNotifyKind[] = ["invoice_sent", "invoice_due"];

const KIND_LABELS: Record<SmsNotifyKind, string> = {
  visit_reminder: "Visit reminder",
  en_route: "On my way text",
  invoice_due: "Invoice reminder",
  invoice_sent: "Invoice text",
  quote_sent: "Quote text",
  service_report: "Service report text",
};

function isSmsNotifyKind(kind: string): kind is SmsNotifyKind {
  return kind in KIND_LABELS;
}

export function smsKindsForEntity(
  entityType: "job" | "invoice",
): SmsNotifyKind[] {
  return entityType === "job" ? [...JOB_KINDS] : [...INVOICE_KINDS];
}

export function smsFailureLabel(
  kind: string,
  errorCode: string | null | undefined,
): string {
  const name = isSmsNotifyKind(kind) ? KIND_LABELS[kind] : "Text";
  const code = errorCode?.trim();
  if (code) return `${name} failed to deliver (Twilio ${code})`;
  return `${name} failed to deliver`;
}
