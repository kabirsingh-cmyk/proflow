import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { layoutWeekDay, doubleBookedIds, techToneIndex } from "./schedule-blocks.ts";
import type { Job } from "./schedule.ts";

function job(partial: Partial<Job> & Pick<Job, "id" | "startTime" | "durationMinutes">): Job {
  return {
    kind: "job",
    title: partial.id,
    service: "HVAC",
    customerId: null,
    siteId: null,
    address: "",
    crewId: null,
    assigneeId: "mem-alex",
    date: "2026-12-17",
    status: "scheduled",
    priority: "normal",
    recurrence: "one_off",
    onDemand: false,
    rescheduledFrom: null,
    lat: null,
    lng: null,
    priceCents: null,
    createdAt: "2026-12-17T00:00:00.000Z",
    updatedAt: "2026-12-17T00:00:00.000Z",
    completedAt: null,
    ...partial,
  } as Job;
}

describe("layoutWeekDay", () => {
  it("splits overlapping visits side by side", () => {
    const layouts = layoutWeekDay([
      job({ id: "a", startTime: "08:00", durationMinutes: 90 }),
      job({ id: "b", startTime: "08:30", durationMinutes: 60, assigneeId: "mem-jordan" }),
    ]);
    assert.equal(layouts.length, 2);
    assert.equal(layouts[0]?.widthPct, 50);
    assert.equal(layouts[1]?.widthPct, 50);
    assert.notEqual(layouts[0]?.leftPct, layouts[1]?.leftPct);
  });

  it("keeps a later visit full width when it does not overlap", () => {
    const layouts = layoutWeekDay([
      job({ id: "a", startTime: "08:00", durationMinutes: 60 }),
      job({ id: "b", startTime: "10:00", durationMinutes: 60 }),
    ]);
    assert.equal(layouts[0]?.widthPct, 100);
    assert.equal(layouts[1]?.widthPct, 100);
  });
});

describe("doubleBookedIds", () => {
  it("marks the same tech when visits overlap", () => {
    const ids = doubleBookedIds([
      job({ id: "a", startTime: "09:30", durationMinutes: 60 }),
      job({ id: "b", startTime: "10:00", durationMinutes: 45 }),
      job({ id: "c", startTime: "10:00", durationMinutes: 45, assigneeId: "mem-jordan" }),
    ]);
    assert.equal(ids.has("a"), true);
    assert.equal(ids.has("b"), true);
    assert.equal(ids.has("c"), false);
  });
});

describe("techToneIndex", () => {
  it("is stable for a sorted roster and null when unassigned", () => {
    const roster = ["mem-jordan", "mem-alex", "mem-priya"];
    assert.equal(techToneIndex("mem-alex", roster), 0);
    assert.equal(techToneIndex(null, roster), null);
  });
});
