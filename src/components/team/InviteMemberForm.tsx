"use client";

import { FormEvent, useState, useTransition } from "react";
import { InvitePokePanel } from "@/components/team/InvitePokePanel";
import {
  BUILT_IN_ROLES,
  emptyMember,
  inviteMember,
  type BuiltInRoleId,
  type Crew,
} from "@/lib/team";

export function InviteMemberForm({
  crews,
  onClose,
}: {
  crews: Crew[];
  onClose: () => void;
}) {
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [roleId, setRoleId] = useState<BuiltInRoleId>("crew_standard");
  const [crewIds, setCrewIds] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [inviteUrl, setInviteUrl] = useState<string | null>(null);
  const [membershipRole, setMembershipRole] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [memberId, setMemberId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const inviteRoles = BUILT_IN_ROLES.filter((role) => role.id !== "owner");

  function toggleCrew(crewId: string) {
    setCrewIds((current) =>
      current.includes(crewId)
        ? current.filter((id) => id !== crewId)
        : [...current, crewId],
    );
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!email.trim()) {
      setError("Email is required");
      return;
    }
    setError(null);
    startTransition(async () => {
      const result = await inviteMember({
        email,
        fullName,
        roleId,
        crewIds,
      });
      if (result.error && !result.inviteUrl) {
        setError(result.error);
        return;
      }
      setMembershipRole(result.membershipRole);
      setInviteUrl(result.inviteUrl);
      setExpiresAt(result.expiresAt);
      const pending = result.state.members.find(
        (item) =>
          item.status === "pending" &&
          item.email === email.trim().toLowerCase(),
      );
      setMemberId(pending?.id ?? null);
      if (result.error) setError(result.error);
    });
  }

  if (inviteUrl && memberId) {
    const pokeMember = emptyMember({
      id: memberId,
      email: email.trim().toLowerCase(),
      fullName: fullName.trim(),
      roleId,
      status: "pending",
      crewIds,
      invitedAt: new Date().toISOString(),
    });
    return (
      <div className="modal-backdrop" role="presentation" onClick={onClose}>
        <div
          className="modal-panel invite-ready-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="invite-title"
          onClick={(event) => event.stopPropagation()}
        >
          {toast ? <div className="toast">{toast}</div> : null}
          <div className="panel-head panel-head-spread">
            <div>
              <h2 id="invite-title">Invite ready</h2>
              <p>
                Membership invite created
                {membershipRole ? ` as ${membershipRole}` : ""}. Share the link
                or open an email draft. Live Resend FROM is still pending —
                mail draft works now.
              </p>
            </div>
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Close
            </button>
          </div>
          <InvitePokePanel
            member={pokeMember}
            initialInviteUrl={inviteUrl}
            initialMembershipRole={membershipRole}
            initialExpiresAt={expiresAt}
            onToast={(message) => {
              setToast(message);
              window.setTimeout(() => setToast(null), 2200);
            }}
          />
          {error ? (
            <p
              className={
                /live workspace|deferred|resend|pending/i.test(error)
                  ? "field-hint"
                  : "form-error"
              }
            >
              {error}
            </p>
          ) : null}
          <div className="hero-actions" style={{ marginTop: "1rem" }}>
            <button type="button" className="btn btn-primary" onClick={onClose}>
              Done
            </button>
          </div>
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
        aria-labelledby="invite-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="panel-head panel-head-spread">
          <div>
            <h2 id="invite-title">Invite team member</h2>
            <p>
              Invite-first path: creates a pending roster row and a signup
              link. Prefer Add technician when you need them on the schedule
              before they accept. Membership role maps from the team role you
              pick (admin / office / tech).
            </p>
          </div>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Close
          </button>
        </div>

        <form className="invite-form" onSubmit={onSubmit}>
          <label className="field">
            <span className="field-label">Email</span>
            <input
              className="field-control"
              type="email"
              required
              value={email}
              placeholder="tech@yourcompany.com"
              onChange={(event) => setEmail(event.target.value)}
            />
          </label>
          <label className="field">
            <span className="field-label">Full name</span>
            <input
              className="field-control"
              value={fullName}
              placeholder="Optional — they can set it later"
              onChange={(event) => setFullName(event.target.value)}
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
              Optional now — you can assign crews after they join.
            </span>
          </div>
          {error ? <p className="form-error">{error}</p> : null}
          <div className="hero-actions">
            <button type="submit" className="btn btn-primary" disabled={isPending}>
              {isPending ? "Creating invite…" : "Create invite"}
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
