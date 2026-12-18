import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Job } from "./schedule.ts";
import {
  conflictNote,
  OFFLINE_CONFLICT_MARK,
  visitOfflineConflict,
  visitWorkSignature,
} from "./visit-offline.ts";

function job(patch: Partial<Job>): Job {
  return {
    id: "job-1",
    visitNotes: "",
    customerReportNotes: "",
    checklistItems: [],
    attachedChecklists: [],
    charges: [],
    beforePhotos: [],
    afterPhotos: [],
    status: "in_progress",
    startedAt: null,
    pausedAt: null,
    onSiteAccumulatedMs: 0,
    completedAt: null,
    updatedAt: "2026-12-18T17:00:00.000Z",
    internalNotes: "",
    ...patch,
  } as Job;
}

describe("visit offline conflict", () => {
  it("does not flag a server row that has not moved", () => {
    const local = job({ visitNotes: "coil iced", updatedAt: "2026-12-18T18:00:00.000Z" });
    const server = job({ visitNotes: "", updatedAt: "2026-12-18T17:00:00.000Z" });
    assert.equal(
      visitOfflineConflict("2026-12-18T17:00:00.000Z", local, server),
      false,
    );
  });

  it("flags when the office changed the visit after the tech went offline", () => {
    const local = job({ visitNotes: "coil iced" });
    const server = job({
      visitNotes: "waiting on parts",
      updatedAt: "2026-12-18T18:30:00.000Z",
    });
    assert.equal(
      visitOfflineConflict("2026-12-18T17:00:00.000Z", local, server),
      true,
    );
    assert.match(conflictNote(local, server), new RegExp(OFFLINE_CONFLICT_MARK));
    assert.match(conflictNote(local, server), /coil iced/);
    assert.match(conflictNote(local, server), /waiting on parts/);
  });

  it("treats the same visit work as no conflict even if the clock moved", () => {
    const local = job({ visitNotes: "same" });
    const server = job({
      visitNotes: "same",
      updatedAt: "2026-12-18T19:00:00.000Z",
    });
    assert.equal(visitWorkSignature(local), visitWorkSignature(server));
    assert.equal(
      visitOfflineConflict("2026-12-18T17:00:00.000Z", local, server),
      false,
    );
  });
});
