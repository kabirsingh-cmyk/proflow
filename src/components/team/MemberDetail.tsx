"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useSyncExternalStore, useTransition } from "react";
import {
  crewsForMember,
  formatHomeAddress,
  formatShortDate,
  getServerTeamSnapshot,
  getTeamSnapshot,
  hasHomeAddress,
  memberDisplayName,
  memberInitials,
  PERMISSION_GROUP_LABELS,
  removeMember,
  resendInvite,
  revokeInvite,
  roleLabel,
  roleOf,
  setMemberStatus,
  statusLabel,
  subscribeTeam,
  type PermissionGroup,
} from "@/lib/team";

const PERM_PREVIEW: PermissionGroup[] = [
  "jobs",
  "customers",
  "money",
  "team",
];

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
  const [toast, setToast] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  if (!member) {
    return (
      <div className="profile-page settings-page is-ready">
        <section className="panel settings-panel empty-state">
          <h2>Member not found</h2>
          <p className="body-copy">
            They may have been removed from this workspace.
          </p>
          <Link href="/team" className="btn btn-primary">
            Back to team
          </Link>
        </section>
      </div>
    );
  }

  const crews = crewsForMember(member, state.crews);
  const role = roleOf(member.roleId);
  const allCrews = role.allCrews;
  const isOwner = member.roleId === "owner";

  function flash(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(null), 2200);
  }

  return (
    <div className="profile-page settings-page is-ready">
      {toast ? <div className="toast">{toast}</div> : null}

      <section className="hero-band member-hero">
        <div className="member-hero-identity">
          <div className="member-avatar" aria-hidden="true">
            {member.photoDataUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={member.photoDataUrl} alt="" />
            ) : (
              <span>{memberInitials(member)}</span>
            )}
          </div>
          <div>
            <p className="section-kicker">
              <Link href="/team" className="text-link">
                Team roster
              </Link>
            </p>
            <h1 className="page-title customer-title">
              {memberDisplayName(member)}{" "}
              <span className={`status-badge status-${member.status}`}>
                {statusLabel(member.status)}
                {isOwner ? " · Locked" : ""}
              </span>
              <span className="status-badge status-role">
                {roleLabel(member.roleId)}
              </span>
            </h1>
            <p className="page-lede">
              {member.title.trim() || "No title set"}
              {" · "}
              {member.email || "No email"}
              {member.phone ? ` · ${member.phone}` : ""}
            </p>
          </div>
        </div>
        <div className="hero-actions">
          <Link
            href={`/team/members/${member.id}/edit`}
            className="btn btn-primary"
          >
            Edit member
          </Link>
          {member.status === "pending" ? (
            <>
              <button
                type="button"
                className="btn btn-ghost"
                disabled={isPending}
                onClick={() => {
                  startTransition(() => {
                    resendInvite(member.id);
                    flash("Invitation resent (stub)");
                  });
                }}
              >
                Resend invite
              </button>
              <button
                type="button"
                className="btn btn-ghost danger-text"
                disabled={isPending}
                onClick={() => {
                  if (!window.confirm("Revoke this invitation?")) return;
                  startTransition(() => {
                    revokeInvite(member.id);
                    flash("Invite revoked");
                    router.push("/team");
                  });
                }}
              >
                Revoke invite
              </button>
            </>
          ) : null}
          {!isOwner && member.status === "active" ? (
            <button
              type="button"
              className="btn btn-ghost"
              disabled={isPending}
              onClick={() => {
                if (
                  !window.confirm(
                    `Deactivate ${memberDisplayName(member)}? They lose access and drop from every crew.`,
                  )
                ) {
                  return;
                }
                startTransition(() => {
                  setMemberStatus(member.id, "deactivated");
                  flash("Member deactivated");
                });
              }}
            >
              Deactivate
            </button>
          ) : null}
          {!isOwner && member.status === "deactivated" ? (
            <button
              type="button"
              className="btn btn-primary"
              disabled={isPending}
              onClick={() => {
                startTransition(() => {
                  setMemberStatus(member.id, "active");
                  flash("Reactivated — re-add crews if needed");
                });
              }}
            >
              Reactivate
            </button>
          ) : null}
        </div>
      </section>

      {member.status === "pending" ? (
        <section className="panel settings-panel member-pending-banner">
          <div className="panel-head">
            <h2>Pending invitation</h2>
            <p>
              Invited {formatShortDate(member.invitedAt)}. They still need to
              accept and finish phone, home address, and photo — same join path
              as ProBase.
            </p>
          </div>
        </section>
      ) : null}

      {member.status === "deactivated" ? (
        <section className="panel settings-panel member-pending-banner">
          <div className="panel-head">
            <h2>Access turned off</h2>
            <p>
              This person is signed out of the workspace. History stays; crew
              assignments were cleared and must be set again after reactivate.
            </p>
          </div>
        </section>
      ) : null}

      <section className="panel settings-panel summary-grid">
        <div>
          <p className="field-label">Role</p>
          <p className="summary-value">{roleLabel(member.roleId)}</p>
          <p className="customer-meta">
            {allCrews ? "All crews" : "Assigned crews only"}
          </p>
        </div>
        <div>
          <p className="field-label">Status</p>
          <p className="summary-value">{statusLabel(member.status)}</p>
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

      <div className="member-detail-grid">
        <section className="panel settings-panel">
          <div className="panel-head">
            <h2>Identity &amp; contact</h2>
            <p>
              Profile fields the tech finishes on join — editable here for the
              office.
            </p>
          </div>
          <dl className="detail-dl">
            <div>
              <dt>Full name</dt>
              <dd>{member.fullName.trim() || "—"}</dd>
            </div>
            <div>
              <dt>Title</dt>
              <dd>{member.title.trim() || "—"}</dd>
            </div>
            <div>
              <dt>Email</dt>
              <dd>{member.email.trim() || "—"}</dd>
            </div>
            <div>
              <dt>Phone</dt>
              <dd>{member.phone.trim() || "—"}</dd>
            </div>
            <div>
              <dt>Home address</dt>
              <dd>
                {hasHomeAddress(member.homeAddress)
                  ? formatHomeAddress(member.homeAddress)
                  : "—"}
              </dd>
            </div>
            <div>
              <dt>SMS updates</dt>
              <dd>{member.smsOptIn ? "Opted in" : "Opted out"}</dd>
            </div>
          </dl>
        </section>

        <section className="panel settings-panel">
          <div className="panel-head">
            <h2>Role access</h2>
            <p>{role.description}</p>
          </div>
          <div className="permission-preview">
            {PERM_PREVIEW.map((group) => {
              const items = role.permissions[group];
              return (
                <div key={group} className="permission-card">
                  <h3>{PERMISSION_GROUP_LABELS[group]}</h3>
                  {items.length === 0 ? (
                    <p className="customer-meta">No access</p>
                  ) : (
                    <ul className="permission-list">
                      {items.slice(0, 3).map((item) => (
                        <li key={item}>
                          <span className="perm-switch" aria-hidden="true" />
                          {item}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
          <p className="field-hint" style={{ marginTop: "0.85rem" }}>
            Full matrix lives on{" "}
            <Link href="/team#roles" className="text-link">
              Roles &amp; permissions
            </Link>
            .
          </p>
        </section>
      </div>

      <section className="panel settings-panel">
        <div className="panel-head panel-head-spread">
          <div>
            <h2>Crew assignment</h2>
            <p>
              Who they ride with on the day board. Managers and up span all
              crews by role.
            </p>
          </div>
          <Link href="/team#crews" className="btn btn-ghost">
            Manage crews
          </Link>
        </div>
        {allCrews ? (
          <div className="stack-list">
            <div className="stack-item">
              <div>
                <p className="link-title">All crews</p>
                <p className="link-sub">
                  {state.crews.map((crew) => crew.name).join(" · ") ||
                    "No crews in workspace yet"}
                </p>
              </div>
            </div>
          </div>
        ) : crews.length === 0 ? (
          <p className="body-copy">
            No crew assigned yet.{" "}
            <Link href={`/team/members/${member.id}/edit`} className="text-link">
              Edit member
            </Link>{" "}
            to pick one.
          </p>
        ) : (
          <ul className="crew-card-grid">
            {crews.map((crew) => (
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
                        {crew.startLocation || "No start address"}
                      </p>
                    </div>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="panel settings-panel">
        <div className="panel-head">
          <h2>Office notes</h2>
          <p>Vertical-agnostic context for dispatch — not trade-specific.</p>
        </div>
        <p className="body-copy">{member.notes.trim() || "No notes yet."}</p>
      </section>

      {!isOwner ? (
        <section className="panel settings-panel danger-panel">
          <div className="panel-head">
            <h2>Danger zone</h2>
            <p>
              Deactivate pauses access. Remove deletes the roster row (history
              stubs stay local until jobs ship).
            </p>
          </div>
          <div className="hero-actions">
            {member.status !== "deactivated" && member.status !== "pending" ? (
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  if (
                    !window.confirm(
                      `Deactivate ${memberDisplayName(member)}?`,
                    )
                  ) {
                    return;
                  }
                  setMemberStatus(member.id, "deactivated");
                  flash("Member deactivated");
                }}
              >
                Deactivate member
              </button>
            ) : null}
            <button
              type="button"
              className="btn btn-ghost danger-text"
              onClick={() => {
                if (
                  !window.confirm(
                    `Remove ${memberDisplayName(member)} from the team permanently?`,
                  )
                ) {
                  return;
                }
                removeMember(member.id);
                flash("Member removed");
                router.push("/team");
              }}
            >
              Remove from team
            </button>
          </div>
        </section>
      ) : (
        <section className="panel settings-panel">
          <p className="field-hint">
            Owner is protected — cannot be demoted, deactivated, or removed.
            Ownership transfer is out of scope for this MVP.
          </p>
        </section>
      )}
    </div>
  );
}
