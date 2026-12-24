import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { doubleBookedIds, techToneIndex } from "./schedule-blocks.ts";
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
