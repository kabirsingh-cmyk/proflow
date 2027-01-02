"use client";

import Link from "next/link";
import { useState, useSyncExternalStore } from "react";
import { ClickableRow } from "@/components/ClickableRow";
import {
  formatInvoiceDate,
  formatMoney,
  depositRequestedCentsForJob,
  invoiceBalanceCents,
  invoicePaidCents,
  invoiceTotalCents,
  moneyInputValue,
  parseMoneyInput,
  todayIsoDate,
  type Invoice,
} from "@/lib/invoices";
import { getJob } from "@/lib/schedule";
import { getQuotesSnapshot } from "@/lib/quotes";
import {
  INVOICE_PAYMENT_METHODS,
  invoicePaymentMethodLabel,
  type InvoicePayment,
  type InvoicePaymentInput,
  type InvoicePaymentMethod,
} from "@/lib/payments";
import { createEntityId } from "@/lib/ids";
import {
  getWorkspaceState,
  subscribeWorkspace,
  workspaceDeletePayment,
  workspaceRecordPayment,
  workspaceRetryPaymentQuickBooksPush,
  workspaceUpdatePayment,
} from "@/lib/workspace/store";

/** Where a JobsFlow payment stands with QuickBooks, for the payments list. */
function quickBooksStatus(payment: InvoicePayment): string | null {
  if (payment.source === "quickbooks") return "from QuickBooks";
  switch (payment.qboPushState) {
    case "synced":
      return "in QuickBooks";
    case "pending":
    case "pushing":
      return payment.qboPushError ?? "sending to QuickBooks…";
    case "failed":
      return payment.qboPushError ?? "couldn't send to QuickBooks";
    default:
      return null;
  }
}

/** Invoices the office can take payments on (QuickBooks imports are paid in QBO). */
export function canRecordPayment(invoice: Invoice): boolean {
  return (
    invoice.status !== "void" &&
    !invoice.id.startsWith("qb-inv-") &&
    invoiceBalanceCents(invoice) > 0
  );
}

type FormState = {
  method: InvoicePaymentMethod;
  amount: string;
  receivedOn: string;
  reference: string;
};

function PaymentForm({
  initial,
  submitLabel,
  maxCents,
  onSubmit,
  onCancel,
}: {
  initial: FormState;
  submitLabel: string;
  maxCents: number;
  onSubmit: (input: InvoicePaymentInput, paymentId: string) => Promise<string | null>;
  onCancel: () => void;
}) {
  const [form, setForm] = useState<FormState>(initial);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [paymentId] = useState(() => createEntityId("pay"));

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const amountCents = parseMoneyInput(form.amount);
    if (amountCents <= 0) return setError("Enter an amount above zero");
    if (amountCents > maxCents) {
      return setError(`That's more than the ${formatMoney(maxCents)} still owed`);
    }
    if (!form.receivedOn) return setError("Enter the date the payment was received");
    setSaving(true);
    setError(null);
    const problem = await onSubmit({
      method: form.method,
      amountCents,
      receivedOn: form.receivedOn,
      reference: form.reference.trim(),
    }, paymentId);
    setSaving(false);
    if (problem) setError(problem);
  }

  return (
    <form className="invoice-payment-form" onSubmit={submit}>
      <div className="form-grid-2">
        <label className="field">
          <span className="field-label">Method</span>
          <select
            className="field-control"
            value={form.method}
            onChange={(e) =>
              setForm({ ...form, method: e.target.value as InvoicePaymentMethod })
            }
          >
            {INVOICE_PAYMENT_METHODS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="field-label">Amount</span>
          <input
            className="field-control"
            inputMode="decimal"
            value={form.amount}
            onChange={(e) => setForm({ ...form, amount: e.target.value })}
            placeholder="0.00"
          />
        </label>
        <label className="field">
          <span className="field-label">Received</span>
          <input
            className="field-control"
            type="date"
            value={form.receivedOn}
            onChange={(e) => setForm({ ...form, receivedOn: e.target.value })}
          />
        </label>
        <label className="field">
          <span className="field-label">
            {form.method === "check" ? "Check number" : "Reference"}
          </span>
          <input
            className="field-control"
            value={form.reference}
            onChange={(e) => setForm({ ...form, reference: e.target.value })}
            placeholder={form.method === "check" ? "e.g. 1042" : "Optional"}
          />
        </label>
      </div>
      {error ? <p className="form-error">{error}</p> : null}
      <div className="hero-actions">
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {saving ? "Saving…" : submitLabel}
        </button>
        <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={saving}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function formFor(payment: InvoicePayment): FormState {
  return {
    method: payment.method,
    amount: moneyInputValue(payment.amountCents),
    receivedOn: payment.receivedOn,
    reference: payment.reference,
  };
}

/**
 * Payments received against an invoice: the list (edit / delete) and the
 * record-payment form. Renders nothing when there are no payments and the
 * form is closed.
 */
export function InvoicePaymentsPanel({
  invoice,
  formOpen,
  onFormOpenChange,
  onFlash,
}: {
  invoice: Invoice;
  formOpen: boolean;
  onFormOpenChange: (open: boolean) => void;
  onFlash: (message: string) => void;
}) {
  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getWorkspaceState,
  );
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const payments = workspace.payments
    .filter((payment) => payment.invoiceId === invoice.id)
    .sort(
      (a, b) =>
        a.receivedOn.localeCompare(b.receivedOn) || a.createdAt.localeCompare(b.createdAt),
    );
  if (payments.length === 0 && !formOpen) return null;

  const total = invoiceTotalCents(invoice);
  const paid = invoicePaidCents(invoice);
  const balance = invoiceBalanceCents(invoice);
  const job = invoice.jobId ? getJob(invoice.jobId) : null;
  const firstInvoiceId = job
    ? (job.visits || []).find((visit) => visit.index === 1)?.invoiceId || job.invoiceId
    : null;
  const depositCents =
    job && firstInvoiceId && invoice.id === firstInvoiceId
      ? depositRequestedCentsForJob(job, getQuotesSnapshot().quotes)
      : 0;
  const startCents =
    paid === 0 && depositCents > 0 ? Math.min(depositCents, balance) : balance;

  async function remove(payment: InvoicePayment) {
    const summary = `${invoicePaymentMethodLabel(payment.method)} ${formatMoney(payment.amountCents)}`;
    if (!window.confirm(`Delete this payment (${summary})? The invoice balance goes back up.`)) {
      return;
    }
    setBusyId(payment.id);
    const result = await workspaceDeletePayment(payment.id);
    setBusyId(null);
    onFlash(result.ok ? `Payment deleted · ${summary}` : result.reason);
  }

  return (
    <section className="panel settings-panel no-print" aria-label="Payments">
      <div className="panel-head">
        <div>
          <h2>Payments</h2>
          <p>
            {formatMoney(paid)} paid of {formatMoney(total)}
            {balance > 0 ? ` · ${formatMoney(balance)} still owed` : " · paid in full"}
          </p>
        </div>
      </div>

      {payments.length > 0 ? (
        <ul className="quote-activity-list">
          {payments.map((payment) =>
            editingId === payment.id ? (
              <li key={payment.id}>
                <PaymentForm
                  initial={formFor(payment)}
                  submitLabel="Save payment"
                  maxCents={balance + payment.amountCents}
                  onCancel={() => setEditingId(null)}
                  onSubmit={async (input) => {
                    const result = await workspaceUpdatePayment(payment.id, input);
                    if (!result.ok) return result.reason;
                    setEditingId(null);
                    onFlash("Payment updated");
                    return null;
                  }}
                />
              </li>
            ) : (
              <ClickableRow
                as="li"
                key={payment.id}
                href={`/payments/${payment.id}`}
              >
                <strong>
                  <Link href={`/payments/${payment.id}`} className="text-link">
                    {invoicePaymentMethodLabel(payment.method)}
                    {payment.reference ? ` ${payment.reference}` : ""} ·{" "}
                    {formatMoney(payment.amountCents)}
                  </Link>
                </strong>
                <span>
                  Received {formatInvoiceDate(payment.receivedOn)}
                  {payment.receivedOn > todayIsoDate() ? " (future date)" : ""}
                  {quickBooksStatus(payment) ? ` · ${quickBooksStatus(payment)}` : ""}
                </span>
                {payment.source === "quickbooks" ? null : (
                  <span className="hero-actions">
                    {payment.qboPushState === "failed" ? (
                      <button
                        type="button"
                        className="btn btn-ghost"
                        disabled={busyId != null}
                        onClick={() => {
                          setBusyId(payment.id);
                          void workspaceRetryPaymentQuickBooksPush(invoice.id, payment.id).then(
                            (result) => {
                              setBusyId(null);
                              onFlash(
                                result.ok
                                  ? "Sent to QuickBooks again"
                                  : result.message || "Couldn't send to QuickBooks",
                              );
                            },
                          );
                        }}
                      >
                        {busyId === payment.id ? "Sending…" : "Retry"}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="btn btn-ghost"
                      disabled={busyId != null}
                      onClick={() => setEditingId(payment.id)}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger-ghost"
                      disabled={busyId != null}
                      onClick={() => void remove(payment)}
                    >
                      {busyId === payment.id ? "Deleting…" : "Delete"}
                    </button>
                  </span>
                )}
              </ClickableRow>
            ),
          )}
        </ul>
      ) : null}

      {formOpen && canRecordPayment(invoice) ? (
        <PaymentForm
          initial={{
            method: "check",
            amount: moneyInputValue(startCents),
            receivedOn: todayIsoDate(),
            reference: "",
          }}
          submitLabel="Record payment"
          maxCents={balance}
          onCancel={() => onFormOpenChange(false)}
          onSubmit={async (input, paymentId) => {
            const result = await workspaceRecordPayment(invoice.id, input, paymentId);
            if (!result.ok) return result.reason;
            onFormOpenChange(false);
            onFlash(
              result.invoice.status === "paid"
                ? "Payment recorded · invoice paid in full"
                : `Payment recorded · ${formatMoney(invoiceBalanceCents(result.invoice))} still owed`,
            );
            return null;
          }}
        />
      ) : null}
    </section>
  );
}
