import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  agreementIsEnded,
  agreementPastEndDate,
  isOverageVisit,
  migrateServiceAgreements,
  visitDateInAgreementTerm,
  visitsUsedLabel,
} from "./service-agreements-core.ts";

describe("service agreement helpers", () => {
  it("counts a visit as overage only after the allowance is used up", () => {
    assert.equal(isOverageVisit(12, 12), false);
    assert.equal(isOverageVisit(13, 12), true);
    assert.equal(visitsUsedLabel(7, 12), "7 of 12");
  });

  it("ends an active agreement only after the end date", () => {
    assert.equal(
      agreementPastEndDate({ status: "active", endDate: "2026-12-18" }, "2026-12-18"),
      false,
    );
    assert.equal(
      agreementPastEndDate({ status: "active", endDate: "2026-12-18" }, "2026-12-19"),
      true,
    );
    assert.equal(
      agreementPastEndDate({ status: "ended", endDate: "2026-12-01" }, "2026-12-19"),
      false,
    );
  });

  it("keeps one agreement per series when migrating", () => {
    const rows = migrateServiceAgreements(
      [
        {
          id: "agr-1",
          name: "RTU PM",
          startDate: "2026-01-01",
          endDate: "2026-12-31",
          visitAllowance: 12,
          seriesId: "series-a",
        },
        {
          id: "agr-2",
          name: "Duplicate series",
          startDate: "2026-01-01",
          endDate: "2026-12-31",
          visitAllowance: 4,
          seriesId: "series-a",
        },
      ],
      "cus-chen",
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.id, "agr-1");
    assert.equal(rows[0]?.customerId, "cus-chen");
    assert.equal(rows[0]?.termStartDate, "2026-01-01");
  });

  it("counts a visit only inside the current term", () => {
    const agreement = {
      startDate: "2026-01-01",
      termStartDate: "2026-06-01",
      endDate: "2026-12-31",
    };
    assert.equal(visitDateInAgreementTerm("2026-05-31", agreement), false);
    assert.equal(visitDateInAgreementTerm("2026-06-01", agreement), true);
    assert.equal(visitDateInAgreementTerm("2026-12-31", agreement), true);
    assert.equal(visitDateInAgreementTerm("2027-01-01", agreement), false);
  });

  it("treats a past end date as ended without changing the stored status", () => {
    assert.equal(
      agreementIsEnded({ status: "active", endDate: "2026-12-18" }, "2026-12-19"),
      true,
    );
    assert.equal(
      agreementIsEnded({ status: "active", endDate: "2026-12-18" }, "2026-12-18"),
      false,
    );
  });
});
