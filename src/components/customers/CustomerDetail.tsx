"use client";

import Link from "next/link";
import { FormEvent, useMemo, useState, useSyncExternalStore, useTransition } from "react";
import { useCan } from "@/components/auth/RoleGate";
import { EntityCustomFieldsPanel } from "@/components/custom-fields/EntityCustomFieldsPanel";
import { SiteEditorDialog } from "@/components/customers/SiteEditorDialog";
import { CustomerCreditMemos } from "@/components/customers/CustomerCreditMemos";
import { CustomerAgreementsPanel } from "@/components/customers/CustomerAgreementsPanel";
import { CustomerEquipmentPanel } from "@/components/customers/CustomerEquipmentPanel";
import { CustomerMemoryPanel } from "@/components/customers/CustomerMemoryPanel";
import { CustomerProfileRecords } from "@/components/customers/CustomerProfileRecords";
import { PortalInvitePanel } from "@/components/customers/PortalInvitePanel";
import {
  archiveCustomer,
  childCustomers,
  createId,
  customerEmails,
  customerPhones,
  displayName,
  formatMoney,
  formatShortDate,
  getCustomersSnapshot,
  getServerCustomersSnapshot,
  normalizeSiteRoles,
  reorderSites,
  setSiteAsBilling,
  setSiteAsPrimary,
  siteAccessSummary,
  siteAddress,
  siteKindLabel,
  siteTitle,
  statusOf,
  subscribeCustomers,
  upsertCustomer,
  type Customer,
  type Site,
} from "@/lib/customers";
import {
  canDeleteCustomer,
  parentAccountLabel,
  profileBalanceCents,
} from "@/lib/customer-profile";
import {
  getAssessmentsSnapshot,
  getServerAssessmentsSnapshot,
  subscribeAssessments,
} from "@/lib/assessments";
import {
  getInvoicesSnapshot,
  getServerInvoicesSnapshot,
  subscribeInvoices,
  termsLabel,
} from "@/lib/invoices";
import {
  getQuotesSnapshot,
  getServerQuotesSnapshot,
  subscribeQuotes,
} from "@/lib/quotes";
import {
  getRequestsSnapshot,
  getServerRequestsSnapshot,
  subscribeRequests,
} from "@/lib/requests";
import {
  getSettingsSnapshot,
  getServerSettingsSnapshot,
  subscribeSettings,
} from "@/lib/settings";
import {
  getScheduleSnapshot,
  getServerScheduleSnapshot,
  subscribeSchedule,
} from "@/lib/schedule";
import { WorkspaceBootStatus } from "@/components/workspace/WorkspaceBootStatus";
import {
  getWorkspaceState,
  subscribeWorkspace,
  workspaceDeleteCustomer,
} from "@/lib/workspace/store";
import { useRouter } from "next/navigation";

export function CustomerDetail({ customerId }: { customerId: string }) {
  const router = useRouter();
  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getWorkspaceState,
  );
  const state = useSyncExternalStore(
    subscribeCustomers,
    getCustomersSnapshot,
    getServerCustomersSnapshot,
  );
  const schedule = useSyncExternalStore(
    subscribeSchedule,
    getScheduleSnapshot,
    getServerScheduleSnapshot,
  );
  const requestsState = useSyncExternalStore(
    subscribeRequests,
    getRequestsSnapshot,
    getServerRequestsSnapshot,
  );
  const assessmentsState = useSyncExternalStore(
    subscribeAssessments,
    getAssessmentsSnapshot,
    getServerAssessmentsSnapshot,
  );
  const quotesState = useSyncExternalStore(
    subscribeQuotes,
    getQuotesSnapshot,
    getServerQuotesSnapshot,
  );
  const invoicesState = useSyncExternalStore(
    subscribeInvoices,
    getInvoicesSnapshot,
    getServerInvoicesSnapshot,
  );
  const settings = useSyncExternalStore(
    subscribeSettings,
    getSettingsSnapshot,
    getServerSettingsSnapshot,
  );
  const customer = useMemo(
    () => state.customers.find((item) => item.id === customerId) ?? null,
    [state.customers, customerId],
  );
  const [noteBody, setNoteBody] = useState("");
  const [toast, setToast] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingSiteId, setEditingSiteId] = useState<string | null>(null);
  const canArchive = useCan("action.archiveCustomers");
  const canSeeMoney = useCan("action.invoiceMoney");

  // Wait for workspace boot so deep links don't flash "not found".
  // On boot failure ready stays false — show the error instead of spinning forever.
  if (!workspace.ready) {
    return (
      <div className="profile-page settings-page">
        <section className="panel settings-panel">
          <WorkspaceBootStatus loadingLabel="Loading customer…" />
        </section>
      </div>
    );
  }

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
  const showDelete =
    canArchive &&
    canDeleteCustomer({
      customerId: customer.id,
      jobs: schedule.jobs,
      invoices: invoicesState.invoices,
      quotes: quotesState.quotes,
      assessments: assessmentsState.assessments,
      customers: state.customers,
    });
  const editingSite =
    editingSiteId == null
      ? null
      : (customer.sites.find((site) => site.id === editingSiteId) ?? null);

  function flash(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(null), 2200);
  }

  function saveSites(sites: Site[], message: string) {
    startTransition(() => {
      upsertCustomer({
        ...customer!,
        sites: normalizeSiteRoles(sites),
        updatedAt: new Date().toISOString(),
      });
      flash(message);
    });
  }

  function openCreateSite() {
    setEditingSiteId(null);
    setEditorOpen(true);
  }

  function openEditSite(siteId: string) {
    setEditingSiteId(siteId);
    setEditorOpen(true);
  }

  function handleSaveSite(site: Site) {
    const exists = customer!.sites.some((item) => item.id === site.id);
    let nextSites: Site[];
    if (exists) {
      nextSites = customer!.sites.map((item) =>
        item.id === site.id ? site : item,
      );
    } else {
      nextSites = [...customer!.sites, site];
    }
    if (site.isPrimary) nextSites = setSiteAsPrimary(nextSites, site.id);
    if (site.isBilling) nextSites = setSiteAsBilling(nextSites, site.id);
    saveSites(nextSites, exists ? "Site updated" : "Site added");
    setEditorOpen(false);
    setEditingSiteId(null);
  }

  function handleDeleteSite() {
    if (!editingSiteId) return;
    const nextSites = customer!.sites.filter((site) => site.id !== editingSiteId);
    saveSites(nextSites, "Site removed");
    setEditorOpen(false);
    setEditingSiteId(null);
  }

  function moveSite(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= customer!.sites.length) return;
    saveSites(reorderSites(customer!.sites, index, target), "Sites reordered");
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
          <p className="page-summary">
            {customerPhones(customer).join(" · ") || "No phone"} ·{" "}
            {customerEmails(customer).join(" · ") || "No email"} · Invoices{" "}
            {customer.deliveryPreference === "email" ? "by email" : "by text"}
            {customer.sites.length > 0
              ? ` · ${customer.sites.length} site${customer.sites.length === 1 ? "" : "s"}`
              : ""}
          </p>
          {parentAccountLabel(customer, state.customers) ? (
            <p className="page-summary">
              Parent account ·{" "}
              {customer.parentCustomerId ? (
                <Link
                  href={`/customers/${customer.parentCustomerId}`}
                  className="text-link"
                >
                  {parentAccountLabel(customer, state.customers)}
                </Link>
              ) : (
                parentAccountLabel(customer, state.customers)
              )}
            </p>
          ) : null}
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
          {canArchive ? (
            <Link href={`/customers/${customer.id}/edit`} className="btn btn-ghost">
              Edit
            </Link>
          ) : null}
          {canArchive ? (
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
          ) : null}
          {showDelete ? (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                const name = displayName(customer);
                const confirmed = window.confirm(
                  `Delete ${name}? Their sites, notes, equipment, agreements and requests are deleted too. This can't be undone.`,
                );
                if (!confirmed) return;
                workspaceDeleteCustomer(customer.id);
                router.push("/customers");
              }}
            >
              Delete
            </button>
          ) : null}
          {!canArchive ? (
            <span className="edit-pill" title="Office and above can archive customers">
              View only
            </span>
          ) : null}
        </div>
      </section>

      <CustomerMemoryPanel customerId={customer.id} />

      <EntityCustomFieldsPanel
        appliesTo="customer"
        values={customer.customFieldValues}
        readOnly={!canArchive}
        onChange={(customFieldValues) => {
          upsertCustomer({
            ...customer,
            customFieldValues,
            updatedAt: new Date().toISOString(),
          });
        }}
      />

      <section className="panel settings-panel summary-grid">
        {canSeeMoney ? (
          <div>
            <p className="field-label">Balance</p>
            <p className="summary-value">
              <Link
                href={`/invoices?customer=${encodeURIComponent(customer.id)}`}
                className="text-link"
              >
                {profileBalanceCents(
                  invoicesState.invoices,
                  customer,
                  state.customers,
                ) > 0
                  ? `Unpaid ${formatMoney(
                      profileBalanceCents(
                        invoicesState.invoices,
                        customer,
                        state.customers,
                      ),
                    )}`
                  : "Nothing unpaid"}
              </Link>
            </p>
          </div>
        ) : null}
        <div>
          <p className="field-label">Next visit</p>
          <p className="summary-value">{formatShortDate(customer.nextVisitAt)}</p>
        </div>
        <div>
          <p className="field-label">Last visit</p>
          <p className="summary-value">{formatShortDate(customer.lastVisitAt)}</p>
        </div>
        {canSeeMoney ? (
          <div>
            <p className="field-label">Payment terms</p>
            <p className="summary-value">
              {customer.paymentTerms
                ? termsLabel(
                    customer.paymentTerms,
                    customer.customDueDays ?? settings.customDueDays,
                  )
                : `Same as shop · ${termsLabel(settings.paymentTerms, settings.customDueDays)}`}
            </p>
          </div>
        ) : null}
        <div>
          <p className="field-label">Sites</p>
          <p className="summary-value">
            {customer.sites.length === 0
              ? "None yet"
              : `${customer.sites.length} · ${customer.sites
                  .slice(0, 2)
                  .map((site) => siteKindLabel(site.kind))
                  .join(", ")}${customer.sites.length > 2 ? "…" : ""}`}
          </p>
        </div>
      </section>

      <section className="panel settings-panel">
        <div className="panel-head panel-head-spread">
          <div>
            <h2>
              Sites{" "}
              <span className="count-pill">{customer.sites.length}</span>
            </h2>
            <p>
              Typed nicknames, primary / billing roles, reorder — denser than
              ProBase properties.
            </p>
          </div>
          <button type="button" className="btn btn-primary" onClick={openCreateSite}>
            + Add site
          </button>
        </div>
        {customer.sites.length === 0 ? (
          <p className="body-copy">
            No sites yet — add a Residence, Condo, Rental, Commercial, or Retail
            location.
          </p>
        ) : (
          <div className="stack-list site-stack">
            {customer.sites.map((site, index) => {
              const access = siteAccessSummary(site);
              return (
                <div key={site.id} className="stack-item site-card">
                  <div className="site-card-main">
                    <div className="site-card-title-row">
                      <p className="link-title">{siteTitle(site)}</p>
                      <div className="site-badge-row">
                        {site.isPrimary ? (
                          <span className="badge">Primary</span>
                        ) : null}
                        {site.isBilling ? (
                          <span className="badge badge-billing">Billing</span>
                        ) : null}
                        <span className="badge badge-kind">
                          {siteKindLabel(site.kind)}
                        </span>
                      </div>
                    </div>
                    <p className="link-sub">{siteAddress(site)}</p>
                    <p className="link-sub site-access-line">
                      {access || "No access flags"}
                      {site.note ? ` · ${site.note}` : ""}
                    </p>
                  </div>
                  <div className="site-card-actions">
                    <button
                      type="button"
                      className="btn btn-ghost btn-compact"
                      disabled={index === 0}
                      onClick={() => moveSite(index, -1)}
                      aria-label="Move site up"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-compact"
                      disabled={index === customer.sites.length - 1}
                      onClick={() => moveSite(index, 1)}
                      aria-label="Move site down"
                    >
                      ↓
                    </button>
                    {!site.isPrimary ? (
                      <button
                        type="button"
                        className="text-link"
                        onClick={() =>
                          saveSites(
                            setSiteAsPrimary(customer.sites, site.id),
                            "Primary site updated",
                          )
                        }
                      >
                        Make primary
                      </button>
                    ) : null}
                    {!site.isBilling ? (
                      <button
                        type="button"
                        className="text-link"
                        onClick={() =>
                          saveSites(
                            setSiteAsBilling(customer.sites, site.id),
                            "Billing site updated",
                          )
                        }
                      >
                        Set billing
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="btn btn-ghost btn-compact"
                      onClick={() => openEditSite(site.id)}
                    >
                      Edit
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="panel settings-panel">
        <div className="panel-head">
          <div>
            <h2>Contacts</h2>
            <p>Phones, emails, and additional contacts on this customer.</p>
          </div>
        </div>
        <p className="body-copy">
          {customerPhones(customer).join(" · ") || "No phone"}
          {" · "}
          {customerEmails(customer).join(" · ") || "No email"}
        </p>
        {(customer.additionalContacts ?? []).length === 0 ? (
          <p className="body-copy">No additional contacts.</p>
        ) : (
          <div className="stack-list">
            {(customer.additionalContacts ?? []).map((contact) => (
              <div key={contact.id} className="stack-item">
                <div>
                  <p className="link-title">{contact.name || "Contact"}</p>
                  <p className="link-sub">
                    {[contact.role, contact.phone, contact.email]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
        {childCustomers(state.customers, customer.id).length > 0 ? (
          <div className="stack-list">
            {childCustomers(state.customers, customer.id).map((child) => (
              <div key={child.id} className="stack-item">
                <Link href={`/customers/${child.id}`} className="text-link">
                  {displayName(child)}
                </Link>
              </div>
            ))}
          </div>
        ) : null}
      </section>

      {canSeeMoney ? (
        <section className="panel settings-panel">
          <div className="panel-head">
            <div>
              <h2>Card on file</h2>
              <p>A place to show the card. Charging waits.</p>
            </div>
          </div>
          {customer.cardOnFile ? (
            <p className="summary-value">
              {customer.cardOnFile.brand} ···· {customer.cardOnFile.last4}
              {customer.cardOnFile.expMonth && customer.cardOnFile.expYear
                ? ` · ${String(customer.cardOnFile.expMonth).padStart(2, "0")}/${customer.cardOnFile.expYear}`
                : ""}
            </p>
          ) : (
            <p className="body-copy">No card on file.</p>
          )}
        </section>
      ) : null}

      <CustomerProfileRecords
        customer={customer}
        customers={state.customers}
        requests={requestsState.requests}
        assessments={assessmentsState.assessments}
        quotes={quotesState.quotes}
        jobs={schedule.jobs}
        invoices={invoicesState.invoices}
        payments={workspace.payments}
      />

      <CustomerEquipmentPanel
        customerId={customer.id}
        sites={customer.sites}
        onToast={flash}
      />

      {canSeeMoney ? <CustomerCreditMemos customerId={customer.id} /> : null}

      <CustomerAgreementsPanel
        customer={customer}
        canEdit={canArchive}
        onToast={flash}
      />

      <section className="panel settings-panel">
        <div className="panel-head panel-head-spread">
          <div>
            <h2>Customer portal</h2>
            <p>
              Copy a login deep link, draft email, or link{" "}
              <code>auth_user_id</code> — not staff preview.
            </p>
          </div>
          <Link href="/support/portal" className="btn btn-ghost">
            Portal invites
          </Link>
        </div>
        <PortalInvitePanel
          customer={customer}
          compact
          onToast={flash}
        />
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

      <SiteEditorDialog
        open={editorOpen}
        mode={editingSite ? "edit" : "create"}
        initial={editingSite}
        createDefaults={{
          isPrimary: customer.sites.length === 0,
          isBilling: customer.sites.length === 0,
          kind:
            customer.customerType === "commercial" ? "commercial" : "residence",
        }}
        onClose={() => {
          setEditorOpen(false);
          setEditingSiteId(null);
        }}
        onSave={handleSaveSite}
        onDelete={editingSite ? handleDeleteSite : undefined}
      />
    </div>
  );
}
