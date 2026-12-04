"use client";

import { QuickBooksPanel } from "@/components/integrations/QuickBooksPanel";
import { SectionCard } from "@/components/settings/ui";

export function IntegrationsTab() {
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
        id="other-connectors"
        title="Receptionists & marketplaces"
        description="AI receptionists (GetBecca+) and lead marketplaces ship on their own tracks — not blocked by this QuickBooks slice."
      >
        <p className="field-hint">
          Priority stays: receptionists → marketplaces → accounting → payments →
          reputation.
        </p>
      </SectionCard>
    </div>
  );
}
