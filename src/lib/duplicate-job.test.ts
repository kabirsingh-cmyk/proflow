import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildDuplicatedJob,
  DUPLICATE_RECURRING_BLOCKED_MESSAGE,
  getDuplicateJobBlockReason,
  type DuplicateJobSource,
} from "./duplicate-job.ts";

function sampleJob(
  partial?: Partial<DuplicateJobSource>,
): DuplicateJobSource {
  return {
    id: "job-src",
    kind: "job",
    title: "Sprinkler winterization",
    service: "Irrigation",
    customerId: "cust-1",
    siteId: "site-1",
    address: "1 Main St",
    accessNotes: "Gate code 1234",
    crewId: "crew-1",
    assigneeId: "mem-1",
    startTime: "10:30",
    durationMinutes: 45,
    priority: "high",
    recurrence: "one_off",
    seriesId: null,
    recurrenceEndDate: null,
    visitBillingMode: "per_visit",
    sortOrder: 40,
    lat: 37.7,
    lng: -122.4,
    priceCents: 15000,
    retentionBps: 0,
    billingType: "flat_rate",
    priceBookLines: [
      {
        id: "pbl-old",
        priceBookItemId: "pbi-1",
        name: "Winterize",
        description: "Blow out lines",
        quantity: 1,
        unitCents: 15000,
        itemType: "labor",
      },
    ],
    onDemand: false,
    notes: "Plan note",
    internalNotes: "Office note",
    attachedChecklists: [
      {
        id: "att-old",
        templateId: "tpl-1",
        templateName: "HVAC readings",
        attachedAt: "2026-12-01T10:00:00.000Z",
        items: [
          {
            id: "cq-1",
            label: "System serviced",
            type: "checkbox",
            required: true,
            unit: "",
            sortOrder: 0,
            checked: true,
            numberValue: null,
            textValue: "",
          },
        ],
      },
    ],
    ...partial,
  };
}

describe("buildDuplicatedJob", () => {
  it("copies plan fields and resets execution state", () => {
    const source = sampleJob();
    const copy = buildDuplicatedJob(source, {
      date: "2026-12-15",
      now: "2026-12-15T18:00:00.000Z",
      newId: "job-copy",
    });
    assert.ok(copy);
    assert.equal(copy.id, "job-copy");
    assert.notEqual(copy.id, source.id);
    assert.equal(copy.status, "scheduled");
    assert.equal(copy.date, "2026-12-15");
    assert.equal(copy.title, "Sprinkler winterization (copy)");
    assert.equal(copy.customerId, "cust-1");
    assert.equal(copy.siteId, "site-1");
    assert.equal(copy.accessNotes, "Gate code 1234");
    assert.equal(copy.crewId, "crew-1");
    assert.equal(copy.assigneeId, "mem-1");
    assert.equal(copy.startTime, "10:30");
    assert.equal(copy.durationMinutes, 45);
    assert.equal(copy.billingType, "flat_rate");
    assert.equal(copy.priceCents, 15000);
    assert.equal(copy.notes, "Plan note");
    assert.equal(copy.internalNotes, "Office note");
    assert.equal(copy.priceBookLines.length, 1);
    assert.notEqual(copy.priceBookLines[0].id, "pbl-old");
    assert.equal(copy.priceBookLines[0].name, "Winterize");
    assert.equal(copy.seriesId, null);
    assert.equal(copy.recurrence, "one_off");

    assert.equal(copy.visitNotes, "");
    assert.equal(copy.customerReportNotes, "");
    assert.equal(copy.charges.length, 0);
    assert.equal(copy.beforePhotos.length, 0);
    assert.equal(copy.afterPhotos.length, 0);
    assert.equal(copy.invoiceId, null);
    assert.equal(copy.completedAt, null);
    assert.equal(copy.startedAt, null);
    assert.equal(copy.onSiteAccumulatedMs, 0);
    assert.equal(copy.partsRequestId, null);
    assert.equal(copy.partsQuoteId, null);
    assert.equal(copy.diagnoseNotes, "");
    assert.equal(copy.workOrderPhase, "open");
    assert.equal(copy.currentVisitIndex, 1);
    assert.equal(copy.visits.length, 1);
    assert.equal(copy.visits[0].status, "scheduled");
    assert.equal(copy.visits[0].completedAt, null);
    assert.equal(copy.visits[0].invoiceId, null);
    assert.equal(copy.driveMinutes, null);

    assert.equal(copy.attachedChecklists.length, 1);
    assert.notEqual(copy.attachedChecklists[0].id, "att-old");
    assert.equal(copy.attachedChecklists[0].items[0].checked, false);
  });

  it("refuses route stops", () => {
    assert.equal(
      buildDuplicatedJob(sampleJob({ kind: "stop" }), { date: "2026-12-15" }),
      null,
    );
    assert.match(
      getDuplicateJobBlockReason(sampleJob({ kind: "stop" })) || "",
      /Route stops/i,
    );
  });

  it("refuses recurring cadence so a second series cannot start", () => {
    for (const recurrence of ["weekly", "biweekly", "monthly"] as const) {
      const source = sampleJob({ recurrence });
      assert.equal(
        getDuplicateJobBlockReason(source),
        DUPLICATE_RECURRING_BLOCKED_MESSAGE,
      );
      assert.equal(
        buildDuplicatedJob(source, {
          date: "2026-12-20",
          newId: "job-series-copy",
        }),
        null,
      );
    }
  });

  it("refuses series members even if cadence were cleared", () => {
    const sibling = sampleJob({
      recurrence: "one_off",
      seriesId: "job-anchor",
    });
    assert.equal(
      getDuplicateJobBlockReason(sibling),
      DUPLICATE_RECURRING_BLOCKED_MESSAGE,
    );
    assert.equal(
      buildDuplicatedJob(sibling, { date: "2026-12-20" }),
      null,
    );
  });

  it("allows on_demand and one_off without a series", () => {
    assert.equal(
      getDuplicateJobBlockReason(sampleJob({ recurrence: "on_demand" })),
      null,
    );
    assert.ok(
      buildDuplicatedJob(sampleJob({ recurrence: "on_demand" }), {
        date: "2026-12-15",
        newId: "job-od",
      }),
    );
  });
});
