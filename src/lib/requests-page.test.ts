import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { can, capabilityForPath } from "./permissions.ts";
import {
  emptyRequest,
  filterRequests,
  requestDisplayStatus,
  requestReferenceLines,
} from "./requests.ts";
import {
  matchCustomerByContact,
  planContactFormSubmit,
} from "./request-intake.ts";
import { emptyCustomer, emptySite } from "./customers.ts";
import { emptyAssessment } from "./assessments.ts";
import { emptyQuote } from "./quotes.ts";
import { screenLoadPlan } from "./workspace/screen-plan.ts";

const migration = readFileSync(
  new URL(
    "../../supabase/migrations/20270122010000_requests.sql",
    import.meta.url,
  ),
  "utf8",
);

describe("requests page", () => {
  it("keeps Requests on the office sales permission and hides it from a field tech", () => {
    assert.equal(can("owner", "nav.sales"), true);
    assert.equal(can("office", "nav.sales"), true);
    assert.equal(can("tech", "nav.sales"), false);
    assert.equal(can("tech", "nav.quotes"), false);
    assert.equal(can("tech", "nav.assessments"), false);
    assert.equal(capabilityForPath("/requests"), "nav.sales");
    assert.equal(capabilityForPath("/requests/req-1"), "nav.sales");
    assert.equal(capabilityForPath("/f/edwards-hvac"), null);
  });

  it("derives Jobber list statuses from the linked assessment", () => {
    const request = emptyRequest({
      id: "req-1",
      lifecycle: "open",
      assessmentId: "asm-1",
    });
    assert.equal(requestDisplayStatus(request, null, "2026-12-23"), "new");
    assert.equal(
      requestDisplayStatus(
        request,
        emptyAssessment({ id: "asm-1", status: "draft", visitDate: null }),
        "2026-12-23",
      ),
      "unscheduled",
    );
    assert.equal(
      requestDisplayStatus(
        request,
        emptyAssessment({
          id: "asm-1",
          status: "visit_scheduled",
          visitDate: "2026-12-23",
        }),
        "2026-12-23",
      ),
      "today",
    );
    assert.equal(
      requestDisplayStatus(
        request,
        emptyAssessment({
          id: "asm-1",
          status: "visit_scheduled",
          visitDate: "2026-12-28",
        }),
        "2026-12-23",
      ),
      "upcoming",
    );
    assert.equal(
      requestDisplayStatus(
        request,
        emptyAssessment({
          id: "asm-1",
          status: "visit_scheduled",
          visitDate: "2026-12-18",
        }),
        "2026-12-23",
      ),
      "overdue",
    );
    assert.equal(
      requestDisplayStatus(
        { ...request, lifecycle: "converted" },
        emptyAssessment({ id: "asm-1", status: "completed" }),
        "2026-12-23",
      ),
      "converted",
    );
  });

  it("filters by status and created date", () => {
    const rows = [
      emptyRequest({
        id: "req-new",
        lifecycle: "open",
        createdAt: "2026-12-22T12:00:00.000Z",
      }),
      emptyRequest({
        id: "req-old",
        lifecycle: "archived",
        createdAt: "2026-11-02T12:00:00.000Z",
      }),
    ];
    const filtered = filterRequests(rows, [], "new", "last_30", "2026-12-23");
    assert.deepEqual(
      filtered.map((row) => row.id),
      ["req-new"],
    );
  });

  it("matches a customer by phone, then email", () => {
    const customers = [
      { id: "cus-1", phone: "(415) 555-0188", email: "maya@example.com", archived: false },
      { id: "cus-2", phone: "", email: "other@example.com", archived: true },
    ];
    assert.equal(
      matchCustomerByContact(customers, "4155550188", ""),
      "cus-1",
    );
    assert.equal(
      matchCustomerByContact(customers, "", "OTHER@example.com"),
      "cus-2",
    );
    assert.equal(matchCustomerByContact(customers, "555", "none@example.com"), null);
  });

  it("plans a public submit as a customer plus request, with no assessment", () => {
    const plan = planContactFormSubmit(
      [],
      {
        name: "Linh Nguyen",
        company: "Bayview Clinics",
        phone: "6505550190",
        email: "linh@bayviewclinics.com",
        address: "900 El Camino Real",
        title: "Pharmacy cooler",
        details: "Cooler alarm overnight.",
        availability: "Morning",
      },
      "2026-12-23",
    );
    assert.equal(plan.createdCustomer, true);
    assert.equal(plan.customer.hasJob, false);
    assert.equal(plan.request.source, "contact_form");
    assert.equal(plan.request.assessmentId, null);
    assert.equal(plan.request.lifecycle, "open");
    assert.match(plan.request.history[0]?.text ?? "", /contact form/);
  });

  it("matches an existing customer and does not create a second one", () => {
    const customer = emptyCustomer();
    customer.id = "cus-chen";
    customer.phone = "(415) 555-0188";
    customer.email = "maya.chen@harborviewpm.com";
    const site = emptySite();
    site.id = "site-chen-1";
    site.line1 = "412 Valencia St";
    customer.sites = [site];
    const plan = planContactFormSubmit(
      [customer],
      {
        name: "Maya Chen",
        company: "",
        phone: "415-555-0188",
        email: "",
        address: "412 Valencia St",
        title: "RTU noise",
        details: "RTU-2 rattle",
        availability: "Morning",
      },
      "2026-12-23",
    );
    assert.equal(plan.createdCustomer, false);
    assert.equal(plan.matchedCustomerId, "cus-chen");
    assert.equal(plan.request.customerId, "cus-chen");
    assert.equal(plan.request.siteId, "site-chen-1");
    assert.equal(plan.createdSite, false);
  });

  it("keeps request details out of quote line items", () => {
    const request = emptyRequest({
      title: "Pharmacy cooler",
      details: "Do not copy this into a line item",
    });
    const quote = emptyQuote({ customerId: "cus-1", siteId: "site-1" });
    assert.equal(quote.services.length, 0);
    assert.equal(
      quote.services.some((line) => line.name?.includes("Do not copy")),
      false,
    );
    assert.ok(requestReferenceLines(request).includes(request.details));
  });

  it("loads requests for the Requests screen and keeps the query org-scoped in source", () => {
    const plan = screenLoadPlan("/requests", "");
    assert.equal(plan?.scope.requests.kind, "all");
    const store = readFileSync(
      new URL("./workspace/store.ts", import.meta.url),
      "utf8",
    );
    assert.match(store, /runScopedSelect\(sb, "requests", orgId/);
    assert.match(store, /requestToRow\(request, orgId\)/);
  });

  it("scopes the requests table to the organization and office roles", () => {
    assert.match(migration, /organization_id uuid not null/);
    assert.match(migration, /current_user_is_office_or_above/);
    assert.match(migration, /current_user_org_ids/);
    assert.match(migration, /grant select, insert, update, delete on public\.requests to authenticated/);
    assert.match(migration, /revoke all on public\.requests from public, anon/);
    assert.match(migration, /assert_billing_write_policies/);
    assert.doesNotMatch(migration, /create table[\s\S]*assessments/);
  });
});
