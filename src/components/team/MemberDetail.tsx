"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useMemo, useState, useSyncExternalStore, useTransition } from "react";
import {
  BUILT_IN_ROLES,
  crewsForMember,
  formatShortDate,
  getServerTeamSnapshot,
  getTeamSnapshot,
  memberDisplayName,
  removeMember,
  roleLabel,
  roleOf,
  setMemberStatus,
  statusLabel,
  subscribeTeam,
  upsertMember,
  type BuiltInRoleId,
  type TeamMember,
} from "@/lib/team";

export function MemberDetail({ memberId }: { memberId: string }) {
  const router = useRouter();
  const state = useSyncExternalStore(
    subscribeTeam,
    getTeamSnapshot,
    getServerTeamSnapshot,
  );
  const member = useMemo(
    () => state.members.find((item) => item.id === memberId) ?? null,
    [state.members, memberId],
  );
  const [editing, setEditing] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  if (!member) {
    return (
      <div className="profile-page settings-page is-ready">
        <section className="panel settings-panel empty-state">
          <h2>Member not found</h2>
          <p className="body-copy">They may have been removed from this workspace.</p>
          <Link href="/team" className="btn btn-primary">
            Back to team
          </Link>
        </section>
      </div>
    );
  }

  const crews = crewsForMember(member, state.crews);
  const allCrews = roleOf(member.roleId).allCrews;
  const isOwner = member.roleId === "owner";

  function flash(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(null), 2200);
  }

  return (
    <div className="profile-page settings-page is-ready">
      {toast ? <div className="toast">{toast}</div> : null}

      <section className="hero-band">
        <div>
          <p className="section-kicker">
            <Link href="/team" className="text-link">
              Team
            </Link>
          </p>
          <h1 className="page-title customer-title">
            {memberDisplayName(member)}{" "}
            <span className={`status-badge status-${member.status}`}>
              {statusLabel(member.status)}
            </span>
            <span className="status-badge status-role">
              {roleLabel(member.roleId)}
            </span>
          </h1>
          <p className="page-lede">
            {member.email || "No email"}
            {member.phone ? ` · ${member.phone}` : ""}
          </p>
        </div>
        <div className="hero-actions">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => setEditing((value) => !value)}
          >
            {editing ? "Cancel edit" : "Edit member"}
          </button>
          {!isOwner && member.status === "active" ? (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                setMemberStatus(member.id, "deactivated");
                flash("Member deactivated");
                setEditing(false);
              }}
            >
              Deactivate
            </button>
          ) : null}
          {!isOwner && member.status === "deactivated" ? (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setMemberStatus(member.id, "active");
                flash("Member reactivated — re-add crews if needed");
              }}
            >
              Reactivate
            </button>
          ) : null}
        </div>
      </section>

      <section className="panel settings-panel summary-grid">
        <div>
          <p className="field-label">Role</p>
          <p className="summary-value">{roleLabel(member.roleId)}</p>
        </div>
        <div>
          <p className="field-label">Crews</p>
          <p className="summary-value">
            {allCrews
              ? "All crews"
              : crews.length
                ? crews.map((crew) => crew.name).join(", ")
                : "None"}
          </p>
        </div>
        <div>
          <p className="field-label">Invited</p>
          <p className="summary-value">{formatShortDate(member.invitedAt)}</p>
        </div>
        <div>
          <p className="field-label">Joined</p>
          <p className="summary-value">{formatShortDate(member.joinedAt)}</p>
        </div>
      </section>

      {editing ? (
        <MemberEditForm
          member={member}
          crews={state.crews}
          isPending={isPending}
          onSave={(next) => {
            startTransition(() => {
              upsertMember(next);
              setEditing(false);
              flash("Member saved");
            });
          }}
          onRemove={() => {
            if (isOwner) return;
            if (!window.confirm(`Remove ${memberDisplayName(member)} from the team?`)) {
              return;
            }
            startTransition(() => {
              removeMember(member.id);
              flash("Member removed");
              router.push("/team");
            });
          }}
        />
      ) : (
        <section className="panel settings-panel">
          <div className="panel-head">
            <h2>Notes</h2>
            <p>Office context for this person — vertical-agnostic.</p>
          </div>
          <p className="body-copy">
            {member.notes.trim() || "No notes yet."}
          </p>
          {allCrews ? (
            <p className="field-hint" style={{ marginTop: "1rem" }}>
              Managers, admins, and owners see all crews by role — individual
              crew assignment is for field roles.
            </p>
          ) : (
            <ul className="crew-mini-list">
              {crews.map((crew) => (
                <li key={crew.id}>
                  <Link href={`/team/crews/${crew.id}`} className="text-link">
                    <span
                      className="crew-swatch crew-swatch-inline"
                      style={{ background: crew.color }}
                      aria-hidden="true"
                    />
                    {crew.name}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}

function MemberEditForm({
  member,
  crews,
  isPending,
  onSave,
  onRemove,
}: {
  member: TeamMember;
  crews: ReturnType<typeof getTeamSnapshot>["crews"];
  isPending: boolean;
  onSave: (member: TeamMember) => void;
  onRemove: () => void;
}) {
  const [draft, setDraft] = useState(member);
  const isOwner = member.roleId === "owner";
  const inviteRoles = BUILT_IN_ROLES.filter((role) =>
    isOwner ? true : role.id !== "owner",
  );

  function toggleCrew(crewId: string) {
    setDraft((current) => ({
      ...current,
      crewIds: current.crewIds.includes(crewId)
        ? current.crewIds.filter((id) => id !== crewId)
        : [...current.crewIds, crewId],
    }));
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    onSave(draft);
  }

  return (
    <section className="panel settings-panel">
      <div className="panel-head">
        <h2>Edit member</h2>
        <p>Role and crew changes apply immediately in this workspace.</p>
      </div>
      <form className="invite-form" onSubmit={onSubmit}>
        <label className="field">
          <span className="field-label">Full name</span>
          <input
            className="field-control"
            value={draft.fullName}
            onChange={(event) =>
              setDraft((current) => ({ ...current, fullName: event.target.value }))
            }
          />
        </label>
        <label className="field">
          <span className="field-label">Email</span>
          <input
            className="field-control"
            type="email"
            required
            value={draft.email}
            onChange={(event) =>
              setDraft((current) => ({ ...current, email: event.target.value }))
            }
          />
        </label>
        <label className="field">
          <span className="field-label">Phone</span>
          <input
            className="field-control"
            value={draft.phone}
            onChange={(event) =>
              setDraft((current) => ({ ...current, phone: event.target.value }))
            }
          />
        </label>
        <label className="field">
          <span className="field-label">Role</span>
          <select
            className="field-control"
            value={draft.roleId}
            disabled={isOwner}
            onChange={(event) =>
              setDraft((current) => ({
                ...current,
                roleId: event.target.value as BuiltInRoleId,
              }))
            }
          >
            {inviteRoles.map((role) => (
              <option key={role.id} value={role.id}>
                {role.name}
              </option>
            ))}
          </select>
        </label>
        <div className="field">
          <span className="field-label">Crews</span>
          <div className="chip-row">
            {crews.map((crew) => (
              <button
                key={crew.id}
                type="button"
                className={`chip${draft.crewIds.includes(crew.id) ? " is-selected" : ""}`}
                onClick={() => toggleCrew(crew.id)}
                disabled={roleOf(draft.roleId).allCrews}
              >
                <span
                  className="crew-swatch crew-swatch-inline"
                  style={{ background: crew.color }}
                  aria-hidden="true"
                />
                {crew.name}
              </button>
            ))}
          </div>
          {roleOf(draft.roleId).allCrews ? (
            <span className="field-hint">
              This role always spans all crews.
            </span>
          ) : null}
        </div>
        <label className="field">
          <span className="field-label">Notes</span>
          <textarea
            className="field-control"
            rows={3}
            value={draft.notes}
            onChange={(event) =>
              setDraft((current) => ({ ...current, notes: event.target.value }))
            }
          />
        </label>
        <div className="hero-actions">
          <button type="submit" className="btn btn-primary" disabled={isPending}>
            Save member
          </button>
          {!isOwner ? (
            <button
              type="button"
              className="btn btn-ghost danger-text"
              onClick={onRemove}
            >
              Remove from team
            </button>
          ) : null}
        </div>
      </form>
    </section>
  );
}
