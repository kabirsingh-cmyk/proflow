"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  FormEvent,
  useMemo,
  useState,
  useSyncExternalStore,
  useTransition,
} from "react";
import {
  CREW_COLORS,
  deleteCrew,
  emptyCrew,
  getServerTeamSnapshot,
  getTeamSnapshot,
  memberDisplayName,
  subscribeTeam,
  upsertCrew,
  type Crew,
  type TeamMember,
  type WorkDay,
} from "@/lib/team";
import { WorkspaceBootStatus } from "@/components/workspace/WorkspaceBootStatus";
import {
  getServerWorkspaceState,
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";

const DAY_OPTIONS: { value: WorkDay; label: string }[] = [
  { value: 0, label: "S" },
  { value: 1, label: "M" },
  { value: 2, label: "T" },
  { value: 3, label: "W" },
  { value: 4, label: "T" },
  { value: 5, label: "F" },
  { value: 6, label: "S" },
];

export function CrewForm({
  crewId,
  mode,
}: {
  crewId?: string;
  mode: "create" | "edit";
}) {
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
    () => (crewId ? state.crews.find((crew) => crew.id === crewId) ?? null : null),
    [state.crews, crewId],
  );
  const createSeed = useMemo(
    () => (mode === "create" ? emptyCrew(state.crews) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- seed once per mount
    [mode],
  );
  const initial = mode === "edit" ? existing : createSeed;

  if (!workspace.ready) {
    return (
      <div className="profile-page settings-page">
        <section className="panel settings-panel">
          <WorkspaceBootStatus loadingLabel="Loading crew…" />
        </section>
      </div>
    );
  }

  if (mode === "edit" && !existing) {
    return (
      <div className="profile-page settings-page is-ready">
        <section className="panel settings-panel empty-state">
          <h2>Crew not found</h2>
          <Link href="/team#crews" className="btn btn-primary">
            Back to crews
          </Link>
        </section>
      </div>
    );
  }

  if (!initial) {
    return (
      <div className="profile-page settings-page is-ready">
        <section className="panel settings-panel">
          <p className="body-copy">Loading crew…</p>
        </section>
      </div>
    );
  }

  return (
    <CrewFormEditor
      key={`${initial.id}:${initial.updatedAt}`}
      mode={mode}
      initial={initial}
      crewsCount={state.crews.length}
      members={state.members}
      otherCrews={state.crews.filter((crew) => crew.id !== initial.id)}
    />
  );
}

function CrewFormEditor({
  mode,
  initial,
  crewsCount,
  members,
  otherCrews,
}: {
  mode: "create" | "edit";
  initial: Crew;
  crewsCount: number;
  members: TeamMember[];
  otherCrews: Crew[];
}) {
  const router = useRouter();
  const [draft, setDraft] = useState(initial);
  const [toast, setToast] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const assignable = members.filter((member) => member.status !== "deactivated");

  function toggleDay(day: WorkDay) {
    setDraft((current) => ({
      ...current,
      workDays: current.workDays.includes(day)
        ? current.workDays.filter((item) => item !== day)
        : [...current.workDays, day].sort((a, b) => a - b),
    }));
  }

  function toggleMember(memberId: string) {
    setDraft((current) => ({
      ...current,
      memberIds: current.memberIds.includes(memberId)
        ? current.memberIds.filter((id) => id !== memberId)
        : [...current.memberIds, memberId],
    }));
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!draft.name.trim()) return;
    if (draft.workEnd && draft.workEnd <= draft.workStart) {
      setToast("End time must be after start time");
      window.setTimeout(() => setToast(null), 2200);
      return;
    }
    startTransition(() => {
      upsertCrew(draft);
      router.push(`/team/crews/${draft.id}`);
    });
  }

  function onDelete() {
    if (crewsCount <= 1) {
      setToast("You can't delete your only crew");
      window.setTimeout(() => setToast(null), 2200);
      return;
    }
    const other = otherCrews[0];
    if (
      !window.confirm(
        `Delete ${draft.name}? Members move to ${other?.name ?? "another crew"}.`,
      )
    ) {
      return;
    }
    startTransition(() => {
      deleteCrew(draft.id, other?.id);
      router.push("/team#crews");
    });
  }

  return (
    <div className="profile-page settings-page is-ready">
      {toast ? <div className="toast">{toast}</div> : null}

      <section className="hero-band">
        <div>
          <p className="section-kicker">
            <Link href="/team#crews" className="text-link">
              Crews
            </Link>
          </p>
          <h1 className="page-title">
            {mode === "create" ? "New crew" : `Edit ${initial.name}`}
          </h1>
        </div>
      </section>

      <section className="panel settings-panel">
        <form className="invite-form" onSubmit={onSubmit}>
          <label className="field">
            <span className="field-label">Crew name</span>
            <input
              className="field-control"
              required
              value={draft.name}
              placeholder="North Route, Bay Facilities…"
              onChange={(event) =>
                setDraft((current) => ({ ...current, name: event.target.value }))
              }
            />
          </label>

          <div className="field">
            <span className="field-label">Crew color</span>
            <div className="chip-row">
              {CREW_COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  className={`color-chip${draft.color === color ? " is-selected" : ""}`}
                  style={{ background: color }}
                  aria-label={`Color ${color}`}
                  onClick={() => setDraft((current) => ({ ...current, color }))}
                />
              ))}
            </div>
          </div>

          <div className="form-grid-2">
            <label className="field">
              <span className="field-label">Start time</span>
              <input
                className="field-control"
                type="time"
                value={draft.workStart}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    workStart: event.target.value,
                  }))
                }
              />
            </label>
            <label className="field">
              <span className="field-label">End time</span>
              <input
                className="field-control"
                type="time"
                value={draft.workEnd}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    workEnd: event.target.value,
                  }))
                }
              />
              <span className="field-hint">
                Leave blank for no end warning (clear the field).
              </span>
            </label>
          </div>

          <div className="field">
            <span className="field-label">Work days</span>
            <div className="chip-row">
              {DAY_OPTIONS.map((day, index) => (
                <button
                  key={`${day.value}-${index}`}
                  type="button"
                  className={`chip day-chip${draft.workDays.includes(day.value) ? " is-selected" : ""}`}
                  onClick={() => toggleDay(day.value)}
                >
                  {day.label}
                </button>
              ))}
            </div>
          </div>

          <label className="field">
            <span className="field-label">Start location</span>
            <input
              className="field-control"
              value={draft.startLocation}
              placeholder="Shop, yard, or depot address"
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  startLocation: event.target.value,
                }))
              }
            />
          </label>
          <label className="field">
            <span className="field-label">End location</span>
            <input
              className="field-control"
              value={draft.endLocation}
              placeholder="Leave blank to end at the last job"
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  endLocation: event.target.value,
                }))
              }
            />
          </label>

          <div className="field">
            <span className="field-label">Members</span>
            <div className="member-picker">
              {assignable.map((member) => {
                const selected = draft.memberIds.includes(member.id);
                return (
                  <button
                    key={member.id}
                    type="button"
                    className={`member-pick${selected ? " is-selected" : ""}`}
                    onClick={() => toggleMember(member.id)}
                  >
                    <span className="member-pick-check" aria-hidden="true">
                      {selected ? "✓" : ""}
                    </span>
                    <span>
                      <strong>{memberDisplayName(member)}</strong>
                      <span className="customer-meta">
                        {member.email}
                        {member.status === "pending" ? " · Pending" : ""}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="hero-actions">
            <button type="submit" className="btn btn-primary" disabled={isPending}>
              Save crew
            </button>
            <Link
              href={mode === "edit" ? `/team/crews/${draft.id}` : "/team#crews"}
              className="btn btn-ghost"
            >
              Cancel
            </Link>
            {mode === "edit" ? (
              <button
                type="button"
                className="btn btn-ghost danger-text"
                onClick={onDelete}
                disabled={crewsCount <= 1}
              >
                Delete crew
              </button>
            ) : null}
          </div>
        </form>
      </section>
    </div>
  );
}
