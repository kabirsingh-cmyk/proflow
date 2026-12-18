import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  applyOfficeQuoteApproval,
  quoteApprovalTotalCents,
  type ApprovalQuote,
} from "./quote-approval.ts";

function tieredSentQuote(): ApprovalQuote {
  return {
    id: "quo-tiered",
    status: "sent",
    taxRateBps: 0,
    validUntil: "2027-01-15",
    acceptedAt: null,
    declinedAt: null,
    approvedVia: null,
    approvedByUserId: null,
    approvedMethod: null,
    approvedByName: null,
    approvalNote: null,
    activity: [],
    updatedAt: "2026-12-05T17:00:00.000Z",
    services: [
      {
        id: "shared",
        name: "Diagnostic",
        description: "",
        quantity: 1,
        unitCents: 10000,
        scheduleNote: "",
        priceBookItemId: null,
        itemType: "labor",
        optional: false,
        tier: null,
      },
      {
        id: "good-line",
        name: "Good repair",
        description: "",
        quantity: 1,
        unitCents: 20000,
        scheduleNote: "",
        priceBookItemId: null,
        itemType: "labor",
        optional: false,
        tier: "good",
      },
      {
        id: "better-line",
        name: "Better repair",
        description: "",
        quantity: 1,
        unitCents: 30000,
        scheduleNote: "",
        priceBookItemId: null,
        itemType: "labor",
        optional: false,
        tier: "better",
      },
      {
        id: "better-opt",
        name: "Better optional coil coat",
        description: "",
        quantity: 1,
        unitCents: 5000,
        scheduleNote: "",
        priceBookItemId: null,
        itemType: "material",
        optional: true,
        tier: "better",
      },
      {
        id: "best-line",
        name: "Best repair",
        description: "",
        quantity: 1,
        unitCents: 40000,
        scheduleNote: "",
        priceBookItemId: null,
        itemType: "labor",
        optional: false,
        tier: "best",
      },
    ],
  };
}

describe("office quote approval", () => {
  it("picks Better, drops the optional line, and records the phone approval", () => {
    const quote = tieredSentQuote();
    const total = quoteApprovalTotalCents(quote, {
      selectedTier: "better",
      selectedOptionalIds: new Set(),
    });
    const result = applyOfficeQuoteApproval(quote, {
      method: "phone",
      approvedByName: "Maya Chen",
      note: "Called after lunch",
      selectedTier: "better",
      selectedOptionalIds: [],
      agreedTotalCents: total,
      approvedByUserId: "user-office",
      recorderName: "Greg Edwards",
    });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.quote.status, "accepted");
    assert.equal(result.quote.approvedVia, "office");
    assert.equal(result.quote.approvedMethod, "phone");
    assert.equal(result.quote.approvedByName, "Maya Chen");
    assert.equal(result.quote.approvalNote, "Called after lunch");
    assert.deepEqual(
      result.quote.services.map((service) => service.id),
      ["shared", "better-line"],
    );
    assert.equal(
      result.quote.services.reduce(
        (sum, service) => sum + service.quantity * service.unitCents,
        0,
      ),
      40000,
    );
    assert.equal(
      result.quote.activity.at(-1)?.label,
      "Approved by phone for Maya Chen",
    );
    assert.equal(result.quote.recordedByName, "Greg Edwards");
    assert.equal(
      result.quote.activity.some((entry) =>
        entry.label.includes("Greg Edwards"),
      ),
      false,
    );
    assert.equal(
      result.quote.services.some((service) => service.tier != null),
      false,
    );
  });

  it("rejects an already accepted quote", () => {
    const quote = { ...tieredSentQuote(), status: "accepted" };
    const result = applyOfficeQuoteApproval(quote, {
      method: "phone",
      approvedByName: "Maya Chen",
      selectedTier: "better",
      selectedOptionalIds: [],
      agreedTotalCents: 0,
      approvedByUserId: "user-office",
      recorderName: "Greg Edwards",
    });
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.equal(result.status, 409);
    assert.equal(result.reason, "already_closed");
  });
});
