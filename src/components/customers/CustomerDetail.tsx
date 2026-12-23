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
import { PortalInvitePanel } from "@/components/customers/PortalInvitePanel";
import {
  archiveCustomer,
  createId,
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
  STATUS_LABELS,
  compareJobs,
  formatDayShort,
  formatTime,
  isGhostStatus,
  statusTone,
  todayIsoDate,
  getScheduleSnapshot,
  getServerScheduleSnapshot,
  subscribeSchedule,
} from "@/lib/schedule";
import { WorkspaceBootStatus } from "@/components/workspace/WorkspaceBootStatus";
import {
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";

export function CustomerDetail({ customerId }: { customerId: string }) {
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
  const customer = useMemo(
    () => state.customers.find((item) => item.id === customerId) ?? null,
    [state.customers, customerId],
  );
  const upcomingJobs = useMemo(() => {
    const today = todayIsoDate();
    return schedule.jobs
      .filter(
        (job) =>
          job.customerId === customerId &&
          !isGhostStatus(job.status) &&
          job.status !== "done" &&
          job.date >= today,
      )
      .sort((a, b) =>
        a.date === b.date
          ? compareJobs(a, b)
          : a.date.localeCompare(b.date),
      )
      .slice(0, 5);
  }, [schedule.jobs, customerId]);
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
            {customer.phone || "No phone"} · {customer.email || "No email"} · Invoices{" "}
            {customer.deliveryPreference === "email" ? "by email" : "by text"}
            {customer.sites.length > 0
              ? ` · ${customer.sites.length} site${customer.sites.length === 1 ? "" : "s"}`
              : ""}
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
          ) : (
            <span className="edit-pill" title="Office and above can archive customers">
              View only
            </span>
          )}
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
              {customer.unpaidCents > 0
                ? `Unpaid ${formatMoney(customer.unpaidCents)}`
                : "Nothing unpaid"}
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

      <CustomerEquipmentPanel
        customerId={customer.id}
        sites={customer.sites}
        onToast={flash}
      />

      <CustomerCreditMemos customerId={customer.id} />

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

      <section className="panel settings-panel">
        <div className="panel-head panel-head-spread">
          <div>
            <h2>Assessments</h2>
            <p>Visit the property first — photos or on-site — before pricing.</p>
          </div>
          <Link href={`/assessments/new`} className="btn btn-ghost">
            + Visit property
          </Link>
        </div>
        <p className="body-copy">
          Assessments attach to a site above.{" "}
          <Link href="/sales?type=assessments&layout=list" className="text-link">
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
        <div className="panel-head panel-head-spread">
          <div>
            <h2>Visits</h2>
            <p>Upcoming scheduled work — open into visit execution.</p>
          </div>
          <Link href="/jobs?view=list" className="btn btn-ghost">
            All jobs
          </Link>
        </div>
        <div className="summary-grid">
          <div>
            <p className="field-label">Next visit</p>
            <p className="summary-value">
              {upcomingJobs[0]
                ? `${formatDayShort(upcomingJobs[0].date)} · ${formatTime(upcomingJobs[0].startTime)}`
                : formatShortDate(customer.nextVisitAt)}
            </p>
          </div>
          <div>
            <p className="field-label">Last completed</p>
            <p className="summary-value">{formatShortDate(customer.lastVisitAt)}</p>
          </div>
        </div>
        {upcomingJobs.length ? (
          <ul className="customer-upcoming-jobs">
            {upcomingJobs.map((job) => (
              <li key={job.id}>
                <Link href={`/schedule/${job.id}`} className="customer-upcoming-link">
                  <span>
                    <strong>
                      {job.kind === "assessment" ? "Assessment" : job.title}
                    </strong>
                    <small>
                      {formatDayShort(job.date)} · {formatTime(job.startTime)}
                      {job.service ? ` · ${job.service}` : ""}
                    </small>
                  </span>
                  <span className={`job-status ${statusTone(job.status)}`}>
                    {STATUS_LABELS[job.status]}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="body-copy">No upcoming visits on the schedule.</p>
        )}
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
