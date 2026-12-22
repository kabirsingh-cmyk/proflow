import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { boardStatusRoute } from "./jobs-board-status.ts";

describe("jobs board status routing", () => {
  it("sends Done, En route, Working, Paused, and Cancelled through visit actions", () => {
    assert.deepEqual(boardStatusRoute("in_progress", "done"), { kind: "complete" });
    assert.deepEqual(boardStatusRoute("scheduled", "en_route"), { kind: "en_route" });
    assert.deepEqual(boardStatusRoute("scheduled", "in_progress"), { kind: "start" });
    assert.deepEqual(boardStatusRoute("paused", "in_progress"), { kind: "resume" });
    assert.deepEqual(boardStatusRoute("in_progress", "paused"), { kind: "pause" });
    assert.deepEqual(boardStatusRoute("scheduled", "cancelled"), { kind: "cancel" });
    assert.deepEqual(boardStatusRoute("scheduled", "scheduled"), { kind: "noop" });
    assert.deepEqual(boardStatusRoute("done", "scheduled"), {
      kind: "set_status",
      status: "scheduled",
    });
  });

  it("wires SchedulePage Done through the board complete flow", () => {
    const source = readFileSync(
      new URL("../components/schedule/SchedulePage.tsx", import.meta.url),
      "utf8",
    );
    assert.match(source, /boardStatusRoute\(job\.status, status\)/);
    assert.match(source, /completeFromBoard\(job\)/);
    assert.match(source, /attachedChecklistsReady\(job\.attachedChecklists\)/);
    assert.match(source, /completeVisit\(job\.id\)/);
    assert.match(source, /shouldAutoInvoiceOnComplete\(job\)/);
    assert.match(source, /createOrOpenInvoiceForJob\(job\.id\)/);
    assert.match(source, /markEnRoute\(job\.id/);
    assert.match(source, /MESSAGING_NOT_APPROVED_MESSAGE/);
    assert.match(source, /startVisit\(job\.id\)/);
    assert.match(source, /resumeVisit\(job\.id\)/);
    assert.match(source, /pauseVisit\(job\.id\)/);
    assert.match(source, /cancelThisVisit\(job\.id\)/);
    assert.doesNotMatch(
      source,
      /function changeJobStatus\(jobId: string, status: JobStatus\) \{\n    setJobStatus\(jobId, status\);/,
    );
  });
});
