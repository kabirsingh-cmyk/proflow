"use client";

import { useState } from "react";
import {
  BUILT_IN_ROLES,
  countByRole,
  PERMISSION_GROUP_LABELS,
  type BuiltInRoleId,
  type PermissionGroup,
  type TeamState,
} from "@/lib/team";

const GROUPS = Object.keys(PERMISSION_GROUP_LABELS) as PermissionGroup[];

export function RolesTab({ state }: { state: TeamState }) {
  const [selectedId, setSelectedId] = useState<BuiltInRoleId>("admin");
  const selected =
    BUILT_IN_ROLES.find((role) => role.id === selectedId) ?? BUILT_IN_ROLES[1];

  return (
    <div className="roles-layout">
      <section className="panel settings-panel" aria-label="All roles">
        <div className="panel-head">
          <h2>All roles</h2>
          <p>
            Built-in ladder from limited field tech to owner. Custom roles are
            stubbed for later.
          </p>
        </div>
        <ul className="customer-rows role-list">
          {BUILT_IN_ROLES.map((role) => {
            const count = countByRole(state.members, role.id);
            return (
              <li key={role.id}>
                <button
                  type="button"
                  className={`customer-row role-row${selectedId === role.id ? " is-selected" : ""}`}
                  onClick={() => setSelectedId(role.id)}
                >
                  <div>
                    <div className="customer-row-top">
                      <span className="customer-name">{role.name}</span>
                      {role.protected ? (
                        <span className="status-badge status-owner">Protected</span>
                      ) : null}
                    </div>
                    <p className="customer-meta">{role.description}</p>
                  </div>
                  <div className="customer-dates">
                    <span>
                      <strong>{count}</strong>{" "}
                      {count === 1 ? "person" : "people"}
                    </span>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
        <p className="field-hint roles-hint">
          New custom role — coming after the core job loop. Permission toggles
          below are read-only stubs.
        </p>
      </section>

      <section className="panel settings-panel" aria-label="Role permissions">
        <div className="panel-head">
          <h2>{selected.name}</h2>
          <p>
            {selected.allCrews
              ? "Acts across all crews."
              : "Scoped to assigned crews only."}
          </p>
        </div>
        <div className="permission-grid">
          {GROUPS.map((group) => {
            const items = selected.permissions[group];
            return (
              <div key={group} className="permission-card">
                <h3>{PERMISSION_GROUP_LABELS[group]}</h3>
                {items.length === 0 ? (
                  <p className="customer-meta">No access</p>
                ) : (
                  <ul className="permission-list">
                    {items.map((item) => (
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
      </section>
    </div>
  );
}
