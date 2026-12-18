import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  parseAndRenderNotifySms,
  renderEnRouteSms,
  renderInvoiceDueSms,
  renderVisitReminderSms,
} from "./sms-fields.ts";

describe("SMS templates", () => {
  it("keeps the existing visit reminder, en route, and invoice due copy", () => {
    assert.equal(
      renderVisitReminderSms({
        customerFirstName: "Alex",
        businessName: "Summit HVAC",
        service: "RTU service",
        date: "2026-12-18",
        startTime: "09:00",
      }).body,
      "Hi Alex — reminder from Summit HVAC: RTU service is scheduled for 2026-12-18 at 09:00. Reply STOP to opt out.",
    );
    assert.equal(
      renderEnRouteSms({
        customerFirstName: "Alex",
        businessName: "Summit HVAC",
        service: "RTU service",
        etaMinutes: 18,
      }).body,
      "Hi Alex — Summit HVAC is en route for RTU service. ETA ~18 min. Reply STOP to opt out.",
    );
    assert.equal(
      renderInvoiceDueSms({
        customerFirstName: "Alex",
        businessName: "Summit HVAC",
        invoiceNumber: "INV-1042",
        totalCents: 25000,
        dueDate: "2026-12-20",
      }).body,
      "Hi Alex — invoice INV-1042 from Summit HVAC for $250.00 is due Dec 20, 2026. Reply STOP to opt out.",
    );
  });

  it("renders on-my-way SMS from allowlisted fields", () => {
    const rendered = parseAndRenderNotifySms({
      kind: "en_route",
      fields: {
        variant: "standard",
        customerFirstName: "Alex",
        businessName: "Summit HVAC",
        service: "RTU service",
        etaMinutes: 12,
      },
    });
    assert.equal("error" in rendered, false);
    if ("error" in rendered) return;
    assert.match(rendered.body, /Summit HVAC is en route/);
  });

  it("rejects free-form kinds and missing fields", () => {
    const missing = parseAndRenderNotifySms({
      kind: "en_route",
      fields: {},
    });
    assert.equal("error" in missing, true);
    const invite = parseAndRenderNotifySms({
      kind: "portal_invite",
      fields: { portalUrl: "https://www.jobsflow.io/login" },
    });
    assert.equal("error" in invite, true);
  });
});
