"use client";

import Link from "next/link";
import { FormEvent, useMemo, useState, useSyncExternalStore, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  displayName,
  getCustomersSnapshot,
  getServerCustomersSnapshot,
  siteLabel,
  subscribeCustomers,
} from "@/lib/customers";
import { customerInvoiceTerms } from "@/lib/customer-profile";
import { PriceBookPicker } from "@/components/price-book/PriceBookPicker";
import {
  createInvoiceRecord,
  createLineId,
  dueDateFromTerms,
  emptyInvoice,
  emptyLineItem,
  formatInvoiceNumber,
  formatMoney,
  invoiceSubtotalCents,
  invoiceTaxCents,
  invoiceTotalCents,
  clearNoChargeIfPriced,
  lineIsNoCharge,
  lineNeedsPrice,
  lineSubtotalCents,
  markLineNoCharge,
  moneyInputValue,
  parseTaxPercentInput,
  taxPercentInputValue,
  termsLabel,
  upsertInvoice,
  type Invoice,
  type InvoiceLineItem,
} from "@/lib/invoices";
import {
  invoiceRetentionHeldCents,
  isSystemRetentionLine,
  previewRetentionLines,
  withPreservedRetentionLines,
} from "@/lib/retention";
import {
  getScheduleSnapshot,
  getServerScheduleSnapshot,
  subscribeSchedule,
} from "@/lib/schedule";
import type { PriceBookItem } from "@/lib/price-book";
import { parseSignedMoneyInput } from "@/lib/quotes";
import {
  getServerSettingsSnapshot,
  getSettingsSnapshot,
  subscribeSettings,
} from "@/lib/settings";

export function InvoiceForm({
  initial,
  mode,
}: {
  initial?: Invoice;
  mode: "create" | "edit";
}) {
  const router = useRouter();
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
  const schedule = useSyncExternalStore(
    subscribeSchedule,
    getScheduleSnapshot,
    getServerScheduleSnapshot,
  );

  const activeCustomers = useMemo(
    () =>
      customerState.customers
        .filter((customer) => !customer.archived)
        .sort((a, b) => displayName(a).localeCompare(displayName(b))),
    [customerState.customers],
  );

  const [draft, setDraft] = useState<Invoice>(() => initial ?? emptyInvoice());
  const [error, setError] = useState<string | null>(null);
  const [bookOpen, setBookOpen] = useState(false);
  const [isPending, startTransition] = useTransition();

  const selectedCustomer = useMemo(
    () => activeCustomers.find((customer) => customer.id === draft.customerId) ?? null,
    [activeCustomers, draft.customerId],
  );

  const sites = selectedCustomer?.sites ?? [];

  const jobRetentionBps = draft.jobId
    ? (schedule.jobs.find((job) => job.id === draft.jobId)?.retentionBps ?? 0)
    : 0;
  const previewDraft = useMemo(() => {
    return {
      ...draft,
      lineItems: previewRetentionLines(draft, jobRetentionBps),
    };
  }, [draft, jobRetentionBps]);
  const subtotal = invoiceSubtotalCents(previewDraft);
  const tax = invoiceTaxCents(previewDraft);
  const total = invoiceTotalCents(previewDraft);
  const heldPreview = invoiceRetentionHeldCents(previewDraft);

  function patch(patchValue: Partial<Invoice>) {
    setDraft((current) => ({ ...current, ...patchValue }));
  }

  function setCustomerId(customerId: string) {
    const customer = activeCustomers.find((item) => item.id === customerId);
    const billingSite =
      customer?.sites.find((site) => site.isBilling) ?? customer?.sites[0] ?? null;
    const terms = customer
      ? customerInvoiceTerms(
          customer,
          customerState.customers,
          settings.paymentTerms,
          settings.customDueDays,
        )
      : {
          terms: settings.paymentTerms,
          customDueDays: settings.customDueDays,
        };
    setDraft((current) => ({
      ...current,
      customerId,
      siteId: billingSite?.id ?? null,
      dueDate: dueDateFromTerms(current.issueDate, terms.terms, terms.customDueDays),
    }));
  }

  function updateLine(lineId: string, patchValue: Partial<InvoiceLineItem>) {
    setDraft((current) => ({
      ...current,
      lineItems: current.lineItems.map((line) =>
        line.id === lineId && !isSystemRetentionLine(line) ? { ...line, ...patchValue } : line,
      ),
    }));
  }

  function addLine() {
    setDraft((current) => ({
      ...current,
      lineItems: [...current.lineItems, emptyLineItem()],
    }));
  }

  function addFromPriceBook(item: PriceBookItem) {
    const line: InvoiceLineItem = {
      id: createLineId(),
      description: item.description
        ? `${item.name} — ${item.description}`
        : item.name,
      quantity: 1,
      unitCents: item.unitCents,
      priceBookItemId: item.id,
    };
    setDraft((current) => {
      const onlyBlank =
        current.lineItems.length === 1 &&
        !current.lineItems[0].description.trim() &&
        current.lineItems[0].unitCents === 0;
      return {
        ...current,
        lineItems: onlyBlank ? [line] : [...current.lineItems, line],
      };
    });
  }

  function removeLine(lineId: string) {
    setDraft((current) => ({
      ...current,
      lineItems:
        current.lineItems.length <= 1
          ? current.lineItems
          : current.lineItems.filter(
              (line) => line.id !== lineId || isSystemRetentionLine(line),
            ),
    }));
  }

  function applyDefaultDueDate() {
    const terms = selectedCustomer
      ? customerInvoiceTerms(
          selectedCustomer,
          customerState.customers,
          settings.paymentTerms,
          settings.customDueDays,
        )
      : {
          terms: settings.paymentTerms,
          customDueDays: settings.customDueDays,
        };
    patch({
      dueDate: dueDateFromTerms(draft.issueDate, terms.terms, terms.customDueDays),
    });
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!draft.customerId) {
      setError("Pick a customer.");
      return;
    }
    if (
      draft.lineItems.every(
        (line) => !line.description.trim() && line.unitCents === 0,
      )
    ) {
      setError("Add at least one line item with a description or amount.");
      return;
    }

    startTransition(async () => {
      const now = new Date().toISOString();
      const next: Invoice = {
        ...draft,
        lineItems: withPreservedRetentionLines(
          draft.lineItems
            .filter(
              (line) =>
                isSystemRetentionLine(line) ||
                line.heading ||
                line.description.trim() ||
                line.unitCents !== 0,
            )
            .map((line) =>
              line.heading
                ? {
                    ...line,
                    id: line.id || createLineId(),
                    description: line.description.trim(),
                    quantity: 0,
                    unitCents: 0,
                  }
                : {
                    ...line,
                    id: line.id || createLineId(),
                    description: line.description.trim(),
                    quantity: line.quantity > 0 ? line.quantity : 1,
                  },
            ),
          initial?.lineItems ?? [],
        ),
        notes: draft.notes.trim(),
        memo: draft.memo.trim(),
        updatedAt: now,
        createdAt: mode === "create" ? now : draft.createdAt,
        status: mode === "create" ? "draft" : draft.status,
      };
      if (next.lineItems.length === 0) {
        next.lineItems = [emptyLineItem()];
      }
      if (mode === "create") {
        // The database assigns the number (create_invoice RPC).
        const result = await createInvoiceRecord(next);
        if (!result.ok) {
          setError(result.reason ?? "Invoice didn't save.");
          return;
        }
        router.push(`/invoices/${result.invoice.id}`);
        return;
      }
      upsertInvoice(next);
      router.push(`/invoices/${next.id}`);
    });
  }

  return (
    <form className="invoice-form" onSubmit={onSubmit}>
      {error ? <p className="form-error">{error}</p> : null}

      <section className="panel settings-panel">
        <div className="panel-head panel-head-spread">
          <div>
            <h2>{mode === "create" ? "Invoice details" : "Edit invoice"}</h2>
            <p>
              {mode === "create"
                ? `Next number ${formatInvoiceNumber(settings.nextInvoiceNumber)} · default terms ${termsLabel(settings.paymentTerms, settings.customDueDays)}`
                : formatInvoiceNumber(draft.number)}
            </p>
          </div>
          <div className="panel-actions">
            <Link
              href={mode === "edit" ? `/invoices/${draft.id}` : "/invoices"}
              className="btn btn-ghost"
            >
              Cancel
            </Link>
            <button type="submit" className="btn btn-primary" disabled={isPending}>
              {isPending ? "Saving…" : mode === "create" ? "Create draft" : "Save"}
            </button>
          </div>
        </div>

        <div className="form-grid-2">
          <label className="field">
            <span className="field-label">Customer</span>
            <select
              className="field-control"
              value={draft.customerId}
              onChange={(event) => setCustomerId(event.target.value)}
              required
            >
              <option value="">Select customer…</option>
              {activeCustomers.map((customer) => (
                <option key={customer.id} value={customer.id}>
                  {displayName(customer)}
                </option>
              ))}
            </select>
          </label>

          <label className="field">
            <span className="field-label">Site</span>
            <select
              className="field-control"
              value={draft.siteId ?? ""}
              onChange={(event) =>
                patch({ siteId: event.target.value || null })
              }
              disabled={!selectedCustomer}
            >
              <option value="">No site</option>
              {sites.map((site) => (
                <option key={site.id} value={site.id}>
                  {siteLabel(site)}
                </option>
              ))}
            </select>
          </label>

          <label className="field">
            <span className="field-label">Issue date</span>
            <input
              type="date"
              className="field-control"
              value={draft.issueDate}
              onChange={(event) => patch({ issueDate: event.target.value })}
            />
          </label>

          <label className="field">
            <span className="field-label">Due date</span>
            <div className="inline-add">
              <input
                type="date"
                className="field-control"
                value={draft.dueDate}
                onChange={(event) => patch({ dueDate: event.target.value })}
              />
              <button
                type="button"
                className="btn btn-ghost"
                onClick={applyDefaultDueDate}
              >
                Use{" "}
                {selectedCustomer
                  ? termsLabel(
                      customerInvoiceTerms(
                        selectedCustomer,
                        customerState.customers,
                        settings.paymentTerms,
                        settings.customDueDays,
                      ).terms,
                      customerInvoiceTerms(
                        selectedCustomer,
                        customerState.customers,
                        settings.paymentTerms,
                        settings.customDueDays,
                      ).customDueDays,
                    )
                  : termsLabel(settings.paymentTerms, settings.customDueDays)}
              </button>
            </div>
          </label>
        </div>
      </section>

      <section className="panel settings-panel">
        <div className="panel-head panel-head-spread">
          <div>
            <h2>Line items</h2>
            <p>Quantities, unit prices, and running totals.</p>
          </div>
          <div className="panel-actions">
            {draft.isRetentionRelease ? (
              <p className="field-hint">The release line is set by the server.</p>
            ) : (
              <>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setBookOpen(true)}
                >
                  From price book
                </button>
                <button type="button" className="btn btn-ghost" onClick={addLine}>
                  Add line
                </button>
              </>
            )}
          </div>
        </div>

        <div className="invoice-line-editor">
          {previewDraft.lineItems.map((line, index) =>
            line.heading ? (
              <p key={line.id} className="field-hint">
                {line.description}
              </p>
            ) : isSystemRetentionLine(line) ? (
              <p key={line.id} className="field-hint">
                {line.description} · {formatMoney(lineSubtotalCents(line))}
              </p>
            ) : (
            <div key={line.id} className="invoice-line-row">
              <label className="field invoice-line-desc">
                <span className="field-label">
                  {index === 0 ? "Description" : "\u00a0"}
                </span>
                <input
                  className="field-control"
                  value={line.description}
                  placeholder="Service or material"
                  onChange={(event) =>
                    updateLine(line.id, { description: event.target.value })
                  }
                />
              </label>
              <label className="field">
                <span className="field-label">{index === 0 ? "Qty" : "\u00a0"}</span>
                <input
                  className="field-control"
                  type="number"
                  min="0"
                  step="0.01"
                  value={line.quantity}
                  onChange={(event) =>
                    updateLine(line.id, {
                      quantity: Number.parseFloat(event.target.value) || 0,
                    })
                  }
                />
              </label>
              <label className="field">
                <span className="field-label">
                  {index === 0 ? "Unit ($)" : "\u00a0"}
                </span>
                <input
                  className="field-control"
                  inputMode="decimal"
                  placeholder={
                    lineNeedsPrice(line)
                      ? "Needs price"
                      : lineIsNoCharge(line)
                        ? "No charge"
                        : "0.00"
                  }
                  value={lineIsNoCharge(line) ? "" : moneyInputValue(line.unitCents)}
                  onChange={(event) =>
                    updateLine(
                      line.id,
                      clearNoChargeIfPriced(
                        line,
                        parseSignedMoneyInput(event.target.value),
                      ),
                    )
                  }
                />
                {lineNeedsPrice(line) ? (
                  <button
                    type="button"
                    className="btn btn-ghost btn-tiny"
                    onClick={() => updateLine(line.id, markLineNoCharge(line))}
                  >
                    No charge
                  </button>
                ) : null}
              </label>
              <div className="field">
                <span className="field-label">
                  {index === 0 ? "Amount" : "\u00a0"}
                </span>
                <div className="field-value invoice-line-amount">
                  {lineIsNoCharge(line)
                    ? "No charge"
                    : formatMoney(lineSubtotalCents(line))}
                </div>
              </div>
              <div className="field invoice-line-remove">
                <span className="field-label">{"\u00a0"}</span>
                <button
                  type="button"
                  className="btn btn-danger-ghost"
                  onClick={() => removeLine(line.id)}
                  disabled={draft.lineItems.length <= 1}
                >
                  Remove
                </button>
              </div>
            </div>
            )
          )}
        </div>

        <div className="invoice-tax-totals">
          <label className="field">
            <span className="field-label">Tax rate (%)</span>
            <input
              className="field-control"
              inputMode="decimal"
              value={taxPercentInputValue(draft.taxRateBps)}
              onChange={(event) =>
                patch({ taxRateBps: parseTaxPercentInput(event.target.value) })
              }
            />
          </label>
          <div className="invoice-form-totals">
            <div>
              <span>Subtotal</span>
              <strong>{formatMoney(subtotal)}</strong>
            </div>
            <div>
              <span>Tax</span>
              <strong>{formatMoney(tax)}</strong>
            </div>
            <div className="invoice-form-grand">
              <span>Amount due now</span>
              <strong>{formatMoney(total)}</strong>
            </div>
            {heldPreview > 0 ? (
              <p className="field-hint">
                Retention held: {formatMoney(heldPreview)} — payable after job completion
              </p>
            ) : null}
          </div>
        </div>
      </section>

      <section className="panel settings-panel">
        <div className="panel-head">
          <div>
            <h2>Notes</h2>
            <p>Memo can appear on the customer-facing invoice; notes stay internal.</p>
          </div>
        </div>
        <div className="form-grid-2">
          <label className="field">
            <span className="field-label">Customer memo</span>
            <textarea
              className="field-control field-textarea"
              value={draft.memo}
              onChange={(event) => patch({ memo: event.target.value })}
              rows={4}
            />
          </label>
          <label className="field">
            <span className="field-label">Internal notes</span>
            <textarea
              className="field-control field-textarea"
              value={draft.notes}
              onChange={(event) => patch({ notes: event.target.value })}
              rows={4}
            />
          </label>
        </div>
        <div className="panel-actions" style={{ marginTop: "1rem" }}>
          <button type="submit" className="btn btn-primary" disabled={isPending}>
            {isPending ? "Saving…" : mode === "create" ? "Create draft" : "Save changes"}
          </button>
        </div>
      </section>

      <PriceBookPicker
        open={bookOpen}
        onClose={() => setBookOpen(false)}
        onPick={addFromPriceBook}
        title="Add invoice line from price book"
      />
    </form>
  );
}
