"use client";

import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";
import { useCan } from "@/components/auth/RoleGate";
import { AddTechnicianForm } from "@/components/team/AddTechnicianForm";
import { CrewsTab } from "@/components/team/CrewsTab";
import { InviteMemberForm } from "@/components/team/InviteMemberForm";
import { RolesTab } from "@/components/team/RolesTab";
import { RosterTab } from "@/components/team/RosterTab";
import {
  getServerTeamSnapshot,
  getTeamSnapshot,
  subscribeTeam,
} from "@/lib/team";

const TABS = [
  { id: "roster", label: "People" },
  { id: "crews", label: "Crews" },
  { id: "roles", label: "Roles & permissions" },
] as const;

type TabId = (typeof TABS)[number]["id"];

let hashSensitized = false;

function parseTab(hash: string): TabId {
  const value = hash.replace(/^#/, "");
  return value === "crews" || value === "roles" || value === "roster"
    ? value
    : "roster";
}

function useHashTab(): [TabId, (id: TabId) => void] {
  const tab = useSyncExternalStore(
    (onStoreChange) => {
      hashSensitized = true;
      onStoreChange();
      window.addEventListener("hashchange", onStoreChange);
      return () => window.removeEventListener("hashchange", onStoreChange);
    },
    () => (hashSensitized ? parseTab(window.location.hash) : ("roster" as TabId)),
    () => "roster" as TabId,
  );

  function setTab(id: TabId) {
    window.location.hash = id;
  }

  return [tab, setTab];
}

export function TeamPage() {
  const state = useSyncExternalStore(
    subscribeTeam,
    getTeamSnapshot,
    getServerTeamSnapshot,
  );
  const hydrated = useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  );
  const [tab, setTab] = useHashTab();
  const [adding, setAdding] = useState(false);
  const [inviting, setInviting] = useState(false);
  const canInvite = useCan("action.inviteMembers");
  const canManageTeam = useCan("action.manageTeam");

  const activeCount = useMemo(
    () => state.members.filter((member) => member.status === "active").length,
    [state.members],
  );
  const pendingCount = useMemo(
    () => state.members.filter((member) => member.status === "pending").length,
    [state.members],
  );

  return (
    <div className={`profile-page settings-page${hydrated ? " is-ready" : ""}`}>
      <section className="hero-band">
        <div>
          <p className="section-kicker">People first · crews on top</p>
          <h1 className="page-title">Team</h1>
          <p className="page-lede">
            Add technicians as people, then assign them to crews. Confirm /
            activate accounts with an invite link when they need to sign in —
            not before you can schedule them.
          </p>
        </div>
        <div className="hero-actions">
          {tab === "crews" && canManageTeam ? (
            <Link href="/team/crews/new" className="btn btn-primary">
              New crew
            </Link>
          ) : null}
          {tab !== "crews" && canManageTeam ? (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setAdding(true)}
            >
              Add technician
            </button>
          ) : null}
          {tab !== "crews" && canInvite ? (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setInviting(true)}
            >
              Invite member
            </button>
          ) : null}
          {!canInvite && !canManageTeam ? (
            <span className="edit-pill">
              View only · ask an admin to add people
            </span>
          ) : null}
        </div>
      </section>

      <div className="status-row" role="status">
        <span>
          {activeCount} active · {pendingCount} pending · {state.crews.length}{" "}
          crew{state.crews.length === 1 ? "" : "s"}
        </span>
        <span className="edit-pill">Local persistence</span>
      </div>

      <div className="settings-tabs" role="tablist" aria-label="Team surfaces">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            className={`settings-tab${tab === item.id ? " is-active" : ""}`}
            onClick={() => setTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="settings-body">
        {tab === "roster" ? <RosterTab state={state} /> : null}
        {tab === "crews" ? <CrewsTab state={state} /> : null}
        {tab === "roles" ? <RolesTab state={state} /> : null}
      </div>

      {adding && canManageTeam ? (
        <AddTechnicianForm
          crews={state.crews}
          onClose={() => setAdding(false)}
        />
      ) : null}
      {inviting && canInvite ? (
        <InviteMemberForm
          crews={state.crews}
          onClose={() => setInviting(false)}
        />
      ) : null}
    </div>
  );
}
