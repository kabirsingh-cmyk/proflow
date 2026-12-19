"use client";

import Link from "next/link";
import { useMemo, useSyncExternalStore } from "react";
import {
  formatWorkHours,
  getServerTeamSnapshot,
  getTeamSnapshot,
  memberDisplayName,
  membersForCrew,
  roleLabel,
  statusLabel,
  subscribeTeam,
  workDaysLabel,
} from "@/lib/team";
import { WorkspaceBootStatus } from "@/components/workspace/WorkspaceBootStatus";
import {
  getServerWorkspaceState,
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";

export function CrewDetail({ crewId }: { crewId: string }) {
  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getServerWorkspaceState,
  );
  const state = useSyncExternalStore(
    subscribeTeam,
    getTeamSnapshot,
    getServerTeamSnapshot,
  );
  const crew = useMemo(
    () => state.crews.find((item) => item.id === crewId) ?? null,
    [state.crews, crewId],
  );

  if (!workspace.ready) {
    return (
      <div className="profile-page settings-page">
        <section className="panel settings-panel">
          <WorkspaceBootStatus loadingLabel="Loading crew…" />
        </section>
      </div>
    );
  }

  if (!crew) {
    return (
      <div className="profile-page settings-page is-ready">
        <section className="panel settings-panel empty-state">
          <h2>Crew not found</h2>
          <p className="body-copy">It may have been deleted from this workspace.</p>
          <Link href="/team#crews" className="btn btn-primary">
            Back to crews
          </Link>
        </section>
      </div>
    );
  }

  const members = membersForCrew(crew, state.members);

  return (
    <div className="profile-page settings-page is-ready">
      <section className="hero-band">
        <div>
          <p className="section-kicker">
            <Link href="/team#crews" className="text-link">
              Crews
            </Link>
          </p>
          <h1 className="page-title customer-title">
            <span
              className="crew-swatch crew-swatch-title"
              style={{ background: crew.color }}
              aria-hidden="true"
            />{" "}
            {crew.name}
          </h1>
          <p className="page-summary">
            {members.length} member{members.length === 1 ? "" : "s"} ·{" "}
            {workDaysLabel(crew.workDays)} · {formatWorkHours(crew)}
          </p>
        </div>
        <div className="hero-actions">
          <Link href={`/team/crews/${crew.id}/edit`} className="btn btn-primary">
            Edit crew
          </Link>
        </div>
      </section>

      <section className="panel settings-panel summary-grid">
        <div>
          <p className="field-label">Working hours</p>
          <p className="summary-value">{formatWorkHours(crew)}</p>
          <p className="customer-meta">{workDaysLabel(crew.workDays)}</p>
        </div>
        <div>
          <p className="field-label">Start location</p>
          <p className="summary-value">
            {crew.startLocation || "Not set"}
          </p>
        </div>
        <div>
          <p className="field-label">End location</p>
          <p className="summary-value">
            {crew.endLocation || "Last job on the route"}
          </p>
        </div>
        <div>
          <p className="field-label">Members</p>
          <p className="summary-value">{members.length}</p>
        </div>
      </section>

      {!crew.startLocation ? (
        <section className="panel settings-panel">
          <p className="crew-warn">
            No start address set for this crew. Jobsflow can&apos;t build routes
            without one.
          </p>
          <Link href={`/team/crews/${crew.id}/edit`} className="btn btn-ghost">
            Add start address
          </Link>
        </section>
      ) : null}

      <section className="panel settings-panel">
        <div className="panel-head">
          <h2>Members</h2>
          <p>Everyone assigned to this crew&apos;s day board.</p>
        </div>
        {members.length === 0 ? (
          <p className="body-copy">No members on this crew yet.</p>
        ) : (
          <ul className="customer-rows">
            {members.map((member) => (
              <li key={member.id}>
                <Link
                  href={`/team/members/${member.id}`}
                  className="customer-row"
                >
                  <div>
                    <div className="customer-row-top">
                      <span className="customer-name">
                        {memberDisplayName(member)}
                      </span>
                      <span className={`status-badge status-${member.status}`}>
                        {statusLabel(member.status)}
                      </span>
                      <span className="status-badge status-role">
                        {roleLabel(member.roleId)}
                      </span>
                    </div>
                    <p className="customer-meta">{member.email}</p>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
