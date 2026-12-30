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
import { useCan, useMembershipRole } from "@/components/auth/RoleGate";
import { TagsEditor } from "@/components/customers/TagsEditor";
import { WorkspaceBootStatus } from "@/components/workspace/WorkspaceBootStatus";
import {
  getServerWorkspaceState,
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";
import {
  BUILT_IN_ROLES,
  emptyCredential,
  formatPhone,
  formatPay,
  getServerTeamSnapshot,
  getTeamSnapshot,
  memberDisplayName,
  memberInitials,
  deactivateMember,
  reactivateMember,
  removeMember,
  roleChoicesForActor,
  roleOf,
  saveMember,
  SKILL_SUGGESTIONS,
  subscribeTeam,
  uniqueSkills,
  type BuiltInRoleId,
  type Crew,
  type EmploymentStatus,
  type EmploymentType,
  type MemberCredential,
  type PayType,
  type PreferredContact,
  type PreferredShift,
  type TeamMember,
  type WorkDay,
} from "@/lib/team";

const DAY_OPTIONS: { value: WorkDay; label: string }[] = [
  { value: 0, label: "S" },
  { value: 1, label: "M" },
  { value: 2, label: "T" },
  { value: 3, label: "W" },
  { value: 4, label: "T" },
  { value: 5, label: "F" },
  { value: 6, label: "S" },
];

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function dollarsToCents(raw: string): number | null {
  const cleaned = raw.replace(/[^0-9.]/g, "");
  if (!cleaned) return null;
  const value = Number.parseFloat(cleaned);
  if (Number.isNaN(value)) return null;
  return Math.round(value * 100);
}

function centsToDollars(cents: number | null): string {
  if (cents == null) return "";
  return (cents / 100).toFixed(cents % 100 === 0 ? 0 : 2);
}

export function MemberForm({ memberId }: { memberId: string }) {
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
  const existing = useMemo(
    () => state.members.find((item) => item.id === memberId) ?? null,
    [state.members, memberId],
  );

  // Mount the editor only after the real member is loaded. The editor copies
  // `initial` into state once.
  if (!workspace.ready) {
    return (
      <div className="profile-page settings-page">
        <section className="panel settings-panel">
          <WorkspaceBootStatus loadingLabel="Loading member…" />
        </section>
      </div>
    );
  }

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
  const [payDollars, setPayDollars] = useState(
    centsToDollars(initial.payRateCents),
  );
  const [toast, setToast] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const isOwner = initial.roleId === "owner";
  const emailRequired =
    Boolean(initial.authUserId) ||
    initial.status === "pending" ||
    Boolean(initial.invitedAt);
  const canEditPay = useCan("action.editPayRates");
  const canInvite = useCan("action.inviteMembers");
  const actorRole = useMembershipRole();
  const inviteRoles = BUILT_IN_ROLES.filter((role) =>
    roleChoicesForActor(initial.roleId, actorRole).includes(role.id),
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

  function toggleDay(day: WorkDay) {
    setDraft((current) => ({
      ...current,
      availabilityDays: current.availabilityDays.includes(day)
        ? current.availabilityDays.filter((item) => item !== day)
        : [...current.availabilityDays, day].sort((a, b) => a - b),
    }));
  }

  function updateCredential(
    credentialId: string,
    patch: Partial<MemberCredential>,
  ) {
    setDraft((current) => ({
      ...current,
      credentials: current.credentials.map((cred) =>
        cred.id === credentialId ? { ...cred, ...patch } : cred,
      ),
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
    if (emailRequired && !draft.email.trim()) {
      flash("Email is required");
      return;
    }
    startTransition(() => {
      void saveMember({
        ...draft,
        fullName: draft.fullName.trim(),
        title: draft.title.trim(),
        phone: formatPhone(draft.phone),
        secondaryPhone: formatPhone(draft.secondaryPhone),
        emergencyPhone: formatPhone(draft.emergencyPhone),
        skills: uniqueSkills(draft.skills),
        payType: canEditPay ? draft.payType : initial.payType,
        payRateCents: canEditPay
          ? dollarsToCents(payDollars)
          : initial.payRateCents,
        payNotes: canEditPay ? draft.payNotes : initial.payNotes,
        homeAddress: {
          line1: draft.homeAddress.line1.trim(),
          city: draft.homeAddress.city.trim(),
          state: draft.homeAddress.state.trim(),
          zip: draft.homeAddress.zip.trim(),
        },
        credentials: draft.credentials.filter(
          (cred) =>
            cred.name.trim() ||
            cred.number.trim() ||
            cred.expires.trim() ||
            cred.details.trim(),
        ),
      }).then((result) => {
        if (result.error) {
          flash(result.error);
          return;
        }
        if (result.inviteUrl) {
          flash(`Invite ready — ${result.inviteUrl}`);
        } else if (
          initial.status === "deactivated" &&
          initial.authUserId &&
          (initial.email.trim().toLowerCase() !== draft.email.trim().toLowerCase() ||
            initial.roleId !== draft.roleId)
        ) {
          flash("Press Reactivate for a new link.");
        }
        router.push(`/team/members/${draft.id}`);
      });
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
        </div>
      </section>

      <form className="member-edit-stack" onSubmit={onSubmit}>
        <section className="panel settings-panel">
          <div className="panel-head">
            <h2>Identity</h2>
          </div>
          <div className="invite-form">
            <div className="member-photo-row">
              <div
                className="member-avatar member-avatar-lg"
                aria-hidden="true"
              >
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
                      setDraft((current) => ({
                        ...current,
                        photoDataUrl: null,
                      }))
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
                <span className="field-label">Employee ID</span>
                <input
                  className="field-control"
                  value={draft.employeeId}
                  placeholder="PF-014"
                  onChange={(event) =>
                    setDraft((current) => ({
                      ...current,
                      employeeId: event.target.value,
                    }))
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
            </div>
          </div>
        </section>

        <section className="panel settings-panel">
          <div className="panel-head">
            <h2>Contact</h2>
          </div>
          <div className="invite-form">
            <div className="form-grid-2">
              <label className="field">
                <span className="field-label">Email</span>
                <input
                  className="field-control"
                  type="email"
                  required={emailRequired}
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
                <span className="field-label">Preferred contact</span>
                <select
                  className="field-control"
                  value={draft.preferredContact}
                  onChange={(event) =>
                    setDraft((current) => ({
                      ...current,
                      preferredContact: event.target
                        .value as PreferredContact,
                    }))
                  }
                >
                  <option value="call">Calls</option>
                  <option value="text">Texts</option>
                  <option value="email">Email</option>
                </select>
              </label>
            </div>
            <div className="form-grid-2">
              <label className="field">
                <span className="field-label">Mobile</span>
                <input
                  className="field-control"
                  value={draft.phone}
                  onChange={(event) =>
                    setDraft((current) => ({
                      ...current,
                      phone: event.target.value,
                    }))
                  }
                />
              </label>
              <label className="field">
                <span className="field-label">Secondary phone</span>
                <input
                  className="field-control"
                  value={draft.secondaryPhone}
                  onChange={(event) =>
                    setDraft((current) => ({
                      ...current,
                      secondaryPhone: event.target.value,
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
            <div className="toggle-row">
              <div>
                <p className="toggle-label">SMS appointment updates</p>
                <p className="toggle-desc">Join-flow consent stub.</p>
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
                <span className="toggle-knob">
                  {draft.smsOptIn ? "✓" : "✕"}
                </span>
              </button>
            </div>
          </div>
        </section>

        <section className="panel settings-panel">
          <div className="panel-head">
            <h2>Employment &amp; pay</h2>
          </div>
          <div className="invite-form">
            <div className="form-grid-2">
              <label className="field">
                <span className="field-label">Employment type</span>
                <select
                  className="field-control"
                  value={draft.employmentType}
                  onChange={(event) =>
                    setDraft((current) => ({
                      ...current,
                      employmentType: event.target.value as EmploymentType,
                    }))
                  }
                >
                  <option value="w2">W-2 employee</option>
                  <option value="1099">1099 contractor</option>
                  <option value="owner">Owner</option>
                  <option value="other">Other</option>
                </select>
              </label>
              <label className="field">
                <span className="field-label">Employment status</span>
                <select
                  className="field-control"
                  value={draft.employmentStatus}
                  onChange={(event) =>
                    setDraft((current) => ({
                      ...current,
                      employmentStatus: event.target
                        .value as EmploymentStatus,
                    }))
                  }
                >
                  <option value="full_time">Full-time</option>
                  <option value="part_time">Part-time</option>
                  <option value="seasonal">Seasonal</option>
                  <option value="on_call">On-call</option>
                </select>
              </label>
            </div>
            <div className="form-grid-3">
              <label className="field">
                <span className="field-label">Hire date</span>
                <input
                  className="field-control"
                  type="date"
                  value={draft.hireDate ?? ""}
                  onChange={(event) =>
                    setDraft((current) => ({
                      ...current,
                      hireDate: event.target.value || null,
                    }))
                  }
                />
              </label>
              {canEditPay ? (
                <>
                  <label className="field">
                    <span className="field-label">Pay type</span>
                    <select
                      className="field-control"
                      value={draft.payType}
                      onChange={(event) =>
                        setDraft((current) => ({
                          ...current,
                          payType: event.target.value as PayType,
                        }))
                      }
                    >
                      <option value="hourly">Hourly</option>
                      <option value="salary">Salary</option>
                      <option value="piece">Piece / job</option>
                      <option value="none">Not tracked</option>
                    </select>
                  </label>
                  <label className="field">
                    <span className="field-label">Rate ($)</span>
                    <input
                      className="field-control"
                      value={payDollars}
                      placeholder={
                        draft.payType === "salary" ? "92000" : "42.50"
                      }
                      onChange={(event) => setPayDollars(event.target.value)}
                    />
                  </label>
                </>
              ) : (
                <label className="field">
                  <span className="field-label">Pay</span>
                  <input
                    className="field-control"
                    value={formatPay(draft)}
                    readOnly
                    disabled
                  />
                </label>
              )}
            </div>
            {canEditPay ? (
              <label className="field">
                <span className="field-label">Pay notes</span>
                <input
                  className="field-control"
                  value={draft.payNotes}
                  onChange={(event) =>
                    setDraft((current) => ({
                      ...current,
                      payNotes: event.target.value,
                    }))
                  }
                />
              </label>
            ) : (
              <p className="body-copy" style={{ margin: "0.5rem 0 0" }}>
                Pay rates are owner/admin only.
              </p>
            )}
          </div>
        </section>

        <section className="panel settings-panel">
          <div className="panel-head">
            <h2>Skills &amp; trades</h2>
          </div>
          <TagsEditor
            tags={draft.skills}
            suggestions={[...SKILL_SUGGESTIONS]}
            placeholder="Add a skill or trade"
            onChange={(skills) =>
              setDraft((current) => ({ ...current, skills }))
            }
          />
        </section>

        <section className="panel settings-panel">
          <div className="panel-head panel-head-spread">
            <div>
              <h2>Certifications &amp; licenses</h2>
            </div>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() =>
                setDraft((current) => ({
                  ...current,
                  credentials: [...current.credentials, emptyCredential()],
                }))
              }
            >
              Add credential
            </button>
          </div>
          {draft.credentials.length === 0 ? (
            <p className="body-copy">No credentials yet.</p>
          ) : (
            <div className="cred-editor-list">
              {draft.credentials.map((cred) => (
                <div key={cred.id} className="cred-editor-card">
                  <div className="form-grid-2">
                    <label className="field">
                      <span className="field-label">Name</span>
                      <input
                        className="field-control"
                        value={cred.name}
                        onChange={(event) =>
                          updateCredential(cred.id, {
                            name: event.target.value,
                          })
                        }
                      />
                    </label>
                    <label className="field">
                      <span className="field-label">Number</span>
                      <input
                        className="field-control"
                        value={cred.number}
                        onChange={(event) =>
                          updateCredential(cred.id, {
                            number: event.target.value,
                          })
                        }
                      />
                    </label>
                  </div>
                  <div className="form-grid-2">
                    <label className="field">
                      <span className="field-label">Expires</span>
                      <input
                        className="field-control"
                        type="date"
                        value={cred.expires}
                        onChange={(event) =>
                          updateCredential(cred.id, {
                            expires: event.target.value,
                          })
                        }
                      />
                    </label>
                    <label className="field">
                      <span className="field-label">Details</span>
                      <input
                        className="field-control"
                        value={cred.details}
                        onChange={(event) =>
                          updateCredential(cred.id, {
                            details: event.target.value,
                          })
                        }
                      />
                    </label>
                  </div>
                  <button
                    type="button"
                    className="text-link danger-text"
                    onClick={() =>
                      setDraft((current) => ({
                        ...current,
                        credentials: current.credentials.filter(
                          (item) => item.id !== cred.id,
                        ),
                      }))
                    }
                  >
                    Remove credential
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="panel settings-panel">
          <div className="panel-head">
            <h2>Schedule preferences</h2>
          </div>
          <div className="invite-form">
            <div className="form-grid-2">
              <label className="field">
                <span className="field-label">Preferred shift</span>
                <select
                  className="field-control"
                  value={draft.preferredShift}
                  onChange={(event) =>
                    setDraft((current) => ({
                      ...current,
                      preferredShift: event.target.value as PreferredShift,
                    }))
                  }
                >
                  <option value="morning">Morning</option>
                  <option value="day">Day</option>
                  <option value="evening">Evening</option>
                  <option value="flexible">Flexible</option>
                </select>
              </label>
              <label className="field">
                <span className="field-label">Max jobs / day</span>
                <input
                  className="field-control"
                  type="number"
                  min={0}
                  value={draft.maxJobsPerDay ?? ""}
                  onChange={(event) =>
                    setDraft((current) => ({
                      ...current,
                      maxJobsPerDay: event.target.value
                        ? Number(event.target.value)
                        : null,
                    }))
                  }
                />
              </label>
            </div>
            <div className="field">
              <span className="field-label">Available days</span>
              <div className="chip-row">
                {DAY_OPTIONS.map((day, index) => (
                  <button
                    key={`${day.value}-${index}`}
                    type="button"
                    className={`chip day-chip${draft.availabilityDays.includes(day.value) ? " is-selected" : ""}`}
                    onClick={() => toggleDay(day.value)}
                  >
                    {day.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section className="panel settings-panel">
          <div className="panel-head">
            <h2>Crews</h2>
          </div>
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
        </section>

        <section className="panel settings-panel">
          <div className="panel-head">
            <h2>Vehicle, equipment &amp; emergency</h2>
          </div>
          <div className="invite-form">
            <label className="field">
              <span className="field-label">Vehicle / van</span>
              <input
                className="field-control"
                value={draft.vehicleLabel}
                placeholder="Van 1 · Sprinter · #N-14"
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    vehicleLabel: event.target.value,
                  }))
                }
              />
            </label>
            <label className="field">
              <span className="field-label">Equipment notes</span>
              <textarea
                className="field-control"
                rows={3}
                value={draft.equipmentNotes}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    equipmentNotes: event.target.value,
                  }))
                }
              />
            </label>
            <div className="form-grid-3">
              <label className="field">
                <span className="field-label">Emergency name</span>
                <input
                  className="field-control"
                  value={draft.emergencyName}
                  onChange={(event) =>
                    setDraft((current) => ({
                      ...current,
                      emergencyName: event.target.value,
                    }))
                  }
                />
              </label>
              <label className="field">
                <span className="field-label">Emergency phone</span>
                <input
                  className="field-control"
                  value={draft.emergencyPhone}
                  onChange={(event) =>
                    setDraft((current) => ({
                      ...current,
                      emergencyPhone: event.target.value,
                    }))
                  }
                />
              </label>
              <label className="field">
                <span className="field-label">Relation</span>
                <input
                  className="field-control"
                  value={draft.emergencyRelation}
                  onChange={(event) =>
                    setDraft((current) => ({
                      ...current,
                      emergencyRelation: event.target.value,
                    }))
                  }
                />
              </label>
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
          </div>
        </section>

        <div className="hero-actions">
          <button type="submit" className="btn btn-primary" disabled={isPending}>
            Save member
          </button>
          <Link href={`/team/members/${initial.id}`} className="btn btn-ghost">
            Cancel
          </Link>
        </div>
      </form>

      {!isOwner ? (
        <section className="panel settings-panel danger-panel">
          <div className="panel-head">
            <h2>Account actions</h2>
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
                  void deactivateMember(initial.id).then((result) => {
                    if (result.error) {
                      flash(result.error);
                      return;
                    }
                    router.push(`/team/members/${initial.id}`);
                  });
                }}
              >
                Deactivate member
              </button>
            ) : null}
            {initial.status === "deactivated" &&
            (initial.authUserId ? canInvite : true) ? (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  void reactivateMember(initial.id).then((result) => {
                    if (result.error) {
                      flash(result.error);
                      return;
                    }
                    router.push(`/team/members/${initial.id}`);
                  });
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
                void removeMember(initial.id).then((result) => {
                  if (result.error) {
                    flash(result.error);
                    return;
                  }
                  router.push("/team");
                });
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
