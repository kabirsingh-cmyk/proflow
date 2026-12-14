"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  JOB_EQUIPMENT_ACTIONS,
  attachEquipmentToJob,
  detachEquipmentFromJob,
  ensureEquipmentHydrated,
  equipmentDisplayLabel,
  equipmentForCustomer,
  equipmentForJob,
  equipmentKindLabel,
  getEquipmentSnapshot,
  getServerEquipmentSnapshot,
  jobEquipmentActionLabel,
  setJobEquipmentAction,
  subscribeEquipment,
  type JobEquipmentAction,
} from "@/lib/equipment";

type Props = {
  jobId: string;
  customerId: string | null;
  siteId?: string | null;
  compact?: boolean;
};

export function JobEquipmentPanel({
  jobId,
  customerId,
  siteId,
  compact,
}: Props) {
  const state = useSyncExternalStore(
    subscribeEquipment,
    getEquipmentSnapshot,
    getServerEquipmentSnapshot,
  );
  const [pickId, setPickId] = useState("");
  const [action, setAction] = useState<JobEquipmentAction>("serviced");
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    void ensureEquipmentHydrated();
  }, []);

  const attached = useMemo(() => {
    void state;
    return equipmentForJob(jobId);
  }, [jobId, state]);

  const candidates = useMemo(() => {
    if (!customerId) return [];
    void state;
    const attachedIds = new Set(attached.map((row) => row.equipment.id));
    return equipmentForCustomer(customerId)
      .filter((eq) => !attachedIds.has(eq.id))
      .sort((a, b) => {
        // Prefer units at this job's site.
        const aSite = a.siteId === siteId ? 0 : 1;
        const bSite = b.siteId === siteId ? 0 : 1;
        if (aSite !== bSite) return aSite - bSite;
        return equipmentDisplayLabel(a).localeCompare(
          equipmentDisplayLabel(b),
        );
      });
  }, [customerId, siteId, attached, state]);

  function flash(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(null), 2200);
  }

  function handleAttach() {
    if (!pickId) return;
    const link = attachEquipmentToJob({
      jobId,
      equipmentId: pickId,
      action,
    });
    if (link) {
      flash(`Attached · ${jobEquipmentActionLabel(action)}`);
      setPickId("");
      setAction("serviced");
    }
  }

  return (
    <section
      className={`panel job-equipment-panel${compact ? " is-compact" : ""}`}
    >
      <div className="panel-head job-cost-head">
        <div>
          <p className="section-kicker">Gear</p>
          <h2 className="panel-title">Equipment on this job</h2>
        </div>
      </div>

      {attached.length === 0 ? (
        <p className="job-cost-empty">
          No equipment attached. Pull a unit from this customer&apos;s registry.
        </p>
      ) : (
        <ul className="equipment-job-list">
          {attached.map(({ equipment, link }) => (
            <li key={equipment.id}>
              <div>
                <strong>{equipmentDisplayLabel(equipment)}</strong>
                <span className="field-hint">
                  {equipmentKindLabel(equipment.kind)}
                  {equipment.locationNote
                    ? ` · ${equipment.locationNote}`
                    : ""}
                </span>
              </div>
              <div className="equipment-job-actions">
                <select
                  className="field-control field-control-compact"
                  value={link.action}
                  aria-label={`Action for ${equipmentDisplayLabel(equipment)}`}
                  onChange={(event) => {
                    setJobEquipmentAction(
                      jobId,
                      equipment.id,
                      event.target.value as JobEquipmentAction,
                    );
                  }}
                >
                  {JOB_EQUIPMENT_ACTIONS.map((row) => (
                    <option key={row.value} value={row.value}>
                      {row.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => {
                    detachEquipmentFromJob(jobId, equipment.id);
                    flash("Detached");
                  }}
                >
                  Remove
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {customerId ? (
        <div className="equipment-attach-row">
          <select
            className="field-control"
            value={pickId}
            onChange={(event) => setPickId(event.target.value)}
            aria-label="Equipment to attach"
          >
            <option value="">
              {candidates.length
                ? "Attach equipment…"
                : "No more units on this customer"}
            </option>
            {candidates.map((eq) => (
              <option key={eq.id} value={eq.id}>
                {equipmentDisplayLabel(eq)}
                {eq.siteId === siteId ? " · this site" : ""}
              </option>
            ))}
          </select>
          <select
            className="field-control field-control-compact"
            value={action}
            onChange={(event) =>
              setAction(event.target.value as JobEquipmentAction)
            }
            aria-label="Attach action"
            disabled={!pickId}
          >
            {JOB_EQUIPMENT_ACTIONS.map((row) => (
              <option key={row.value} value={row.value}>
                {row.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!pickId}
            onClick={handleAttach}
          >
            Attach
          </button>
        </div>
      ) : (
        <p className="field-hint">
          Assign a customer on the job to attach equipment.
        </p>
      )}

      {toast ? <div className="toast">{toast}</div> : null}
    </section>
  );
}
