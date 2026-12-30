"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useSyncExternalStore, useTransition } from "react";
import { useCan } from "@/components/auth/RoleGate";
import { InvitePokePanel } from "@/components/team/InvitePokePanel";
import { WorkspaceBootStatus } from "@/components/workspace/WorkspaceBootStatus";
import {
  getServerWorkspaceState,
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";
import {
  activityKindLabel,
  CONTACT_PREF_LABELS,
  crewsForMember,
  EMPLOYMENT_STATUS_LABELS,
  EMPLOYMENT_TYPE_LABELS,
  formatHomeAddress,
  formatPay,
  formatShortDate,
  getServerTeamSnapshot,
  getTeamSnapshot,
  hasHomeAddress,
  memberDisplayName,
  memberInitials,
  needsAccountInvite,
  peekCachedInviteLink,
  PAY_TYPE_LABELS,
  PERMISSION_GROUP_LABELS,
  deactivateMember,
  reactivateMember,
  removeMember,
  revokeInvite,
  roleLabel,
  roleOf,
  SHIFT_LABELS,
  statusLabel,
  subscribeTeam,
  workDaysLabel,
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
  const member = useMemo(
    () => state.members.find((item) => item.id === memberId) ?? null,
    [state.members, memberId],
  );
  const [toast, setToast] = useState<string | null>(null);
  const [inviteTick, setInviteTick] = useState(0);
  const [isPending, startTransition] = useTransition();
  const canInvite = useCan("action.inviteMembers");
  const canManageTeam = useCan("action.manageTeam");
  const canSeePay = useCan("action.editPayRates");

  if (!workspace.ready) {
    return (
      <div className="profile-page settings-page">
        <section className="panel settings-panel">
          <WorkspaceBootStatus loadingLabel="Loading member…" />
        </section>
      </div>
    );
  }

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
  const activity = [...member.activity].sort(
    (a, b) => Date.parse(b.at) - Date.parse(a.at),
  );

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
              <span className="status-badge status-employment">
                {EMPLOYMENT_STATUS_LABELS[member.employmentStatus]}
              </span>
            </h1>
            <p className="page-summary">
              {member.title.trim() || "No title set"}
              {member.employeeId ? ` · ${member.employeeId}` : ""}
              {" · "}
              {CONTACT_PREF_LABELS[member.preferredContact]}
            </p>
            {member.skills.length > 0 ? (
              <div className="chip-row detail-tags">
                {member.skills.map((skill) => (
                  <span key={skill} className="chip is-selected">
                    {skill}
                  </span>
                ))}
              </div>
            ) : null}
          </div>
        </div>
        <div className="hero-actions">
          {canManageTeam ? (
            <Link
              href={`/team/members/${member.id}/edit`}
              className="btn btn-primary"
            >
              Edit member
            </Link>
          ) : null}
          {needsAccountInvite(member) && canInvite ? (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                document
                  .getElementById("invite-poke-panel")
                  ?.scrollIntoView({ behavior: "smooth", block: "start" });
              }}
            >
              {member.status === "pending"
                ? "Copy / poke invite"
                : "Send invite / confirm link"}
            </button>
          ) : null}
          {!isOwner && member.status === "active" && canManageTeam ? (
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
                  void deactivateMember(member.id).then((result) => {
                    flash(result.error || "Member deactivated");
                  });
                });
              }}
            >
              Deactivate
            </button>
          ) : null}
          {!isOwner &&
          member.status === "deactivated" &&
          (member.authUserId ? canInvite : canManageTeam) ? (
            <button
              type="button"
              className="btn btn-primary"
              disabled={isPending}
              onClick={() => {
                startTransition(() => {
                  void reactivateMember(member.id).then((result) => {
                    if (result.error) {
                      flash(result.error);
                      return;
                    }
                    if (!result.inviteUrl) {
                      flash("Reactivated — re-add crews if needed");
                      return;
                    }
                    setInviteTick((value) => value + 1);
                  });
                });
              }}
            >
              Reactivate
            </button>
          ) : null}
        </div>
      </section>

      {member.status === "deactivated" &&
      member.authUserId &&
      canInvite &&
      !peekCachedInviteLink(member.id).inviteUrl ? (
        <p className="field-hint">Press Reactivate for a new link.</p>
      ) : null}

      {inviteTick >= 0 &&
      member.status === "deactivated" &&
      member.authUserId &&
      canInvite &&
      peekCachedInviteLink(member.id).inviteUrl ? (
        <section className="panel settings-panel member-pending-banner">
          <InvitePokePanel
            member={member}
            shareOnly
            initialInviteUrl={peekCachedInviteLink(member.id).inviteUrl}
            initialMembershipRole={peekCachedInviteLink(member.id).membershipRole}
            onToast={flash}
          />
        </section>
      ) : null}

      {needsAccountInvite(member) ? (
        <section
          id="invite-poke-panel"
          className="panel settings-panel member-pending-banner"
        >
          {canInvite ? (
            <InvitePokePanel
              member={member}
              onToast={flash}
              onRevoke={() => {
                const keepPerson = member.status === "active";
                if (
                  !window.confirm(
                    keepPerson
                      ? "Revoke their confirm link? They stay on the roster."
                      : "Revoke this invitation?",
                  )
                ) {
                  return;
                }
                startTransition(async () => {
                  const result = await revokeInvite(member.id);
                  if (result.error && !result.revokedInDb) {
                    flash(result.error);
                    return;
                  }
                  flash(
                    keepPerson
                      ? result.revokedInDb
                        ? "Invite revoked — person kept"
                        : "Invite markers cleared — person kept"
                      : "Invite revoked",
                  );
                  if (!keepPerson) router.push("/team");
                });
              }}
            />
          ) : (
            <div className="panel-head">
              <h2>
                {member.status === "pending"
                  ? "Pending invitation"
                  : "Account not activated"}
              </h2>
              <p>
                {member.status === "pending"
                  ? `Invited ${formatShortDate(member.invitedAt)}. They still need to accept and finish phone, home address, and photo.`
                  : "On the roster for scheduling. Ask an admin to send their confirm link when they should sign in."}
              </p>
            </div>
          )}
        </section>
      ) : null}

      {member.status === "deactivated" ? (
        <section className="panel settings-panel member-pending-banner">
          <div className="panel-head">
            <h2>Access turned off</h2>
            <p>
              Signed out of the workspace. History stays; crew assignments were
              cleared and must be set again after reactivate.
            </p>
          </div>
        </section>
      ) : null}

      <section className="panel settings-panel summary-grid summary-grid-dense">
        <div>
          <p className="field-label">Employment</p>
          <p className="summary-value">
            {EMPLOYMENT_TYPE_LABELS[member.employmentType]}
          </p>
          <p className="customer-meta">
            {EMPLOYMENT_STATUS_LABELS[member.employmentStatus]}
            {member.hireDate ? ` · hired ${member.hireDate}` : ""}
          </p>
        </div>
        {canSeePay ? (
          <div>
            <p className="field-label">Pay stub</p>
            <p className="summary-value">{formatPay(member)}</p>
            <p className="customer-meta">{PAY_TYPE_LABELS[member.payType]}</p>
          </div>
        ) : null}
        <div>
          <p className="field-label">Availability</p>
          <p className="summary-value">
            {SHIFT_LABELS[member.preferredShift]}
          </p>
          <p className="customer-meta">
            {workDaysLabel(member.availabilityDays)}
            {member.maxJobsPerDay != null
              ? ` · max ${member.maxJobsPerDay}/day`
              : ""}
          </p>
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
          <p className="customer-meta">
            Joined {formatShortDate(member.joinedAt)}
          </p>
        </div>
      </section>

      <div className="member-detail-grid">
        <section className="panel settings-panel">
          <div className="panel-head">
            <h2>Contact</h2>
            <p>Structured office + field reachability — not homeowner CRM.</p>
          </div>
          <dl className="detail-dl">
            <div>
              <dt>Email</dt>
              <dd>{member.email.trim() || "—"}</dd>
            </div>
            <div>
              <dt>Mobile</dt>
              <dd>{member.phone.trim() || "—"}</dd>
            </div>
            <div>
              <dt>Secondary phone</dt>
              <dd>{member.secondaryPhone.trim() || "—"}</dd>
            </div>
            <div>
              <dt>Preferred</dt>
              <dd>{CONTACT_PREF_LABELS[member.preferredContact]}</dd>
            </div>
            <div>
              <dt>SMS updates</dt>
              <dd>{member.smsOptIn ? "Opted in" : "Opted out"}</dd>
            </div>
            <div>
              <dt>Home address</dt>
              <dd>
                {hasHomeAddress(member.homeAddress)
                  ? formatHomeAddress(member.homeAddress)
                  : "—"}
              </dd>
            </div>
          </dl>
        </section>

        <section className="panel settings-panel">
          <div className="panel-head">
            <h2>Employment &amp; pay</h2>
            <p>Paid-crew payroll stubs for office — not customer billing.</p>
          </div>
          <dl className="detail-dl">
            <div>
              <dt>Employee ID</dt>
              <dd>{member.employeeId.trim() || "—"}</dd>
            </div>
            <div>
              <dt>Type</dt>
              <dd>{EMPLOYMENT_TYPE_LABELS[member.employmentType]}</dd>
            </div>
            <div>
              <dt>Status</dt>
              <dd>{EMPLOYMENT_STATUS_LABELS[member.employmentStatus]}</dd>
            </div>
            <div>
              <dt>Hire date</dt>
              <dd>{member.hireDate || "—"}</dd>
            </div>
            {canSeePay ? (
              <>
                <div>
                  <dt>Pay</dt>
                  <dd>{formatPay(member)}</dd>
                </div>
                <div>
                  <dt>Pay notes</dt>
                  <dd>{member.payNotes.trim() || "—"}</dd>
                </div>
              </>
            ) : null}
          </dl>
        </section>
      </div>

      <section className="panel settings-panel">
        <div className="panel-head">
          <h2>Skills &amp; trades</h2>
          <p>
            Vertical-agnostic capabilities for dispatch matching across
            commercial and residential work.
          </p>
        </div>
        {member.skills.length === 0 ? (
          <p className="body-copy">No skills tagged yet.</p>
        ) : (
          <div className="chip-row">
            {member.skills.map((skill) => (
              <span key={skill} className="chip is-selected">
                {skill}
              </span>
            ))}
          </div>
        )}
      </section>

      <section className="panel settings-panel">
        <div className="panel-head panel-head-spread">
          <div>
            <h2>Certifications &amp; licenses</h2>
            <p>Credential stubs — renewals and COIs for field compliance.</p>
          </div>
        </div>
        {member.credentials.length === 0 ? (
          <p className="body-copy">No credentials on file.</p>
        ) : (
          <div className="stack-list">
            {member.credentials.map((cred) => (
              <div key={cred.id} className="stack-item property-card">
                <div>
                  <p className="link-title">
                    {cred.name || "Untitled credential"}
                    {cred.expires ? (
                      <span className="badge">Exp {cred.expires}</span>
                    ) : null}
                  </p>
                  <p className="link-sub">
                    {[cred.number || null, cred.details || null]
                      .filter(Boolean)
                      .join(" · ") || "No number / notes"}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="member-detail-grid">
        <section className="panel settings-panel">
          <div className="panel-head">
            <h2>Schedule preferences</h2>
            <p>Availability stub until the day board assigns real capacity.</p>
          </div>
          <dl className="detail-dl">
            <div>
              <dt>Preferred shift</dt>
              <dd>{SHIFT_LABELS[member.preferredShift]}</dd>
            </div>
            <div>
              <dt>Work days</dt>
              <dd>{workDaysLabel(member.availabilityDays)}</dd>
            </div>
            <div>
              <dt>Max jobs / day</dt>
              <dd>
                {member.maxJobsPerDay != null ? member.maxJobsPerDay : "—"}
              </dd>
            </div>
          </dl>
        </section>

        <section className="panel settings-panel">
          <div className="panel-head">
            <h2>Vehicle &amp; equipment</h2>
            <p>Van / kit notes for route starts — commercial or residential.</p>
          </div>
          <dl className="detail-dl">
            <div>
              <dt>Vehicle</dt>
              <dd>{member.vehicleLabel.trim() || "—"}</dd>
            </div>
            <div>
              <dt>Equipment notes</dt>
              <dd>{member.equipmentNotes.trim() || "—"}</dd>
            </div>
          </dl>
        </section>
      </div>

      <div className="member-detail-grid">
        <section className="panel settings-panel">
          <div className="panel-head">
            <h2>Emergency contact</h2>
            <p>Office-only — never shown to customers.</p>
          </div>
          <dl className="detail-dl">
            <div>
              <dt>Name</dt>
              <dd>{member.emergencyName.trim() || "—"}</dd>
            </div>
            <div>
              <dt>Phone</dt>
              <dd>{member.emergencyPhone.trim() || "—"}</dd>
            </div>
            <div>
              <dt>Relation</dt>
              <dd>{member.emergencyRelation.trim() || "—"}</dd>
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
            Full matrix on{" "}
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
          <h2>Activity &amp; history</h2>
          <p>
            Invite, role, crew, and visit stubs — fills in as the job loop
            ships.
          </p>
        </div>
        {activity.length === 0 ? (
          <p className="body-copy">No activity yet.</p>
        ) : (
          <ul className="activity-list">
            {activity.map((item) => (
              <li key={item.id} className="activity-row">
                <span className="status-badge status-role">
                  {activityKindLabel(item.kind)}
                </span>
                <div>
                  <p className="link-title">{item.summary}</p>
                  <p className="link-sub">
                    {formatShortDate(item.at)} ·{" "}
                    {new Intl.DateTimeFormat("en-US", {
                      hour: "numeric",
                      minute: "2-digit",
                      timeZone: "America/Los_Angeles",
                    }).format(new Date(item.at))}{" "}
                    PT
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="panel settings-panel">
        <div className="panel-head">
          <h2>Office notes</h2>
          <p>Vertical-agnostic context for dispatch.</p>
        </div>
        <p className="body-copy">{member.notes.trim() || "No notes yet."}</p>
      </section>

      {!isOwner && canManageTeam ? (
        <section className="panel settings-panel danger-panel">
          <div className="panel-head">
            <h2>Danger zone</h2>
            <p>
              Deactivate pauses access. Remove deletes the roster row (history
              stubs stay local until jobs ship).
            </p>
          </div>
          <div className="hero-actions">
            {member.status === "active" ? (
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
                  void deactivateMember(member.id).then((result) => {
                    flash(result.error || "Member deactivated");
                  });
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
                void removeMember(member.id).then((result) => {
                  if (result.error) {
                    flash(result.error);
                    return;
                  }
                  flash("Member removed");
                  router.push("/team");
                });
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
          </p>
        </section>
      )}
    </div>
  );
}
