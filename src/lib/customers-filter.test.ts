import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  alignCustomerTypeTags,
  customerTypeOf,
  filterCustomers,
  markCustomersActiveFromJobs,
  statusOf,
  type Customer,
} from "./customers.ts";
import { screenLoadPlan } from "./workspace/screen-plan.ts";

function customer(
  partial: Partial<Customer> & Pick<Customer, "id" | "customerType" | "hasJob">,
): Customer {
  return {
    companyName: partial.companyName ?? partial.id,
    firstName: "",
    lastName: "",
    phone: "",
    email: "",
    contactPreference: null,
    deliveryPreference: "email",
    tags: [],
    archived: false,
    fromImport: false,
    lastVisitAt: null,
    nextVisitAt: null,
    unpaidCents: 0,
    authUserId: null,
    sites: [],
    notes: [],
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    ...partial,
  };
}

describe("customer list filters", () => {
  const book = [
    customer({
      id: "lead-res",
      companyName: "Patel Home",
      customerType: "residential",
      hasJob: false,
    }),
    customer({
      id: "active-com",
      companyName: "Ortiz Facilities",
      customerType: "commercial",
      hasJob: true,
    }),
    customer({
      id: "active-res",
      companyName: "Chen House",
      customerType: "residential",
      hasJob: true,
    }),
    customer({
      id: "lead-com",
      companyName: "Bayview Clinics",
      customerType: "commercial",
      hasJob: false,
    }),
  ];

  it("Lead, Active, Commercial, and Residential each keep the matching customers", () => {
    assert.deepEqual(
      filterCustomers(book, "", ["lead"], "a_z").map((row) => row.id),
      ["lead-com", "lead-res"],
    );
    assert.deepEqual(
      filterCustomers(book, "", ["active"], "a_z").map((row) => row.id),
      ["active-res", "active-com"],
    );
    assert.deepEqual(
      filterCustomers(book, "", ["commercial"], "a_z").map((row) => row.id),
      ["lead-com", "active-com"],
    );
    assert.deepEqual(
      filterCustomers(book, "", ["residential"], "a_z").map((row) => row.id),
      ["active-res", "lead-res"],
    );
    assert.equal(filterCustomers(book, "", [], "a_z").length, 4);
  });

  it("treats a stored service job as Active even when has_job is still false", () => {
    const marked = markCustomersActiveFromJobs(book, [
      { customerId: "lead-com", kind: "job" },
      { customerId: "lead-res", kind: "assessment" },
    ]);
    assert.equal(statusOf(marked.find((row) => row.id === "lead-com")!), "active");
    assert.equal(statusOf(marked.find((row) => row.id === "lead-res")!), "lead");
    assert.deepEqual(
      filterCustomers(marked, "", ["active"], "a_z").map((row) => row.id),
      ["lead-com", "active-res", "active-com"],
    );
    assert.deepEqual(
      filterCustomers(marked, "", ["lead"], "a_z").map((row) => row.id),
      ["lead-res"],
    );
  });

  it("matches Commercial and Residential from stored type, including mixed case", () => {
    const mixed = customer({
      id: "cased",
      customerType: "Residential" as Customer["customerType"],
      hasJob: false,
    });
    assert.equal(customerTypeOf(mixed), "residential");
    assert.deepEqual(
      filterCustomers([mixed], "", ["residential"], "a_z").map((row) => row.id),
      ["cased"],
    );
    assert.deepEqual(filterCustomers([mixed], "", ["commercial"], "a_z"), []);
  });

  it("rewrites a Commercial tag when the stored type is Residential", () => {
    assert.deepEqual(
      alignCustomerTypeTags(["quickbooks", "Commercial"], "residential"),
      ["Residential", "quickbooks"],
    );
  });

  it("loads jobs with the Customers list so Lead and Active can follow real work", () => {
    const plan = screenLoadPlan("/customers", "");
    assert.equal(plan?.scope.customers.kind, "all");
    assert.equal(plan?.scope.jobs.kind, "all");
  });
});
