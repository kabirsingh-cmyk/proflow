import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { canRescheduleVisit, normalizeHhmm } from "./week-grid-dnd.ts";

describe("week-grid DnD helpers", () => {
  it("normalizes HH:MM and rejects junk", () => {
    assert.equal(normalizeHhmm("08:30"), "08:30");
    assert.equal(normalizeHhmm("24:00"), null);
    assert.equal(normalizeHhmm("9:00"), null);
    assert.equal(normalizeHhmm(""), null);
  });

  it("blocks reschedule for live / done / cancelled / rescheduled", () => {
    assert.equal(canRescheduleVisit({ status: "scheduled" }), true);
    assert.equal(canRescheduleVisit({ status: "en_route" }), false);
    assert.equal(canRescheduleVisit({ status: "in_progress" }), false);
    assert.equal(canRescheduleVisit({ status: "paused" }), false);
    assert.equal(canRescheduleVisit({ status: "done" }), false);
    assert.equal(canRescheduleVisit({ status: "cancelled" }), false);
    assert.equal(canRescheduleVisit({ status: "rescheduled" }), false);
  });
});
