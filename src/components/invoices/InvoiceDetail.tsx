"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { BilledTwiceNotice } from "@/components/invoices/BilledTwiceNotice";
import { InvoiceCredits } from "@/components/invoices/InvoiceCredits";
import { InvoiceLetterhead } from "@/components/invoices/InvoiceLetterhead";
import { UnbilledPartsNotice } from "@/components/invoices/UnbilledPartsNotice";
import { SmsDeliveryFailures } from "@/components/sms/SmsDeliveryFailures";
import {
  canRecordPayment,
  InvoicePaymentsPanel,
} from "@/components/invoices/InvoicePayments";
import {
  billingSite,
  displayName,
  getCustomersSnapshot,
  getServerCustomersSnapshot,
  siteAddress,
  siteLabel,
  subscribeCustomers,
} from "@/lib/customers";
import { deliverInvoiceSend } from "@/lib/invoice-send";
import {
  workspaceRetryQuickBooksPush,
  workspaceSendInvoiceToQuickBooks,
} from "@/lib/workspace/store";
import {
  appendInvoiceActivity,
  effectiveStatus,
  formatInvoiceDate,
  formatInvoiceNumber,
  formatMoney,
  formatTaxRate,
  getInvoicesSnapshot,
  getServerInvoicesSnapshot,
  invoiceBalanceCents,
  invoiceDeliveryInfo,
  invoicePaidCents,
  invoiceStatusText,
  invoiceSubtotalCents,
  invoiceTaxCents,
  depositRequestedCentsForJob,
  loadQuoteForJob,
  invoiceTotalCents,
  lineIsNoCharge,
  lineNeedsPrice,
  lineSubtotalCents,
  markLineNoCharge,
  statusLabel,
  subscribeInvoices,
  upsertInvoice,
  voidInvoice,
  type InvoiceSendChannel,
} from "@/lib/invoices";
import {
  invoiceRetentionHeldCents,
  NOTHING_LEFT_TO_RELEASE_MESSAGE,
  releasedRetentionVoidWarning,
  retentionDueNowNote,
} from "@/lib/retention";
import {
  getNotifySentLog,
  getServerNotifySentLog,
  subscribeNotifySentLog,
} from "@/lib/notify";
import { useNotifyProviderStatus } from "@/lib/notify/status-client";
import {
  formatDayHeading,
  formatTime,
  getJob,
  getScheduleSnapshot,
  getServerScheduleSnapshot,
  subscribeSchedule,
} from "@/lib/schedule";
import {
  getServerSettingsSnapshot,
  getSettingsSnapshot,
  subscribeSettings,
} from "@/lib/settings";
import { InboundRepliesPanel } from "@/components/inbound/InboundRepliesPanel";
import { WorkspaceBootStatus } from "@/components/workspace/WorkspaceBootStatus";
import {
  getServerWorkspaceState,
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";
import { isOfficeOrAbove } from "@/lib/permissions";
import {
  getQuotesSnapshot,
  getServerQuotesSnapshot,
  subscribeQuotes,
} from "@/lib/quotes";

function formatActivityAt(iso: string): string {
  try {
    return new Intl.DateTimeFormat("en-US", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "America/Los_Angeles",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function InvoiceDetail({ invoiceId }: { invoiceId: string }) {
  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getServerWorkspaceState,
  );
  const invoiceState = useSyncExternalStore(
    subscribeInvoices,
    getInvoicesSnapshot,
    getServerInvoicesSnapshot,
  );
  const customerState = useSyncExternalStore(
    subscribeCustomers,
    getCustomersSnapshot,
    getServerCustomersSnapshot,
  );
  const scheduleState = useSyncExternalStore(
    subscribeSchedule,
    getScheduleSnapshot,
    getServerScheduleSnapshot,
  );
  const settings = useSyncExternalStore(
    subscribeSettings,
    getSettingsSnapshot,
    getServerSettingsSnapshot,
  );
  const quotes = useSyncExternalStore(
    subscribeQuotes,
    getQuotesSnapshot,
    getServerQuotesSnapshot,
  );

  const invoice = useMemo(
    () => invoiceState.invoices.find((item) => item.id === invoiceId) ?? null,
    [invoiceState.invoices, invoiceId],
  );
  const customer = useMemo(
    () =>
      invoice
        ? (customerState.customers.find((item) => item.id === invoice.customerId) ??
          null)
        : null,
    [customerState.customers, invoice],
  );
  const site = useMemo(
    () =>
      customer && invoice?.siteId
        ? (customer.sites.find((item) => item.id === invoice.siteId) ?? null)
        : null,
    [customer, invoice],
  );
  const linkedJob = useMemo(() => {
    if (!invoice?.jobId) return null;
    return (
      scheduleState.jobs.find((item) => item.id === invoice.jobId) ??
      getJob(invoice.jobId) ??
      null
    );
  }, [invoice, scheduleState.jobs]);

  useEffect(() => {
    if (!linkedJob || !isOfficeOrAbove(workspace.membershipRole)) return;
    void loadQuoteForJob(linkedJob).catch(() => undefined);
  }, [linkedJob, workspace.membershipRole]);

  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const [isPending, startTransition] = useTransition();
  const [payOpen, setPayOpen] = useState(false);
  const [voidWarning, setVoidWarning] = useState<string | null>(null);
  const [voiding, setVoiding] = useState(false);
  const voidingRef = useRef(false);
  const { resendReady, status: notifyStatus } = useNotifyProviderStatus();
  const sentLog = useSyncExternalStore(
    subscribeNotifySentLog,
    getNotifySentLog,
    getServerNotifySentLog,
  );

  if (!workspace.ready) {
    return (
      <div className="profile-page settings-page">
        <section className="panel settings-panel">
          <WorkspaceBootStatus loadingLabel="Loading invoice…" />
        </section>
      </div>
    );
  }

  if (!invoice) {
    return (
      <div className="profile-page settings-page is-ready">
        <section className="panel settings-panel empty-state">
          <h2>Invoice not found</h2>
          <p className="body-copy">It may have been removed from this workspace.</p>
          <Link href="/invoices" className="btn btn-primary">
            Back to invoices
          </Link>
        </section>
      </div>
    );
  }

  const currentInvoice = invoice;
  const status = effectiveStatus(currentInvoice);
  const releaseDraftEmpty =
    Boolean(currentInvoice.isRetentionRelease) &&
    currentInvoice.status === "draft" &&
    currentInvoice.lineItems.every(
      (line) => !line.isRetentionRelease || Math.round(line.quantity * line.unitCents) <= 0,
    );
  const subtotal = invoiceSubtotalCents(currentInvoice);
  const tax = invoiceTaxCents(currentInvoice);
  const total = invoiceTotalCents(currentInvoice);
  const paidCents = invoicePaidCents(currentInvoice);
  const balance = invoiceBalanceCents(currentInvoice);
  const hasPayments = paidCents > 0;
  const delivery = invoiceDeliveryInfo(customer);
  const preferred: InvoiceSendChannel =
    customer?.deliveryPreference === "email" ? "email" : "sms";
  const invoiceNotifyEntries = sentLog.filter(
    (entry) =>
      entry.entityId === currentInvoice.id &&
      (entry.kind === "invoice_sent" ||
        entry.kind === "invoice_followup" ||
        entry.kind === "invoice_due"),
  );
  const sendActivity = currentInvoice.activity.filter((entry) =>
    /sent by|email stub|sms stub|emailed|SMS stub|SMS not sent/i.test(entry.label),
  );

  function flash(message: string) {
    if (toastTimerRef.current != null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast(message);
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, message === "Customer messages are turned off until your account is approved — contact support." ? 6000 : 2400);
  }

  function sendVia(channel: InvoiceSendChannel) {
    const unpriced = currentInvoice.lineItems.filter(lineNeedsPrice).length;
    if (unpriced) {
      flash(
        unpriced === 1
          ? "Price the line marked Needs price, or mark it No charge, before sending."
          : `Price the ${unpriced} lines marked Needs price, or mark them No charge, before sending.`,
      );
      return;
    }
    startTransition(() => {
      void deliverInvoiceSend({
        invoice: currentInvoice,
        customer,
        channel,
      }).then((result) => {
        flash(result.message);
      });
    });
  }

  function runAction(action: "void" | "pdf") {
    if (action === "pdf") {
      flash("Opening print / PDF with your business letterhead…");
      window.setTimeout(() => window.print(), 120);
      return;
    }

    if (voidingRef.current) return;
    voidingRef.current = true;
    setVoiding(true);
    setVoidWarning(null);
    void voidInvoice(currentInvoice)
      .then((result) => {
        if (result.ok) flash("Invoice voided");
      })
      .finally(() => {
        voidingRef.current = false;
        setVoiding(false);
      });
  }

  function requestVoid() {
    const warning = releasedRetentionVoidWarning(
      currentInvoice,
      invoiceState.invoices,
      formatMoney,
    );
    if (warning) {
      setVoidWarning(warning);
      return;
    }
    runAction("void");
  }

  function pauseReminders() {
    startTransition(() => {
      upsertInvoice(
        appendInvoiceActivity(
          {
            ...currentInvoice,
            remindersPausedAt: new Date().toISOString(),
            remindersPausedReason: "Paused manually from invoice",
            updatedAt: new Date().toISOString(),
          },
          "Reminders paused",
        ),
      );
      flash("Reminders paused — due scans and chase sweeps will skip this invoice");
    });
  }

  function resumeReminders() {
    startTransition(() => {
      upsertInvoice(
        appendInvoiceActivity(
          {
            ...currentInvoice,
            remindersPausedAt: null,
            remindersPausedReason: null,
            updatedAt: new Date().toISOString(),
          },
          "Reminders resumed",
        ),
      );
      flash("Reminders resumed — chase sweeps can propose again");
    });
  }

  const canToggleReminders = status === "sent" || status === "overdue";

  const billToSite = customer
    ? (site ?? billingSite(customer.sites))
    : null;

  return (
    <div className="profile-page settings-page is-ready invoice-detail-page">
      {toast ? <div className="toast no-print">{toast}</div> : null}

      <section className="hero-band no-print">
        <div>
          <p className="section-kicker">
            <Link href="/invoices" className="text-link">
              Invoices
            </Link>
          </p>
          {currentInvoice.remindersPausedAt ? (
            <p className="field-hint" role="status">
              Chase reminders paused
              {currentInvoice.remindersPausedReason
                ? ` — ${currentInvoice.remindersPausedReason}`
                : ""}
              .{" "}
              <button
                type="button"
                className="btn btn-ghost btn-tiny"
                disabled={isPending}
                onClick={() => resumeReminders()}
              >
                Resume reminders
              </button>
            </p>
          ) : canToggleReminders ? (
            <p className="field-hint" role="status">
              Chase reminders on.{" "}
              <button
                type="button"
                className="btn btn-ghost btn-tiny"
                disabled={isPending}
                onClick={() => pauseReminders()}
              >
                Pause reminders
              </button>
            </p>
          ) : null}
          <h1 className="page-title customer-title">
            {formatInvoiceNumber(invoice.number)}{" "}
            <span className={`status-badge status-invoice-${status}`}>
              {invoiceStatusText(currentInvoice, status)}
            </span>
            {status === "draft" || status === "sent" || status === "overdue" ? (
              <span
                className={`batch-channel-chip${delivery.ready && !currentInvoice.lineItems.some(lineNeedsPrice) ? "" : " is-blocked"}`}
              >
                {currentInvoice.lineItems.some(lineNeedsPrice)
                  ? "Needs price"
                  : delivery.ready
                    ? `Send-ready ${delivery.label}`
                    : delivery.reason ?? "Not send-ready"}
              </span>
            ) : null}
          </h1>
          <p className="page-summary">
            {customer ? (
              <>
                <Link href={`/customers/${customer.id}`} className="text-link">
                  {displayName(customer)}
                </Link>
                {site ? ` · ${siteLabel(site)}` : ""}
                {currentInvoice.sentVia
                  ? ` · Last send ${currentInvoice.sentVia.toUpperCase()}`
                  : ""}
                {status === "overdue" ? " · Past due" : ""}
              </>
            ) : (
              "Customer missing"
            )}
          </p>
        </div>
        <div className="hero-actions">
          {status === "draft" ? (
            <Link href="/invoices/batch" className="btn btn-ghost">
              Batch send
            </Link>
          ) : null}
          {status !== "paid" && status !== "void" && !hasPayments ? (
            <Link href={`/invoices/${invoice.id}/edit`} className="btn btn-ghost">
              Edit
            </Link>
          ) : null}
          {status === "draft" || status === "sent" || status === "overdue" ? (
            <div
              className="quote-send-group"
              role="group"
              aria-label="Send invoice"
            >
              <button
                type="button"
                className={`btn ${preferred === "email" ? "btn-primary" : "btn-ghost"}`}
                disabled={
                  isPending ||
                  releaseDraftEmpty ||
                  !customer?.email?.trim() ||
                  currentInvoice.lineItems.every((l) => !l.description.trim())
                }
                title={
                  !customer?.email?.trim()
                    ? "Add customer email first"
                    : resendReady
                      ? "Send invoice via Resend"
                      : notifyStatus.resend.keyPresent
                        ? "Set RESEND_FROM_EMAIL to enable live send"
                        : "Resend not configured — demo mock send"
                }
                onClick={() => sendVia("email")}
              >
                {status === "draft"
                  ? resendReady
                    ? "Send email"
                    : "Send email (demo)"
                  : resendReady
                    ? "Resend email"
                    : "Resend email (demo)"}
              </button>
              <button
                type="button"
                className={`btn ${preferred === "sms" ? "btn-primary" : "btn-ghost"}`}
                disabled={isPending || releaseDraftEmpty || !customer?.phone?.trim()}
                title={
                  notifyStatus.twilio.configured
                    ? "Send invoice by text via Twilio"
                    : "Twilio is not configured — send will fail"
                }
                onClick={() => sendVia("sms")}
              >
                {status === "draft" ? "Send text" : "Resend text"}
              </button>
            </div>
          ) : null}
          {canRecordPayment(currentInvoice) ? (
            <button
              type="button"
              className="btn btn-primary"
              disabled={isPending}
              onClick={() => setPayOpen((open) => !open)}
              aria-expanded={payOpen}
            >
              Record payment
            </button>
          ) : null}
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => runAction("pdf")}
          >
            Export PDF
          </button>
        </div>
      </section>

      {isOfficeOrAbove(workspace.membershipRole) &&
      linkedJob &&
      currentInvoice.id ===
        ((linkedJob.visits || []).find((visit) => visit.index === 1)?.invoiceId ||
          linkedJob.invoiceId) &&
      depositRequestedCentsForJob(linkedJob, quotes.quotes) > 0 ? (
        <p className="body-copy">
          Deposit requested{" "}
          {formatMoney(depositRequestedCentsForJob(linkedJob, quotes.quotes))}
        </p>
      ) : null}

      <InvoicePaymentsPanel
        invoice={currentInvoice}
        formOpen={payOpen}
        onFormOpenChange={setPayOpen}
        onFlash={flash}
      />

      <UnbilledPartsNotice invoice={currentInvoice} onFlash={flash} />
      <BilledTwiceNotice invoice={currentInvoice} />

      <section className="summary-grid summary-grid-dense invoice-meta-grid no-print">
        <div className="panel settings-panel">
          <p className="field-label">Issued</p>
          <p className="summary-value">{formatInvoiceDate(invoice.issueDate)}</p>
        </div>
        <div className="panel settings-panel">
          <p className="field-label">Due</p>
          <p className="summary-value">{formatInvoiceDate(invoice.dueDate)}</p>
        </div>
        <div className="panel settings-panel invoice-from-card">
          <p className="field-label">From</p>
          <InvoiceLetterhead settings={settings} compact />
        </div>
        <div className="panel settings-panel">
          <p className="field-label">Total</p>
          <p className="summary-value">{formatMoney(total)}</p>
        </div>
      </section>

      <div className="invoice-detail-grid">
        <article className="panel settings-panel invoice-document" id="invoice-print-root">
          <InvoiceLetterhead settings={settings} />

          <div className="invoice-document-head">
            <div>
              <p className="invoice-document-kicker">Invoice</p>
              <h2 className="invoice-document-number">
                {formatInvoiceNumber(invoice.number)}
              </h2>
            </div>
            <dl className="invoice-document-dates">
              <div>
                <dt>Issued</dt>
                <dd>{formatInvoiceDate(invoice.issueDate)}</dd>
              </div>
              <div>
                <dt>Due</dt>
                <dd>{formatInvoiceDate(invoice.dueDate)}</dd>
              </div>
              <div>
                <dt>Status</dt>
                <dd>{statusLabel(status)}</dd>
              </div>
            </dl>
          </div>

          <div className="invoice-document-parties">
            <div>
              <p className="field-label">Bill to</p>
              {customer ? (
                <div className="invoice-party-block">
                  <p className="invoice-party-name">{displayName(customer)}</p>
                  {billToSite ? (
                    <p className="invoice-brand-line">{siteAddress(billToSite)}</p>
                  ) : null}
                  <p className="invoice-brand-line">
                    {[customer.email.trim(), customer.phone.trim()]
                      .filter(Boolean)
                      .join(" · ") || "No contact on file"}
                  </p>
                </div>
              ) : (
                <p className="body-copy">Customer record is missing.</p>
              )}
            </div>
          </div>

          <div className="panel-head no-print">
            <div>
              <h2>Line items</h2>
              <p>Services and materials billed on this invoice.</p>
            </div>
          </div>
          <div className="import-table-wrap">
            <table className="import-table invoice-lines-table">
              <thead>
                <tr>
                  <th>Description</th>
                  <th>Qty</th>
                  <th>Unit</th>
                  <th>Amount</th>
                </tr>
              </thead>
              <tbody>
                {invoice.lineItems.map((line) =>
                  line.heading ? (
                    <tr key={line.id}>
                      <td colSpan={4}>
                        <strong>{line.description}</strong>
                      </td>
                    </tr>
                  ) : (
                    <tr key={line.id}>
                      <td>
                        {line.description || "—"}
                        {lineNeedsPrice(line) ? (
                          <strong className="no-print"> · Needs price</strong>
                        ) : null}
                        {lineNeedsPrice(line) && currentInvoice.status === "draft" ? (
                          <button
                            type="button"
                            className="btn btn-ghost btn-tiny no-print"
                            onClick={() =>
                              upsertInvoice({
                                ...currentInvoice,
                                lineItems: currentInvoice.lineItems.map((row) =>
                                  row.id === line.id ? markLineNoCharge(row) : row,
                                ),
                              })
                            }
                          >
                            No charge
                          </button>
                        ) : null}
                        {lineIsNoCharge(line) ? (
                          <strong> · No charge</strong>
                        ) : null}
                      </td>
                      <td>{line.quantity}</td>
                      <td>
                        {lineIsNoCharge(line)
                          ? "No charge"
                          : formatMoney(line.unitCents)}
                      </td>
                      <td>
                        {lineIsNoCharge(line)
                          ? "No charge"
                          : formatMoney(lineSubtotalCents(line))}
                      </td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </div>

          <dl className="invoice-totals">
            <div>
              <dt>Subtotal</dt>
              <dd>{formatMoney(subtotal)}</dd>
            </div>
            <div>
              <dt>Tax ({formatTaxRate(invoice.taxRateBps)})</dt>
              <dd>{formatMoney(tax)}</dd>
            </div>
            <div className="invoice-totals-grand">
              <dt>Amount due now</dt>
              <dd>{formatMoney(total)}</dd>
            </div>
            {invoiceRetentionHeldCents(invoice) > 0 ? (
              <p className="field-hint">
                {retentionDueNowNote(invoiceRetentionHeldCents(invoice), formatMoney)}
              </p>
            ) : null}
            {releaseDraftEmpty ? (
              <p className="field-hint">{NOTHING_LEFT_TO_RELEASE_MESSAGE}</p>
            ) : null}
            {hasPayments ? (
              <>
                <div>
                  <dt>Paid</dt>
                  <dd>−{formatMoney(paidCents)}</dd>
                </div>
                <div className="invoice-totals-grand">
                  <dt>Balance due</dt>
                  <dd>{formatMoney(balance)}</dd>
                </div>
              </>
            ) : null}
          </dl>

          {invoice.memo.trim() ? (
            <div className="invoice-document-memo">
              <p className="field-label">Memo</p>
              <p className="body-copy">{invoice.memo.trim()}</p>
            </div>
          ) : null}
        </article>

        <div className="invoice-side-stack no-print">
          <section className="panel settings-panel">
            <div className="panel-head">
              <div>
                <h2>Customer & site</h2>
                <p>Linked to your Customers book.</p>
              </div>
            </div>
            {customer ? (
              <dl className="detail-dl">
                <div>
                  <dt>Customer</dt>
                  <dd>
                    <Link href={`/customers/${customer.id}`} className="text-link">
                      {displayName(customer)}
                    </Link>
                  </dd>
                </div>
                <div>
                  <dt>Type</dt>
                  <dd>
                    {customer.customerType === "commercial"
                      ? "Commercial"
                      : "Residential"}
                  </dd>
                </div>
                <div>
                  <dt>Bill to</dt>
                  <dd>
                    {customer.email || "No email"} · {customer.phone || "No phone"}
                  </dd>
                </div>
                <div>
                  <dt>Site</dt>
                  <dd>{site ? siteLabel(site) : "No site selected"}</dd>
                </div>
                {site?.accessNotes ? (
                  <div>
                    <dt>Access</dt>
                    <dd>{site.accessNotes}</dd>
                  </div>
                ) : null}
              </dl>
            ) : (
              <p className="body-copy">Customer record is missing.</p>
            )}
          </section>

          <section className="panel settings-panel">
            <div className="panel-head">
              <div>
                <h2>Linked job</h2>
                <p>Visit that drafted this invoice.</p>
              </div>
            </div>
            {linkedJob ? (
              <dl className="detail-dl">
                <div>
                  <dt>Job</dt>
                  <dd>
                    <Link
                      href={`/jobs/${linkedJob.id}`}
                      className="text-link"
                    >
                      {linkedJob.title}
                    </Link>
                  </dd>
                </div>
                <div>
                  <dt>When</dt>
                  <dd>
                    {formatDayHeading(linkedJob.date)} ·{" "}
                    {formatTime(linkedJob.startTime)}
                  </dd>
                </div>
                <div>
                  <dt>Service</dt>
                  <dd>{linkedJob.service || "—"}</dd>
                </div>
                <div>
                  <dt>Visit</dt>
                  <dd>
                    <Link
                      href={`/jobs/${linkedJob.id}`}
                      className="btn btn-ghost btn-tiny"
                    >
                      Open job
                    </Link>
                  </dd>
                </div>
              </dl>
            ) : (
              <p className="body-copy">
                Manual invoice — no visit linked. Complete a visit to auto-attach
                labor + charges.
              </p>
            )}
          </section>

          <SmsDeliveryFailures
            entityType="invoice"
            entityId={currentInvoice.id}
          />

          <section className="panel settings-panel quote-send-history">
            <h2 className="panel-title">Send history</h2>
            <dl className="quote-send-meta">
              <div>
                <dt>Status</dt>
                <dd>{statusLabel(status)}</dd>
              </div>
              <div>
                <dt>Last channel</dt>
                <dd>
                  {currentInvoice.sentVia
                    ? currentInvoice.sentVia.toUpperCase()
                    : "—"}
                </dd>
              </div>
              <div>
                <dt>First sent</dt>
                <dd>
                  {currentInvoice.sentAt
                    ? formatActivityAt(currentInvoice.sentAt)
                    : "Not sent"}
                </dd>
              </div>
              <div>
                <dt>Due</dt>
                <dd>
                  {formatInvoiceDate(currentInvoice.dueDate)}
                  {status === "overdue" ? " · Overdue" : ""}
                </dd>
              </div>
              {currentInvoice.qboPushState ||
              (workspace.quickBooksConnected &&
                (status === "sent" || status === "overdue" || status === "paid") &&
                !currentInvoice.id.startsWith("qb-inv-")) ? (
                <div>
                  <dt>QuickBooks</dt>
                  <dd>
                    {workspace.quickBooksSendingInvoiceIds?.includes(currentInvoice.id)
                      ? "Sending to QuickBooks…"
                      : currentInvoice.qboPushState === "synced"
                      ? status === "void"
                        ? "Voided in QuickBooks"
                        : "Sent to QuickBooks"
                      : currentInvoice.qboPushState === "pending" &&
                          currentInvoice.qboPushError
                        ? currentInvoice.qboPushError
                        : currentInvoice.qboPushState === "pushing" ||
                            currentInvoice.qboPushState === "pending"
                          ? "Sending to QuickBooks…"
                          : currentInvoice.qboPushState
                            ? currentInvoice.qboPushError ||
                              (currentInvoice.qboPushState === "failed"
                                ? "Couldn't send to QuickBooks"
                                : "QuickBooks total differs")
                            : "Not in QuickBooks"}
                    {workspace.quickBooksSendingInvoiceIds?.includes(currentInvoice.id) ? null : currentInvoice.qboPushState === "failed" ||
                    currentInvoice.qboPushState === "mismatch" ? (
                      <>
                        {" "}
                        <button
                          type="button"
                          className="btn btn-ghost btn-tiny"
                          disabled={isPending}
                          onClick={() =>
                            startTransition(() => {
                              void workspaceRetryQuickBooksPush(currentInvoice.id).then(
                                (result) => flash(result.message),
                              );
                            })
                          }
                        >
                          Retry
                        </button>
                      </>
                    ) : !currentInvoice.qboPushState &&
                      isOfficeOrAbove(workspace.membershipRole) ? (
                      <>
                        {" "}
                        <button
                          type="button"
                          className="btn btn-ghost btn-tiny"
                          disabled={isPending}
                          onClick={() =>
                            startTransition(() => {
                              void workspaceSendInvoiceToQuickBooks(currentInvoice.id).then(
                                (result) => flash(result.message),
                              );
                            })
                          }
                        >
                          Send to QuickBooks
                        </button>
                      </>
                    ) : null}
                  </dd>
                </div>
              ) : null}
            </dl>
            {sendActivity.length === 0 && invoiceNotifyEntries.length === 0 ? (
              <p className="field-hint">
                No sends yet. Email uses live Resend when configured; text uses
                Twilio when configured.
              </p>
            ) : (
              <ul className="quote-activity-list quote-send-list">
                {[...sendActivity].reverse().map((entry) => (
                  <li key={entry.id}>
                    <strong>{entry.label}</strong>
                    <span>{formatActivityAt(entry.at)}</span>
                  </li>
                ))}
                {invoiceNotifyEntries.map((entry) => (
                  <li key={entry.id}>
                    <strong>
                      {entry.ok
                        ? `Notify ${entry.kind.replace(/_/g, " ")} · ${entry.provider}`
                        : `Notify failed · ${entry.reason || "error"}`}
                    </strong>
                    <span>
                      {formatActivityAt(entry.at)}
                      {entry.to ? ` · ${entry.to}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="panel settings-panel">
            <div className="panel-head">
              <div>
                <h2>Notes & memo</h2>
                <p>Internal notes stay in the office; memo can go to the customer.</p>
              </div>
            </div>
            <dl className="detail-dl">
              <div>
                <dt>Customer memo</dt>
                <dd>{invoice.memo.trim() || "—"}</dd>
              </div>
              <div>
                <dt>Internal notes</dt>
                <dd>{invoice.notes.trim() || "—"}</dd>
              </div>
              <div>
                <dt>Paid</dt>
                <dd>
                  {invoice.paidAt
                    ? formatActivityAt(invoice.paidAt)
                    : hasPayments
                      ? `${formatMoney(paidCents)} of ${formatMoney(total)} · ${formatMoney(balance)} still owed`
                      : "Unpaid"}
                </dd>
              </div>
            </dl>
            {status !== "void" && status !== "paid" && !hasPayments ? (
              <div className="panel-actions" style={{ marginTop: "1rem" }}>
                <button
                  type="button"
                  className="btn btn-danger-ghost"
                  disabled={isPending || voiding}
                  onClick={() => requestVoid()}
                >
                  Void invoice
                </button>
              </div>
            ) : null}
          </section>

          <section className="panel settings-panel">
            <div className="panel-head">
              <div>
                <h2>Activity</h2>
                <p>Office trail for this invoice.</p>
              </div>
            </div>
            <ul className="quote-activity-list">
              {[...currentInvoice.activity].reverse().map((entry) => (
                <li key={entry.id}>
                  <strong>{entry.label}</strong>
                  <span>{formatActivityAt(entry.at)}</span>
                </li>
              ))}
            </ul>
          </section>

          <InboundRepliesPanel
            entityType="invoice"
            entityId={currentInvoice.id}
            customerId={currentInvoice.customerId}
          />
        </div>
      </div>

      <InvoiceCredits invoice={currentInvoice} />

      {voidWarning ? (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={() => setVoidWarning(null)}
        >
          <div
            className="modal-panel"
            role="dialog"
            aria-modal="true"
            aria-labelledby="void-retention-title"
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id="void-retention-title" className="panel-title">
              Void this invoice?
            </h2>
            <p className="body-copy">{voidWarning}</p>
            <div className="panel-actions" style={{ marginTop: "1rem" }}>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setVoidWarning(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-danger-ghost"
                disabled={isPending || voiding}
                onClick={() => runAction("void")}
              >
                Void invoice
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
