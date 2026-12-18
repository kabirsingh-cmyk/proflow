"use client";

import { useState, useSyncExternalStore, useTransition } from "react";
import { LinkRow, SectionCard, ToggleRow } from "@/components/settings/ui";
import {
  clearNotifySentLog,
  getNotifySentLog,
  getServerNotifySentLog,
  NOTIFY_EVENT_LABELS,
  scanInvoiceDue,
  scanVisitReminders,
  subscribeNotifySentLog,
  type NotifySentEntry,
} from "@/lib/notify";
import { useNotifyProviderStatus } from "@/lib/notify/status-client";
import { saveSettings, type WorkspaceSettings } from "@/lib/settings";

function formatWhen(iso: string): string {
  try {
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZone: "America/Los_Angeles",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function entryStatus(entry: NotifySentEntry): string {
  if (entry.skipped) return entry.reason || "skipped";
  if (!entry.ok && entry.reason) return entry.reason;
  return entry.ok ? "sent" : "failed";
}

export function NotifyPanel({
  settings,
  flash,
}: {
  settings: WorkspaceSettings;
  flash: (message: string) => void;
}) {
  const [pending, startTransition] = useTransition();
  const [expanded, setExpanded] = useState(false);
  const entries = useSyncExternalStore(
    subscribeNotifySentLog,
    getNotifySentLog,
    getServerNotifySentLog,
  );
  const { status: providers, resendReady } = useNotifyProviderStatus();
  const masterOn = settings.proflowSendsCustomerMessages;

  function runScan(kind: "visit" | "invoice") {
    startTransition(async () => {
      const summary =
        kind === "visit" ? await scanVisitReminders() : await scanInvoiceDue();
      const blocked = summary.results.find(
        (result) =>
          result.reason ===
          "Customer messages are turned off until your account is approved — contact support.",
      );
      flash(
        blocked?.reason ||
          (kind === "visit"
            ? `Visit reminders: ${summary.sent} sent · ${summary.skipped} skipped · ${summary.scanned} scanned`
            : `Invoice due: ${summary.sent} sent · ${summary.skipped} skipped · ${summary.scanned} scanned`),
      );
    });
  }

  return (
    <>
      <SectionCard
        id="notify-bus"
        title="Transactional notify"
        description="Visit reminder, en route, and invoice due. Email uses live Resend when configured; otherwise mock/console. SMS uses live Twilio when configured; otherwise the send fails."
      >
        <ToggleRow
          label="Visit reminder"
          description="Day-of reminder for scheduled visits (email or SMS by customer preference)."
          checked={settings.notifyVisitReminder}
          disabled={!masterOn}
          onChange={(notifyVisitReminder) => {
            saveSettings({ notifyVisitReminder });
            flash(
              notifyVisitReminder
                ? "Visit reminders on"
                : "Visit reminders off",
            );
          }}
        />
        <ToggleRow
          label="En route / on my way"
          description="Fires when a tech marks En route on the day board or job detail."
          checked={settings.notifyEnRoute}
          disabled={!masterOn}
          onChange={(notifyEnRoute) => {
            saveSettings({ notifyEnRoute });
            flash(
              notifyEnRoute ? "En route notify on" : "En route notify off",
            );
          }}
        />
        <ToggleRow
          label="Invoice due"
          description="Nudge when an unpaid invoice is due or overdue."
          checked={settings.notifyInvoiceDue}
          disabled={!masterOn}
          onChange={(notifyInvoiceDue) => {
            saveSettings({ notifyInvoiceDue });
            flash(
              notifyInvoiceDue ? "Invoice due notify on" : "Invoice due notify off",
            );
          }}
        />

        <div className="notify-provider-row">
          <p className="toggle-desc">
            Email provider:{" "}
            <strong>
              {resendReady
                ? "Resend (live · shop From)"
                : providers.resend.keyPresent
                  ? "Resend (needs RESEND_FROM_EMAIL)"
                  : "mock (console)"}
            </strong>
            {providers.resend.keyPresent && !providers.resend.fromPresent
              ? " · key present, from address missing"
              : null}
            {providers.twilio.configured ? " · Twilio live" : " · Twilio not configured"}
          </p>
        </div>

        <div className="notify-actions">
          <button
            type="button"
            className="btn btn-primary"
            disabled={pending || !masterOn || !settings.notifyVisitReminder}
            onClick={() => runScan("visit")}
          >
            Scan visit reminders
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={pending || !masterOn || !settings.notifyInvoiceDue}
            onClick={() => runScan("invoice")}
          >
            Scan invoice due
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            disabled={entries.length === 0}
            onClick={() => {
              clearNotifySentLog();
              flash("Notify sent log cleared");
            }}
          >
            Clear sent log
          </button>
        </div>
      </SectionCard>

      <SectionCard
        id="notify-sent-log"
        title="Notify sent log"
        description={`${entries.length} recent send${entries.length === 1 ? "" : "s"} (local sent log).`}
        actions={
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded ? "Collapse" : "Expand"}
          </button>
        }
      >
        {entries.length === 0 ? (
          <p className="toggle-desc">
            No sends yet. Mark a job En route, run a scan, or send a due invoice.
          </p>
        ) : (
          <ul className={`notify-sent-list${expanded ? " is-expanded" : ""}`}>
            {(expanded ? entries : entries.slice(0, 5)).map((entry) => (
              <li key={entry.id} className="notify-sent-item">
                <div className="notify-sent-head">
                  <span className="notify-sent-kind">
                    {NOTIFY_EVENT_LABELS[entry.kind]}
                  </span>
                  <span
                    className={`notify-sent-status status-${entryStatus(entry)}`}
                  >
                    {entryStatus(entry)}
                  </span>
                </div>
                <p className="notify-sent-meta">
                  {formatWhen(entry.at)} · {entry.channel} · {entry.provider} →{" "}
                  {entry.to || "(no recipient)"}
                </p>
                {expanded ? (
                  <pre className="notify-sent-body">{entry.body}</pre>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {!expanded && entries.length > 5 ? (
          <LinkRow
            title={`Show all ${entries.length} entries`}
            subtitle="Includes rendered body for each send"
            actionLabel="Expand"
            onClick={() => setExpanded(true)}
          />
        ) : null}
      </SectionCard>
    </>
  );
}
