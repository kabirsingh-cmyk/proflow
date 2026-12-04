"use client";

import { useSyncExternalStore } from "react";
import { BusinessTab } from "@/components/settings/BusinessTab";
import { IntegrationsTab } from "@/components/settings/IntegrationsTab";
import { MyProfileTab } from "@/components/settings/MyProfileTab";
import { PaymentsTab } from "@/components/settings/PaymentsTab";
import {
  formatSavedAt,
  getServerSettingsSnapshot,
  getSettingsSnapshot,
  subscribeSettings,
} from "@/lib/settings";

const TABS = [
  { id: "me", label: "My Profile" },
  { id: "business", label: "Business" },
  { id: "payments", label: "Payments" },
  { id: "integrations", label: "Integrations" },
] as const;

type TabId = (typeof TABS)[number]["id"];

let hashSensitized = false;

function parseTab(hash: string): TabId {
  const value = hash.replace(/^#/, "");
  return value === "me" ||
    value === "payments" ||
    value === "business" ||
    value === "integrations"
    ? value
    : "business";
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
      hashSensitized ? parseTab(window.location.hash) : ("business" as TabId),
    () => "business" as TabId,
  );

  function setTab(id: TabId) {
    window.location.hash = id;
  }

  return [tab, setTab];
}

export function SettingsPage() {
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

  return (
    <div className={`profile-page settings-page${hydrated ? " is-ready" : ""}`}>
      <section className="hero-band">
        <div>
          <p className="section-kicker">Workspace identity</p>
          <h1 className="page-title">Profile &amp; settings</h1>
          <p className="page-lede">
            Full ProBase parity for My Profile, Business, Payments, and
            Integrations — owner, business, industries, licenses, contact form,
            scheduling, invoice defaults, payment apps, and plug-in receptionists
            like GetBecca.
          </p>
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
        {tab === "me" ? (
          <MyProfileTab
            key={`me-${settings.updatedAt ?? "default"}`}
            settings={settings}
          />
        ) : null}
        {tab === "business" ? (
          <BusinessTab
            key={`business-${settings.updatedAt ?? "default"}`}
            settings={settings}
          />
        ) : null}
        {tab === "payments" ? (
          <PaymentsTab
            key={`payments-${settings.updatedAt ?? "default"}`}
            settings={settings}
          />
        ) : null}
        {tab === "integrations" ? <IntegrationsTab key="integrations" /> : null}
      </div>
    </div>
  );
}
