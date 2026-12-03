"use client";

import Link from "next/link";
import { FormEvent, useMemo, useState, useSyncExternalStore, useTransition } from "react";
import {
  archiveCustomer,
  createId,
  displayName,
  formatMoney,
  formatShortDate,
  getCustomersSnapshot,
  getServerCustomersSnapshot,
  siteLabel,
  statusOf,
  subscribeCustomers,
  upsertCustomer,
  type Customer,
} from "@/lib/customers";

export function CustomerDetail({ customerId }: { customerId: string }) {
  const state = useSyncExternalStore(
    subscribeCustomers,
    getCustomersSnapshot,
    getServerCustomersSnapshot,
  );
  const customer = useMemo(
    () => state.customers.find((item) => item.id === customerId) ?? null,
    [state.customers, customerId],
  );
  const [noteBody, setNoteBody] = useState("");
  const [toast, setToast] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  if (!customer) {
    return (
      <div className="profile-page settings-page is-ready">
        <section className="panel settings-panel empty-state">
          <h2>Customer not found</h2>
          <p className="body-copy">They may have been removed from this workspace.</p>
          <Link href="/customers" className="btn btn-primary">
            Back to customers
          </Link>
        </section>
      </div>
    );
  }

  const status = statusOf(customer);

  function flash(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(null), 2200);
  }

  function addNote(event: FormEvent) {
    event.preventDefault();
    if (!noteBody.trim()) return;
    startTransition(() => {
      const next: Customer = {
        ...customer!,
        updatedAt: new Date().toISOString(),
        notes: [
          {
            id: createId("note"),
            body: noteBody.trim(),
            createdAt: new Date().toISOString(),
            scope: "customer",
            siteId: null,
          },
          ...customer!.notes,
        ],
      };
      upsertCustomer(next);
      setNoteBody("");
      flash("Note added");
    });
  }

  return (
    <div className="profile-page settings-page is-ready">
      {toast ? <div className="toast">{toast}</div> : null}

      <section className="hero-band">
        <div>
          <p className="section-kicker">
            <Link href="/customers" className="text-link">
              Customers
            </Link>
          </p>
          <h1 className="page-title customer-title">
            {displayName(customer)}{" "}
            <span
              className={`status-badge status-${customer.archived ? "archived" : status}`}
            >
              {customer.archived ? "Archived" : status === "active" ? "Active" : "Lead"}
            </span>
            <span className={`status-badge status-${customer.customerType}`}>
              {customer.customerType === "commercial" ? "Commercial" : "Residential"}
            </span>
          </h1>
          <p className="page-lede">
            {customer.phone || "No phone"} · {customer.email || "No email"} · Invoices{" "}
            {customer.deliveryPreference === "email" ? "by email" : "by text"}
          </p>
          {customer.tags.length > 0 ? (
            <div className="chip-row detail-tags">
              {customer.tags.map((tag) => (
                <span key={tag} className="chip is-selected">
                  {tag}
                </span>
              ))}
            </div>
          ) : null}
        </div>
        <div className="hero-actions">
          <Link href={`/customers/${customer.id}/edit`} className="btn btn-ghost">
            Edit
          </Link>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              archiveCustomer(customer.id, !customer.archived);
              flash(customer.archived ? "Customer restored" : "Customer archived");
            }}
          >
            {customer.archived ? "Unarchive" : "Archive"}
          </button>
        </div>
      </section>

      <section className="panel settings-panel summary-grid">
        <div>
          <p className="field-label">Balance</p>
          <p className="summary-value">
            {customer.unpaidCents > 0
              ? `Unpaid ${formatMoney(customer.unpaidCents)}`
              : "Nothing unpaid"}
          </p>
        </div>
        <div>
          <p className="field-label">Next visit</p>
          <p className="summary-value">{formatShortDate(customer.nextVisitAt)}</p>
        </div>
        <div>
          <p className="field-label">Last visit</p>
          <p className="summary-value">{formatShortDate(customer.lastVisitAt)}</p>
        </div>
        <div>
          <p className="field-label">Contact preference</p>
          <p className="summary-value">
            {customer.contactPreference === "calls"
              ? "Prefers calls"
              : customer.contactPreference === "text"
                ? "Prefers text"
                : "No preference"}
          </p>
        </div>
      </section>

      <section className="panel settings-panel">
        <div className="panel-head panel-head-spread">
          <div>
            <h2>Sites</h2>
            <p>Job locations — home, facility, campus, or jobsite.</p>
          </div>
        </div>
        {customer.sites.length === 0 ? (
          <p className="body-copy">No sites yet — add one when you edit.</p>
        ) : (
          <div className="stack-list">
            {customer.sites.map((site) => (
              <div key={site.id} className="stack-item property-card">
                <div>
                  <p className="link-title">
                    {siteLabel(site)}
                    {site.isBilling ? <span className="badge">Billing</span> : null}
                  </p>
                  <p className="link-sub">
                    {[site.accessNotes || null, site.note || null]
                      .filter(Boolean)
                      .join(" · ") || "No access notes"}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="panel settings-panel">
        <div className="panel-head">
          <div>
            <h2>Notes</h2>
            <p>Anything worth remembering about the account or the job.</p>
          </div>
        </div>
        <form className="note-form" onSubmit={addNote}>
          <textarea
            className="field-control field-textarea"
            rows={3}
            value={noteBody}
            onChange={(event) => setNoteBody(event.target.value)}
            placeholder="Add a note"
          />
          <button type="submit" className="btn btn-primary" disabled={isPending}>
            Add note
          </button>
        </form>
        <div className="stack-list">
          {customer.notes.length === 0 ? (
            <p className="body-copy">No notes yet.</p>
          ) : (
            customer.notes.map((note) => (
              <div key={note.id} className="stack-item">
                <div>
                  <p className="link-title">{note.body}</p>
                  <p className="link-sub">
                    {new Intl.DateTimeFormat("en-US", {
                      dateStyle: "medium",
                      timeStyle: "short",
                      timeZone: "America/Los_Angeles",
                    }).format(new Date(note.createdAt))}{" "}
                    PT · {note.scope}
                  </p>
                </div>
              </div>
            ))
          )}
        </div>
      </section>

      <section className="panel settings-panel">
        <div className="panel-head panel-head-spread">
          <div>
            <h2>Assessments</h2>
            <p>Visit the property first — photos or on-site — before pricing.</p>
          </div>
          <Link
            href={`/assessments/new`}
            className="btn btn-ghost"
          >
            + Visit property
          </Link>
        </div>
        <p className="body-copy">
          Assessments attach to a site above.{" "}
          <Link href="/assessments" className="text-link">
            Open assessments
          </Link>{" "}
          to find Waiting on customer vs Visit scheduled.
        </p>
      </section>

      <section className="panel settings-panel">
        <div className="panel-head panel-head-spread">
          <div>
            <h2>Services</h2>
            <p>Service history lands with the catalog + jobs MVP.</p>
          </div>
          <Link href="/schedule/new" className="btn btn-ghost">
            + Add service
          </Link>
        </div>
        <p className="body-copy">
          {customer.hasJob
            ? "This customer is Active because at least one job exists (stub flag)."
            : "Still a Lead — no job on record yet."}
        </p>
      </section>

      <section className="panel settings-panel">
        <div className="panel-head">
          <div>
            <h2>Visits</h2>
            <p>Upcoming and past visits will list here once scheduling ships.</p>
          </div>
        </div>
        <div className="summary-grid">
          <div>
            <p className="field-label">Upcoming</p>
            <p className="summary-value">{formatShortDate(customer.nextVisitAt)}</p>
          </div>
          <div>
            <p className="field-label">Last completed</p>
            <p className="summary-value">{formatShortDate(customer.lastVisitAt)}</p>
          </div>
        </div>
      </section>
    </div>
  );
}
