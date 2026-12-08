"use client";

import { useSyncExternalStore } from "react";
import { QuickBooksPanel } from "@/components/integrations/QuickBooksPanel";
import { SectionCard } from "@/components/settings/ui";
import { getSettingsSnapshot, subscribeSettings } from "@/lib/settings";

export function IntegrationsTab() {
  const settings = useSyncExternalStore(
    subscribeSettings,
    getSettingsSnapshot,
    getSettingsSnapshot,
  );

  return (
    <div className="tab-stack integrations-tab">
      <QuickBooksPanel variant="settings" />

      <SectionCard
        id="accounting-later"
        title="Other accounting"
        description="Xero and Sage stay later in the backlog — same thin sync shape once QuickBooks lands."
      >
        <ul className="integration-endpoint-list">
          <li>
            <strong>Xero</strong> — later
          </li>
          <li>
            <strong>Sage</strong> — later
          </li>
        </ul>
      </SectionCard>

      <SectionCard
        id="receptionists"
        title="AI receptionists & marketplaces"
        description="Plug-in voice/chat agents and lead marketplaces call into Jobsflow — GetBecca ships in a separate PR. Priority stays: receptionists → marketplaces → accounting → payments."
      >
        <p className="field-hint">
          Business phone on file: <strong>{settings.businessPhone || "—"}</strong>.
        </p>
      </SectionCard>
    </div>
  );
}
