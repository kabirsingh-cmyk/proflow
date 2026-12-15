import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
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

  it("blocks drag for live / done / cancelled / rescheduled", () => {
    assert.equal(canWeekDragJob({ status: "scheduled" }), true);
    assert.equal(canWeekDragJob({ status: "en_route" }), false);
    assert.equal(canWeekDragJob({ status: "in_progress" }), false);
    assert.equal(canWeekDragJob({ status: "paused" }), false);
    assert.equal(canWeekDragJob({ status: "done" }), false);
    assert.equal(canWeekDragJob({ status: "cancelled" }), false);
    assert.equal(canWeekDragJob({ status: "rescheduled" }), false);
  });
});
