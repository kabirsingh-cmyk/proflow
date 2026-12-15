import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_INVOICE_FOLLOWUPS,
  DEFAULT_QUOTE_FOLLOWUPS,
  enabledStageDays,
  normalizeFollowUpAutomations,
  normalizeVisitReminderDaysBefore,
  renderFollowUpTemplate,
  stageRuleForDays,
} from "./automations.ts";

describe("automations", () => {
  it("defaults match prior hardcoded follow-up stages", () => {
    assert.deepEqual(enabledStageDays(DEFAULT_QUOTE_FOLLOWUPS), [3, 7, 14]);
    assert.deepEqual(enabledStageDays(DEFAULT_INVOICE_FOLLOWUPS), [
      1, 7, 14, 30,
    ]);
  });

  it("normalize restores defaults for empty input", () => {
    const quotes = normalizeFollowUpAutomations(undefined, "quote");
    assert.equal(quotes.length, 3);
    assert.equal(quotes[0]?.daysAfter, 3);
  });

  it("enabledStageDays ignores inactive rules", () => {
    const rules = normalizeFollowUpAutomations(
      [
        { id: "a", enabled: false, title: "A", daysAfter: 3 },
        { id: "b", enabled: true, title: "B", daysAfter: 10 },
      ],
      "quote",
    );
    assert.deepEqual(enabledStageDays(rules), [10]);
  });

  it("stageRuleForDays prefers exact day match", () => {
    const rules = normalizeFollowUpAutomations(
      DEFAULT_INVOICE_FOLLOWUPS,
      "invoice",
    );
    const rule = stageRuleForDays(rules, 14);
    assert.equal(rule?.daysAfter, 14);
  });

  it("renderFollowUpTemplate fills placeholders and sentOnPhrase", () => {
    const out = renderFollowUpTemplate(
      "Hi {{customerFirstName}}{{sentOnPhrase}} — {{amount}}",
      {
        customerFirstName: "Alex",
        sentOn: "2026-12-01",
        amount: "$120.00",
      },
    );
    assert.equal(out, "Hi Alex on 2026-12-01 — $120.00");
    const emptySent = renderFollowUpTemplate("x{{sentOnPhrase}}y", {
      sentOn: "",
    });
    assert.equal(emptySent, "xy");
  });

  it("clamps visit reminder days before", () => {
    assert.equal(normalizeVisitReminderDaysBefore(-2), 0);
    assert.equal(normalizeVisitReminderDaysBefore(99), 14);
    assert.equal(normalizeVisitReminderDaysBefore(2.7), 3);
  });

  it("leaves unknown placeholders empty rather than inventing a name", () => {
    const out = renderFollowUpTemplate("Hi {{customerFirstName}}", {
      customerFirstName: "there",
    });
    assert.equal(out, "Hi there");
  });
});
