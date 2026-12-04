"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import { AssignSheet } from "@/components/schedule/AssignSheet";
import { JobCard } from "@/components/schedule/JobCard";
import {
  getCustomersSnapshot,
  getServerCustomersSnapshot,
  subscribeCustomers,
  type Customer,
} from "@/lib/customers";
import {
  conflictsForJob,
  dispatchLanes,
  formatDuration,
  loadLevelLabel,
  type DispatchLane,
  getScheduleSnapshot,
  getServerScheduleSnapshot,
  subscribeSchedule,
} from "@/lib/schedule";
import {
  getServerTeamSnapshot,
  getTeamSnapshot,
  memberDisplayName,
  memberInitials,
  soloFieldTechs,
  subscribeTeam,
  type Crew,
  type TeamMember,
} from "@/lib/team";

type Props = {
  date: string;
  onOpenOnDemand?: () => void;
};

export function DispatchShell({ date, onOpenOnDemand }: Props) {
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

  const [selected, setSelected] = useState<string[]>([]);
  const [assignOpen, setAssignOpen] = useState(false);

  const customerById = useMemo(
    () => new Map(customers.customers.map((c) => [c.id, c])),
    [customers.customers],
  );
  const crewById = useMemo(
    () => new Map(team.crews.map((c) => [c.id, c])),
    [team.crews],
  );
  const memberById = useMemo(
    () => new Map(team.members.map((m) => [m.id, m])),
    [team.members],
  );

  const solos = useMemo(
    () => soloFieldTechs(team.members, team.crews),
    [team.members, team.crews],
  );

  const activeMembers = useMemo(
    () => team.members.filter((member) => member.status === "active"),
    [team.members],
  );

  const lanes = useMemo(
    () => dispatchLanes(schedule.jobs, team.crews, solos, date),
    [schedule.jobs, team.crews, solos, date],
  );

  const dayJobs = useMemo(
    () => schedule.jobs.filter((job) => job.date === date),
    [schedule.jobs, date],
  );

  const selectedJobs = useMemo(
    () => dayJobs.filter((job) => selected.includes(job.id)),
    [dayJobs, selected],
  );

  const conflictCount = useMemo(
    () =>
      lanes.reduce((sum, lane) => {
        const seen = new Set<string>();
        for (const warning of lane.conflicts) {
          const key = [warning.jobId, warning.otherJobId].sort().join(":");
          seen.add(key);
        }
        return sum + seen.size;
      }, 0),
    [lanes],
  );

  const poolCount =
    lanes.find((lane) => lane.kind === "unassigned")?.jobs.length ?? 0;

  function toggle(jobId: string) {
    setSelected((current) =>
      current.includes(jobId)
        ? current.filter((id) => id !== jobId)
        : [...current, jobId],
    );
  }

  function selectLane(lane: DispatchLane) {
    setSelected(lane.jobs.map((job) => job.id));
  }

  return (
    <div className="dispatch-shell">
      <div className="dispatch-shell-banner panel settings-panel">
        <div>
          <p className="section-kicker">Dispatch shell</p>
          <h2 className="panel-title">Multi-crew + solo assign</h2>
          <p className="page-lede dispatch-shell-lede">
            Unassigned pool on the left; crew and solo-tech lanes with load
            bars and overlap / double-book warnings. No live map, ETA, or GPS
            here — backends later.
          </p>
        </div>
        <div className="dispatch-shell-stats">
          <span>
            <strong>{poolCount}</strong> unassigned
          </span>
          <span>
            <strong>{team.crews.length}</strong> crews
          </span>
          <span>
            <strong>{solos.length}</strong> solo techs
          </span>
          {conflictCount > 0 ? (
            <span className="dispatch-conflict-stat">
              <strong>{conflictCount}</strong> conflict
              {conflictCount === 1 ? "" : "s"}
            </span>
          ) : (
            <span className="saved-pill">No lane conflicts</span>
          )}
        </div>
      </div>

      <div className="dispatch-shell-toolbar panel settings-panel">
        <div className="dispatch-shell-toolbar-actions">
          <button
            type="button"
            className="btn btn-primary"
            disabled={!selected.length}
            onClick={() => setAssignOpen(true)}
          >
            Assign / rebalance{selected.length ? ` (${selected.length})` : ""}
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => setSelected([])}
            disabled={!selected.length}
          >
            Clear selection
          </button>
          {onOpenOnDemand ? (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={onOpenOnDemand}
            >
              On-demand pool
            </button>
          ) : null}
        </div>
        <p className="field-hint">
          Select stops from any lane, then assign to a <strong>crew</strong> or{" "}
          <strong>solo tech</strong>. Conflicts block until you confirm.
        </p>
      </div>

      <div className="dispatch-lanes">
        {lanes.map((lane) => (
          <DispatchLaneColumn
            key={lane.id}
            lane={lane}
            selected={selected}
            customerById={customerById}
            crewById={crewById}
            memberById={memberById}
            onToggle={toggle}
            onSelectLane={() => selectLane(lane)}
          />
        ))}
      </div>

      {assignOpen && selectedJobs.length > 0 ? (
        <AssignSheet
          date={date}
          jobs={selectedJobs}
          dayJobs={dayJobs}
          crews={team.crews}
          soloTechs={solos}
          crewMembers={activeMembers}
          onClose={() => setAssignOpen(false)}
          onAssigned={() => setSelected([])}
        />
      ) : null}
    </div>
  );
}

function DispatchLaneColumn({
  lane,
  selected,
  customerById,
  crewById,
  memberById,
  onToggle,
  onSelectLane,
}: {
  lane: DispatchLane;
  selected: string[];
  customerById: Map<string, Customer>;
  crewById: Map<string, Crew>;
  memberById: Map<string, TeamMember>;
  onToggle: (jobId: string) => void;
  onSelectLane: () => void;
}) {
  const uniqueConflictKeys = new Set(
    lane.conflicts.map((warning) =>
      [warning.jobId, warning.otherJobId].sort().join(":"),
    ),
  );
  const conflictPairs = uniqueConflictKeys.size;

  let title = "Unassigned";
  let kicker = "Pool";
  let accent: string | undefined;
  let hours: string | null = null;
  let avatar: string | null = null;

  if (lane.kind === "crew") {
    title = lane.crew.name;
    kicker = "Crew";
    accent = lane.crew.color;
    hours = `${lane.crew.workStart}–${lane.crew.workEnd}`;
  } else if (lane.kind === "solo") {
    title = memberDisplayName(lane.member);
    kicker = "Solo tech";
    accent = "#7a4a00";
    hours = lane.member.title || "Individual";
    avatar = memberInitials(lane.member);
  }

  return (
    <section
      className={`panel settings-panel dispatch-lane dispatch-lane-${lane.kind}${conflictPairs ? " has-conflicts" : ""}`}
    >
      <header className="crew-column-head">
        <div>
          <p className="section-kicker">{kicker}</p>
          <h3 className="crew-column-title">
            {lane.kind === "crew" && accent ? (
              <span
                className="crew-swatch"
                style={{ background: accent }}
                aria-hidden
              />
            ) : null}
            {lane.kind === "solo" && avatar ? (
              <span className="solo-avatar" aria-hidden>
                {avatar}
              </span>
            ) : null}
            {title}
          </h3>
        </div>
        <span className="crew-column-count">
          {lane.jobs.length} stop{lane.jobs.length === 1 ? "" : "s"}
        </span>
      </header>

      {hours ? <p className="crew-column-hours">{hours}</p> : null}

      <div className={`lane-load level-${lane.load.level}`}>
        <div className="lane-load-meta">
          <span>{loadLevelLabel(lane.load.level)}</span>
          <span>
            {formatDuration(lane.load.bookedMinutes)} /{" "}
            {formatDuration(lane.load.capacityMinutes)} · {lane.load.loadPct}%
          </span>
        </div>
        <div className="lane-load-track" aria-hidden>
          <div
            className="lane-load-fill"
            style={{ width: `${Math.min(100, lane.load.loadPct)}%` }}
          />
        </div>
      </div>

      {conflictPairs > 0 ? (
        <p className="lane-conflict-banner" role="status">
          {conflictPairs} overlap / double-book warning
          {conflictPairs === 1 ? "" : "s"} on this lane
        </p>
      ) : null}

      <div className="dispatch-lane-actions">
        <button
          type="button"
          className="btn btn-ghost btn-tiny"
          onClick={onSelectLane}
          disabled={!lane.jobs.length}
        >
          Select lane
        </button>
      </div>

      <div className="crew-column-jobs">
        {lane.jobs.length === 0 ? (
          <p className="empty-column">
            {lane.kind === "unassigned"
              ? "Pool empty — all stops assigned."
              : "No stops on this lane today."}
          </p>
        ) : (
          lane.jobs.map((job) => {
            const jobConflicts = conflictsForJob(lane.conflicts, job.id);
            const checked = selected.includes(job.id);
            return (
              <div
                key={job.id}
                className={`dispatch-lane-card${checked ? " is-selected" : ""}${jobConflicts.length ? " has-conflict" : ""}`}
              >
                <label className="dispatch-select">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => onToggle(job.id)}
                    aria-label={`Select ${job.title}`}
                  />
                </label>
                <div className="dispatch-lane-card-body">
                  {jobConflicts.length > 0 ? (
                    <div className="job-conflict-row">
                      {jobConflicts.slice(0, 1).map((warning) => (
                        <span
                          key={`${warning.jobId}-${warning.otherJobId}`}
                          className={`conflict-chip kind-${warning.kind}`}
                          title={warning.message}
                        >
                          {warning.kind === "double_book"
                            ? "Double-book"
                            : "Overlap"}
                        </span>
                      ))}
                    </div>
                  ) : null}
                  <JobCard
                    job={job}
                    compact
                    customer={
                      job.customerId
                        ? customerById.get(job.customerId)
                        : undefined
                    }
                    crew={job.crewId ? crewById.get(job.crewId) : undefined}
                    assignee={
                      job.assigneeId
                        ? memberById.get(job.assigneeId)
                        : undefined
                    }
                  />
                </div>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
