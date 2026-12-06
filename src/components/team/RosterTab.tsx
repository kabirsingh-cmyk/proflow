"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useCan } from "@/components/auth/RoleGate";
import {
  crewsForMember,
  filterMembers,
  memberDisplayName,
  resendInvite,
  revokeInvite,
  roleLabel,
  roleOf,
  statusLabel,
  type MemberFilter,
  type TeamState,
} from "@/lib/team";

const FILTERS: { value: MemberFilter; label: string }[] = [
  { value: "active", label: "Active" },
  { value: "pending", label: "Pending" },
  { value: "deactivated", label: "Deactivated" },
  { value: "all", label: "All" },
];

export function RosterTab({ state }: { state: TeamState }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<MemberFilter>("active");
  const [toast, setToast] = useState<string | null>(null);
  const canInvite = useCan("action.inviteMembers");

  const pending = useMemo(
    () => state.members.filter((member) => member.status === "pending"),
    [state.members],
  );
  const visible = useMemo(
    () => filterMembers(state.members, query, filter),
    [state.members, query, filter],
  );

  function flash(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(null), 2200);
  }

  return (
    <>
      {toast ? <div className="toast">{toast}</div> : null}

      {pending.length > 0 && filter !== "deactivated" ? (
        <section className="panel settings-panel" aria-label="Pending invites">
          <div className="panel-head">
            <h2>Pending invites</h2>
            <p>Waiting to accept — resend or revoke without leaving the roster.</p>
          </div>
          <ul className="pending-invite-grid">
            {pending.map((member) => (
              <li key={member.id} className="pending-invite-card">
                <div>
                  <p className="customer-name">{memberDisplayName(member)}</p>
                  <p className="customer-meta">
                    {member.email} · {roleLabel(member.roleId)}
                  </p>
                </div>
                <div className="pending-invite-actions">
                  <span className="status-badge status-pending">Pending</span>
                  {canInvite ? (
                  <button
                    type="button"
                    className="text-link"
                    onClick={() => {
                      void resendInvite(member.id).then((result) => {
                        if (result.inviteUrl) {
                          void navigator.clipboard
                            .writeText(result.inviteUrl)
                            .then(
                              () => flash("Invite link copied"),
                              () => flash("Invite refreshed — copy from invite form"),
                            );
                        } else {
                          flash(result.error || "Could not refresh invite");
                        }
                      });
                    }}
                  >
                    Resend
                  </button>
                  ) : null}
                  {canInvite ? (
                  <button
                    type="button"
                    className="text-link"
                    onClick={() => {
                      revokeInvite(member.id);
                      flash("Invite revoked");
                    }}
                  >
                    Revoke
                  </button>
                  ) : null}
                  <Link href={`/team/members/${member.id}`} className="text-link">
                    Open
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="customers-toolbar panel settings-panel">
        <label className="field search-field">
          <span className="field-label">Search member</span>
          <input
            className="field-control"
            value={query}
            placeholder="Name, email, role…"
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <div className="field">
          <span className="field-label">Status</span>
          <div className="chip-row">
            {FILTERS.map((option) => (
              <button
                key={option.value}
                type="button"
                className={`chip${filter === option.value ? " is-selected" : ""}`}
                onClick={() => setFilter(option.value)}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {visible.length === 0 ? (
        <section className="panel settings-panel empty-state">
          <h2>No team members yet</h2>
          <p className="body-copy">
            Invite your first tech or office helper. Seed data loads after a
            clear localStorage refresh.
          </p>
        </section>
      ) : (
        <section className="panel settings-panel customer-list" aria-label="Team roster">
          <p className="list-count">
            {visible.length} member{visible.length === 1 ? "" : "s"}
          </p>
          <ul className="customer-rows">
            {visible.map((member) => {
              const crews = crewsForMember(member, state.crews);
              const allCrews = roleOf(member.roleId).allCrews;
              return (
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
                          {member.roleId === "owner" ? " · Locked" : ""}
                        </span>
                        <span className="status-badge status-role">
                          {roleLabel(member.roleId)}
                        </span>
                      </div>
                      <p className="customer-meta">
                        {member.title.trim() ? `${member.title} · ` : ""}
                        {member.email || "No email"}
                        {member.phone ? ` · ${member.phone}` : ""}
                      </p>
                      {member.skills.length > 0 ? (
                        <p className="customer-meta customer-tags-preview">
                          {member.skills.slice(0, 4).join(" · ")}
                          {member.skills.length > 4
                            ? ` · +${member.skills.length - 4}`
                            : ""}
                        </p>
                      ) : null}
                      <p className="customer-meta">
                        {allCrews
                          ? "All crews"
                          : crews.length
                            ? crews.map((crew) => crew.name).join(" · ")
                            : "No crew assigned"}
                      </p>
                    </div>
                    <div className="customer-dates">
                      <span>
                        {allCrews ? (
                          <strong>All crews</strong>
                        ) : (
                          <>
                            Crews <strong>{crews.length}</strong>
                          </>
                        )}
                      </span>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </>
  );
}
