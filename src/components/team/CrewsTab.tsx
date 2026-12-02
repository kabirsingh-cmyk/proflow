"use client";

import Link from "next/link";
import {
  formatWorkHours,
  membersForCrew,
  workDaysLabel,
  type TeamState,
} from "@/lib/team";

export function CrewsTab({ state }: { state: TeamState }) {
  return (
    <section className="panel settings-panel" aria-label="Crews">
      <div className="panel-head panel-head-spread">
        <div>
          <h2>Crews</h2>
          <p>
            Field units for scheduling and routing — color, start point, hours,
            and who rides with whom.
          </p>
        </div>
        <Link href="/team/crews/new" className="btn btn-ghost">
          New crew
        </Link>
      </div>

      {state.crews.length === 0 ? (
        <div className="empty-state">
          <h2>No crews yet</h2>
          <p className="body-copy">
            Create a crew so visits have somewhere to land on the day board.
          </p>
        </div>
      ) : (
        <ul className="crew-card-grid">
          {state.crews.map((crew) => {
            const members = membersForCrew(crew, state.members);
            return (
              <li key={crew.id}>
                <Link href={`/team/crews/${crew.id}`} className="crew-card">
                  <div className="crew-card-top">
                    <span
                      className="crew-swatch"
                      style={{ background: crew.color }}
                      aria-hidden="true"
                    />
                    <div>
                      <p className="customer-name">{crew.name}</p>
                      <p className="customer-meta">
                        {members.length} member{members.length === 1 ? "" : "s"}{" "}
                        · {workDaysLabel(crew.workDays)} ·{" "}
                        {formatWorkHours(crew)}
                      </p>
                    </div>
                  </div>
                  <p className="customer-meta">
                    {crew.startLocation
                      ? `Starts at ${crew.startLocation}`
                      : "No start address — routes blocked until set"}
                  </p>
                  {!crew.startLocation ? (
                    <p className="crew-warn">Add a start address</p>
                  ) : null}
                  <p className="customer-meta customer-tags-preview">
                    {members.length
                      ? members
                          .map((member) => member.fullName || member.email)
                          .slice(0, 4)
                          .join(" · ")
                      : "No members yet"}
                    {members.length > 4 ? ` · +${members.length - 4}` : ""}
                  </p>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
