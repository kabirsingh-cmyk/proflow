import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  agreementPastEndDate,
  isOverageVisit,
  migrateServiceAgreements,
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
  });
});
