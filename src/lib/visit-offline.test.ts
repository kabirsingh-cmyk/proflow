import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Job } from "./schedule.ts";
import {
  bindVisitOfflineScope,
  cacheTodayVisitJobs,
  conflictNote,
  dropStaleVisitJobs,
  OFFLINE_CONFLICT_MARK,
  dropMissingVisitPhotos,
  markVisitJobConflict,
  markVisitJobSynced,
  MISSING_PHOTO_MARK,
  overlayVisitOfflineJobs,
  readVisitOfflineRecord,
  rememberVisitJob,
  visitOfflineConflict,
  visitWorkSignature,
} from "./visit-offline.ts";

const memory = new Map<string, string>();
let storageFull = false;
const localStorageShim = {
  getItem(key: string) {
    return memory.has(key) ? memory.get(key)! : null;
  },
  setItem(key: string, value: string) {
    if (storageFull) {
      const error = new Error("QuotaExceededError");
      error.name = "QuotaExceededError";
      throw error;
    }
    memory.set(key, value);
  },
  removeItem(key: string) {
    memory.delete(key);
  },
};
Object.defineProperty(globalThis, "localStorage", { value: localStorageShim });
Object.defineProperty(globalThis, "window", {
  value: {
    localStorage: localStorageShim,
    dispatchEvent() {
      return true;
    },
  },
});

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

  it("keeps the tech checklist, charges, status, and time in the conflict note", () => {
    const local = job({
      status: "paused",
      visitNotes: "coil iced",
      startedAt: "2026-12-18T18:00:00.000Z",
      checklistItems: [{ id: "c1", label: "Check capacitor", done: true }],
      charges: [
        {
          id: "chg-1",
          label: "Capacitor",
          amountCents: 4500,
          kind: "charge",
          priceBookItemId: null,
        },
      ],
    });
    const server = job({ visitNotes: "waiting on parts" });
    const note = conflictNote(local, server);
    assert.match(note, /Tech status: paused/);
    assert.match(note, /Check capacitor/);
    assert.match(note, /Capacitor/);
    assert.match(note, /2026-12-18T18:00:00.000Z/);
  });
});

describe("visit offline overlay", () => {
  it("does not add a cached job that is missing from the loaded org list", () => {
    bindVisitOfflineScope({
      orgId: "org-a",
      userId: "user-a",
      cacheJobs: true,
    });
    rememberVisitJob(
      job({ id: "job-other", date: "2026-12-18", visitNotes: "cached" }),
      { pending: true },
    );
    const loaded = [job({ id: "job-1", date: "2026-12-18" })];
    const next = overlayVisitOfflineJobs(loaded);
    assert.equal(next.length, 1);
    assert.equal(next[0]?.id, "job-1");
  });

  it("overlays a pending tech copy and leaves a conflict on the server job", () => {
    bindVisitOfflineScope({
      orgId: "org-a",
      userId: "user-a",
      cacheJobs: true,
    });
    const pending = job({
      id: "job-pending",
      visitNotes: "still on the phone",
    });
    rememberVisitJob(pending, { pending: true });
    const techCopy = job({
      id: "job-conflict",
      visitNotes: "tech copy",
    });
    const officeCopy = job({
      id: "job-conflict",
      visitNotes: "office copy",
    });
    markVisitJobConflict(
      officeCopy,
      {
        officeUpdatedAt: "2026-12-18T18:30:00.000Z",
        officeVisitNotes: "office copy",
        techVisitNotes: "tech copy",
        techJob: techCopy,
      },
      "2026-12-18T18:31:00.000Z",
    );
    const loaded = [
      job({ id: "job-pending", visitNotes: "server pending" }),
      job({ id: "job-conflict", visitNotes: "office copy" }),
    ];
    const next = overlayVisitOfflineJobs(loaded);
    assert.equal(next[0]?.visitNotes, "still on the phone");
    assert.equal(next[1]?.visitNotes, "office copy");
    const held = readVisitOfflineRecord("job-conflict");
    assert.equal(held?.job.visitNotes, "office copy");
    assert.equal(held?.conflict?.techJob.visitNotes, "tech copy");
  });
});

describe("stale visit cache", () => {
  it("drops synced jobs from other days and keeps pending work and conflicts", () => {
    storageFull = false;
    memory.clear();
    bindVisitOfflineScope({
      orgId: "org-a",
      userId: "user-a",
      cacheJobs: true,
    });
    rememberVisitJob(job({ id: "job-old", date: "2026-12-17", visitNotes: "yesterday" }));
    markVisitJobSynced(job({ id: "job-old", date: "2026-12-17", visitNotes: "yesterday" }));
    rememberVisitJob(
      job({ id: "job-pending", date: "2026-12-17", visitNotes: "still waiting" }),
      { pending: true },
    );
    const techCopy = job({ id: "job-conflict", date: "2026-12-16", visitNotes: "tech" });
    markVisitJobConflict(
      job({ id: "job-conflict", date: "2026-12-16", visitNotes: "office" }),
      {
        officeUpdatedAt: "2026-12-16T18:00:00.000Z",
        officeVisitNotes: "office",
        techVisitNotes: "tech",
        techJob: techCopy,
      },
      "2026-12-16T18:01:00.000Z",
    );
    rememberVisitJob(job({ id: "job-today", date: "2026-12-18", visitNotes: "today" }));
    markVisitJobSynced(job({ id: "job-today", date: "2026-12-18", visitNotes: "today" }));

    dropStaleVisitJobs("2026-12-18");

    assert.equal(readVisitOfflineRecord("job-old"), null);
    assert.equal(readVisitOfflineRecord("job-today")?.job.visitNotes, "today");
    assert.equal(readVisitOfflineRecord("job-pending")?.pending, true);
    assert.equal(readVisitOfflineRecord("job-conflict")?.conflict?.techVisitNotes, "tech");
  });

  it("drops the same stale jobs when caching today's visits", () => {
    storageFull = false;
    memory.clear();
    bindVisitOfflineScope({
      orgId: "org-a",
      userId: "user-a",
      cacheJobs: true,
    });
    markVisitJobSynced(job({ id: "job-old", date: "2026-12-10", assigneeId: "tech-1" }));
    cacheTodayVisitJobs(
      [job({ id: "job-today", date: "2026-12-18", assigneeId: "tech-1" })],
      "2026-12-18",
      { memberId: "tech-1", crewIds: [] },
    );
    assert.equal(readVisitOfflineRecord("job-old"), null);
    assert.equal(readVisitOfflineRecord("job-today")?.job.id, "job-today");
  });
});

describe("visit cache quota", () => {
  it("does not throw when localStorage is full", () => {
    storageFull = false;
    memory.clear();
    bindVisitOfflineScope({
      orgId: "org-a",
      userId: "user-a",
      cacheJobs: true,
    });
    storageFull = true;
    assert.doesNotThrow(() => {
      rememberVisitJob(job({ id: "job-1", date: "2026-12-18" }), { pending: true });
    });
    storageFull = false;
  });
});

describe("missing visit photo", () => {
  it("drops the photo and flags the job", () => {
    const next = dropMissingVisitPhotos(
      job({
        beforePhotos: [
          {
            id: "photo-gone",
            label: "coil.jpg",
            createdAt: "2026-12-18T18:00:00.000Z",
            path: "local:photo-gone",
          },
        ],
        afterPhotos: [
          {
            id: "photo-kept",
            label: "after.jpg",
            createdAt: "2026-12-18T18:05:00.000Z",
            path: "org/job/after/photo-kept.jpg",
          },
        ],
      }),
      ["photo-gone"],
    );
    assert.equal(next.beforePhotos.length, 0);
    assert.equal(next.afterPhotos[0]?.id, "photo-kept");
    assert.match(next.internalNotes, new RegExp(MISSING_PHOTO_MARK));
  });
});
