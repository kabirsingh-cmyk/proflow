"use client";

import { useTransition } from "react";
import type { GodFeatureFlag } from "@/lib/god/admin";
import { setFeatureFlagAction } from "@/lib/god/actions";

export function FlagToggleList({
  flags,
  orgId = null,
  title = "Feature flags",
}: {
  flags: GodFeatureFlag[];
  orgId?: string | null;
  title?: string;
}) {
  const [pending, startTransition] = useTransition();

  function toggle(flag: GodFeatureFlag) {
    const fd = new FormData();
    fd.set("key", flag.key);
    fd.set("enabled", flag.enabled ? "false" : "true");
    if (orgId) fd.set("orgId", orgId);
    // Org-scoped toggle creates/updates org override for this key
    if (orgId && flag.scope === "global") {
      fd.set("orgId", orgId);
    }
    startTransition(async () => {
      await setFeatureFlagAction(fd);
    });
  }

  const visible = orgId
    ? flags.filter((f) => f.organization_id === orgId || f.organization_id === null)
    : flags.filter((f) => f.organization_id === null);

  return (
    <section className="god-flags-panel">
      <header className="god-panel-head">
        <h2>{title}</h2>
        <p>
          {orgId
            ? "Org overrides win over global. Toggling creates an org-scoped row."
            : "Global defaults for all tenants."}
        </p>
      </header>

      <ul className="god-flag-list">
        {visible.length === 0 ? (
          <li className="god-empty">No flags yet.</li>
        ) : (
          visible.map((flag) => {
            const isOverride = Boolean(orgId && flag.organization_id === orgId);
            const isGlobalRow = flag.organization_id === null;
            // When viewing org, show effective control on org override if present else global
            if (orgId && isGlobalRow) {
              const hasOverride = visible.some(
                (f) => f.key === flag.key && f.organization_id === orgId,
              );
              if (hasOverride) return null;
            }

            return (
              <li key={flag.id} className="god-flag-row">
                <div>
                  <div className="god-flag-key">
                    <code>{flag.key}</code>
                    <span className={`god-pill ${isOverride ? "is-org" : "is-global"}`}>
                      {isOverride ? "org" : "global"}
                    </span>
                  </div>
                  <p className="god-flag-desc">
                    {flag.description || "No description"}
                  </p>
                </div>
                <button
                  type="button"
                  className={`god-toggle${flag.enabled ? " is-on" : ""}`}
                  aria-pressed={flag.enabled}
                  disabled={pending}
                  onClick={() => toggle(flag)}
                >
                  <span className="god-toggle-knob" />
                  <span className="god-toggle-label">
                    {flag.enabled ? "On" : "Off"}
                  </span>
                </button>
              </li>
            );
          })
        )}
      </ul>
    </section>
  );
}
