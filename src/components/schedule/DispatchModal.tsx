"use client";

import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";
import { useCan } from "@/components/auth/RoleGate";
import {
  displayName,
  getCustomersSnapshot,
  getServerCustomersSnapshot,
  siteLabel,
  subscribeCustomers,
} from "@/lib/customers";
import {
  dispatchJobs,
  formatMoney,
  formatTime,
  getScheduleSnapshot,
  getServerScheduleSnapshot,
  onDemandJobs,
  previewAssignConflicts,
  subscribeSchedule,
  todayIsoDate,
} from "@/lib/schedule";
import {
  getServerTeamSnapshot,
  getTeamSnapshot,
  memberDisplayName,
  soloFieldTechs,
  subscribeTeam,
} from "@/lib/team";
import { useEffect } from "react";
import { loadDispatchPickerRows } from "@/lib/workspace/store";

type Props = {
  onClose: () => void;
  onNewJob?: () => void;
};

type AssignMode = "crew" | "solo" | "later";

export function DispatchModal({ onClose, onNewJob }: Props) {
  const canSeePrices = useCan("nav.priceBook");
  const schedule = useSyncExternalStore(
    subscribeSchedule,
    getScheduleSnapshot,
    getServerScheduleSnapshot,
  );
  const customers = useSyncExternalStore(
    subscribeCustomers,
    getCustomersSnapshot,
    getServerCustomersSnapshot,
  );
  const team = useSyncExternalStore(
    subscribeTeam,
    getTeamSnapshot,
    getServerTeamSnapshot,
  );

  useEffect(() => {
    void loadDispatchPickerRows();
  }, []);

  const pool = useMemo(() => onDemandJobs(schedule.jobs), [schedule.jobs]);
  const solos = useMemo(
    () => soloFieldTechs(team.members, team.crews),
    [team.members, team.crews],
  );
  const [selected, setSelected] = useState<string[]>([]);
  const [visitDate, setVisitDate] = useState(() => todayIsoDate());
  const [assignMode, setAssignMode] = useState<AssignMode>("crew");
  const [crewId, setCrewId] = useState("");
  const [soloId, setSoloId] = useState("");
  const [force, setForce] = useState(false);
  const [step, setStep] = useState<"services" | "pick" | "done">("services");
  const [dispatched, setDispatched] = useState(0);
  const [query, setQuery] = useState("");
  const [serviceFilter, setServiceFilter] = useState<string>("");

  const customerById = useMemo(
    () => new Map(customers.customers.map((c) => [c.id, c])),
    [customers.customers],
  );

  const services = useMemo(() => {
    const set = new Set<string>();
    for (const job of pool) {
      if (job.service.trim()) set.add(job.service.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [pool]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return pool.filter((job) => {
      if (serviceFilter && job.service.trim() !== serviceFilter) return false;
      if (!q) return true;
      const customer = job.customerId
        ? customerById.get(job.customerId)
        : undefined;
      const hay = [job.title, job.service, customer ? displayName(customer) : ""]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [pool, query, customerById, serviceFilter]);

  const dayJobs = useMemo(
    () => schedule.jobs.filter((job) => job.date === visitDate),
    [schedule.jobs, visitDate],
  );

  const warnings = useMemo(() => {
    if (!selected.length) return [];
    if (assignMode === "later") return [];
    if (assignMode === "crew" && !crewId) return [];
    if (assignMode === "solo" && !soloId) return [];
    return previewAssignConflicts(dayJobs, selected, {
      crewId: assignMode === "crew" ? crewId : null,
      assigneeId: assignMode === "solo" ? soloId : null,
    });
  }, [selected, assignMode, crewId, soloId, dayJobs]);

  const uniqueWarnings = useMemo(() => {
    const seen = new Set<string>();
    return warnings.filter((warning) => {
      const key = [warning.jobId, warning.otherJobId].sort().join(":");
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [warnings]);

  function toggle(id: string) {
    setSelected((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
    setForce(false);
  }

  function selectAll() {
    setSelected(visible.map((job) => job.id));
    setForce(false);
  }

  function runDispatch() {
    if (!selected.length) return;
    if (uniqueWarnings.length && !force) return;
    if (assignMode === "solo") {
      if (!soloId) return;
      dispatchJobs(selected, {
        date: visitDate,
        mode: "solo",
        crewId: null,
        assigneeId: soloId,
      });
    } else if (assignMode === "crew") {
      dispatchJobs(selected, {
        date: visitDate,
        mode: "crew",
        crewId: crewId || null,
        assigneeId: null,
      });
    } else {
      dispatchJobs(selected, {
        date: visitDate,
        mode: "crew",
        crewId: null,
        assigneeId: null,
      });
    }
    setDispatched(selected.length);
    setStep("done");
  }

  function resetToPick() {
    setSelected([]);
    setQuery("");
    setServiceFilter("");
    setForce(false);
    setStep(services.length > 1 ? "services" : "pick");
  }

  const pickStep = step === "pick" || (step === "services" && services.length <= 1);
  const canDispatch =
    selected.length > 0 &&
    (assignMode === "later" ||
      (assignMode === "crew" && true) ||
      (assignMode === "solo" && Boolean(soloId))) &&
    (uniqueWarnings.length === 0 || force);

  const doneTargetLabel =
    assignMode === "solo" && soloId
      ? memberDisplayName(
          solos.find((member) => member.id === soloId) || {
            fullName: "Solo tech",
            email: "",
          },
        )
      : assignMode === "crew" && crewId
        ? team.crews.find((c) => c.id === crewId)?.name || "crew"
        : null;

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <div
        className="modal-sheet modal-sheet-wide"
        role="dialog"
        aria-labelledby="dispatch-title"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="modal-head">
          <div>
            <h2 id="dispatch-title" className="panel-title">
              Dispatch
            </h2>
          </div>
          <button type="button" className="btn btn-ghost btn-tiny" onClick={onClose}>
            Close
          </button>
        </header>

        {step === "done" ? (
          <div className="dispatch-done">
            <h3 className="page-title" style={{ fontSize: "1.8rem" }}>
              Dispatched {dispatched} job{dispatched === 1 ? "" : "s"}
            </h3>
            <p className="page-summary">
              Visits landed on {visitDate}
              {doneTargetLabel
                ? ` for ${doneTargetLabel}${assignMode === "solo" ? " (solo)" : ""}`
                : " (unassigned — finish on Dispatch board)"}
              .
            </p>
            <div className="panel-actions">
              <Link
                href={`/jobs?view=dispatch&date=${visitDate}`}
                className="btn btn-primary"
                onClick={onClose}
              >
                Open Dispatch board
              </Link>
              <button type="button" className="btn btn-ghost" onClick={resetToPick}>
                Dispatch more
              </button>
              <button type="button" className="btn btn-ghost" onClick={onClose}>
                Done
              </button>
            </div>
            <p className="field-hint">
              SMS notify stub — Text customers sheet ships with messaging. En
              route ETA refreshes from the tech browser on the day board.
            </p>
          </div>
        ) : pool.length === 0 ? (
          <div className="dispatch-empty">
            <h3 className="panel-title">One-tap dispatch for unscheduled jobs</h3>
            <div className="panel-actions">
              <Link
                href={`/jobs?view=dispatch&date=${todayIsoDate()}`}
                className="btn btn-primary"
                onClick={onClose}
              >
                Open Dispatch board
              </Link>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  onClose();
                  onNewJob?.();
                }}
              >
                + New Job
              </button>
              <button type="button" className="btn btn-ghost" onClick={onClose}>
                Close
              </button>
            </div>
          </div>
        ) : step === "services" && services.length > 1 ? (
          <>
            <p className="field-hint" style={{ marginBottom: "0.75rem" }}>
              Pick services to narrow the on-demand pool, then choose jobs.
            </p>
            <div className="chip-row dispatch-service-chips">
              <button
                type="button"
                className={`chip${serviceFilter === "" ? " is-selected" : ""}`}
                onClick={() => {
                  setServiceFilter("");
                  setStep("pick");
                }}
              >
                All services ({pool.length})
              </button>
              {services.map((service) => {
                const count = pool.filter((j) => j.service.trim() === service).length;
                return (
                  <button
                    key={service}
                    type="button"
                    className={`chip${serviceFilter === service ? " is-selected" : ""}`}
                    onClick={() => {
                      setServiceFilter(service);
                      setStep("pick");
                    }}
                  >
                    {service} ({count})
                  </button>
                );
              })}
            </div>
            <div className="panel-actions form-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setStep("pick")}
              >
                Continue
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  onClose();
                  onNewJob?.();
                }}
              >
                + New Job
              </button>
            </div>
          </>
        ) : pickStep ? (
          <>
            {services.length > 1 ? (
              <div className="chip-row dispatch-service-chips" style={{ marginBottom: "0.75rem" }}>
                <button
                  type="button"
                  className="btn btn-ghost btn-tiny"
                  onClick={() => setStep("services")}
                >
                  ← Services
                </button>
                {serviceFilter ? (
                  <span className="chip is-selected">{serviceFilter}</span>
                ) : (
                  <span className="field-hint">All services</span>
                )}
              </div>
            ) : null}
            <div className="form-grid-3">
              <label className="field">
                <span className="field-label">Visit date</span>
                <input
                  type="date"
                  className="field-control"
                  value={visitDate}
                  min={todayIsoDate()}
                  onChange={(event) => {
                    setVisitDate(event.target.value);
                    setForce(false);
                  }}
                />
              </label>
              <label className="field">
                <span className="field-label">Assign to</span>
                <select
                  className="field-control"
                  value={assignMode}
                  onChange={(event) => {
                    setAssignMode(event.target.value as AssignMode);
                    setForce(false);
                  }}
                >
                  <option value="crew">Crew</option>
                  <option value="solo">Solo tech</option>
                  <option value="later">Decide later</option>
                </select>
              </label>
              <label className="field">
                <span className="field-label">Search</span>
                <input
                  className="field-control"
                  value={query}
                  placeholder="Customer or service"
                  onChange={(event) => setQuery(event.target.value)}
                />
              </label>
            </div>

            {assignMode === "crew" ? (
              <label className="field" style={{ marginTop: "0.75rem" }}>
                <span className="field-label">Crew</span>
                <select
                  className="field-control"
                  value={crewId}
                  onChange={(event) => {
                    setCrewId(event.target.value);
                    setForce(false);
                  }}
                >
                  <option value="">Decide later</option>
                  {team.crews.map((crew) => (
                    <option key={crew.id} value={crew.id}>
                      {crew.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}

            {assignMode === "solo" ? (
              <label className="field" style={{ marginTop: "0.75rem" }}>
                <span className="field-label">Solo tech</span>
                <select
                  className="field-control"
                  value={soloId}
                  onChange={(event) => {
                    setSoloId(event.target.value);
                    setForce(false);
                  }}
                >
                  <option value="">Pick solo tech…</option>
                  {solos.map((member) => (
                    <option key={member.id} value={member.id}>
                      {memberDisplayName(member)}
                      {member.title ? ` · ${member.title}` : ""}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}

            {uniqueWarnings.length > 0 ? (
              <div className="conflict-panel" role="alert" style={{ marginTop: "0.85rem" }}>
                <p className="conflict-panel-title">
                  {uniqueWarnings.length} conflict warning
                  {uniqueWarnings.length === 1 ? "" : "s"}
                </p>
                <ul className="conflict-list">
                  {uniqueWarnings.map((warning) => (
                    <li key={`${warning.jobId}-${warning.otherJobId}`}>
                      <span className={`conflict-chip kind-${warning.kind}`}>
                        {warning.kind === "double_book" ? "Double-book" : "Overlap"}
                      </span>
                      <span>{warning.message}</span>
                    </li>
                  ))}
                </ul>
                <label className="conflict-force">
                  <input
                    type="checkbox"
                    checked={force}
                    onChange={(event) => setForce(event.target.checked)}
                  />
                  Dispatch anyway
                </label>
              </div>
            ) : null}

            <div className="panel-actions" style={{ margin: "0.75rem 0" }}>
              <button type="button" className="btn btn-ghost btn-tiny" onClick={selectAll}>
                Select all
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-tiny"
                onClick={() => setSelected([])}
              >
                Clear
              </button>
              <span className="field-hint">{selected.length} selected</span>
            </div>

            <ul className="dispatch-job-list">
              {visible.map((job) => {
                const customer = job.customerId
                  ? customerById.get(job.customerId)
                  : undefined;
                const site = customer?.sites.find((s) => s.id === job.siteId);
                const checked = selected.includes(job.id);
                return (
                  <li key={job.id}>
                    <label className={`dispatch-job-row${checked ? " is-selected" : ""}`}>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggle(job.id)}
                      />
                      <div>
                        <strong>{job.title}</strong>
                        <p className="field-hint">
                          {customer ? displayName(customer) : "No customer"}
                          {site ? ` · ${siteLabel(site)}` : ""}
                          {` · ${job.service}`}
                          {` · ${formatTime(job.startTime)}`}
                          {canSeePrices && job.priceCents != null
                            ? ` · ${formatMoney(job.priceCents)}`
                            : ""}
                        </p>
                      </div>
                      <span className="job-status tone-scheduled">On demand</span>
                    </label>
                  </li>
                );
              })}
            </ul>

            {!visible.length ? (
              <p className="field-hint">No on-demand jobs match this filter.</p>
            ) : null}

            <div className="panel-actions form-actions">
              <button
                type="button"
                className="btn btn-primary"
                disabled={!canDispatch}
                onClick={runDispatch}
              >
                Dispatch {selected.length || ""} job
                {selected.length === 1 ? "" : "s"}
              </button>
              <Link
                href={`/jobs?view=dispatch&date=${visitDate}`}
                className="btn btn-ghost"
                onClick={onClose}
              >
                Full Dispatch board
              </Link>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  onClose();
                  onNewJob?.();
                }}
              >
                + New Job
              </button>
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
