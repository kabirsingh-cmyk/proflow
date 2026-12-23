"use client";

import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";
import { useCan } from "@/components/auth/RoleGate";
import { ClickableRow } from "@/components/ClickableRow";
import {
  customerTypeOf,
  displayName,
  filterCustomers,
  formatMoney,
  formatShortDate,
  getCustomersSnapshot,
  getServerCustomersSnapshot,
  primarySite,
  siteAddress,
  siteKindLabel,
  siteTitle,
  statusOf,
  subscribeCustomers,
  type SortKey,
  type StatusFilter,
} from "@/lib/customers";

const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: "next_visit", label: "Next visit" },
  { value: "last_visit", label: "Last visit" },
  { value: "a_z", label: "A–Z" },
  { value: "z_a", label: "Z–A" },
  { value: "highest_unpaid", label: "Highest unpaid" },
];

const FILTER_OPTIONS: { value: StatusFilter; label: string }[] = [
  { value: "lead", label: "Lead" },
  { value: "active", label: "Active" },
  { value: "commercial", label: "Commercial" },
  { value: "residential", label: "Residential" },
  { value: "archived", label: "Archived" },
  { value: "from_import", label: "From an import" },
];

export function CustomersList() {
  const state = useSyncExternalStore(
    subscribeCustomers,
    getCustomersSnapshot,
    getServerCustomersSnapshot,
  );
  const hydrated = useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  );
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortKey>("next_visit");
  const [filters, setFilters] = useState<StatusFilter[]>([]);
  const canManageCustomers = useCan("action.archiveCustomers");
  const canSeeMoney = useCan("action.invoiceMoney");

  const visible = useMemo(
    () => filterCustomers(state.customers, query, filters, sort),
    [state.customers, query, filters, sort],
  );

  function toggleFilter(value: StatusFilter) {
    setFilters((current) =>
      current.includes(value)
        ? current.filter((item) => item !== value)
        : [...current, value],
    );
  }

  return (
    <div className={`profile-page settings-page ledger-list${hydrated ? " is-ready" : ""}`}>
      <section className="hero-band">
        <div>
          <h1 className="page-title">Customers</h1>
          <p className="page-summary">
            <strong>{visible.length}</strong> customer
            {visible.length === 1 ? "" : "s"}
          </p>
        </div>
        <div className="hero-actions">
          <Link href="/support/portal" className="btn btn-ghost">
            Customer portal
          </Link>
          {canManageCustomers ? (
            <>
              <Link href="/customers/import" className="btn btn-ghost">
                Import
              </Link>
              <Link href="/customers/new" className="btn btn-primary">
                Add customer
              </Link>
            </>
          ) : (
            <span className="edit-pill">View only · job contacts</span>
          )}
        </div>
      </section>

      <div className="ledger-filters">
        <label className="field search-field">
          <span className="field-label">Search</span>
          <input
            className="field-control"
            value={query}
            placeholder="Company, contact, phone, site…"
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <label className="field">
          <span className="field-label">Sort</span>
          <select
            className="field-control"
            value={sort}
            onChange={(event) => setSort(event.target.value as SortKey)}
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
          <h2>No customers added yet</h2>
          <p className="body-copy">
            {state.customers.length === 0 || filters.length || query
              ? "Nothing matches these filters. Clear search or add someone new."
              : "Import a CSV or add your first customer to start the book."}
          </p>
          {canManageCustomers ? (
            <div className="hero-actions">
              <Link href="/customers/new" className="btn btn-primary">
                Add customer
              </Link>
              <Link href="/customers/import" className="btn btn-ghost">
                Import CSV
              </Link>
            </div>
          ) : null}
        </section>
      ) : (
        <section className="customer-list" aria-label="Customers">
          <div className="ledger-table-wrap">
            <table className="ledger-table">
              <thead>
                <tr>
                  <th>Customer</th>
                  <th>Status</th>
                  <th>Type</th>
                  <th>Site</th>
                  {canSeeMoney ? <th className="num">Unpaid</th> : null}
                  <th>Last</th>
                  <th>Next</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((customer) => {
                  const status = statusOf(customer);
                  const matchedSite = primarySite(customer.sites);
                  const kindPreview = customer.sites
                    .slice(0, 3)
                    .map((site) => siteKindLabel(site.kind))
                    .join(" · ");
                  const siteText = matchedSite
                    ? `${siteTitle(matchedSite)}${matchedSite.isPrimary ? " · Primary" : ""}${matchedSite.isBilling ? " · Billing" : ""}${customer.sites.length > 1 ? ` · +${customer.sites.length - 1} more` : ""} · ${siteAddress(matchedSite)}${kindPreview ? ` · ${kindPreview}` : ""}`
                    : "No site yet";
                  const tags = customer.tags.length
                    ? ` · ${customer.tags.slice(0, 3).join(" · ")}${customer.tags.length > 3 ? ` · +${customer.tags.length - 3}` : ""}`
                    : "";
                  return (
                    <ClickableRow
                      as="tr"
                      key={customer.id}
                      href={`/customers/${customer.id}`}
                      className="customer-row"
                    >
                      <td>
                        <Link
                          href={`/customers/${customer.id}`}
                          className="ledger-row-link"
                        >
                          {displayName(customer)}
                        </Link>
                        {customer.fromImport ? " · Import" : ""}
                        {tags}
                      </td>
                      <td>
                        <span
                          className={`status-badge status-${customer.archived ? "archived" : status}`}
                        >
                          {customer.archived
                            ? "Archived"
                            : status === "active"
                              ? "Active"
                              : "Lead"}
                        </span>
                      </td>
                      <td>
                        {customerTypeOf(customer) === "commercial"
                          ? "Commercial"
                          : "Residential"}
                        {customer.sites.length > 0
                          ? ` · ${customer.sites.length} site${customer.sites.length === 1 ? "" : "s"}`
                          : ""}
                      </td>
                      <td>{siteText}</td>
                      {canSeeMoney ? (
                        <td className="num">
                          {customer.unpaidCents > 0
                            ? formatMoney(customer.unpaidCents)
                            : "—"}
                        </td>
                      ) : null}
                      <td>{formatShortDate(customer.lastVisitAt)}</td>
                      <td>{formatShortDate(customer.nextVisitAt)}</td>
                    </ClickableRow>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
