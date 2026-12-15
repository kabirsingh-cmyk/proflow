import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  canRescheduleVisit,
  canWeekDragJob,
  halfHourSlotFromHourAndRatio,
  minutesToHhmm,
  normalizeHhmm,
} from "./week-grid-dnd.ts";

describe("week-grid DnD helpers", () => {
  it("snaps cell Y ratio to :00 or :30", () => {
    assert.equal(halfHourSlotFromHourAndRatio(9, 0), "09:00");
    assert.equal(halfHourSlotFromHourAndRatio(9, 0.49), "09:00");
    assert.equal(halfHourSlotFromHourAndRatio(9, 0.5), "09:30");
    assert.equal(halfHourSlotFromHourAndRatio(14, 0.9), "14:30");
  });

  it("formats minutes as HH:MM", () => {
    assert.equal(minutesToHhmm(0), "00:00");
    assert.equal(minutesToHhmm(90), "01:30");
    assert.equal(minutesToHhmm(19 * 60 + 30), "19:30");
  });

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
    assert.equal(canWeekDragJob({ status: "paused" }), false);
  });
});
