import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildCustomerBookCsv,
  CUSTOMER_BOOK_CSV_HEADERS,
  type CustomerBookRow,
  type CustomerBookSite,
} from "./customer-book-export.ts";

function site(partial?: Partial<CustomerBookSite>): CustomerBookSite {
  return {
    name: "",
    kind: "commercial",
    line1: "",
    line2: "",
    city: "",
    state: "",
    zip: "",
    country: "US",
    isPrimary: true,
    isBilling: true,
    lockedGate: false,
    dogOnSite: false,
    accessNotes: "",
    ...partial,
  };
}

function sampleCustomer(partial?: Partial<CustomerBookRow>): CustomerBookRow {
  return {
    companyName: "Bay HVAC Partners",
    customerType: "commercial",
    firstName: "Jordan",
    lastName: "Lee",
    phone: "(415) 555-0177",
    email: "jordan@bayhvac.com",
    tags: ["hvac", "commercial"],
    archived: false,
    contactPreference: "calls",
    deliveryPreference: "email",
    hasJob: true,
    unpaidCents: 12500,
    lastVisitAt: null,
    nextVisitAt: null,
    sites: [
      site({
        name: "Market HQ",
        kind: "commercial",
        line1: "900 Market St",
        city: "San Francisco",
        state: "CA",
        zip: "94102",
        accessNotes: "Dock B",
        isPrimary: true,
        isBilling: true,
      }),
      site({
        name: "Retail annex",
        kind: "retail",
        line1: "12 Castro St",
        city: "Mountain View",
        state: "CA",
        zip: "94041",
        isPrimary: false,
        isBilling: false,
      }),
    ],
    ...partial,
  };
}

describe("buildCustomerBookCsv", () => {
  it("emits header and one row per site", () => {
    const csv = buildCustomerBookCsv([sampleCustomer()]);
    const lines = csv.trim().split("\n");
    assert.equal(lines[0], CUSTOMER_BOOK_CSV_HEADERS.join(","));
    assert.equal(lines.length, 3);
    assert.match(lines[1]!, /Market HQ/);
    assert.match(lines[2]!, /Retail annex/);
  });

  it("emits a contact-only row when a customer has no sites", () => {
    const csv = buildCustomerBookCsv([sampleCustomer({ sites: [] })]);
    const lines = csv.trim().split("\n");
    assert.equal(lines.length, 2);
    assert.match(lines[1]!, /Bay HVAC Partners,commercial,Jordan,Lee/);
    assert.match(lines[1]!, /jordan@bayhvac\.com/);
  });

  it("escapes commas and quotes in fields", () => {
    const csv = buildCustomerBookCsv([
      sampleCustomer({
        companyName: 'Lee "Bay" HVAC, LLC',
        sites: [
          site({
            name: "Main",
            line1: "1 Main, Suite 2",
            city: "SF",
            state: "CA",
            zip: "94102",
            accessNotes: 'Say "dock"',
          }),
        ],
      }),
    ]);
    assert.match(csv, /"Lee ""Bay"" HVAC, LLC"/);
    assert.match(csv, /"1 Main, Suite 2"/);
    assert.match(csv, /"Say ""dock"""/);
  });

  it("returns header-only CSV for an empty book", () => {
    const csv = buildCustomerBookCsv([]);
    assert.equal(csv, `${CUSTOMER_BOOK_CSV_HEADERS.join(",")}\n`);
  });

  it("prefixes formula-like cells with a single quote", () => {
    const csv = buildCustomerBookCsv([
      sampleCustomer({
        companyName: "=1+1",
        firstName: "+cmd",
        lastName: "-drop",
        email: "@evil",
        sites: [
          site({
            name: "Main",
            line1: "\tTABBED",
            accessNotes: "\rCRLF note",
          }),
        ],
      }),
    ]);
    assert.match(csv, /'=1\+1/);
    assert.match(csv, /'\+cmd/);
    assert.match(csv, /'-drop/);
    assert.match(csv, /'@evil/);
    // Tab alone is not a CSV delimiter, so the neutralized cell stays unquoted.
    assert.match(csv, /'\tTABBED/);
    assert.match(csv, /"'\rCRLF note"/);
  });
});
