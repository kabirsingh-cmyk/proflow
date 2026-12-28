"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { ClickableRow } from "@/components/ClickableRow";
import { InvoiceLetterhead } from "@/components/invoices/InvoiceLetterhead";
import {
  displayName,
  getCustomersSnapshot,
  getServerCustomersSnapshot,
  siteLabel,
  subscribeCustomers,
  type Customer,
} from "@/lib/customers";
import {
  formatInvoiceDate,
  formatInvoiceNumber,
  formatMoney,
  formatTaxRate,
  getInvoicesSnapshot,
  getServerInvoicesSnapshot,
  invoiceDeliveryInfo,
  invoiceSubtotalCents,
  invoiceTaxCents,
  invoiceTotalCents,
  lineIsNoCharge,
  lineNeedsPrice,
  lineSubtotalCents,
  readyToInvoiceList,
  readyToInvoiceSummary,
  sendInvoiceBatch,
  statusLabel,
  subscribeInvoices,
  type BatchSendOutcome,
  type Invoice,
} from "@/lib/invoices";
import {
  getServerSettingsSnapshot,
  getSettingsSnapshot,
  subscribeSettings,
} from "@/lib/settings";
import { missingPartsReason } from "@/lib/job-parts-billing";
import { useCan } from "@/components/auth/RoleGate";

function defaultSelectedIds(
  invoices: Invoice[],
  customers: Map<string, Customer>,
  holds: Record<string, string>,
): Set<string> {
  const next = new Set<string>();
  for (const invoice of invoices) {
    const delivery = invoiceDeliveryInfo(customers.get(invoice.customerId));
    if (delivery.ready && !holds[invoice.id] && !invoice.lineItems.some(lineNeedsPrice)) {
      next.add(invoice.id);
    }
  }
  return next;
}

export function BatchInvoicesPage() {
  const router = useRouter();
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
  const settings = useSyncExternalStore(
    subscribeSettings,
    getSettingsSnapshot,
    getServerSettingsSnapshot,
  );
  const canSend = useCan("action.invoiceMoney");
  const hydrated = useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  );

  const customerById = useMemo(
    () => new Map(customerState.customers.map((customer) => [customer.id, customer])),
    [customerState.customers],
  );

  const queue = useMemo(
    () => readyToInvoiceList(invoiceState.invoices, customerState.customers),
    [invoiceState.invoices, customerState.customers],
  );
  const summary = useMemo(
    () => readyToInvoiceSummary(invoiceState.invoices, customerState.customers),
    [invoiceState.invoices, customerState.customers],
  );

  const [selected, setSelected] = useState<Set<string> | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [results, setResults] = useState<BatchSendOutcome | null>(null);
  const [printIds, setPrintIds] = useState<string[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const [isPending, startTransition] = useTransition();

  const [holds, setHolds] = useState<Record<string, string>>({});
  useEffect(() => {
    let cancelled = false;
    void Promise.all(
      queue.map(async (invoice) => {
        if (invoice.lineItems.some(lineNeedsPrice)) return [invoice.id, "Needs price"] as const;
        return [invoice.id, await missingPartsReason(invoice)] as const;
      }),
    ).then((rows) => {
      if (cancelled) return;
      const next: Record<string, string> = {};
      for (const [id, reason] of rows) if (reason) next[id] = reason;
      setHolds(next);
    });
    return () => {
      cancelled = true;
    };
  }, [queue]);

  const selectedIds = selected ?? defaultSelectedIds(queue, customerById, holds);

  const selectedInvoices = useMemo(
    () => queue.filter((invoice) => selectedIds.has(invoice.id)),
    [queue, selectedIds],
  );
  const selectedTotal = useMemo(
    () =>
      selectedInvoices.reduce(
        (sum, invoice) => sum + invoiceTotalCents(invoice),
        0,
      ),
    [selectedInvoices],
  );
  const selectable = useMemo(
    () =>
      queue.filter(
        (invoice) =>
          invoiceDeliveryInfo(customerById.get(invoice.customerId)).ready &&
          !holds[invoice.id] &&
          !invoice.lineItems.some(lineNeedsPrice),
      ),
    [queue, customerById, holds],
  );

  const channelCounts = useMemo(() => {
    let text = 0;
    let email = 0;
    for (const invoice of selectedInvoices) {
      const delivery = invoiceDeliveryInfo(customerById.get(invoice.customerId));
      if (!delivery.ready) continue;
      if (delivery.channel === "text") text += 1;
      else email += 1;
    }
    return { text, email };
  }, [selectedInvoices, customerById]);

  const printInvoices = useMemo(
    () =>
      invoiceState.invoices.filter((invoice) => printIds.includes(invoice.id)),
    [invoiceState.invoices, printIds],
  );

  function flash(message: string) {
    if (toastTimerRef.current != null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast(message);
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 2800);
  }

  function toggle(id: string, ready: boolean) {
    if (!ready) return;
    setSelected((current) => {
      const base = current ?? defaultSelectedIds(queue, customerById, holds);
      const next = new Set(base);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function selectAll() {
    setSelected(new Set(selectable.map((invoice) => invoice.id)));
  }

  function clearAll() {
    setSelected(new Set());
  }

  function runPrint(ids: string[]) {
    if (ids.length === 0) {
      flash("Select at least one invoice to export.");
      return;
    }
    setPrintIds(ids);
    flash(
      ids.length === 1
        ? "Opening print / PDF with letterhead…"
        : `Opening print / PDF for ${ids.length} invoices…`,
    );
    window.setTimeout(() => window.print(), 160);
  }

  function confirmSend() {
    if (!canSend) return;
    startTransition(() => {
      void sendInvoiceBatch([...selectedIds], customerState.customers).then(
        (outcome) => {
          setResults(outcome);
          setConfirmOpen(false);
          setSelected(new Set());
          flash(
            outcome.sent.length
              ? `Sent ${outcome.sent.length} invoice${outcome.sent.length === 1 ? "" : "s"} · ${formatMoney(outcome.totalCents)}`
              : "Nothing sent — check skipped rows.",
          );
        },
      );
    });
  }

  if (results) {
    return (
      <div className={`profile-page settings-page batch-invoices-page${hydrated ? " is-ready" : ""}`}>
        {toast ? <div className="toast no-print">{toast}</div> : null}
        <section className="hero-band no-print">
          <div>
            <p className="section-kicker">
              <Link href="/invoices" className="text-link">
                Invoices
              </Link>
              {" / "}
              Ready to Invoice
            </p>
            <h1 className="page-title">Send results</h1>
            <p className="page-summary">
              {results.sent.length} sent · {formatMoney(results.totalCents)}
              {results.skipped.length
                ? ` · ${results.skipped.length} didn’t go out`
                : ""}
              {results.sent.filter((row) => row.quickbooksMessage).length
                ? ` · ${results.sent.filter((row) => row.quickbooksMessage).length} not in QuickBooks yet`
                : ""}
            </p>
          </div>
          <div className="hero-actions">
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setResults(null)}
            >
              Send more
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => router.push("/invoices")}
            >
              Done
            </button>
          </div>
        </section>

        <section className="panel settings-panel no-print" aria-label="Batch send results">
          <div className="batch-results-summary">
            <div>
              <p className="field-label">Went out</p>
              <p className="summary-value">{results.sent.length}</p>
            </div>
            <div>
              <p className="field-label">Total</p>
              <p className="summary-value">{formatMoney(results.totalCents)}</p>
            </div>
            <div>
              <p className="field-label">Channels</p>
              <p className="summary-value batch-results-channels">
                {results.sent.filter((row) => row.channel === "text").length} text ·{" "}
                {results.sent.filter((row) => row.channel === "email").length}{" "}
                email
              </p>
            </div>
          </div>

          {results.sent.length > 0 ? (
            <>
              <h2 className="batch-section-title">Delivery</h2>
              <ul className="customer-rows invoice-rows">
                {results.sent.map((row) => (
                  <li key={row.invoiceId}>
                    <Link
                      href={`/invoices/${row.invoiceId}`}
                      className="customer-row invoice-row"
                    >
                      <div>
                        <div className="customer-row-top">
                          <span className="customer-name">
                            {formatInvoiceNumber(row.number)}
                          </span>
                          <span className="status-badge status-invoice-sent">
                            Sent
                          </span>
                          <span className="batch-channel-chip">
                            {row.channel === "text" ? "by text" : "by email"}
                          </span>
                        </div>
                        <p className="customer-meta">{row.recipient}</p>
                        {row.quickbooksMessage ? (
                          <p className="customer-meta">
                            Not in QuickBooks yet: {row.quickbooksMessage}
                          </p>
                        ) : null}
                      </div>
                      <div className="customer-dates invoice-row-amounts">
                        <span className="invoice-total">
                          {formatMoney(row.totalCents)}
                        </span>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          ) : null}

          {results.skipped.length > 0 ? (
            <>
              <h2 className="batch-section-title">Didn’t go out</h2>
              <ul className="customer-rows invoice-rows">
                {results.skipped.map((row) => (
                  <li key={row.invoiceId}>
                    <Link
                      href={
                        row.invoiceId
                          ? `/invoices/${row.invoiceId}`
                          : "/invoices"
                      }
                      className="customer-row invoice-row"
                    >
                      <div>
                        <div className="customer-row-top">
                          <span className="customer-name">
                            {row.number
                              ? formatInvoiceNumber(row.number)
                              : "Unknown"}
                          </span>
                          <span className="status-badge status-invoice-draft">
                            Draft
                          </span>
                        </div>
                        <p className="customer-meta">{row.reason}</p>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </section>
      </div>
    );
  }

  return (
    <div className={`profile-page settings-page batch-invoices-page${hydrated ? " is-ready" : ""}`}>
      {toast ? <div className="toast no-print">{toast}</div> : null}

      <section className="hero-band no-print">
        <div>
          <p className="section-kicker">
            <Link href="/invoices" className="text-link">
              Invoices
            </Link>
            {" / "}
            Ready to Invoice
          </p>
          <h1 className="page-title">Ready to Invoice</h1>
        </div>
        <div className="hero-actions">
          <Link href="/invoices" className="btn btn-ghost">
            All invoices
          </Link>
          <Link href="/invoices/new" className="btn btn-ghost">
            New invoice
          </Link>
        </div>
      </section>

      {queue.length === 0 ? (
        <section className="panel settings-panel empty-state no-print">
          <h2>Nothing to bill yet</h2>
          <p className="body-copy">
            Drafts show up here as visits complete or you create invoices. Open
            the full list anytime for sent and paid history.
          </p>
          <div className="hero-actions">
            <Link href="/invoices" className="btn btn-primary">
              Back to invoices
            </Link>
          </div>
        </section>
      ) : (
        <>
          <section
            className="panel settings-panel batch-selection-bar no-print"
            aria-label="Selection summary"
          >
            <div>
              <p className="batch-selection-line">
                <strong>
                  {selectedInvoices.length} selected · {formatMoney(selectedTotal)}
                </strong>
                {selectedInvoices.length < summary.draftCount ? (
                  <span>
                    {" "}
                    of {formatMoney(summary.totalCents)} Ready to Invoice across{" "}
                    {summary.customerCount} customer
                    {summary.customerCount === 1 ? "" : "s"}
                  </span>
                ) : (
                  <span>
                    {" "}
                    Ready to Invoice across {summary.customerCount} customer
                    {summary.customerCount === 1 ? "" : "s"}
                  </span>
                )}
              </p>
              <p className="customer-meta">
                {channelCounts.text} by text · {channelCounts.email} by email ·
                notify bus stub (live send deferred)
              </p>
            </div>
            <div className="batch-selection-actions">
              <button type="button" className="text-link" onClick={selectAll}>
                Select all
              </button>
              <button type="button" className="text-link" onClick={clearAll}>
                Clear all
              </button>
            </div>
          </section>

          <section className="panel settings-panel no-print" aria-label="Ready drafts">
            <ul className="customer-rows invoice-rows batch-invoice-rows">
              {queue.map((invoice) => {
                const customer = customerById.get(invoice.customerId);
                const site = customer?.sites.find(
                  (item) => item.id === invoice.siteId,
                );
                const delivery = invoiceDeliveryInfo(customer);
                const hold = holds[invoice.id] ?? (invoice.lineItems.some(lineNeedsPrice) ? "Needs price" : null);
                const canSelect = delivery.ready && !hold;
                const checked = selectedIds.has(invoice.id) && canSelect;
                const lineCount = invoice.lineItems.filter(
                  (line) => line.description.trim() || line.unitCents !== 0,
                ).length;
                return (
                  <li key={invoice.id}>
                    <ClickableRow
                      href={`/invoices/${invoice.id}`}
                      className={`batch-invoice-row${canSelect ? "" : " is-blocked"}${checked ? " is-checked" : ""}`}
                    >
                      <label className="batch-check">
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={!canSelect}
                          onChange={() => toggle(invoice.id, canSelect)}
                          aria-label={`Select ${formatInvoiceNumber(invoice.number)}`}
                        />
                      </label>
                      <Link
                        href={`/invoices/${invoice.id}`}
                        className="batch-invoice-main"
                      >
                        <div className="customer-row-top">
                          <span className="customer-name">
                            {customer ? displayName(customer) : "Unknown customer"}
                          </span>
                          <span className="status-badge status-invoice-draft">
                            {statusLabel("draft")}
                          </span>
                          <span className={`batch-channel-chip${canSelect ? "" : " is-blocked"}`}>
                            {hold
                              ? hold
                              : delivery.ready
                                ? delivery.label
                                : delivery.reason ?? "Not send-ready"}
                          </span>
                        </div>
                        <p className="customer-meta">
                          {formatInvoiceNumber(invoice.number)}
                          {site ? ` · ${siteLabel(site)}` : ""}
                          {` · ${lineCount} charge${lineCount === 1 ? "" : "s"}`}
                          {` · issued ${formatInvoiceDate(invoice.issueDate)}`}
                        </p>
                        {invoice.lineItems[0]?.description ? (
                          <p className="customer-meta customer-tags-preview">
                            {invoice.lineItems[0].description}
                            {invoice.lineItems.length > 1
                              ? ` · +${invoice.lineItems.length - 1} more`
                              : ""}
                          </p>
                        ) : null}
                      </Link>
                      <div className="invoice-row-amounts batch-row-amounts">
                        <span className="invoice-total">
                          {formatMoney(invoiceTotalCents(invoice))}
                        </span>
                        <span className="customer-meta">
                          Due {formatInvoiceDate(invoice.dueDate)}
                        </span>
                      </div>
                    </ClickableRow>
                  </li>
                );
              })}
            </ul>
          </section>

          <div className="batch-sticky-bar no-print" role="region" aria-label="Batch actions">
            <div className="batch-sticky-copy">
              <strong>
                Send {selectedInvoices.length} invoice
                {selectedInvoices.length === 1 ? "" : "s"} —{" "}
                {formatMoney(selectedTotal)}
              </strong>
              <span>
                {channelCounts.text} text · {channelCounts.email} email
              </span>
            </div>
            <div className="batch-sticky-actions">
              <button
                type="button"
                className="btn btn-ghost"
                disabled={selectedInvoices.length === 0}
                onClick={() => runPrint([...selectedIds])}
              >
                Export PDF
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={
                  !canSend ||
                  isPending ||
                  selectedInvoices.length === 0 ||
                  selectedInvoices.every(
                    (invoice) =>
                      !invoiceDeliveryInfo(customerById.get(invoice.customerId))
                        .ready,
                  )
                }
                onClick={() => setConfirmOpen(true)}
              >
                Send selected
              </button>
            </div>
          </div>
        </>
      )}

      {confirmOpen ? (
        <div className="modal-backdrop no-print" role="presentation">
          <div
            className="modal-sheet batch-confirm-sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="batch-confirm-title"
          >
            <div className="modal-head">
              <div>
                <h2 id="batch-confirm-title">Send these invoices?</h2>
                <p className="body-copy">
                  {selectedInvoices.length} invoice
                  {selectedInvoices.length === 1 ? "" : "s"} ·{" "}
                  {formatMoney(selectedTotal)}. {channelCounts.text} by text,{" "}
                  {channelCounts.email} by email. There’s no way to unsend once
                  they go — notify bus marks them sent in-app.
                </p>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-tiny"
                onClick={() => setConfirmOpen(false)}
              >
                Close
              </button>
            </div>
            <ul className="batch-confirm-list">
              {selectedInvoices.map((invoice) => {
                const customer = customerById.get(invoice.customerId);
                const delivery = invoiceDeliveryInfo(customer);
                return (
                  <li key={invoice.id}>
                    <span>
                      {formatInvoiceNumber(invoice.number)} ·{" "}
                      {customer ? displayName(customer) : "Unknown"}
                    </span>
                    <span>
                      {delivery.label} · {formatMoney(invoiceTotalCents(invoice))}
                    </span>
                  </li>
                );
              })}
            </ul>
            <div className="hero-actions">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setConfirmOpen(false)}
              >
                Go back
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={isPending || !canSend}
                onClick={confirmSend}
              >
                Send {selectedInvoices.length} — {formatMoney(selectedTotal)}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {printInvoices.length > 0 ? (
        <div className="batch-print-stack" aria-hidden={false}>
          {printInvoices.map((invoice) => {
            const customer = customerById.get(invoice.customerId) ?? null;
            const site =
              customer?.sites.find((item) => item.id === invoice.siteId) ?? null;
            const subtotal = invoiceSubtotalCents(invoice);
            const tax = invoiceTaxCents(invoice);
            const total = invoiceTotalCents(invoice);
            return (
              <article
                key={invoice.id}
                className="panel settings-panel invoice-document batch-print-doc"
              >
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
                      <dd>{statusLabel("draft")}</dd>
                    </div>
                  </dl>
                </div>
                <div className="invoice-document-parties">
                  <div>
                    <p className="field-label">Bill to</p>
                    {customer ? (
                      <div className="invoice-party-block">
                        <p className="invoice-party-name">
                          {displayName(customer)}
                        </p>
                        {site ? (
                          <p className="invoice-brand-line">{siteLabel(site)}</p>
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
                      {invoice.lineItems.map((line) => (
                        <tr key={line.id}>
                          <td>{line.description || "—"}</td>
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
                      ))}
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
                    <dt>Total</dt>
                    <dd>{formatMoney(total)}</dd>
                  </div>
                </dl>
              </article>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
