import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { deleteAssessment, emptyAssessment, upsertAssessment } from "./assessments.ts";
import {
  emptyRequest,
  getRequestsSnapshot,
  linkAssessmentRequest,
  scheduleRequestAssessment,
  upsertRequest,
} from "./requests.ts";
import {
  getWorkspaceState,
  resetWorkspaceSessionForTests,
  setWorkspaceStateForTests,
} from "./workspace/store.ts";

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem(key: string) {
      return data.has(key) ? data.get(key)! : null;
    },
    setItem(key: string, value: string) {
      data.set(key, String(value));
    },
    removeItem(key: string) {
      data.delete(key);
    },
  };
}

function installReadyWorkspace() {
  const listeners = new EventTarget();
  const scope = globalThis as typeof globalThis & {
    window?: {
      addEventListener: EventTarget["addEventListener"];
      removeEventListener: EventTarget["removeEventListener"];
      dispatchEvent: EventTarget["dispatchEvent"];
      localStorage: ReturnType<typeof memoryStorage>;
      sessionStorage: ReturnType<typeof memoryStorage>;
    };
  };
  scope.window = {
    addEventListener: listeners.addEventListener.bind(listeners),
    removeEventListener: listeners.removeEventListener.bind(listeners),
    dispatchEvent: listeners.dispatchEvent.bind(listeners),
    localStorage: memoryStorage(),
    sessionStorage: memoryStorage(),
  };
  resetWorkspaceSessionForTests();
  setWorkspaceStateForTests({
    ready: true,
    jobs: [],
    assessments: [],
    requests: [],
    customers: [],
  });
}

describe("deleting an assessment", () => {
  afterEach(() => {
    resetWorkspaceSessionForTests();
  });

  it("removes the request created for that assessment", () => {
    installReadyWorkspace();
    const assessment = emptyAssessment({
      id: "asm-new",
      customerId: "cus-chen",
      siteId: "site-chen-1",
      notes: "Look at the roof",
    });
    upsertAssessment(assessment);
    const linked = linkAssessmentRequest(assessment);
    assert.equal(linked.assessmentId, "asm-new");
    assert.equal(
      getRequestsSnapshot().requests.some((row) => row.id === linked.id),
      true,
    );

    deleteAssessment("asm-new");

    assert.equal(
      getWorkspaceState().assessments.some((row) => row.id === "asm-new"),
      false,
    );
    assert.equal(
      getRequestsSnapshot().requests.some((row) => row.id === linked.id),
      false,
    );
  });

  it("keeps a service request that existed before the assessment", () => {
    installReadyWorkspace();
    const request = upsertRequest(
      emptyRequest({
        id: "req-service",
        customerId: "cus-chen",
        siteId: "site-chen-1",
        title: "No heat",
        kind: "service",
      }),
    ).requests.find((row) => row.id === "req-service")!;
    const scheduled = scheduleRequestAssessment({
      request,
      instructions: "Check the furnace",
      date: "2026-12-24",
      startTime: "09:00",
      durationMinutes: 60,
      later: true,
    });
    assert.equal(scheduled.kind, "assessment");
    assert.ok(scheduled.assessmentId);

    deleteAssessment(scheduled.assessmentId!);

    const kept = getRequestsSnapshot().requests.find(
      (row) => row.id === "req-service",
    );
    assert.ok(kept);
    assert.equal(kept.assessmentId, null);
    assert.equal(kept.kind, "service");
    assert.equal(
      getWorkspaceState().assessments.some(
        (row) => row.id === scheduled.assessmentId,
      ),
      false,
    );
  });
});
