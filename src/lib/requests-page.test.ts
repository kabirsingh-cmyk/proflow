import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { listIncomingRequests } from "./requests-page.ts";
import type { Customer } from "./customers.ts";
import type { Assessment } from "./assessments.ts";

function customer(partial: Partial<Customer> & Pick<Customer, "id">): Customer {
  return {
    companyName: "",
    customerType: "residential",
    firstName: "Linh",
    lastName: "Nguyen",
    phone: "",
    email: "",
    contactPreference: null,
    deliveryPreference: "email",
    tags: [],
    archived: false,
    fromImport: false,
    hasJob: false,
    lastVisitAt: null,
    nextVisitAt: null,
    unpaidCents: 0,
    authUserId: null,
    sites: [],
    agreements: [],
    notes: [],
    createdAt: "2026-11-28T21:00:00.000Z",
    updatedAt: "2026-11-28T21:00:00.000Z",
    ...partial,
  };
}

describe("incoming requests", () => {
  it("lists a contact-form lead with its assessment", () => {
    const rows = listIncomingRequests(
      [
        customer({
          id: "cus-nguyen",
          notes: [
            {
              id: "note-1",
              body: "Came in through contact form. Flexible on day.",
              createdAt: "2026-11-28T21:00:00.000Z",
              scope: "customer",
              siteId: null,
            },
          ],
        }),
        customer({ id: "cus-active", hasJob: true, firstName: "Active" }),
      ],
      [
        {
          id: "asm-1",
          customerId: "cus-nguyen",
          siteId: "site-1",
          status: "draft",
          method: null,
          photoQuestion: "",
          photoLinkToken: null,
          photoLinkCreatedAt: null,
          visitJobId: null,
          visitDate: null,
          visitStartTime: null,
          visitDurationMinutes: null,
          notes: "",
          quoteId: null,
          customerPhotos: [],
          customerReply: "",
          createdAt: "2026-11-28T21:00:00.000Z",
          updatedAt: "2026-11-28T21:00:00.000Z",
        } as Assessment,
      ],
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.customerId, "cus-nguyen");
    assert.equal(rows[0]?.assessmentId, "asm-1");
    assert.equal(rows[0]?.lead, true);
  });
});
