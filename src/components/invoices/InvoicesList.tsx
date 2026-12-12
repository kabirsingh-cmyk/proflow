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
import {
  displayName,
  getCustomersSnapshot,
  getServerCustomersSnapshot,
  siteLabel,
  subscribeCustomers,
} from "@/lib/customers";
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
  invoiceTotalCents,
  readyToInvoiceSummary,
  subscribeInvoices,
  type InvoiceSortKey,
  type InvoiceStatusFilter,
} from "@/lib/invoices";
import { deliverInvoiceSend } from "@/lib/invoice-send";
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
      list = list.filter((invoice) => invoice.customerId === customerFilter);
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
    }, 2600);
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
        for (const invoice of draftSelected) {
          const customer = customerById.get(invoice.customerId) ?? null;
          const delivery = invoiceDeliveryInfo(customer);
          if (!delivery.ready || customer?.archived) {
            skipped += 1;
            continue;
          }
          const channel = delivery.channel === "text" ? "sms" : "email";
          const result = await deliverInvoiceSend({
            invoice,
            customer,
            channel,
            draftOnly: true,
          });
          if (result.ok) sent += 1;
          else skipped += 1;
        }
        clearSelection();
        flash(
          sent
            ? `Sent ${sent} draft${sent === 1 ? "" : "s"}${skipped ? ` · ${skipped} skipped` : ""}`
            : "Nothing sent — drafts need phone or email.",
        );
      })();
    });
  }

  const insightsFilterActive =
    Boolean(issueFrom) ||
    Boolean(issueTo) ||
    Boolean(customerFilter) ||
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
    <div className={`profile-page settings-page${hydrated ? " is-ready" : ""}`}>
      {toast ? <div className="toast">{toast}</div> : null}

      <section className="hero-band">
        <div>
          <p className="section-kicker">Accounts receivable</p>
          <h1 className="page-title">Invoices</h1>
          <p className="page-lede">
            Create, send, and track invoices for commercial accounts and
            residential stops — tax, totals, and AR status in one place.
          </p>
        </div>
        <div className="hero-actions">
          {readySummary.draftCount > 0 ? (
            <Link href="/invoices/batch" className="btn btn-ghost">
              Ready to Invoice ({readySummary.draftCount})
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
            <p className="insights-filter-kicker">From Insights</p>
            <p className="insights-filter-copy">
              Showing filtered invoices
              {insightsFilterSummary ? ` · ${insightsFilterSummary}` : ""}.
            </p>
          </div>
          <div className="insights-filter-actions">
            <Link href="/insights" className="text-link">
              Back to Insights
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

      {readySummary.draftCount > 0 ? (
        <Link
          href="/invoices/batch"
          className="batch-ready-banner panel settings-panel"
        >
          <div>
            <p className="link-title">Ready to Invoice</p>
            <p className="link-sub">
              {formatMoney(readySummary.totalCents)} · {readySummary.draftCount}{" "}
              draft{readySummary.draftCount === 1 ? "" : "s"} across{" "}
              {readySummary.customerCount} customer
              {readySummary.customerCount === 1 ? "" : "s"} — select many, send,
              or export PDF. Backoffice Agent also proposes unbilled completed
              jobs on the Exception desk.
            </p>
          </div>
          <span className="btn btn-primary btn-tiny">Review and send</span>
        </Link>
      ) : null}

      {summary.overdueCents > 0 ? (
        <button
          type="button"
          className="batch-ready-banner panel settings-panel"
          onClick={() => {
            setFilters(["overdue"]);
            setQuery("");
          }}
        >
          <div>
            <p className="link-title">Overdue AR</p>
            <p className="link-sub">
              {formatMoney(summary.overdueCents)} past due — filter to overdue
              and follow up. Agent proposes email reminders on the Exception
              desk (Confirm → Resend).
            </p>
          </div>
          <span className="btn btn-ghost btn-tiny">Show overdue</span>
        </button>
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

      <section className="summary-grid summary-grid-dense" aria-label="AR summary">
        <div className="panel settings-panel">
          <p className="field-label">Unpaid</p>
          <p className="summary-value">{formatMoney(summary.unpaidCents)}</p>
        </div>
        <div className="panel settings-panel">
          <p className="field-label">Overdue</p>
          <p className="summary-value">{formatMoney(summary.overdueCents)}</p>
        </div>
        <div className="panel settings-panel">
          <p className="field-label">Paid (seed)</p>
          <p className="summary-value">{formatMoney(summary.paidCents)}</p>
        </div>
        <Link
          href={summary.draftCount > 0 ? "/invoices/batch" : "/invoices?focus=draft"}
          className="panel settings-panel summary-link-card"
        >
          <p className="field-label">Drafts</p>
          <p className="summary-value">{summary.draftCount}</p>
        </Link>
      </section>

      <section
        className="summary-grid summary-grid-dense invoice-aging-strip"
        aria-label="AR aging"
      >
        {aging.map((bucket) => (
          <div key={bucket.id} className="panel settings-panel">
            <p className="field-label">{bucket.label}</p>
            <p className="summary-value">{formatMoney(bucket.cents)}</p>
            <p className="link-sub">
              {bucket.count} invoice{bucket.count === 1 ? "" : "s"}
            </p>
          </div>
        ))}
      </section>

      <div className="customers-toolbar panel settings-panel">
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
        <div className="field">
          <span className="field-label">Status</span>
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
        <section className="panel settings-panel" aria-label="Invoices">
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
          <ul className="customer-rows invoice-rows">
            {visible.map((invoice) => {
              const status = effectiveStatus(invoice);
              const customer = customerById.get(invoice.customerId);
              const site = customer?.sites.find((item) => item.id === invoice.siteId);
              const delivery = invoiceDeliveryInfo(customer);
              const checked = selected.has(invoice.id);
              return (
                <li key={invoice.id}>
                  <div
                    className={`batch-invoice-row invoice-list-row${checked ? " is-checked" : ""}`}
                  >
                    <label className="batch-check">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleRow(invoice.id)}
                        aria-label={`Select ${formatInvoiceNumber(invoice.number)}`}
                      />
                    </label>
                    <Link
                      href={`/invoices/${invoice.id}`}
                      className="batch-invoice-main"
                    >
                      <div className="customer-row-top">
                        <span className="customer-name">
                          {formatInvoiceNumber(invoice.number)}
                        </span>
                        <span className={`status-badge status-invoice-${status}`}>
                          {invoiceStatusText(invoice, status)}
                        </span>
                        {status === "draft" || status === "sent" || status === "overdue" ? (
                          <span
                            className={`batch-channel-chip${delivery.ready ? "" : " is-blocked"}`}
                          >
                            {delivery.ready
                              ? delivery.label
                              : delivery.reason ?? "Not send-ready"}
                          </span>
                        ) : null}
                      </div>
                      <p className="customer-meta">
                        {customer ? displayName(customer) : "Unknown customer"}
                        {site ? ` · ${siteLabel(site)}` : ""}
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
                    <div className="customer-dates invoice-row-amounts">
                      <span className="invoice-total">
                        {formatMoney(invoiceTotalCents(invoice))}
                      </span>
                      <span>
                        Issued <strong>{formatInvoiceDate(invoice.issueDate)}</strong>
                      </span>
                      <span>
                        Due <strong>{formatInvoiceDate(invoice.dueDate)}</strong>
                      </span>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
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
