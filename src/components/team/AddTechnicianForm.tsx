"use client";

import Link from "next/link";
import { FormEvent, useState, useTransition } from "react";
import { useCan } from "@/components/auth/RoleGate";
import { InvitePokePanel } from "@/components/team/InvitePokePanel";
import {
  BUILT_IN_ROLES,
  addTechnician,
  refreshInvite,
  type BuiltInRoleId,
  type Crew,
  type TeamMember,
} from "@/lib/team";

const FIELD_ROLES = BUILT_IN_ROLES.filter(
  (role) => role.id !== "owner" && role.id !== "admin",
);

export function AddTechnicianForm({
  crews,
  onClose,
}: {
  crews: Crew[];
  onClose: () => void;
}) {
  const canInvite = useCan("action.inviteMembers");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [title, setTitle] = useState("");
  const [roleId, setRoleId] = useState<BuiltInRoleId>("crew_standard");
  const [crewIds, setCrewIds] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [member, setMember] = useState<TeamMember | null>(null);
  const [inviteUrl, setInviteUrl] = useState<string | null>(null);
  const [membershipRole, setMembershipRole] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [invitePending, startInvite] = useTransition();

  function toggleCrew(crewId: string) {
    setCrewIds((current) =>
      current.includes(crewId)
        ? current.filter((id) => id !== crewId)
        : [...current, crewId],
    );
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    startTransition(() => {
      const result = addTechnician({
        fullName,
        email,
        phone,
        title,
        roleId,
        crewIds,
      });
      if (result.error) {
        setError(result.error);
        return;
      }
      setMember(result.member);
    });
  }

  function onSendInvite() {
    if (!member) return;
    if (!member.email.trim()) {
      setInviteError("Add an email on this person before sending an invite");
      return;
    }
    setInviteError(null);
    startInvite(async () => {
      const result = await refreshInvite(member.id);
      if (result.inviteUrl) {
        setInviteUrl(result.inviteUrl);
        setMembershipRole(result.membershipRole);
        setExpiresAt(result.expiresAt);
        setMember(
          result.state.members.find((item) => item.id === member.id) ?? member,
        );
      }
      if (result.error && !result.inviteUrl) {
        setInviteError(result.error);
      } else if (result.error) {
        setInviteError(result.error);
      }
    });
  }

  if (member && inviteUrl) {
    return (
      <div className="modal-backdrop" role="presentation" onClick={onClose}>
        <div
          className="modal-panel invite-ready-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-tech-title"
          onClick={(event) => event.stopPropagation()}
        >
          {toast ? <div className="toast">{toast}</div> : null}
          <div className="panel-head panel-head-spread">
            <div>
              <h2 id="add-tech-title">Confirm link ready</h2>
              <p>
                {member.fullName} is on the roster and schedulable. Share this
                link so they can activate their account
                {membershipRole ? ` as ${membershipRole}` : ""}.
              </p>
            </div>
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Close
            </button>
          </div>
          <InvitePokePanel
            member={member}
            initialInviteUrl={inviteUrl}
            initialMembershipRole={membershipRole}
            initialExpiresAt={expiresAt}
            onToast={(message) => {
              setToast(message);
              window.setTimeout(() => setToast(null), 2200);
            }}
          />
          {inviteError ? (
            <p
              className={
                /live workspace|deferred|resend|pending/i.test(inviteError)
                  ? "field-hint"
                  : "form-error"
              }
            >
              {inviteError}
            </p>
          ) : null}
          <div className="hero-actions" style={{ marginTop: "1rem" }}>
            <Link
              href={`/team/members/${member.id}`}
              className="btn btn-primary"
              onClick={onClose}
            >
              View person
            </Link>
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Done
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (member) {
    return (
      <div className="modal-backdrop" role="presentation" onClick={onClose}>
        <div
          className="modal-panel"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-tech-title"
          onClick={(event) => event.stopPropagation()}
        >
          <div className="panel-head panel-head-spread">
            <div>
              <h2 id="add-tech-title">Technician added</h2>
              <p>
                {member.fullName} is on the roster and available for schedule /
                dispatch. Send a confirm link when they should sign in — that
                step is optional.
              </p>
            </div>
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Close
            </button>
          </div>
          {inviteError ? <p className="form-error">{inviteError}</p> : null}
          <div className="hero-actions">
            {canInvite ? (
              <button
                type="button"
                className="btn btn-primary"
                disabled={invitePending || !member.email.trim()}
                title={
                  member.email.trim()
                    ? "Mint invite / confirm link"
                    : "Add an email on their profile first"
                }
                onClick={onSendInvite}
              >
                {invitePending ? "Creating link…" : "Send invite / confirm link"}
              </button>
            ) : (
              <span className="edit-pill">
                Ask an admin to send their confirm link
              </span>
            )}
            <Link
              href={`/team/members/${member.id}`}
              className="btn btn-ghost"
              onClick={onClose}
            >
              View person
            </Link>
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Done
            </button>
          </div>
          {canInvite && !member.email.trim() ? (
            <p className="field-hint" style={{ marginTop: "0.75rem" }}>
              No email yet — edit the person to add one, then send the confirm
              link from their profile.
            </p>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <div
        className="modal-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-tech-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="panel-head panel-head-spread">
          <div>
            <h2 id="add-tech-title">Add technician</h2>
            <p>
              Creates a person on the roster for scheduling and dispatch. You
              can send an invite / confirm link afterward — they do not need to
              accept before you assign work.
            </p>
          </div>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Close
          </button>
        </div>

        <form className="invite-form" onSubmit={onSubmit}>
          <label className="field">
            <span className="field-label">Full name</span>
            <input
              className="field-control"
              required
              value={fullName}
              placeholder="Jordan Lee"
              onChange={(event) => setFullName(event.target.value)}
            />
          </label>
          <label className="field">
            <span className="field-label">Email</span>
            <input
              className="field-control"
              type="email"
              value={email}
              placeholder="Optional — needed to send confirm link"
              onChange={(event) => setEmail(event.target.value)}
            />
          </label>
          <label className="field">
            <span className="field-label">Phone</span>
            <input
              className="field-control"
              type="tel"
              value={phone}
              placeholder="Optional"
              onChange={(event) => setPhone(event.target.value)}
            />
          </label>
          <label className="field">
            <span className="field-label">Title</span>
            <input
              className="field-control"
              value={title}
              placeholder="Optional — Lead tech, Installer…"
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>
          <label className="field">
            <span className="field-label">Role</span>
            <select
              className="field-control"
              value={roleId}
              onChange={(event) =>
                setRoleId(event.target.value as BuiltInRoleId)
              }
            >
              {FIELD_ROLES.map((role) => (
                <option key={role.id} value={role.id}>
                  {role.name}
                </option>
              ))}
            </select>
            <span className="field-hint">
              Defaults to field tech (Crew Member · Standard). Crews are groups
              of people — assign after or now.
            </span>
          </label>
          <div className="field">
            <span className="field-label">Crews</span>
            <div className="chip-row">
              {crews.map((crew) => (
                <button
                  key={crew.id}
                  type="button"
                  className={`chip${crewIds.includes(crew.id) ? " is-selected" : ""}`}
                  onClick={() => toggleCrew(crew.id)}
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
            <span className="field-hint">
              Optional — crews are built from people already on the roster.
            </span>
          </div>
          {error ? <p className="form-error">{error}</p> : null}
          <div className="hero-actions">
            <button
              type="submit"
              className="btn btn-primary"
              disabled={isPending}
            >
              {isPending ? "Adding…" : "Add technician"}
            </button>
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Cancel
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
