"use client";

import Link from "next/link";
import { useState } from "react";
import {
  Field,
  SectionCard,
  SelectInput,
  TextArea,
  TextInput,
  ToggleRow,
  Toast,
} from "@/components/settings/ui";
import {
  AUTOMATION_DAYS_MAX,
  AUTOMATION_DAYS_MIN,
  AUTOMATION_VISIT_DAYS_BEFORE_MAX,
  INVOICE_FOLLOWUP_PLACEHOLDERS,
  QUOTE_FOLLOWUP_PLACEHOLDERS,
  automationSummary,
  normalizeFollowUpAutomations,
  normalizeVisitReminderDaysBefore,
  type FollowUpAutomation,
  type FollowUpKind,
} from "@/lib/automations";
import { saveSettings, type WorkspaceSettings } from "@/lib/settings";

function dayOptions(): { value: string; label: string }[] {
  const out: { value: string; label: string }[] = [];
  for (let d = AUTOMATION_DAYS_MIN; d <= AUTOMATION_DAYS_MAX; d++) {
    out.push({
      value: String(d),
      label: `${d} day${d === 1 ? "" : "s"}`,
    });
  }
  return out;
}

const DAY_OPTIONS = dayOptions();

function visitDayOptions(): { value: string; label: string }[] {
  const out: { value: string; label: string }[] = [
    { value: "0", label: "Morning of the visit" },
  ];
  for (let d = 1; d <= AUTOMATION_VISIT_DAYS_BEFORE_MAX; d++) {
    out.push({
      value: String(d),
      label: `${d} day${d === 1 ? "" : "s"} before`,
    });
  }
  return out;
}

const VISIT_DAY_OPTIONS = visitDayOptions();

function FollowUpCard({
  rule,
  kind,
  onChange,
  onFlash,
}: {
  rule: FollowUpAutomation;
  kind: FollowUpKind;
  onChange: (next: FollowUpAutomation) => void;
  onFlash: (message: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(rule);
  const placeholders =
    kind === "quote" ? QUOTE_FOLLOWUP_PLACEHOLDERS : INVOICE_FOLLOWUP_PLACEHOLDERS;
  const whenHint =
    kind === "quote"
      ? "Days after the quote is sent (awaiting response)."
      : "Days after the invoice due date (past due).";

  function openEditor() {
    setDraft(rule);
    setOpen(true);
  }

  function save() {
    const next: FollowUpAutomation = {
      ...draft,
      title: draft.title.trim() || rule.title,
      subjectTemplate: draft.subjectTemplate.trim() || rule.subjectTemplate,
      bodyTemplate: draft.bodyTemplate.trim() || rule.bodyTemplate,
      daysAfter: Math.min(
        AUTOMATION_DAYS_MAX,
        Math.max(AUTOMATION_DAYS_MIN, Math.round(draft.daysAfter) || 1),
      ),
    };
    onChange(next);
    setOpen(false);
    onFlash(`Saved “${next.title}”`);
  }

  return (
    <article
      className={`automation-card${rule.enabled ? " is-active" : " is-inactive"}`}
    >
      <div className="automation-card-main">
        <div>
          <div className="automation-card-top">
            <h3>{rule.title}</h3>
            <span
              className={`automation-status${rule.enabled ? " is-on" : ""}`}
            >
              {rule.enabled ? "Active" : "Inactive"}
            </span>
          </div>
          <p className="automation-card-meta">
            {automationSummary(rule, kind)}
            {kind === "quote"
              ? " · Email follow-up (SMS parked)"
              : " · Email reminder (SMS parked)"}
          </p>
        </div>
        <div className="automation-card-actions">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              onChange({ ...rule, enabled: !rule.enabled });
              onFlash(
                rule.enabled
                  ? `Deactivated “${rule.title}”`
                  : `Activated “${rule.title}”`,
              );
            }}
          >
            {rule.enabled ? "Deactivate" : "Activate"}
          </button>
          <button type="button" className="btn btn-primary" onClick={openEditor}>
            Edit
          </button>
        </div>
      </div>

      {open ? (
        <div className="automation-editor">
          <Field label="Title">
            <TextInput
              value={draft.title}
              onChange={(title) => setDraft((d) => ({ ...d, title }))}
            />
          </Field>
          <Field label="When to follow up" hint={whenHint}>
            <SelectInput
              value={String(draft.daysAfter)}
              onChange={(value) =>
                setDraft((d) => ({
                  ...d,
                  daysAfter: Number(value) || d.daysAfter,
                }))
              }
              options={DAY_OPTIONS}
            />
          </Field>
          <Field
            label="Subject"
            hint={`Placeholders: ${placeholders.join(" ")}. {{amount}} and {{customerFirstName}} fill from the live invoice/quote at Confirm.`}
          >
            <TextInput
              value={draft.subjectTemplate}
              onChange={(subjectTemplate) =>
                setDraft((d) => ({ ...d, subjectTemplate }))
              }
            />
          </Field>
          <Field label="Message">
            <TextArea
              value={draft.bodyTemplate}
              onChange={(bodyTemplate) =>
                setDraft((d) => ({ ...d, bodyTemplate }))
              }
              rows={8}
            />
          </Field>
          <div className="automation-editor-actions">
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setOpen(false)}
            >
              Cancel
            </button>
            <button type="button" className="btn btn-primary" onClick={save}>
              Save automation
            </button>
          </div>
        </div>
      ) : null}
    </article>
  );
}

export function AutomationsTab({
  settings,
}: {
  settings: WorkspaceSettings;
}) {
  const [toast, setToast] = useState<string | null>(null);
  const quoteRules = normalizeFollowUpAutomations(
    settings.quoteFollowupAutomations,
    "quote",
  );
  const invoiceRules = normalizeFollowUpAutomations(
    settings.invoiceFollowupAutomations,
    "invoice",
  );
  const visitDays = normalizeVisitReminderDaysBefore(
    settings.visitReminderDaysBefore,
  );

  function flash(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(null), 2800);
  }

  function saveQuotes(next: FollowUpAutomation[]) {
    saveSettings({ quoteFollowupAutomations: next });
  }

  function saveInvoices(next: FollowUpAutomation[]) {
    saveSettings({ invoiceFollowupAutomations: next });
  }

  function patchQuote(id: string, next: FollowUpAutomation) {
    saveQuotes(quoteRules.map((r) => (r.id === id ? next : r)));
  }

  function patchInvoice(id: string, next: FollowUpAutomation) {
    saveInvoices(invoiceRules.map((r) => (r.id === id ? next : r)));
  }

  return (
    <div className="tab-stack automations-tab">
      {toast ? <Toast>{toast}</Toast> : null}

      <SectionCard
        id="automations"
        title="Automations"
        description="Jobber-style follow-up rules for quiet quotes and past-due invoices. Stages feed Exception desk proposals — Confirm still required before email goes out. SMS stays parked."
      >
        <p className="body-copy automation-lede">
          Approvals stay on{" "}
          <Link href="/?tab=insights#exception-desk">Exception desk</Link>. This page only
          sets when a follow-up is due and the default copy Confirm can send.
        </p>
      </SectionCard>

      <SectionCard
        id="quote-automations"
        title="Quotes"
        description="Remind customers who haven’t answered a sent quote. Defaults are denser than Jobber’s two slots (3 / 7 / 14 days)."
      >
        <div className="automation-list">
          {quoteRules.map((rule) => (
            <FollowUpCard
              key={rule.id}
              rule={rule}
              kind="quote"
              onChange={(next) => patchQuote(rule.id, next)}
              onFlash={flash}
            />
          ))}
        </div>
      </SectionCard>

      <SectionCard
        id="invoice-automations"
        title="Invoices"
        description="Past-due chase stages (1 / 7 / 14 / 30 by default). AR chase AI can still rewrite the message on Confirm when available."
      >
        <div className="automation-list">
          {invoiceRules.map((rule) => (
            <FollowUpCard
              key={rule.id}
              rule={rule}
              kind="invoice"
              onChange={(next) => patchInvoice(rule.id, next)}
              onFlash={flash}
            />
          ))}
        </div>
      </SectionCard>

      <SectionCard
        id="visit-reminder-automation"
        title="Visit reminders"
        description="Transactional day-of (or ahead-of) visit reminder. Lives with the notify bus — email live when Resend is configured."
      >
        <ToggleRow
          label="Visit reminder"
          description="Send a reminder for scheduled visits (email; SMS parked)."
          checked={settings.notifyVisitReminder}
          disabled={!settings.proflowSendsCustomerMessages}
          onChange={(notifyVisitReminder) => {
            saveSettings({ notifyVisitReminder });
            flash(
              notifyVisitReminder
                ? "Visit reminders on"
                : "Visit reminders off",
            );
          }}
        />
        <div className="fields fields-tight automation-visit-fields">
          <Field
            label="Schedule"
            hint="Jobber-style offset from the visit date. Anytime visits still send on this calendar day."
          >
            <SelectInput
              value={String(visitDays)}
              onChange={(value) => {
                const visitReminderDaysBefore =
                  normalizeVisitReminderDaysBefore(Number(value));
                saveSettings({ visitReminderDaysBefore });
                flash(
                  visitReminderDaysBefore === 0
                    ? "Reminders fire morning of the visit"
                    : `Reminders fire ${visitReminderDaysBefore} day(s) before`,
                );
              }}
              options={VISIT_DAY_OPTIONS}
            />
          </Field>
        </div>
        {!settings.proflowSendsCustomerMessages ? (
          <p className="field-hint">
            Turn on “Jobsflow sends customer messages” under Business to enable
            visit reminders.
          </p>
        ) : null}
      </SectionCard>

      <SectionCard
        id="automations-out-of-scope"
        title="Not on this page"
        description="Kept out on purpose so Automations stays follow-up rules — not a second office inbox."
      >
        <ul className="automation-out-list">
          <li>
            <strong>Exception desk</strong> — confirm / reject proposals
            (Insights).
          </li>
          <li>
            <strong>Custom automation builder</strong> — tags, archive-on-quiet
            quote, multi-condition chains (later).
          </li>
          <li>
            <strong>Request intake / auto-draft quotes</strong> — Serviceflow /
            Becca.
          </li>
          <li>
            <strong>SMS channel matching</strong> — live Twilio when configured.
          </li>
        </ul>
      </SectionCard>
    </div>
  );
}
