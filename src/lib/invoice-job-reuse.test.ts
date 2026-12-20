import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { liveInvoiceForJob } from "./invoice-job-reuse.ts";

describe("invoice reuse for a job", () => {
  const draft = {
    id: "inv-overage",
    jobId: "job-13",
    status: "draft",
  };
  const sent = {
    id: "inv-sent",
    jobId: "job-13",
    status: "sent",
  };
  const voided = {
    id: "inv-void",
    jobId: "job-13",
    status: "void",
  };

  it("returns the overage draft so a later bill does not create another invoice", () => {
    const found = liveInvoiceForJob([draft], {
      id: "job-13",
      invoiceId: "inv-overage",
    });
    assert.equal(found?.id, "inv-overage");
  });

  it("finds the live invoice by job id when the job link is missing", () => {
    const found = liveInvoiceForJob([voided, sent], {
      id: "job-13",
      invoiceId: null,
    });
    assert.equal(found?.id, "inv-sent");
  });

  it("ignores a change-order invoice so the job invoice stays the live one", () => {
    const found = liveInvoiceForJob(
      [
        {
          id: "inv-co",
          jobId: "job-13",
          status: "draft",
          changeOrderId: "co-3",
        },
        sent,
      ],
      { id: "job-13", invoiceId: "inv-sent" },
    );
    assert.equal(found?.id, "inv-sent");
  });

  it("ignores a retention release so the job invoice stays the live one", () => {
    const found = liveInvoiceForJob(
      [
        {
          id: "inv-rel",
          jobId: "job-13",
          status: "draft",
          isRetentionRelease: true,
        },
        sent,
      ],
      { id: "job-13", invoiceId: "inv-sent" },
    );
    assert.equal(found?.id, "inv-sent");
  });

  it("ignores a void invoice so the job can be billed again", () => {
    const found = liveInvoiceForJob([voided], {
      id: "job-13",
      invoiceId: "inv-void",
    });
    assert.equal(found, null);
  });
});
