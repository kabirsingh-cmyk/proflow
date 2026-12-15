/**
 * Productized follow-up automations (Jobber-style rules settings).
 * Distinct from Exception desk — these rules feed propose stages / copy.
 */

export type FollowUpKind = "quote" | "invoice";

export type FollowUpAutomation = {
  id: string;
  enabled: boolean;
  /** Office-facing card title */
  title: string;
  /**
   * Quote: days after send.
   * Invoice: days after due date.
   * Clamped 1–90 (Jobber max).
   */
  daysAfter: number;
  subjectTemplate: string;
  bodyTemplate: string;
};

export type AutomationsConfig = {
  quoteFollowups: FollowUpAutomation[];
  invoiceFollowups: FollowUpAutomation[];
  /**
   * Days before the visit date to send the transactional visit reminder.
   * 0 = morning of (current Jobsflow default).
   */
  visitReminderDaysBefore: number;
};

export const AUTOMATION_DAYS_MIN = 1;
export const AUTOMATION_DAYS_MAX = 90;
export const AUTOMATION_VISIT_DAYS_BEFORE_MAX = 14;

export const QUOTE_FOLLOWUP_PLACEHOLDERS = [
  "{{customerFirstName}}",
  "{{businessName}}",
  "{{quoteNumber}}",
  "{{title}}",
  "{{amount}}",
  "{{sentOn}}",
  "{{daysSinceSent}}",
] as const;

export const INVOICE_FOLLOWUP_PLACEHOLDERS = [
  "{{customerFirstName}}",
  "{{businessName}}",
  "{{invoiceNumber}}",
  "{{amount}}",
  "{{dueDate}}",
  "{{daysOverdue}}",
] as const;

const DEFAULT_QUOTE_SUBJECT =
  "Following up on your quote {{quoteNumber}} — {{title}}";
const DEFAULT_QUOTE_BODY = [
  "Hi {{customerFirstName}},",
  "",
  "We're following up on the quote we sent{{sentOnPhrase}} for {{title}} ({{amount}}).",
  "",
  "Do you have any questions, or would you like to go ahead and get the work scheduled? Give us a call and we'll take it from there.",
  "",
  "— {{businessName}}",
].join("\n");

const DEFAULT_INVOICE_SUBJECT = "Reminder: invoice {{invoiceNumber}} is past due";
const DEFAULT_INVOICE_BODY = [
  "Hi {{customerFirstName}},",
  "",
  "This is a reminder that invoice {{invoiceNumber}} from {{businessName}} for {{amount}} was due on {{dueDate}} and is now {{daysOverdue}} day(s) past due.",
  "",
  "If you've already sent payment, thank you — please disregard this note. If you have any questions about the invoice, please give us a call.",
  "",
  "— {{businessName}}",
].join("\n");

export const DEFAULT_QUOTE_FOLLOWUPS: FollowUpAutomation[] = [
  {
    id: "quote-followup-1",
    enabled: true,
    title: "First quote follow-up",
    daysAfter: 3,
    subjectTemplate: DEFAULT_QUOTE_SUBJECT,
    bodyTemplate: DEFAULT_QUOTE_BODY,
  },
  {
    id: "quote-followup-2",
    enabled: true,
    title: "Second quote follow-up",
    daysAfter: 7,
    subjectTemplate: DEFAULT_QUOTE_SUBJECT,
    bodyTemplate: DEFAULT_QUOTE_BODY,
  },
  {
    id: "quote-followup-3",
    enabled: true,
    title: "Third quote follow-up",
    daysAfter: 14,
    subjectTemplate: DEFAULT_QUOTE_SUBJECT,
    bodyTemplate: DEFAULT_QUOTE_BODY,
  },
];

export const DEFAULT_INVOICE_FOLLOWUPS: FollowUpAutomation[] = [
  {
    id: "invoice-followup-1",
    enabled: true,
    title: "First invoice follow-up",
    daysAfter: 1,
    subjectTemplate: DEFAULT_INVOICE_SUBJECT,
    bodyTemplate: DEFAULT_INVOICE_BODY,
  },
  {
    id: "invoice-followup-2",
    enabled: true,
    title: "Second invoice follow-up",
    daysAfter: 7,
    subjectTemplate: DEFAULT_INVOICE_SUBJECT,
    bodyTemplate: DEFAULT_INVOICE_BODY,
  },
  {
    id: "invoice-followup-3",
    enabled: true,
    title: "Third invoice follow-up",
    daysAfter: 14,
    subjectTemplate: DEFAULT_INVOICE_SUBJECT,
    bodyTemplate: DEFAULT_INVOICE_BODY,
  },
  {
    id: "invoice-followup-4",
    enabled: true,
    title: "Final invoice follow-up",
    daysAfter: 30,
    subjectTemplate: DEFAULT_INVOICE_SUBJECT,
    bodyTemplate: DEFAULT_INVOICE_BODY,
  },
];

export const DEFAULT_AUTOMATIONS: AutomationsConfig = {
  quoteFollowups: DEFAULT_QUOTE_FOLLOWUPS.map((r) => ({ ...r })),
  invoiceFollowups: DEFAULT_INVOICE_FOLLOWUPS.map((r) => ({ ...r })),
  visitReminderDaysBefore: 0,
};

function clampDays(raw: unknown, fallback: number): number {
  const n =
    typeof raw === "number" && Number.isFinite(raw)
      ? Math.round(raw)
      : fallback;
  return Math.min(AUTOMATION_DAYS_MAX, Math.max(AUTOMATION_DAYS_MIN, n));
}

function clampVisitDays(raw: unknown): number {
  const n =
    typeof raw === "number" && Number.isFinite(raw) ? Math.round(raw) : 0;
  return Math.min(AUTOMATION_VISIT_DAYS_BEFORE_MAX, Math.max(0, n));
}

function asString(raw: unknown, fallback: string): string {
  return typeof raw === "string" ? raw : fallback;
}

function normalizeOne(
  raw: unknown,
  fallback: FollowUpAutomation,
  index: number,
  kind: FollowUpKind,
): FollowUpAutomation {
  const partial =
    raw && typeof raw === "object"
      ? (raw as Partial<FollowUpAutomation>)
      : {};
  const id =
    typeof partial.id === "string" && partial.id.trim()
      ? partial.id.trim()
      : fallback.id || `${kind}-followup-${index + 1}`;
  return {
    id,
    enabled:
      typeof partial.enabled === "boolean"
        ? partial.enabled
        : fallback.enabled,
    title: asString(partial.title, fallback.title).trim() || fallback.title,
    daysAfter: clampDays(partial.daysAfter, fallback.daysAfter),
    subjectTemplate:
      asString(partial.subjectTemplate, fallback.subjectTemplate).trim() ||
      fallback.subjectTemplate,
    bodyTemplate:
      asString(partial.bodyTemplate, fallback.bodyTemplate).trim() ||
      fallback.bodyTemplate,
  };
}

export function normalizeFollowUpAutomations(
  raw: unknown,
  kind: FollowUpKind,
): FollowUpAutomation[] {
  const defaults =
    kind === "quote" ? DEFAULT_QUOTE_FOLLOWUPS : DEFAULT_INVOICE_FOLLOWUPS;
  if (!Array.isArray(raw) || raw.length === 0) {
    return defaults.map((r) => ({ ...r }));
  }
  const max = kind === "quote" ? 3 : 4;
  const sliced = raw.slice(0, max);
  return sliced.map((item, i) =>
    normalizeOne(item, defaults[i] ?? defaults[defaults.length - 1]!, i, kind),
  );
}

export function normalizeVisitReminderDaysBefore(raw: unknown): number {
  return clampVisitDays(raw);
}

/** Sorted unique day offsets for enabled stages (for propose fingerprints). */
export function enabledStageDays(rules: FollowUpAutomation[]): number[] {
  const days = [
    ...new Set(
      rules.filter((r) => r.enabled).map((r) => clampDays(r.daysAfter, 1)),
    ),
  ].sort((a, b) => a - b);
  return days;
}

export function stageRuleForDays(
  rules: FollowUpAutomation[],
  stage: number,
): FollowUpAutomation | null {
  const enabled = rules.filter((r) => r.enabled);
  if (!enabled.length) return null;
  let match = enabled[0]!;
  for (const r of enabled) {
    if (r.daysAfter <= stage) match = r;
  }
  // Prefer exact stage match when present.
  const exact = enabled.find((r) => r.daysAfter === stage);
  return exact ?? match;
}

export type FollowUpTemplateVars = Record<string, string | number | null | undefined>;

/**
 * Replace {{placeholders}}. Unknown keys stay as-is.
 * Special: {{sentOnPhrase}} → " on {sentOn}" or "" when sentOn empty.
 */
export function renderFollowUpTemplate(
  template: string,
  vars: FollowUpTemplateVars,
): string {
  const sentOn = String(vars.sentOn ?? "").trim();
  const withPhrase: FollowUpTemplateVars = {
    ...vars,
    sentOnPhrase: sentOn ? ` on ${sentOn}` : "",
  };
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, key: string) => {
    const value = withPhrase[key];
    if (value == null) return "";
    return String(value);
  });
}

export function automationSummary(rule: FollowUpAutomation, kind: FollowUpKind): string {
  const when =
    kind === "quote"
      ? `${rule.daysAfter} day${rule.daysAfter === 1 ? "" : "s"} after send`
      : `${rule.daysAfter} day${rule.daysAfter === 1 ? "" : "s"} after due`;
  return rule.enabled ? when : "Inactive";
}
