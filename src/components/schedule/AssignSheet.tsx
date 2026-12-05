"use client";

import { useMemo, useState } from "react";
import {
  dispatchJobs,
  formatDuration,
  formatTime,
  previewAssignConflicts,
  type ConflictWarning,
  type Job,
} from "@/lib/schedule";
import {
  memberDisplayName,
  type Crew,
  type TeamMember,
} from "@/lib/team";

type Target =
  | { mode: "crew"; crewId: string; assigneeId?: string | null }
  | { mode: "solo"; assigneeId: string }
  | { mode: "unassign" };

type Props = {
  date: string;
  jobs: Job[];
  dayJobs: Job[];
  crews: Crew[];
  soloTechs: TeamMember[];
  crewMembers: TeamMember[];
  onClose: () => void;
  onAssigned?: () => void;
};

export function AssignSheet({
  date,
  jobs,
  dayJobs,
  crews,
  soloTechs,
  crewMembers,
  onClose,
  onAssigned,
}: Props) {
  const [targetKey, setTargetKey] = useState<string>("");
  const [crewTechId, setCrewTechId] = useState<string>("");
  const [force, setForce] = useState(false);

  const target: Target | null = useMemo(() => {
    if (!targetKey) return null;
    if (targetKey === "unassign") return { mode: "unassign" };
    if (targetKey.startsWith("crew:")) {
      return {
        mode: "crew",
        crewId: targetKey.slice(5),
        assigneeId: crewTechId || null,
      };
    }
    if (targetKey.startsWith("solo:")) {
      return { mode: "solo", assigneeId: targetKey.slice(5) };
    }
    return null;
  }, [targetKey, crewTechId]);

  const selectedCrew = useMemo(() => {
    if (!target || target.mode !== "crew") return null;
    return crews.find((crew) => crew.id === target.crewId) || null;
  }, [target, crews]);

  const crewTechOptions = useMemo(() => {
    if (!selectedCrew) return [];
    return crewMembers.filter((member) =>
      selectedCrew.memberIds.includes(member.id),
    );
  }, [selectedCrew, crewMembers]);

  const warnings: ConflictWarning[] = useMemo(() => {
    if (!target || target.mode === "unassign") return [];
    return previewAssignConflicts(
      dayJobs,
      jobs.map((job) => job.id),
      target.mode === "solo"
        ? { crewId: null, assigneeId: target.assigneeId }
        : { crewId: target.crewId, assigneeId: target.assigneeId ?? null },
    );
  }, [target, dayJobs, jobs]);

  const uniqueWarnings = useMemo(() => {
    const seen = new Set<string>();
    return warnings.filter((warning) => {
      const key = [warning.jobId, warning.otherJobId].sort().join(":");
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [warnings]);

  function apply() {
    if (!target) return;
    if (uniqueWarnings.length && !force) return;
    const ids = jobs.map((job) => job.id);
    if (target.mode === "unassign") {
      dispatchJobs(ids, { date, mode: "unassign", crewId: null, assigneeId: null });
    } else if (target.mode === "solo") {
      dispatchJobs(ids, {
        date,
        mode: "solo",
        crewId: null,
        assigneeId: target.assigneeId,
      });
    } else {
      dispatchJobs(ids, {
        date,
        mode: "crew",
        crewId: target.crewId,
        assigneeId: target.assigneeId ?? null,
      });
    }
    onAssigned?.();
    onClose();
  }

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <div
        className="modal-sheet"
        role="dialog"
        aria-labelledby="assign-title"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="modal-head">
          <div>
            <p className="section-kicker">Rebalance</p>
            <h2 id="assign-title" className="panel-title">
              Assign {jobs.length} job{jobs.length === 1 ? "" : "s"}
            </h2>
          </div>
          <button type="button" className="btn btn-ghost btn-tiny" onClick={onClose}>
            Close
          </button>
        </header>

        <ul className="assign-job-summary">
          {jobs.map((job) => (
            <li key={job.id}>
              <strong>{formatTime(job.startTime)}</strong>
              <span>
                {job.title} · {formatDuration(job.durationMinutes)}
              </span>
            </li>
          ))}
        </ul>

        <label className="field">
          <span className="field-label">Target lane</span>
          <select
            className="field-control"
            value={targetKey}
            onChange={(event) => {
              setTargetKey(event.target.value);
              setCrewTechId("");
              setForce(false);
            }}
          >
            <option value="">Pick crew or solo tech…</option>
            <optgroup label="Crews">
              {crews.map((crew) => (
                <option key={crew.id} value={`crew:${crew.id}`}>
                  Crew · {crew.name}
                </option>
              ))}
            </optgroup>
            <optgroup label="Solo techs">
              {soloTechs.map((member) => (
                <option key={member.id} value={`solo:${member.id}`}>
                  Solo · {memberDisplayName(member)}
                </option>
              ))}
            </optgroup>
            <option value="unassign">Return to unassigned pool</option>
          </select>
        </label>

        {selectedCrew ? (
          <label className="field">
            <span className="field-label">Optional tech on crew</span>
            <select
              className="field-control"
              value={crewTechId}
              onChange={(event) => {
                setCrewTechId(event.target.value);
                setForce(false);
              }}
            >
              <option value="">Crew only — no named tech</option>
              {crewTechOptions.map((member) => (
                <option key={member.id} value={member.id}>
                  {memberDisplayName(member)}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        {uniqueWarnings.length > 0 ? (
          <div className="conflict-panel" role="alert">
            <p className="conflict-panel-title">
              {uniqueWarnings.length} conflict warning
              {uniqueWarnings.length === 1 ? "" : "s"}
            </p>
            <ul className="conflict-list">
              {uniqueWarnings.map((warning) => (
                <li key={`${warning.jobId}-${warning.otherJobId}`}>
                  <span
                    className={`conflict-chip kind-${warning.kind}`}
                  >
                    {warning.kind === "double_book"
                      ? "Double-book"
                      : "Overlap"}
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
              Assign anyway (conflict-aware rebalance)
            </label>
          </div>
        ) : target ? (
          <p className="field-hint assign-clear">
            No overlap or double-book detected on this lane.
          </p>
        ) : null}

        <p className="field-hint">
          Assign writes through the org workspace (Supabase when signed in). No
          En route ETA from the tech browser; notify later.
        </p>

        <div className="panel-actions form-actions">
          <button
            type="button"
            className="btn btn-primary"
            disabled={!target || (uniqueWarnings.length > 0 && !force)}
            onClick={apply}
          >
            {target?.mode === "unassign" ? "Unassign" : "Assign"}
          </button>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
