"use client";

import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { AddressAutocomplete } from "@/components/places/AddressAutocomplete";
import {
  displayName,
  getCustomersSnapshot,
  getServerCustomersSnapshot,
  siteCoords,
  siteTitle,
  subscribeCustomers,
  type Customer,
} from "@/lib/customers";
import type { ResolvedAddress } from "@/lib/google/places";
import {
  generateUpcomingVisits,
  isRecurringCadence,
  type VisitBillingMode,
} from "@/lib/recurring";
import {
  PRIORITY_LABELS,
  RECURRENCE_LABELS,
  STATUS_LABELS,
  VISIT_BILLING_MODE_LABELS,
  emptyJob,
  nextSortOrderForDate,
  sortOrderForStartTime,
  upsertJob,
  type Job,
  type JobPriority,
  type JobStatus,
  type RecurrenceKind,
} from "@/lib/schedule";
import {
  getServerTeamSnapshot,
  getTeamSnapshot,
  subscribeTeam,
} from "@/lib/team";

type Props = {
  initial?: Job;
  mode: "create" | "edit";
  defaultDate?: string;
};

export function JobForm({ initial, mode, defaultDate }: Props) {
  const router = useRouter();
  const customersState = useSyncExternalStore(
    subscribeCustomers,
    getCustomersSnapshot,
    getServerCustomersSnapshot,
  );
  const teamState = useSyncExternalStore(
    subscribeTeam,
    getTeamSnapshot,
    getServerTeamSnapshot,
  );
  const hydrated = useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  );

  const [job, setJob] = useState<Job>(() => {
    if (initial) return { ...initial };
    const date = defaultDate || emptyJob().date;
    return emptyJob({
      date,
      sortOrder: nextSortOrderForDate(date),
    });
  });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const customers = useMemo(
    () =>
      customersState.customers
        .filter((customer) => !customer.archived)
        .sort((a, b) => displayName(a).localeCompare(displayName(b))),
    [customersState.customers],
  );

  const selectedCustomer: Customer | undefined = customers.find(
    (customer) => customer.id === job.customerId,
  );

  const activeMembers = useMemo(
    () =>
      teamState.members
        .filter((member) => member.status === "active")
        .sort((a, b) => a.fullName.localeCompare(b.fullName)),
    [teamState.members],
  );

  const crewMembers = useMemo(() => {
    if (!job.crewId) return activeMembers;
    const crew = teamState.crews.find((item) => item.id === job.crewId);
    if (!crew) return activeMembers;
    const inCrew = activeMembers.filter((member) =>
      crew.memberIds.includes(member.id),
    );
    return inCrew.length ? inCrew : activeMembers;
  }, [activeMembers, job.crewId, teamState.crews]);

  function update<K extends keyof Job>(key: K, value: Job[K]) {
    setJob((current) => ({ ...current, [key]: value }));
  }

  function onCustomerChange(customerId: string) {
    const customer = customers.find((item) => item.id === customerId);
    const firstSite =
      customer?.sites.find((site) => site.isPrimary) ?? customer?.sites[0];
    const coords = firstSite ? siteCoords(firstSite) : null;
    setJob((current) => ({
      ...current,
      customerId: customerId || null,
      siteId: firstSite?.id || null,
      accessNotes: firstSite?.accessNotes || current.accessNotes,
      address: firstSite
        ? [firstSite.line1, firstSite.city, firstSite.state]
            .filter(Boolean)
            .join(", ")
        : current.address,
      lat: coords?.lat ?? null,
      lng: coords?.lng ?? null,
    }));
  }

  function onSiteChange(siteId: string) {
    const site = selectedCustomer?.sites.find((item) => item.id === siteId);
    const coords = site ? siteCoords(site) : null;
    setJob((current) => ({
      ...current,
      siteId: siteId || null,
      accessNotes: site?.accessNotes || "",
      address: site
        ? [site.line1, site.city, site.state].filter(Boolean).join(", ")
        : current.address,
      lat: coords?.lat ?? null,
      lng: coords?.lng ?? null,
    }));
  }

  function onCrewChange(crewId: string) {
    setJob((current) => {
      const next = { ...current, crewId: crewId || null };
      if (crewId && current.assigneeId) {
        const crew = teamState.crews.find((item) => item.id === crewId);
        if (crew && !crew.memberIds.includes(current.assigneeId)) {
          next.assigneeId = null;
        }
      }
      return next;
    });
  }

  function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    if (!job.title.trim()) {
      setError("Give the job a title.");
      return;
    }
    if (!job.customerId) {
      setError("Link a customer.");
      return;
    }
    if (!job.date || !/^\d{4}-\d{2}-\d{2}$/.test(job.date)) {
      setError("Pick a valid date.");
      return;
    }
    setSaving(true);
    const sortOrder =
      mode === "create"
        ? sortOrderForStartTime(job.date, job.startTime, job.id)
        : job.sortOrder;
    const recurring = isRecurringCadence(job.recurrence);
    const payload: Job = {
      ...job,
      title: job.title.trim(),
      service: job.service.trim(),
      notes: job.notes.trim(),
      internalNotes: job.internalNotes.trim(),
      accessNotes: job.accessNotes.trim(),
      sortOrder,
      durationMinutes: Math.max(15, Number(job.durationMinutes) || 60),
      driveMinutes:
        job.driveMinutes === null || job.driveMinutes === undefined
          ? null
          : Math.max(0, Number(job.driveMinutes) || 0),
      seriesId: recurring ? job.seriesId || job.id : null,
      recurrenceEndDate: recurring ? job.recurrenceEndDate : null,
      visitBillingMode: job.visitBillingMode || "per_visit",
    };
    const saved = upsertJob(payload);
    if (recurring && mode === "create") {
      generateUpcomingVisits(payload.id, { rebuildScheduled: false });
    }
    const next = saved.jobs.find((item) => item.id === job.id);
    setSaving(false);
    router.push(next ? `/schedule/${next.id}` : "/schedule");
  }

  return (
    <div className={`profile-page settings-page${hydrated ? " is-ready" : ""}`}>
      <section className="hero-band">
        <div>
          <p className="section-kicker">
            {mode === "create" ? "New stop" : "Edit job"}
          </p>
          <h1 className="page-title">
            {mode === "create" ? "Schedule a job" : "Edit appointment"}
          </h1>
          <p className="page-lede">
            Assign a crew or tech, pin customer + site, and drop it on the day
            board.
          </p>
        </div>
        <div className="hero-actions">
          <Link
            href={mode === "edit" ? `/schedule/${job.id}` : "/schedule"}
            className="btn btn-ghost"
          >
            Cancel
          </Link>
        </div>
      </section>

      <form className="panel settings-panel job-form" onSubmit={onSubmit}>
        <div className="form-grid-2">
          <label className="field">
            <span className="field-label">Title</span>
            <input
              className="field-control"
              value={job.title}
              placeholder="Weekly lawn + edge"
              onChange={(event) => update("title", event.target.value)}
              required
            />
          </label>
          <label className="field">
            <span className="field-label">Service</span>
            <input
              className="field-control"
              value={job.service}
              placeholder="Lawn Care, HVAC, Facilities…"
              onChange={(event) => update("service", event.target.value)}
            />
          </label>
        </div>

        <div className="form-grid-2">
          <label className="field">
            <span className="field-label">Customer</span>
            <select
              className="field-control"
              value={job.customerId || ""}
              onChange={(event) => onCustomerChange(event.target.value)}
              required
            >
              <option value="">Select customer…</option>
              {customers.map((customer) => (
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
              value={job.siteId || ""}
              onChange={(event) => onSiteChange(event.target.value)}
              disabled={!selectedCustomer}
            >
              <option value="">
                {selectedCustomer ? "Select site…" : "Pick a customer first"}
              </option>
              {selectedCustomer?.sites.map((site) => (
                <option key={site.id} value={site.id}>
                  {siteTitle(site)}
                  {site.isPrimary ? " · Primary" : ""}
                  {site.isBilling ? " · Billing" : ""}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="form-grid-3">
          <label className="field">
            <span className="field-label">Date</span>
            <input
              type="date"
              className="field-control"
              value={job.date}
              onChange={(event) => update("date", event.target.value)}
              required
            />
          </label>
          <label className="field">
            <span className="field-label">Start time</span>
            <input
              type="time"
              className="field-control"
              value={job.startTime}
              onChange={(event) => update("startTime", event.target.value)}
              required
            />
          </label>
          <label className="field">
            <span className="field-label">Duration (minutes)</span>
            <input
              type="number"
              min={15}
              step={15}
              className="field-control"
              value={job.durationMinutes}
              onChange={(event) =>
                update("durationMinutes", Number(event.target.value) || 60)
              }
            />
          </label>
        </div>

        <div className="form-grid-2">
          <label className="field">
            <span className="field-label">Crew</span>
            <select
              className="field-control"
              value={job.crewId || ""}
              onChange={(event) => onCrewChange(event.target.value)}
            >
              <option value="">Unassigned</option>
              {teamState.crews.map((crew) => (
                <option key={crew.id} value={crew.id}>
                  {crew.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="field-label">Assigned tech</span>
            <select
              className="field-control"
              value={job.assigneeId || ""}
              onChange={(event) =>
                update("assigneeId", event.target.value || null)
              }
            >
              <option value="">Unassigned</option>
              {crewMembers.map((member) => (
                <option key={member.id} value={member.id}>
                  {member.fullName}
                  {member.title ? ` · ${member.title}` : ""}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="form-grid-3">
          <label className="field">
            <span className="field-label">Status</span>
            <select
              className="field-control"
              value={job.status}
              onChange={(event) =>
                update("status", event.target.value as JobStatus)
              }
            >
              {(Object.keys(STATUS_LABELS) as JobStatus[]).map((status) => (
                <option key={status} value={status}>
                  {STATUS_LABELS[status]}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="field-label">Kind</span>
            <select
              className="field-control"
              value={job.kind}
              onChange={(event) =>
                update("kind", event.target.value as Job["kind"])
              }
            >
              <option value="job">Service job</option>
              <option value="stop">Non-service stop</option>
              <option value="assessment">Assessment</option>
            </select>
          </label>
          <label className="field">
            <span className="field-label">Priority</span>
            <select
              className="field-control"
              value={job.priority}
              onChange={(event) =>
                update("priority", event.target.value as JobPriority)
              }
            >
              {(Object.keys(PRIORITY_LABELS) as JobPriority[]).map((priority) => (
                <option key={priority} value={priority}>
                  {PRIORITY_LABELS[priority]}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="field-label">Recurrence</span>
            <select
              className="field-control"
              value={job.recurrence}
              onChange={(event) => {
                const value = event.target.value as RecurrenceKind;
                setJob((current) => ({
                  ...current,
                  recurrence: value,
                  onDemand: value === "on_demand",
                  seriesId: isRecurringCadence(value)
                    ? current.seriesId || current.id
                    : null,
                  recurrenceEndDate: isRecurringCadence(value)
                    ? current.recurrenceEndDate
                    : null,
                }));
              }}
            >
              {(Object.keys(RECURRENCE_LABELS) as RecurrenceKind[]).map(
                (kind) => (
                  <option key={kind} value={kind}>
                    {RECURRENCE_LABELS[kind]}
                  </option>
                ),
              )}
            </select>
          </label>
        </div>

        {isRecurringCadence(job.recurrence) ? (
          <div className="form-grid-2">
            <label className="field">
              <span className="field-label">Series end date</span>
              <input
                type="date"
                className="field-control"
                value={job.recurrenceEndDate || ""}
                min={job.date}
                onChange={(event) =>
                  update("recurrenceEndDate", event.target.value || null)
                }
              />
            </label>
            <label className="field">
              <span className="field-label">Visit billing</span>
              <select
                className="field-control"
                value={job.visitBillingMode || "per_visit"}
                onChange={(event) =>
                  update(
                    "visitBillingMode",
                    event.target.value as VisitBillingMode,
                  )
                }
              >
                {(Object.keys(VISIT_BILLING_MODE_LABELS) as VisitBillingMode[]).map(
                  (mode) => (
                    <option key={mode} value={mode}>
                      {VISIT_BILLING_MODE_LABELS[mode]}
                    </option>
                  ),
                )}
              </select>
            </label>
          </div>
        ) : null}

        <div className="form-grid-2">
          <AddressAutocomplete
            label="Address (stops / override)"
            value={job.address}
            placeholder="Search or paste an address…"
            onChange={(address) =>
              setJob((current) => ({
                ...current,
                address,
                lat: null,
                lng: null,
              }))
            }
            onResolved={(place: ResolvedAddress) =>
              setJob((current) => ({
                ...current,
                address: place.formattedAddress || place.line1,
                lat: place.lat,
                lng: place.lng,
              }))
            }
          />
          <label className="field">
            <span className="field-label">On demand</span>
            <select
              className="field-control"
              value={job.onDemand ? "yes" : "no"}
              onChange={(event) => {
                const on = event.target.value === "yes";
                setJob((current) => ({
                  ...current,
                  onDemand: on,
                  recurrence: on ? "on_demand" : current.recurrence === "on_demand" ? "one_off" : current.recurrence,
                }));
              }}
            >
              <option value="no">No</option>
              <option value="yes">Yes — Dispatch pool</option>
            </select>
          </label>
        </div>
        {job.lat != null && job.lng != null ? (
          <p className="field-hint">
            Map pin · {job.lat.toFixed(4)}, {job.lng.toFixed(4)}
          </p>
        ) : null}

        <div className="form-grid-2">
          <label className="field">
            <span className="field-label">Drive minutes (stub)</span>
            <input
              type="number"
              min={0}
              className="field-control"
              value={job.driveMinutes ?? ""}
              placeholder="Optional"
              onChange={(event) =>
                update(
                  "driveMinutes",
                  event.target.value === ""
                    ? null
                    : Number(event.target.value) || 0,
                )
              }
            />
          </label>
          <label className="field">
            <span className="field-label">Access / arrival notes</span>
            <input
              className="field-control"
              value={job.accessNotes}
              placeholder="Gate codes, parking, dock hours…"
              onChange={(event) => update("accessNotes", event.target.value)}
            />
          </label>
        </div>

        <label className="field">
          <span className="field-label">Customer-facing notes</span>
          <textarea
            className="field-control field-textarea"
            value={job.notes}
            rows={3}
            onChange={(event) => update("notes", event.target.value)}
          />
        </label>

        <label className="field">
          <span className="field-label">Internal notes</span>
          <textarea
            className="field-control field-textarea"
            value={job.internalNotes}
            rows={3}
            onChange={(event) => update("internalNotes", event.target.value)}
          />
        </label>

        {error ? <p className="form-error">{error}</p> : null}

        <div className="panel-actions form-actions">
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving
              ? "Saving…"
              : mode === "create"
                ? "Create job"
                : "Save changes"}
          </button>
          <Link
            href={mode === "edit" ? `/schedule/${job.id}` : "/schedule"}
            className="btn btn-ghost"
          >
            Cancel
          </Link>
        </div>
      </form>
    </div>
  );
}
