import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { can, capabilityForPath } from "./permissions.ts";
import {
  archiveRequest,
  convertRequestToQuote,
  createdOn,
  emptyRequest,
  filterRequests,
  requestAlreadyConverted,
  requestDisplayStatus,
  requestPrivateNote,
  requestReferenceLines,
  scheduleRequestAssessment,
  upsertRequest,
} from "./requests.ts";
import {
  matchCustomerByContact,
  planContactFormSubmit,
  shopDateFromIso,
} from "./request-intake.ts";
import { submitContactFormRequest } from "./contact-form-server.ts";
import { emptyCustomer, emptySite } from "./customers.ts";
import { emptyAssessment } from "./assessments.ts";
import { emptyQuote } from "./quotes.ts";
import { upsertJob } from "./schedule.ts";
import {
  getWorkspaceState,
  resetWorkspaceSessionForTests,
  setWorkspaceStateForTests,
} from "./workspace/store.ts";
import { screenLoadPlan } from "./workspace/screen-plan.ts";
import type { SupabaseClient } from "@supabase/supabase-js";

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

  it("treats a completed assessment as the assessment status", () => {
    const request = emptyRequest({
      id: "req-asm",
      kind: "assessment",
      assessmentId: "asm-1",
    });
    assert.equal(
      requestDisplayStatus(
        request,
        emptyAssessment({ id: "asm-1", status: "completed" }),
        "2026-12-23",
      ),
      "assessment",
    );
  });

  it("filters by customer and site", () => {
    const rows = [
      emptyRequest({
        id: "req-chen",
        customerId: "cus-chen",
        siteId: "site-chen-1",
        createdAt: "2026-12-22T12:00:00.000Z",
      }),
      emptyRequest({
        id: "req-ortiz",
        customerId: "cus-ortiz",
        siteId: "site-ortiz-1",
        createdAt: "2026-12-22T12:00:00.000Z",
      }),
    ];
    const filtered = filterRequests(rows, [], "all", "all", "2026-12-23", "", "", {
      customerId: "cus-chen",
      siteId: "site-chen-1",
    });
    assert.deepEqual(
      filtered.map((row) => row.id),
      ["req-chen"],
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
    const page = readFileSync(
      new URL("../components/requests/RequestsPage.tsx", import.meta.url),
      "utf8",
    );
    assert.match(page, /ClickableRow/);
    assert.match(page, /`\/requests\/\$\{request\.id\}`/);
    assert.match(page, /\/customers\/\$\{customer\.id\}/);
  });

  it("scopes the requests table to the organization and office roles", () => {
    assert.match(migration, /organization_id uuid not null/);
    assert.match(migration, /current_user_is_office_or_above/);
    assert.match(migration, /current_user_org_ids/);
    assert.match(migration, /grant select, insert, update, delete on public\.requests to authenticated/);
    assert.match(migration, /revoke all on public\.requests from public, anon/);
    assert.match(migration, /assert_billing_write_policies/);
    assert.match(migration, /billing_write_insert on public\.stripe_invoice_charges/);
    assert.match(migration, /billing_write_update on public\.stripe_invoice_charges/);
    assert.match(migration, /billing_write_delete on public\.stripe_invoice_charges/);
    assert.doesNotMatch(migration, /grant .*stripe_invoice_charges/);
    assert.doesNotMatch(migration, /create table[\s\S]*assessments/);
  });

  it("uses the shop date for created-on filters", () => {
    assert.equal(shopDateFromIso("2026-12-24T07:30:00.000Z"), "2026-12-23");
    assert.equal(
      createdOn(emptyRequest({ createdAt: "2026-12-24T07:30:00.000Z" })),
      "2026-12-23",
    );
  });

  it("leaves a matched customer's staff fields unchanged", async () => {
    const writes: string[] = [];
    const customerRow = {
      id: "cus-keep",
      organization_id: "org-1",
      company_name: "Harbor",
      customer_type: "commercial",
      first_name: "Maya",
      last_name: "Chen",
      phone: "(415) 555-0188",
      email: "maya@example.com",
      tags: ["vip"],
      custom_field_values: { gate: "4421" },
      archived: false,
      from_import: false,
      has_job: true,
    };
    const siteRow = {
      id: "site-keep",
      organization_id: "org-1",
      customer_id: "cus-keep",
      name: "Tower",
      kind: "commercial",
      line1: "412 Valencia St",
      line2: "",
      city: "San Francisco",
      state: "CA",
      zip: "94103",
      country: "US",
      is_primary: true,
      is_billing: true,
      locked_gate: false,
      dog_on_site: false,
      access_notes: "Roof hatch badge",
      note: "Call Maya",
    };
    const sb = {
      from(table: string) {
        const query = {
          select() {
            return query;
          },
          eq() {
            return query;
          },
          update() {
            writes.push(`update:${table}`);
            return query;
          },
          upsert() {
            writes.push(`upsert:${table}`);
            return Promise.resolve({ error: null });
          },
          insert() {
            writes.push(`insert:${table}`);
            return Promise.resolve({ error: null });
          },
          then(resolve: (value: { data: unknown; error: null }) => void) {
            const data =
              table === "customers"
                ? [customerRow]
                : table === "sites"
                  ? [siteRow]
                  : [];
            resolve({ data, error: null });
          },
        };
        return query;
      },
    } as unknown as SupabaseClient;

    await submitContactFormRequest(
      sb,
      {
        id: "org-1",
        name: "Shop",
        settings: {
          contactFormLeadsReceived: 0,
        } as never,
      },
      {
        name: "Maya Chen",
        company: "",
        phone: "4155550188",
        email: "",
        address: "",
        title: "Noise",
        details: "RTU rattle",
        availability: "Morning",
      },
    );

    assert.equal(writes.includes("upsert:customers"), false);
    assert.equal(writes.includes("update:customer_staff"), false);
    assert.equal(writes.includes("upsert:sites"), false);
    assert.equal(writes.includes("update:site_staff"), false);
    assert.equal(writes.includes("insert:sites"), false);
    assert.deepEqual(customerRow.tags, ["vip"]);
    assert.deepEqual(customerRow.custom_field_values, { gate: "4421" });
    assert.equal(siteRow.access_notes, "Roof hatch badge");
    assert.equal(siteRow.note, "Call Maya");
    assert.equal(writes.includes("insert:requests"), true);
  });

  it("moves an existing assessment visit instead of booking a second job", () => {
    installReadyWorkspace();
    const request = upsertRequest(
      emptyRequest({
        id: "req-move",
        customerId: "cus-chen",
        siteId: "site-chen-1",
        title: "Move visit",
      }),
    ).requests.find((row) => row.id === "req-move")!;
    const scheduled = scheduleRequestAssessment({
      request,
      instructions: "Roof",
      date: "2026-12-24",
      startTime: "09:00",
      durationMinutes: 60,
      later: false,
    });
    const jobId = getWorkspaceState().assessments.find(
      (item) => item.id === scheduled.assessmentId,
    )!.visitJobId!;
    const moved = scheduleRequestAssessment({
      request: scheduled,
      instructions: "Roof hatch",
      date: "2026-12-26",
      startTime: "11:00",
      durationMinutes: 90,
      later: false,
    });
    assert.equal(
      getWorkspaceState().assessments.find((item) => item.id === moved.assessmentId)
        ?.visitJobId,
      jobId,
    );
    assert.equal(getWorkspaceState().jobs.find((job) => job.id === jobId)?.date, "2026-12-26");
    assert.equal(
      getWorkspaceState().jobs.find((job) => job.id === jobId)?.startTime,
      "11:00",
    );
  });

  it("cancels the visit when scheduling later or archiving", () => {
    installReadyWorkspace();
    const request = upsertRequest(
      emptyRequest({
        id: "req-later",
        customerId: "cus-chen",
        siteId: "site-chen-1",
        title: "Later",
      }),
    ).requests.find((row) => row.id === "req-later")!;
    const scheduled = scheduleRequestAssessment({
      request,
      instructions: "Roof",
      date: "2026-12-24",
      startTime: "09:00",
      durationMinutes: 60,
      later: false,
    });
    const jobId = getWorkspaceState().assessments.find(
      (item) => item.id === scheduled.assessmentId,
    )!.visitJobId!;
    scheduleRequestAssessment({
      request: scheduled,
      instructions: "Roof",
      date: "2026-12-24",
      startTime: "09:00",
      durationMinutes: 60,
      later: true,
    });
    assert.equal(
      getWorkspaceState().jobs.find((job) => job.id === jobId)?.status,
      "cancelled",
    );
    assert.equal(
      getWorkspaceState().assessments.find((item) => item.id === scheduled.assessmentId)
        ?.visitJobId,
      null,
    );

    const again = upsertRequest(
      emptyRequest({
        id: "req-archive-visit",
        customerId: "cus-chen",
        siteId: "site-chen-1",
        title: "Archive visit",
      }),
    ).requests.find((row) => row.id === "req-archive-visit")!;
    const booked = scheduleRequestAssessment({
      request: again,
      instructions: "Roof",
      date: "2026-12-24",
      startTime: "09:00",
      durationMinutes: 60,
      later: false,
    });
    const archiveJob = getWorkspaceState().assessments.find(
      (item) => item.id === booked.assessmentId,
    )!.visitJobId!;
    archiveRequest(booked);
    assert.equal(
      getWorkspaceState().jobs.find((job) => job.id === archiveJob)?.status,
      "cancelled",
    );
    assert.equal(
      getWorkspaceState().assessments.find((item) => item.id === booked.assessmentId)
        ?.visitJobId,
      null,
    );

    const doneReq = upsertRequest(
      emptyRequest({
        id: "req-done-visit",
        customerId: "cus-chen",
        siteId: "site-chen-1",
        title: "Done visit",
      }),
    ).requests.find((row) => row.id === "req-done-visit")!;
    const doneBooked = scheduleRequestAssessment({
      request: doneReq,
      instructions: "Roof",
      date: "2026-12-24",
      startTime: "09:00",
      durationMinutes: 60,
      later: false,
    });
    const doneJobId = getWorkspaceState().assessments.find(
      (item) => item.id === doneBooked.assessmentId,
    )!.visitJobId!;
    upsertJob({
      ...getWorkspaceState().jobs.find((job) => job.id === doneJobId)!,
      status: "done",
    });
    archiveRequest(doneBooked);
    assert.equal(
      getWorkspaceState().jobs.find((job) => job.id === doneJobId)?.status,
      "done",
    );
    assert.equal(
      getWorkspaceState().assessments.find((item) => item.id === doneBooked.assessmentId)
        ?.visitJobId,
      doneJobId,
    );
  });

  it("does not convert a request that already has a quote or job", () => {
    const request = emptyRequest({
      id: "req-converted",
      lifecycle: "converted",
      quoteId: "quote-1",
    });
    assert.equal(requestAlreadyConverted(request), true);
    const next = convertRequestToQuote(request, "quote-2");
    assert.equal(next.quoteId, "quote-1");
    const wizard = readFileSync(
      new URL("../components/quotes/QuoteWizard.tsx", import.meta.url),
      "utf8",
    );
    const jobWizard = readFileSync(
      new URL("../components/schedule/JobWizard.tsx", import.meta.url),
      "utf8",
    );
    assert.match(wizard, /requestAlreadyConverted/);
    assert.match(wizard, /Open the quote/);
    assert.match(jobWizard, /requestAlreadyConverted/);
    assert.match(jobWizard, /Open the job/);
  });

  it("copies details and availability into private notes, not line items", () => {
    const request = emptyRequest({
      details: "Cooler alarm",
      availability: "Morning",
    });
    assert.equal(
      requestPrivateNote(request),
      "Cooler alarm\nAvailability: Morning",
    );
    const quote = emptyQuote({ customerId: "cus-1", siteId: "site-1" });
    assert.equal(quote.services.length, 0);
    assert.equal(quote.customerMessage.includes("Cooler alarm"), false);
  });
});
