import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  agreementIsEnded,
  agreementPastEndDate,
  isOverageVisit,
  migrateServiceAgreements,
  laterOverageVisitToFlag,
  visitDateInAgreementTerm,
  visitIsEarlierThan,
  visitsUsedLabel,
} from "./service-agreements-core.ts";

describe("service agreement helpers", () => {
  it("counts a visit as overage only after the allowance is used up", () => {
    assert.equal(isOverageVisit(12, 12), false);
    assert.equal(isOverageVisit(13, 12), true);
    assert.equal(visitsUsedLabel(7, 12), "7 of 12");
  });

  it("flags the later visit when the earlier date is completed second", () => {
    const allowance = 1;
    const dec5 = {
      id: "job-dec-5",
      date: "2026-12-05",
      status: "scheduled",
      hasInvoice: false,
    };
    const dec12 = {
      id: "job-dec-12",
      date: "2026-12-12",
      status: "scheduled",
      hasInvoice: false,
    };
    const visits = [dec5, dec12];

    dec12.status = "done";
    const earlierWhenLaterDone = visits.filter(
      (visit) => visit.status === "done" && visitIsEarlierThan(visit, dec12),
    ).length;
    assert.equal(isOverageVisit(earlierWhenLaterDone + 1, allowance), false);
    assert.equal(laterOverageVisitToFlag(visits, dec12, allowance), null);

    dec5.status = "done";
    const earlierWhenEarlierDone = visits.filter(
      (visit) => visit.status === "done" && visitIsEarlierThan(visit, dec5),
    ).length;
    assert.equal(isOverageVisit(earlierWhenEarlierDone + 1, allowance), false);
    assert.equal(laterOverageVisitToFlag(visits, dec5, allowance)?.id, "job-dec-12");

    dec12.hasInvoice = true;
    assert.equal(laterOverageVisitToFlag(visits, dec5, allowance), null);
  });

  it("treats only earlier visits as already used", () => {
    const dec5 = { id: "job-dec-5", date: "2026-12-05" };
    const dec12 = { id: "job-dec-12", date: "2026-12-12" };
    assert.equal(visitIsEarlierThan(dec5, dec12), true);
    assert.equal(visitIsEarlierThan(dec12, dec5), false);
    assert.equal(
      visitIsEarlierThan({ id: "job-a", date: "2026-12-05" }, dec5),
      true,
    );
    assert.equal(
      visitIsEarlierThan({ id: "job-z", date: "2026-12-05" }, dec5),
      false,
    );
    const earlierForDec5 = [dec12].filter((visit) => visitIsEarlierThan(visit, dec5)).length;
    assert.equal(isOverageVisit(earlierForDec5 + 1, 1), false);
    const earlierForDec12 = [dec5].filter((visit) => visitIsEarlierThan(visit, dec12)).length;
    assert.equal(isOverageVisit(earlierForDec12 + 1, 1), true);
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
