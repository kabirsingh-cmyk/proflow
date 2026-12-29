"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import {
  isMessagingNotApproved,
  MESSAGING_NOT_APPROVED_MESSAGE,
} from "@/lib/notify/messaging-approval";
import { useRouter } from "next/navigation";
import { AddStopSheet } from "@/components/schedule/AddStopSheet";
import { AssignSheet } from "@/components/schedule/AssignSheet";
import { DayMap, mapEngineHint, pinsFromJobs } from "@/components/schedule/DayMap";
import { JobCard } from "@/components/schedule/JobCard";
import { ReorderSheet } from "@/components/schedule/ReorderSheet";
import {
  displayName,
  getCustomersSnapshot,
  getServerCustomersSnapshot,
  subscribeCustomers,
  type Customer,
} from "@/lib/customers";
import {
  attachedChecklistsReady,
  requiredChecklistBlockers,
} from "@/lib/checklists";
import { useCan } from "@/components/auth/RoleGate";
import { createOrOpenInvoiceForJob } from "@/lib/invoices";
import { closePartsRequestOnReturn } from "@/lib/parts-requests";
import { shouldAutoInvoiceOnComplete } from "@/lib/recurring";
import {
  conflictsForJob,
  completeVisit,
  daySummary,
  dispatchLanes,
  formatDuration,
  formatDayHeading,
  isGhostStatus,
  loadLevelLabel,
  enRouteNotSentMessage,
  markEnRoute,
  moveJobInLane,
  pauseVisit,
  removeJobFromRoute,
  resumeVisit,
  startVisit,
  type DispatchLane,
  type Job,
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
import {
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";
import { doubleBookedIds, techColorValue } from "@/lib/schedule-blocks";

type Props = {
  date: string;
  onOpenOnDemand?: () => void;
};

export function DispatchShell({ date, onOpenOnDemand }: Props) {
  const router = useRouter();
  const canCompleteInvoice = useCan("action.completeVisitInvoice");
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
  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getWorkspaceState,
  );

  const [selected, setSelected] = useState<string[]>([]);
  const [notifyMessage, setNotifyMessage] = useState<string | null>(null);
  const [assignJobIds, setAssignJobIds] = useState<string[] | null>(null);
  const [satellite, setSatellite] = useState(false);
  const [routeSheet, setRouteSheet] = useState<{
    kind: "reorder" | "add";
    lane: DispatchLane;
  } | null>(null);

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
  const memberIds = useMemo(
    () => team.members.map((member) => member.id),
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
  const bookedIds = useMemo(() => doubleBookedIds(dayJobs), [dayJobs]);

  const mapPins = useMemo(
    () =>
      pinsFromJobs(
        dayJobs.filter((job) => !isGhostStatus(job.status)),
        (job) => {
          const customer = job.customerId
            ? customerById.get(job.customerId)
            : undefined;
          return customer
            ? `${displayName(customer)} · ${job.title}`
            : job.title || job.address || "Stop";
        },
      ),
    [dayJobs, customerById],
  );

  const summary = useMemo(() => daySummary(dayJobs), [dayJobs]);

  const assignJobs = useMemo(() => {
    if (!assignJobIds?.length) return [];
    return dayJobs.filter((job) => assignJobIds.includes(job.id));
  }, [dayJobs, assignJobIds]);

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

  function showEnRouteNotify(
    result: { ok: boolean; reason?: string } | null,
  ) {
    const message =
      result && !result.ok && isMessagingNotApproved(result.reason)
        ? MESSAGING_NOT_APPROVED_MESSAGE
        : enRouteNotSentMessage(result);
    if (message) {
      setNotifyMessage(message);
      window.setTimeout(() => setNotifyMessage(null), 6000);
    }
  }

  function toggle(jobId: string) {
    setSelected((current) =>
      current.includes(jobId)
        ? current.filter((id) => id !== jobId)
        : [...current, jobId],
    );
  }

  function selectLane(lane: DispatchLane) {
    setSelected(
      lane.jobs
        .filter((job) => job.status !== "done" && job.status !== "cancelled")
        .map((job) => job.id),
    );
  }

  function openAssignFor(jobIds: string[]) {
    setSelected(jobIds);
    setAssignJobIds(jobIds);
  }

  function completeFromBoard(job: Job) {
    if (!attachedChecklistsReady(job.attachedChecklists)) {
      const blockers = requiredChecklistBlockers(job.attachedChecklists);
      window.alert(
        blockers[0]
          ? `Finish required checklist items on the visit first — ${blockers[0]}`
          : "Finish required checklist items on the visit before Complete.",
      );
      router.push(`/jobs/${job.id}`);
      return;
    }
    completeVisit(job.id);
    closePartsRequestOnReturn(job);
    if (
      job.kind === "job" &&
      job.customerId &&
      canCompleteInvoice &&
      shouldAutoInvoiceOnComplete(job)
    ) {
      void createOrOpenInvoiceForJob(job.id).then((result) => {
        if (result.ok) router.push(`/invoices/${result.invoice.id}`);
        else if (result.reason) window.alert(`Visit completed — ${result.reason}`);
      });
      return;
    }
  }

  return (
    <div className="dispatch-shell">
      {notifyMessage ? (
        <p className="month-toast" role="status" style={{ position: "fixed" }}>
          {notifyMessage}
        </p>
      ) : null}
      <div className="dispatch-shell-banner panel settings-panel">
        <div>
          <h2 className="panel-title">{formatDayHeading(date)}</h2>
        </div>
        <div className="dispatch-shell-stats">
          <span>
            <strong>{summary.total}</strong> on board
          </span>
          <span>
            <strong>{poolCount}</strong> unassigned
          </span>
          <span>
            <strong>{summary.live}</strong> live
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
          {workspace.orgId ? (
            <span className="saved-pill">Org synced</span>
          ) : (
            <span className="edit-pill">Local preview</span>
          )}
        </div>
      </div>

      <div
        className={`dispatch-shell-toolbar panel settings-panel${selected.length ? " has-selection" : ""}`}
      >
        <div className="dispatch-shell-toolbar-actions">
          <button
            type="button"
            className="btn btn-primary"
            disabled={!selected.length}
            onClick={() => openAssignFor(selected)}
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
          Easiest: on a job card click <strong>Assign</strong> (right on the
          card). Or check boxes, then use <strong>Assign / rebalance</strong>{" "}
          above the lanes.
        </p>
      </div>

      {selected.length > 0 ? (
        <div className="dispatch-assign-bar" role="status">
          <span>
            <strong>{selected.length}</strong> selected — pick a crew or solo
            tech
          </span>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => openAssignFor(selected)}
          >
            Assign / rebalance
          </button>
        </div>
      ) : null}

      <aside className="panel settings-panel day-map-panel dispatch-day-map">
        <header className="panel-head panel-head-spread">
          <div>
            <h2 className="panel-title">Today&apos;s stops</h2>
          </div>
          <button
            type="button"
            className={`btn btn-ghost btn-tiny${satellite ? " is-selected" : ""}`}
            onClick={() => setSatellite((v) => !v)}
          >
            Satellite
          </button>
        </header>
        <DayMap pins={mapPins} satellite={satellite} />
        <p className="field-hint" style={{ marginTop: "0.75rem" }}>
          {mapPins.length} pin{mapPins.length === 1 ? "" : "s"} ·{" "}
          {mapEngineHint()}
        </p>
      </aside>

      <div className="dispatch-lanes">
        {lanes.map((lane) => (
          <DispatchLaneColumn
            key={lane.id}
            lane={lane}
            selected={selected}
            customerById={customerById}
            crewById={crewById}
            memberById={memberById}
            memberIds={memberIds}
            bookedIds={bookedIds}
            onToggle={toggle}
            onSelectLane={() => selectLane(lane)}
            onAssignJob={(job) => openAssignFor([job.id])}
            onEnRoute={(job) => markEnRoute(job.id, showEnRouteNotify)}
            onStart={(job) => startVisit(job.id)}
            onPause={(job) => pauseVisit(job.id)}
            onResume={(job) => resumeVisit(job.id)}
            onComplete={completeFromBoard}
            onReorderRoute={() => setRouteSheet({ kind: "reorder", lane })}
            onAddStop={() => setRouteSheet({ kind: "add", lane })}
            onRemoveFromRoute={(job) => removeJobFromRoute(job.id)}
            onMoveUp={(job) => moveJobInLane(job.id, -1)}
            onMoveDown={(job) => moveJobInLane(job.id, 1)}
          />
        ))}
      </div>

      {assignJobs.length > 0 ? (
        <AssignSheet
          date={date}
          jobs={assignJobs}
          dayJobs={dayJobs}
          crews={team.crews}
          soloTechs={solos}
          crewMembers={activeMembers}
          onClose={() => setAssignJobIds(null)}
          onAssigned={() => {
            setSelected([]);
            setAssignJobIds(null);
          }}
        />
      ) : null}

      {routeSheet?.kind === "reorder" ? (
        <ReorderSheet
          date={date}
          jobs={routeSheet.lane.jobs}
          labelFor={(job) => {
            const customer = job.customerId
              ? customerById.get(job.customerId)
              : undefined;
            return customer
              ? `${job.title} · ${displayName(customer)}`
              : job.title || job.address || "Stop";
          }}
          crew={routeSheet.lane.kind === "crew" ? routeSheet.lane.crew : null}
          onClose={() => setRouteSheet(null)}
        />
      ) : null}
      {routeSheet?.kind === "add" ? (
        <AddStopSheet
          date={date}
          crewId={
            routeSheet.lane.kind === "crew" ? routeSheet.lane.crew.id : null
          }
          assigneeId={
            routeSheet.lane.kind === "solo" ? routeSheet.lane.member.id : null
          }
          laneLabel={
            routeSheet.lane.kind === "crew"
              ? routeSheet.lane.crew.name
              : routeSheet.lane.kind === "solo"
                ? memberDisplayName(routeSheet.lane.member)
                : "Unassigned pool"
          }
          onClose={() => setRouteSheet(null)}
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
  memberIds,
  bookedIds,
  onToggle,
  onSelectLane,
  onAssignJob,
  onEnRoute,
  onStart,
  onPause,
  onResume,
  onComplete,
  onReorderRoute,
  onAddStop,
  onRemoveFromRoute,
  onMoveUp,
  onMoveDown,
}: {
  lane: DispatchLane;
  selected: string[];
  customerById: Map<string, Customer>;
  crewById: Map<string, Crew>;
  memberById: Map<string, TeamMember>;
  memberIds: readonly string[];
  bookedIds: Set<string>;
  onToggle: (jobId: string) => void;
  onSelectLane: () => void;
  onAssignJob: (job: Job) => void;
  onEnRoute: (job: Job) => void;
  onStart: (job: Job) => void;
  onPause: (job: Job) => void;
  onResume: (job: Job) => void;
  onComplete: (job: Job) => void;
  onReorderRoute: () => void;
  onAddStop: () => void;
  onRemoveFromRoute: (job: Job) => void;
  onMoveUp: (job: Job) => void;
  onMoveDown: (job: Job) => void;
}) {
  const uniqueConflictKeys = new Set(
    lane.conflicts.map((warning) =>
      [warning.jobId, warning.otherJobId].sort().join(":"),
    ),
  );
  const conflictPairs = uniqueConflictKeys.size;

  let title = "Unassigned";
  let accent: string | undefined;
  let hours: string | null = null;
  let avatar: string | null = null;

  if (lane.kind === "crew") {
    title = lane.crew.name;
    accent = lane.crew.color;
    hours = `${lane.crew.workStart}–${lane.crew.workEnd}`;
  } else if (lane.kind === "solo") {
    title = memberDisplayName(lane.member);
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
        {lane.kind !== "unassigned" ? (
          <>
            <button
              type="button"
              className="btn btn-ghost btn-tiny"
              onClick={onReorderRoute}
              disabled={!lane.jobs.length}
            >
              Reorder / Optimize
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-tiny"
              onClick={onAddStop}
            >
              + Add stop
            </button>
          </>
        ) : null}
      </div>

      <div className="crew-column-jobs">
        {lane.jobs.length === 0 ? (
          <p className="empty-column">
            {lane.kind === "unassigned"
              ? "Pool empty — all stops assigned."
              : "No stops on this lane today."}
          </p>
        ) : (
          lane.jobs.map((job, index) => {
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
                    stopIndex={index + 1}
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
                    techColor={techColorValue(job.assigneeId, memberIds)}
                    doubleBooked={bookedIds.has(job.id)}
                    onAssign={() => onAssignJob(job)}
                    assignLabel={
                      lane.kind === "unassigned" ? "Assign" : "Reassign"
                    }
                    onEnRoute={
                      job.kind !== "stop" ? () => onEnRoute(job) : undefined
                    }
                    onStart={
                      job.kind !== "stop" ? () => onStart(job) : undefined
                    }
                    onPause={
                      job.kind !== "stop" ? () => onPause(job) : undefined
                    }
                    onResume={
                      job.kind !== "stop" ? () => onResume(job) : undefined
                    }
                    onComplete={
                      job.kind !== "stop" ? () => onComplete(job) : undefined
                    }
                    onMoveUp={
                      lane.kind !== "unassigned" && index > 0
                        ? () => onMoveUp(job)
                        : undefined
                    }
                    onMoveDown={
                      lane.kind !== "unassigned" &&
                      index < lane.jobs.length - 1
                        ? () => onMoveDown(job)
                        : undefined
                    }
                    onRemoveFromRoute={
                      lane.kind !== "unassigned"
                        ? () => onRemoveFromRoute(job)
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
