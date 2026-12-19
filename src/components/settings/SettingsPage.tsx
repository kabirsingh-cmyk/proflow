"use client";

import { useEffect, useSyncExternalStore } from "react";
import { AccessDenied } from "@/components/auth/AccessDenied";
import { useMembershipRole } from "@/components/auth/RoleGate";
import { AutomationsTab } from "@/components/settings/AutomationsTab";
import { BusinessTab } from "@/components/settings/BusinessTab";
import { IntegrationsTab } from "@/components/settings/IntegrationsTab";
import { MyProfileTab } from "@/components/settings/MyProfileTab";
import { BillingTab } from "@/components/settings/BillingTab";
import { PaymentsTab } from "@/components/settings/PaymentsTab";
import { WorkspaceBootStatus } from "@/components/workspace/WorkspaceBootStatus";
import { can, type Capability } from "@/lib/permissions";
import {
  formatSavedAt,
  getServerSettingsSnapshot,
  getSettingsSnapshot,
  subscribeSettings,
} from "@/lib/settings";
import {
  getServerWorkspaceState,
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";

const TABS = [
  { id: "me", label: "My Profile", capability: "nav.profile" as Capability },
  {
    id: "business",
    label: "Business",
    capability: "settings.business" as Capability,
  },
  {
    id: "automations",
    label: "Automations",
    capability: "settings.business" as Capability,
  },
  {
    id: "payments",
    label: "Payments",
    capability: "settings.payments" as Capability,
  },
  {
    id: "billing",
    label: "Plan & billing",
    capability: "settings.payments" as Capability,
  },
  {
    id: "integrations",
    label: "Integrations",
    capability: "settings.integrations" as Capability,
  },
] as const;

type TabId = (typeof TABS)[number]["id"];

let hashSensitized = false;

function parseTab(hash: string): TabId {
  const value = hash.replace(/^#/, "");
  // Deep links into Business sections (e.g. #parts-markup) open the Business tab.
  if (
    value === "parts-markup" ||
    value === "quote-terms" ||
    value === "quote-fee-pack" ||
    value === "materials" ||
    value === "scheduling" ||
    value === "bulk-data" ||
    value === "custom-fields"
  ) {
    return "business";
  }
  return value === "me" ||
    value === "payments" ||
    value === "billing" ||
    value === "business" ||
    value === "automations" ||
    value === "integrations"
    ? value
    : "me";
}

function useHashTab(): [TabId, (id: TabId) => void] {
  const tab = useSyncExternalStore(
    (onStoreChange) => {
      hashSensitized = true;
      onStoreChange();
      window.addEventListener("hashchange", onStoreChange);
      return () => window.removeEventListener("hashchange", onStoreChange);
    },
    () =>
      hashSensitized ? parseTab(window.location.hash) : ("me" as TabId),
    () => "me" as TabId,
  );

  function setTab(id: TabId) {
    window.location.hash = id;
  }

  return [tab, setTab];
}

export function SettingsPage() {
  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getServerWorkspaceState,
  );
  const settings = useSyncExternalStore(
    subscribeSettings,
    getSettingsSnapshot,
    getServerSettingsSnapshot,
  );
  const hydrated = useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  );
  const [tab, setTab] = useHashTab();
  const role = useMembershipRole();
  const visibleTabs = TABS.filter((item) => can(role, item.capability));
  const activeTab = visibleTabs.some((item) => item.id === tab)
    ? tab
    : (visibleTabs[0]?.id ?? "me");
  const activeMeta = TABS.find((item) => item.id === activeTab) ?? TABS[0];

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const stripeReturn = params.get("stripe");
    if (stripeReturn && window.location.hash !== "#payments") {
      window.location.hash = "payments";
      return;
    }
    const billingReturn = params.get("billing");
    const currentHash = window.location.hash.replace(/^#/, "");
    if (
      billingReturn &&
      currentHash !== "billing" &&
      currentHash !== "me" &&
      currentHash !== "business" &&
      currentHash !== "automations" &&
      currentHash !== "payments" &&
      currentHash !== "integrations"
    ) {
      window.location.hash = "billing";
      return;
    }
    const hash = window.location.hash.replace(/^#/, "");
    if (
      !hash ||
      hash === "me" ||
      hash === "business" ||
      hash === "automations" ||
      hash === "payments" ||
      hash === "billing" ||
      hash === "integrations"
    ) {
      return;
    }
    // Deep-link section ids inside Business (e.g. #parts-markup).
    window.requestAnimationFrame(() => {
      document.getElementById(hash)?.scrollIntoView({ block: "start" });
    });
  }, [activeTab]);

  if (!workspace.ready) {
    return (
      <div className="profile-page settings-page">
        <section className="hero-band">
          <div>
            <h1 className="page-title">Profile &amp; settings</h1>
          </div>
        </section>
        <WorkspaceBootStatus loadingLabel="Loading settings…" />
      </div>
    );
  }

  return (
    <div className={`profile-page settings-page${hydrated ? " is-ready" : ""}`}>
      <section className="hero-band">
        <div>
          <h1 className="page-title">Profile &amp; settings</h1>
        </div>
      </section>

      <div className="status-row" role="status">
        <span>
          Last saved:{" "}
          <strong>
            {formatSavedAt(settings.updatedAt)}
            {settings.updatedAt ? " PT" : ""}
          </strong>
        </span>
        <span className="edit-pill">Local persistence</span>
      </div>

      <div className="settings-tabs" role="tablist" aria-label="Settings surfaces">
        {visibleTabs.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={activeTab === item.id}
            className={`settings-tab${activeTab === item.id ? " is-active" : ""}`}
            onClick={() => setTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="settings-body">
        {!can(role, activeMeta.capability) ? (
          <AccessDenied capability={activeMeta.capability} role={role} />
        ) : null}
        {activeTab === "me" && can(role, "nav.profile") ? (
          <MyProfileTab
            key={`me-${settings.updatedAt ?? "default"}`}
            settings={settings}
          />
        ) : null}
        {activeTab === "business" && can(role, "settings.business") ? (
          <BusinessTab
            key={`business-${settings.updatedAt ?? "default"}`}
            settings={settings}
          />
        ) : null}
        {activeTab === "automations" && can(role, "settings.business") ? (
          <AutomationsTab
            key={`automations-${settings.updatedAt ?? "default"}`}
            settings={settings}
          />
        ) : null}
        {activeTab === "payments" && can(role, "settings.payments") ? (
          <PaymentsTab
            key={`payments-${settings.updatedAt ?? "default"}`}
            settings={settings}
          />
        ) : null}
        {activeTab === "billing" && can(role, "settings.payments") ? (
          <BillingTab key="billing" />
        ) : null}
        {activeTab === "integrations" &&
        can(role, "settings.integrations") ? (
          <IntegrationsTab key="integrations" />
        ) : null}
      </div>
    </div>
  );
}
