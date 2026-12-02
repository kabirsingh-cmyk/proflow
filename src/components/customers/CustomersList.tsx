"use client";

import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";
import {
  displayName,
  filterCustomers,
  formatMoney,
  formatShortDate,
  getCustomersSnapshot,
  getServerCustomersSnapshot,
  propertyLabel,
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
    <div className={`profile-page settings-page${hydrated ? " is-ready" : ""}`}>
      <section className="hero-band">
        <div>
          <p className="section-kicker">Book of business</p>
          <h1 className="page-title">Customers</h1>
          <p className="page-lede">
            Search, filter, and open a customer. Add one by hand or import a CSV —
            properties, notes, and status match ProBase’s CRM surface.
          </p>
        </div>
        <div className="hero-actions">
          <Link href="/customers/import" className="btn btn-ghost">
            Import
          </Link>
          <Link href="/customers/new" className="btn btn-primary">
            Add customer
          </Link>
        </div>
      </section>

      <div className="customers-toolbar panel settings-panel">
        <label className="field search-field">
          <span className="field-label">Search</span>
          <input
            className="field-control"
            value={query}
            placeholder="Name, phone, email, address…"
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
        <div className="field">
          <span className="field-label">Statuses</span>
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
          <h2>No customers added yet</h2>
          <p className="body-copy">
            {state.customers.length === 0 || filters.length || query
              ? "Nothing matches these filters. Clear search or add someone new."
              : "Import a CSV or add your first customer to start the book."}
          </p>
          <div className="hero-actions">
            <Link href="/customers/new" className="btn btn-primary">
              Add customer
            </Link>
            <Link href="/customers/import" className="btn btn-ghost">
              Import CSV
            </Link>
          </div>
        </section>
      ) : (
        <section className="panel settings-panel customer-list" aria-label="Customers">
          <p className="list-count">
            {visible.length} customer{visible.length === 1 ? "" : "s"}
          </p>
          <ul className="customer-rows">
            {visible.map((customer) => {
              const status = statusOf(customer);
              const matchedProperty = customer.properties[0];
              return (
                <li key={customer.id}>
                  <Link href={`/customers/${customer.id}`} className="customer-row">
                    <div>
                      <div className="customer-row-top">
                        <span className="customer-name">{displayName(customer)}</span>
                        <span
                          className={`status-badge status-${customer.archived ? "archived" : status}`}
                        >
                          {customer.archived
                            ? "Archived"
                            : status === "active"
                              ? "Active"
                              : "Lead"}
                        </span>
                        {customer.fromImport ? (
                          <span className="status-badge status-import">Import</span>
                        ) : null}
                      </div>
                      {matchedProperty ? (
                        <p className="customer-meta">
                          {propertyLabel(matchedProperty)}
                          {customer.properties.length > 1
                            ? ` · +${customer.properties.length - 1} more`
                            : ""}
                        </p>
                      ) : (
                        <p className="customer-meta">No property yet</p>
                      )}
                      {customer.unpaidCents > 0 ? (
                        <p className="customer-unpaid">
                          Unpaid {formatMoney(customer.unpaidCents)}
                        </p>
                      ) : null}
                    </div>
                    <div className="customer-dates">
                      <span>
                        Last <strong>{formatShortDate(customer.lastVisitAt)}</strong>
                      </span>
                      <span>
                        Next <strong>{formatShortDate(customer.nextVisitAt)}</strong>
                      </span>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
