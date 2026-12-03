"use client";

import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";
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
  subscribeSchedule,
  todayIsoDate,
} from "@/lib/schedule";
import {
  getServerTeamSnapshot,
  getTeamSnapshot,
  subscribeTeam,
} from "@/lib/team";

type Props = {
  onClose: () => void;
  onNewJob?: () => void;
};

export function DispatchModal({ onClose, onNewJob }: Props) {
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

  const pool = useMemo(() => onDemandJobs(schedule.jobs), [schedule.jobs]);
  const [selected, setSelected] = useState<string[]>([]);
  const [visitDate, setVisitDate] = useState(() => todayIsoDate());
  const [crewId, setCrewId] = useState("");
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

  function toggle(id: string) {
    setSelected((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  }

  function selectAll() {
    setSelected(visible.map((job) => job.id));
  }

  function runDispatch() {
    if (!selected.length) return;
    dispatchJobs(selected, { date: visitDate, crewId: crewId || null });
    setDispatched(selected.length);
    setStep("done");
  }

  function resetToPick() {
    setSelected([]);
    setQuery("");
    setServiceFilter("");
    setStep(services.length > 1 ? "services" : "pick");
  }

  const pickStep = step === "pick" || (step === "services" && services.length <= 1);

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
            <p className="section-kicker">On-demand</p>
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
            <p className="page-lede">
              Visits landed on {visitDate}
              {crewId
                ? ` for ${team.crews.find((c) => c.id === crewId)?.name || "crew"}`
                : " (crew unassigned — assign from the day board)"}
              .
            </p>
            <div className="panel-actions">
              <Link href="/schedule" className="btn btn-primary" onClick={onClose}>
                Open day board
              </Link>
              <button type="button" className="btn btn-ghost" onClick={resetToPick}>
                Dispatch more
              </button>
              <button type="button" className="btn btn-ghost" onClick={onClose}>
                Done
              </button>
            </div>
            <p className="field-hint">
              SMS notify stub — Text customers sheet ships with messaging.
            </p>
          </div>
        ) : pool.length === 0 ? (
          <div className="dispatch-empty">
            <h3 className="panel-title">One-tap dispatch for unscheduled jobs</h3>
            <p className="page-lede">
              On-demand / storm / callback work lands here. Set a job frequency to
              On demand, then dispatch visits onto a crew day.
            </p>
            <div className="panel-actions">
              <button
                type="button"
                className="btn btn-primary"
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
                  onChange={(event) => setVisitDate(event.target.value)}
                />
              </label>
              <label className="field">
                <span className="field-label">Crew</span>
                <select
                  className="field-control"
                  value={crewId}
                  onChange={(event) => setCrewId(event.target.value)}
                >
                  <option value="">Decide later</option>
                  {team.crews.map((crew) => (
                    <option key={crew.id} value={crew.id}>
                      {crew.name}
                    </option>
                  ))}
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
                          {job.priceCents != null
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
                disabled={!selected.length}
                onClick={runDispatch}
              >
                Dispatch {selected.length || ""} job
                {selected.length === 1 ? "" : "s"}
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
        ) : null}
      </div>
    </div>
  );
}
