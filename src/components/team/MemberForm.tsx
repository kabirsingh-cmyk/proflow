"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ChangeEvent,
  FormEvent,
  useMemo,
  useState,
  useSyncExternalStore,
  useTransition,
} from "react";
import {
  BUILT_IN_ROLES,
  getServerTeamSnapshot,
  getTeamSnapshot,
  memberDisplayName,
  memberInitials,
  removeMember,
  roleOf,
  setMemberStatus,
  subscribeTeam,
  upsertMember,
  type BuiltInRoleId,
  type Crew,
  type TeamMember,
} from "@/lib/team";

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export function MemberForm({ memberId }: { memberId: string }) {
  const state = useSyncExternalStore(
    subscribeTeam,
    getTeamSnapshot,
    getServerTeamSnapshot,
  );
  const existing = useMemo(
    () => state.members.find((item) => item.id === memberId) ?? null,
    [state.members, memberId],
  );

  if (!existing) {
    return (
      <div className="profile-page settings-page is-ready">
        <section className="panel settings-panel empty-state">
          <h2>Member not found</h2>
          <Link href="/team" className="btn btn-primary">
            Back to team
          </Link>
        </section>
      </div>
    );
  }

  return (
    <MemberFormEditor
      key={`${existing.id}:${existing.updatedAt}`}
      initial={existing}
      crews={state.crews}
    />
  );
}

function MemberFormEditor({
  initial,
  crews,
}: {
  initial: TeamMember;
  crews: Crew[];
}) {
  const router = useRouter();
  const [draft, setDraft] = useState(initial);
  const [toast, setToast] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const isOwner = initial.roleId === "owner";
  const inviteRoles = BUILT_IN_ROLES.filter((role) =>
    isOwner ? true : role.id !== "owner",
  );

  function flash(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(null), 2200);
  }

  function toggleCrew(crewId: string) {
    setDraft((current) => ({
      ...current,
      crewIds: current.crewIds.includes(crewId)
        ? current.crewIds.filter((id) => id !== crewId)
        : [...current.crewIds, crewId],
    }));
  }

  async function onPhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const dataUrl = await readFileAsDataUrl(file);
    setDraft((current) => ({ ...current, photoDataUrl: dataUrl }));
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!draft.email.trim()) {
      flash("Email is required");
      return;
    }
    startTransition(() => {
      upsertMember({
        ...draft,
        fullName: draft.fullName.trim(),
        title: draft.title.trim(),
        homeAddress: {
          line1: draft.homeAddress.line1.trim(),
          city: draft.homeAddress.city.trim(),
          state: draft.homeAddress.state.trim(),
          zip: draft.homeAddress.zip.trim(),
        },
      });
      router.push(`/team/members/${draft.id}`);
    });
  }

  return (
    <div className="profile-page settings-page is-ready">
      {toast ? <div className="toast">{toast}</div> : null}

      <section className="hero-band">
        <div>
          <p className="section-kicker">
            <Link href={`/team/members/${initial.id}`} className="text-link">
              {memberDisplayName(initial)}
            </Link>
          </p>
          <h1 className="page-title">Edit member</h1>
          <p className="page-lede">
            Identity, contact, role, crews, and SMS consent — ProBase join
            fields plus office controls.
          </p>
        </div>
      </section>

      <section className="panel settings-panel">
        <form className="invite-form" onSubmit={onSubmit}>
          <div className="member-photo-row">
            <div className="member-avatar member-avatar-lg" aria-hidden="true">
              {draft.photoDataUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={draft.photoDataUrl} alt="" />
              ) : (
                <span>{memberInitials(draft)}</span>
              )}
            </div>
            <div className="hero-actions">
              <label className="btn btn-ghost file-btn">
                Upload photo
                <input
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={onPhoto}
                />
              </label>
              {draft.photoDataUrl ? (
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() =>
                    setDraft((current) => ({ ...current, photoDataUrl: null }))
                  }
                >
                  Remove
                </button>
              ) : null}
            </div>
          </div>

          <div className="form-grid-2">
            <label className="field">
              <span className="field-label">Full name</span>
              <input
                className="field-control"
                value={draft.fullName}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    fullName: event.target.value,
                  }))
                }
              />
            </label>
            <label className="field">
              <span className="field-label">Title</span>
              <input
                className="field-control"
                value={draft.title}
                placeholder="Lead tech, Dispatcher…"
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    title: event.target.value,
                  }))
                }
              />
            </label>
          </div>

          <div className="form-grid-2">
            <label className="field">
              <span className="field-label">Email</span>
              <input
                className="field-control"
                type="email"
                required
                value={draft.email}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    email: event.target.value,
                  }))
                }
              />
            </label>
            <label className="field">
              <span className="field-label">Phone</span>
              <input
                className="field-control"
                value={draft.phone}
                placeholder="(415) 555-0100"
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    phone: event.target.value,
                  }))
                }
              />
            </label>
          </div>

          <label className="field">
            <span className="field-label">Home address</span>
            <input
              className="field-control"
              value={draft.homeAddress.line1}
              placeholder="Street"
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  homeAddress: {
                    ...current.homeAddress,
                    line1: event.target.value,
                  },
                }))
              }
            />
          </label>
          <div className="form-grid-3">
            <label className="field">
              <span className="field-label">City</span>
              <input
                className="field-control"
                value={draft.homeAddress.city}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    homeAddress: {
                      ...current.homeAddress,
                      city: event.target.value,
                    },
                  }))
                }
              />
            </label>
            <label className="field">
              <span className="field-label">State</span>
              <input
                className="field-control"
                value={draft.homeAddress.state}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    homeAddress: {
                      ...current.homeAddress,
                      state: event.target.value,
                    },
                  }))
                }
              />
            </label>
            <label className="field">
              <span className="field-label">ZIP</span>
              <input
                className="field-control"
                value={draft.homeAddress.zip}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    homeAddress: {
                      ...current.homeAddress,
                      zip: event.target.value,
                    },
                  }))
                }
              />
            </label>
          </div>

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

          <div className="toggle-row">
            <div>
              <p className="toggle-label">SMS appointment updates</p>
              <p className="toggle-desc">
                Matches ProBase join consent — stubs delivery until messaging
                ships.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={draft.smsOptIn}
              className={`toggle${draft.smsOptIn ? " is-on" : ""}`}
              onClick={() =>
                setDraft((current) => ({
                  ...current,
                  smsOptIn: !current.smsOptIn,
                }))
              }
            >
              <span className="toggle-knob">{draft.smsOptIn ? "✓" : "✕"}</span>
            </button>
          </div>

          <label className="field">
            <span className="field-label">Office notes</span>
            <textarea
              className="field-control"
              rows={3}
              value={draft.notes}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  notes: event.target.value,
                }))
              }
            />
          </label>

          <div className="hero-actions">
            <button
              type="submit"
              className="btn btn-primary"
              disabled={isPending}
            >
              Save member
            </button>
            <Link href={`/team/members/${initial.id}`} className="btn btn-ghost">
              Cancel
            </Link>
          </div>
        </form>
      </section>

      {!isOwner ? (
        <section className="panel settings-panel danger-panel">
          <div className="panel-head">
            <h2>Account actions</h2>
            <p>Deactivate keeps the record; remove deletes the roster row.</p>
          </div>
          <div className="hero-actions">
            {initial.status === "active" ? (
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  if (
                    !window.confirm(
                      `Deactivate ${memberDisplayName(initial)}?`,
                    )
                  ) {
                    return;
                  }
                  setMemberStatus(initial.id, "deactivated");
                  router.push(`/team/members/${initial.id}`);
                }}
              >
                Deactivate member
              </button>
            ) : null}
            {initial.status === "deactivated" ? (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setMemberStatus(initial.id, "active");
                  flash("Member reactivated");
                }}
              >
                Reactivate member
              </button>
            ) : null}
            <button
              type="button"
              className="btn btn-ghost danger-text"
              onClick={() => {
                if (
                  !window.confirm(
                    `Remove ${memberDisplayName(initial)} from the team?`,
                  )
                ) {
                  return;
                }
                removeMember(initial.id);
                router.push("/team");
              }}
            >
              Remove from team
            </button>
          </div>
        </section>
      ) : null}
    </div>
  );
}
