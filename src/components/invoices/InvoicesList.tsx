"use client";

import Link from "next/link";
import {
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
} from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCan } from "@/components/auth/RoleGate";
import { ClickableRow } from "@/components/ClickableRow";
import {
  displayName,
  getCustomersSnapshot,
  getServerCustomersSnapshot,
  siteLabel,
  subscribeCustomers,
} from "@/lib/customers";
import { invoiceMatchesCustomerFilter } from "@/lib/customer-profile";
import {
  arAgingSummary,
  arSummary,
  effectiveStatus,
  filterInvoices,
  formatInvoiceDate,
  formatInvoiceNumber,
  formatMoney,
  getInvoicesSnapshot,
  getServerInvoicesSnapshot,
  invoiceDeliveryInfo,
  invoiceStatusText,
  lineNeedsPrice,
  invoiceTotalCents,
  readyToInvoiceSummary,
  subscribeInvoices,
  type InvoiceSortKey,
  type InvoiceStatusFilter,
} from "@/lib/invoices";
import { deliverInvoiceSend } from "@/lib/invoice-send";
import { missingPartsReason } from "@/lib/job-parts-billing";
import { orgStillToBillCents } from "@/lib/retention";
import {
  getServerQuickBooksMeta,
  readClientQuickBooksMeta,
  subscribeQuickBooksMeta,
} from "@/lib/quickbooks/client-meta";

const SORT_OPTIONS: { value: InvoiceSortKey; label: string }[] = [
  { value: "newest", label: "Newest" },
  { value: "oldest", label: "Oldest" },
  { value: "due_soon", label: "Due soon" },
  { value: "highest", label: "Highest total" },
  { value: "lowest", label: "Lowest total" },
  { value: "number", label: "Invoice #" },
];

const FILTER_OPTIONS: { value: InvoiceStatusFilter; label: string }[] = [
  { value: "unpaid", label: "Unpaid" },
  { value: "overdue", label: "Overdue" },
  { value: "draft", label: "Draft" },
  { value: "sent", label: "Sent" },
  { value: "paid", label: "Paid" },
  { value: "void", label: "Void" },
];

function parseInvoiceFilters(raw: string | null): InvoiceStatusFilter[] {
  if (!raw) return [];
  const allowed = new Set(FILTER_OPTIONS.map((option) => option.value));
  return raw
    .split(",")
    .map((part) => part.trim())
    .filter((part): part is InvoiceStatusFilter =>
      allowed.has(part as InvoiceStatusFilter),
    );
}

export function InvoicesList() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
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
  const hydrated = useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  );
  const qbMeta = useSyncExternalStore(
    subscribeQuickBooksMeta,
    readClientQuickBooksMeta,
    getServerQuickBooksMeta,
  );
  const canSend = useCan("action.invoiceMoney");
  const issueFrom = searchParams.get("from") ?? "";
  const issueTo = searchParams.get("to") ?? "";
  const customerFilter = searchParams.get("customer") ?? "";
  const siteFilter = searchParams.get("site") ?? "";
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<InvoiceSortKey>("newest");
  const [filters, setFilters] = useState<InvoiceStatusFilter[]>(() =>
    parseInvoiceFilters(searchParams.get("status")),
  );
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const [isPending, startTransition] = useTransition();

  const summary = useMemo(
    () => arSummary(invoiceState.invoices),
    [invoiceState.invoices],
  );
  const aging = useMemo(
    () => arAgingSummary(invoiceState.invoices),
    [invoiceState.invoices],
  );
  const readySummary = useMemo(
    () => readyToInvoiceSummary(invoiceState.invoices, customerState.customers),
    [invoiceState.invoices, customerState.customers],
  );
  const qbInvoiceCount = useMemo(
    () =>
      invoiceState.invoices.filter((invoice) => invoice.id.startsWith("qb-inv-"))
        .length,
    [invoiceState.invoices],
  );

  const visible = useMemo(() => {
    let list = filterInvoices(
      invoiceState.invoices,
      query,
      filters,
      sort,
      customerState.customers,
    );
    if (issueFrom) {
      list = list.filter((invoice) => invoice.issueDate >= issueFrom);
    }
    if (issueTo) {
      list = list.filter((invoice) => invoice.issueDate <= issueTo);
    }
    if (customerFilter) {
      list = list.filter((invoice) =>
        invoiceMatchesCustomerFilter(
          invoice.customerId,
          customerFilter,
          customerState.customers,
        ),
      );
    }
    if (siteFilter) {
      list = list.filter((invoice) => invoice.siteId === siteFilter);
    }
    return list;
  }, [
    invoiceState.invoices,
    query,
    filters,
    sort,
    customerState.customers,
    issueFrom,
    issueTo,
    customerFilter,
    siteFilter,
  ]);

  const customerById = useMemo(
    () => new Map(customerState.customers.map((customer) => [customer.id, customer])),
    [customerState.customers],
  );

  const selectedVisible = useMemo(
    () => visible.filter((invoice) => selected.has(invoice.id)),
    [visible, selected],
  );
  const selectedTotal = useMemo(
    () =>
      selectedVisible.reduce(
        (sum, invoice) => sum + invoiceTotalCents(invoice),
        0,
      ),
    [selectedVisible],
  );
  const draftSelected = useMemo(
    () =>
      selectedVisible.filter(
        (invoice) => effectiveStatus(invoice) === "draft",
      ),
    [selectedVisible],
  );

  function flash(message: string) {
    if (toastTimerRef.current != null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast(message);
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, message === "Customer messages are turned off until your account is approved — contact support." ? 6000 : 2600);
  }

  function toggleFilter(value: InvoiceStatusFilter) {
    setFilters((current) =>
      current.includes(value)
        ? current.filter((item) => item !== value)
        : [...current, value],
    );
  }

  function toggleRow(id: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function selectVisibleDrafts() {
    const next = new Set(selected);
    for (const invoice of visible) {
      if (effectiveStatus(invoice) === "draft") next.add(invoice.id);
    }
    setSelected(next);
  }

  function clearSelection() {
    setSelected(new Set());
  }

  function markSelectedSent() {
    if (!canSend || draftSelected.length === 0) return;
    startTransition(() => {
      void (async () => {
        let sent = 0;
        let skipped = 0;
        let notInQuickBooks = 0;
        let partsReason = "";
        for (const invoice of draftSelected) {
          const customer = customerById.get(invoice.customerId) ?? null;
          const delivery = invoiceDeliveryInfo(customer);
          if (!delivery.ready || customer?.archived) {
            skipped += 1;
            continue;
          }
          const missingParts = await missingPartsReason(invoice);
          if (missingParts) {
            skipped += 1;
            partsReason ||= ` · ${formatInvoiceNumber(invoice.number)}: ${missingParts}`;
            continue;
          }
          const channel = delivery.channel === "text" ? "sms" : "email";
          const result = await deliverInvoiceSend({
            invoice,
            customer,
            channel,
            draftOnly: true,
          });
          if (result.ok) {
            sent += 1;
            if (
              result.quickbooks?.outcome === "failed" ||
              result.quickbooks?.outcome === "pending"
            ) {
              notInQuickBooks += 1;
            }
          } else {
            skipped += 1;
            if (
              result.message ===
              "Customer messages are turned off until your account is approved — contact support."
            ) {
              clearSelection();
              flash(result.message);
              return;
            }
          }
        }
        clearSelection();
        flash(
          sent
            ? `Sent ${sent} draft${sent === 1 ? "" : "s"}${skipped ? ` · ${skipped} skipped` : ""}${notInQuickBooks ? ` · ${notInQuickBooks} not in QuickBooks yet` : ""}${partsReason}`
            : partsReason
              ? `Nothing sent${partsReason}`
              : "Nothing sent — drafts need phone or email.",
        );
      })();
    });
  }

  const insightsFilterActive =
    Boolean(issueFrom) ||
    Boolean(issueTo) ||
    Boolean(customerFilter) ||
    Boolean(siteFilter) ||
    Boolean(searchParams.get("status"));

  const customerFilterName = customerFilter
    ? customerById.get(customerFilter)
      ? displayName(customerById.get(customerFilter)!)
      : customerFilter
    : null;

  const insightsFilterSummary = [
    issueFrom || issueTo
      ? `issued ${issueFrom || "…"}${issueTo ? ` → ${issueTo}` : ""}`
      : null,
    filters.length ? `status ${filters.join(", ")}` : null,
    customerFilterName ? `customer ${customerFilterName}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  function clearInsightsFilters() {
    setFilters([]);
    router.replace(pathname);
  }

  return (
    <div className={`profile-page settings-page ledger-list${hydrated ? " is-ready" : ""}`}>
      {toast ? <div className="toast">{toast}</div> : null}

      <section className="hero-band">
        <div>
          <h1 className="page-title">Invoices</h1>
          <p className="page-summary">
            Unpaid <strong>{formatMoney(summary.unpaidCents)}</strong> · overdue{" "}
            <strong>{formatMoney(summary.overdueCents)}</strong> · paid{" "}
            <strong>{formatMoney(summary.paidCents)}</strong> ·{" "}
            <strong>{summary.draftCount}</strong> draft
            {summary.draftCount === 1 ? "" : "s"}
            {" · "}
            Retention still to bill{" "}
            <strong>
              {formatMoney(
                orgStillToBillCents(
                  invoiceState.invoices,
                  [
                    ...new Set(
                      invoiceState.invoices
                        .map((invoice) => invoice.jobId)
                        .filter((jobId): jobId is string => Boolean(jobId)),
                    ),
                  ],
                ),
              )}
            </strong>
          </p>
        </div>
        <div className="hero-actions">
          {readySummary.draftCount > 0 ? (
            <Link href="/invoices/batch" className="btn btn-ghost">
              Review and send ({readySummary.draftCount})
            </Link>
          ) : null}
          <Link href="/invoices/new" className="btn btn-primary">
            New invoice
          </Link>
        </div>
      </section>

      {insightsFilterActive ? (
        <div className="insights-filter-banner" role="status">
          <div>
            <p className="insights-filter-kicker">From Dashboard</p>
            <p className="insights-filter-copy">
              Showing filtered invoices
              {insightsFilterSummary ? ` · ${insightsFilterSummary}` : ""}.
            </p>
          </div>
          <div className="insights-filter-actions">
            <Link href="/" className="text-link">
              Back to Dashboard
            </Link>
            <button
              type="button"
              className="btn btn-ghost btn-tiny"
              onClick={clearInsightsFilters}
            >
              Clear filters
            </button>
          </div>
        </div>
      ) : null}

      {qbMeta.connected ? (
        <div className="qb-invoice-banner panel settings-panel" role="status">
          <div>
            <p className="link-title">
              QuickBooks {qbMeta.mode === "demo" ? "demo" : "live"} ·{" "}
              {qbMeta.companyName || "connected"}
            </p>
            <p className="link-sub">
              {qbInvoiceCount} synced invoice
              {qbInvoiceCount === 1 ? "" : "s"} in this list
              {qbMeta.lastSyncAt
                ? ` · last sync ${new Intl.DateTimeFormat("en-US", {
                    timeZone: "America/Los_Angeles",
                    month: "short",
                    day: "numeric",
                    hour: "numeric",
                    minute: "2-digit",
                  }).format(new Date(qbMeta.lastSyncAt))} PT`
                : " · sync from Integrations when ready"}
            </p>
          </div>
          <Link href="/integrations/quickbooks" className="btn btn-ghost btn-tiny">
            Manage sync
          </Link>
        </div>
      ) : null}

      <p className="ledger-aging" aria-label="AR aging">
        {aging.map((bucket, index) => (
          <span key={bucket.id}>
            {index > 0 ? " · " : ""}
            {bucket.label} <strong>{formatMoney(bucket.cents)}</strong>{" "}
            ({bucket.count})
          </span>
        ))}
      </p>

      <div className="ledger-filters">
        <label className="field search-field">
          <span className="field-label">Search</span>
          <input
            className="field-control"
            value={query}
            placeholder="Invoice #, customer, site, line item…"
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <label className="field">
          <span className="field-label">Sort</span>
          <select
            className="field-control"
            value={sort}
            onChange={(event) => setSort(event.target.value as InvoiceSortKey)}
          >
            {SORT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <div className="chip-row">
          {FILTER_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              className={`chip${filters.includes(option.value) ? " is-selected" : ""}`}
              onClick={() => toggleFilter(option.value)}
            >
              {option.label}
            </button>
          ))}
          {filters.length > 0 ? (
            <button
              type="button"
              className="text-link"
              onClick={() => setFilters([])}
            >
              Clear
            </button>
          ) : null}
        </div>
      </div>

      {visible.length === 0 ? (
        <section className="panel settings-panel empty-state">
          <h2>No invoices yet</h2>
          <p className="body-copy">
            {invoiceState.invoices.length === 0 || filters.length || query
              ? "Nothing matches these filters. Clear search or create a new invoice."
              : "Create your first invoice against a customer and site."}
          </p>
          <div className="hero-actions">
            <Link href="/invoices/new" className="btn btn-primary">
              New invoice
            </Link>
          </div>
        </section>
      ) : (
        <section aria-label="Invoices">
          <div className="batch-list-head">
            <p className="list-count">
              {visible.length} invoice{visible.length === 1 ? "" : "s"}
              {selected.size > 0
                ? ` · ${selectedVisible.length} selected · ${formatMoney(selectedTotal)}`
                : ""}
            </p>
            <div className="batch-list-head-actions">
              <button type="button" className="text-link" onClick={selectVisibleDrafts}>
                Select drafts
              </button>
              {selected.size > 0 ? (
                <button type="button" className="text-link" onClick={clearSelection}>
                  Clear
                </button>
              ) : null}
            </div>
          </div>
          <div className="ledger-table-wrap">
            <table className="ledger-table">
              <thead>
                <tr>
                  <th></th>
                  <th>Invoice</th>
                  <th>Status</th>
                  <th>Customer</th>
                  <th>Site</th>
                  <th>Item</th>
                  <th>Send</th>
                  <th className="num">Total</th>
                  <th>Issued</th>
                  <th>Due</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((invoice) => {
                  const status = effectiveStatus(invoice);
                  const customer = customerById.get(invoice.customerId);
                  const site = customer?.sites.find((item) => item.id === invoice.siteId);
                  const delivery = invoiceDeliveryInfo(customer);
                  const checked = selected.has(invoice.id);
                  const showSend =
                    status === "draft" || status === "sent" || status === "overdue";
                  return (
                    <ClickableRow
                      as="tr"
                      key={invoice.id}
                      href={`/invoices/${invoice.id}`}
                      className={`invoice-list-row${checked ? " is-checked" : ""}`}
                    >
                      <td>
                        <label className="batch-check">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleRow(invoice.id)}
                            aria-label={`Select ${formatInvoiceNumber(invoice.number)}`}
                          />
                        </label>
                      </td>
                      <td>
                        <Link
                          href={`/invoices/${invoice.id}`}
                          className="ledger-row-link"
                        >
                          {formatInvoiceNumber(invoice.number)}
                        </Link>
                      </td>
                      <td>
                        <span className={`status-badge status-invoice-${status}`}>
                          {invoiceStatusText(invoice, status)}
                        </span>
                      </td>
                      <td>
                        {customer ? displayName(customer) : "Unknown customer"}
                      </td>
                      <td>{site ? siteLabel(site) : "—"}</td>
                      <td>
                        {invoice.lineItems[0]?.description
                          ? `${invoice.lineItems[0].description}${
                              invoice.lineItems.length > 1
                                ? ` · +${invoice.lineItems.length - 1} more`
                                : ""
                            }`
                          : "—"}
                      </td>
                      <td>
                        {showSend ? (
                          <span
                            className={`batch-channel-chip${delivery.ready && !invoice.lineItems.some(lineNeedsPrice) ? "" : " is-blocked"}`}
                          >
                            {invoice.lineItems.some(lineNeedsPrice)
                              ? "Needs price"
                              : delivery.ready
                                ? delivery.label
                                : delivery.reason ?? "Not send-ready"}
                          </span>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="num">{formatMoney(invoiceTotalCents(invoice))}</td>
                      <td>{formatInvoiceDate(invoice.issueDate)}</td>
                      <td>{formatInvoiceDate(invoice.dueDate)}</td>
                    </ClickableRow>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {selected.size > 0 ? (
        <div className="batch-sticky-bar" role="region" aria-label="List batch actions">
          <div className="batch-sticky-copy">
            <strong>
              {selectedVisible.length} selected · {formatMoney(selectedTotal)}
            </strong>
            <span>
              {draftSelected.length} draft
              {draftSelected.length === 1 ? "" : "s"} ready for send
            </span>
          </div>
          <div className="batch-sticky-actions">
            <Link
              href="/invoices/batch"
              className="btn btn-ghost"
              onClick={clearSelection}
            >
              Open batch
            </Link>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!canSend || isPending || draftSelected.length === 0}
              onClick={markSelectedSent}
            >
              Mark drafts sent
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
