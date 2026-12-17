"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useCan } from "@/components/auth/RoleGate";
import { InvitePokePanel } from "@/components/team/InvitePokePanel";
import {
  crewsForMember,
  filterMembers,
  memberDisplayName,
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
  const [expandedId, setExpandedId] = useState<string | null>(null);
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
            <p>
              Waiting to accept — copy the link, email-poke, or Send email via
              Resend when configured.
            </p>
          </div>
          <ul className="pending-invite-grid">
            {pending.map((member) => {
              const isOpen = expandedId === member.id;
              return (
                <li key={member.id} className="pending-invite-card">
                  <div className="pending-invite-card-top">
                    <div>
                      <p className="customer-name">
                        {memberDisplayName(member)}
                      </p>
                      <p className="customer-meta">
                        {member.email} · {roleLabel(member.roleId)}
                      </p>
                    </div>
                    <div className="pending-invite-actions">
                      <span className="status-badge status-pending">
                        Pending
                      </span>
                      {canInvite ? (
                        <button
                          type="button"
                          className="text-link"
                          aria-expanded={isOpen}
                          onClick={() =>
                            setExpandedId(isOpen ? null : member.id)
                          }
                        >
                          {isOpen ? "Hide poke" : "Copy / poke"}
                        </button>
                      ) : null}
                      <Link
                        href={`/team/members/${member.id}`}
                        className="text-link"
                      >
                        Open
                      </Link>
                    </div>
                  </div>
                  {canInvite && isOpen ? (
                    <InvitePokePanel
                      member={member}
                      compact
                      onToast={flash}
                      onRevoke={() => {
                        if (!window.confirm("Revoke this invitation?")) return;
                        void (async () => {
                          const result = await revokeInvite(member.id);
                          if (result.error && !result.revokedInDb) {
                            flash(result.error);
                            return;
                          }
                          setExpandedId(null);
                          flash("Invite revoked");
                        })();
                      }}
                    />
                  ) : null}
                </li>
              );
            })}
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
          <h2>No people yet</h2>
          <p className="body-copy">
            Add your first technician to the roster — they show up for schedule
            and dispatch right away. Send an invite / confirm link when they
            should sign in.
          </p>
        </section>
      ) : (
        <section
          className="panel settings-panel customer-list"
          aria-label="Team roster"
        >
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
                        <span
                          className={`status-badge status-${member.status}`}
                        >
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
