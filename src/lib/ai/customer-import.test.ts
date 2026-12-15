import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  demoCustomerImportRows,
  normalizeCustomerImportRow,
  parseCustomerImportJson,
} from "./customer-import-types.ts";

describe("customer-import extract parse", () => {
  it("normalizes a commercial row and formats phone", () => {
    const row = normalizeCustomerImportRow({
      companyName: "Bay HVAC Partners",
      customerType: "commercial",
      firstName: "Jordan",
      lastName: "Lee",
      phone: "4155550177",
      email: "jordan@bayhvac.com",
      line1: "900 Market St",
      city: "San Francisco",
      state: "CA",
      zip: "94102",
    });
    assert.ok(row);
    assert.equal(row!.companyName, "Bay HVAC Partners");
    assert.equal(row!.customerType, "commercial");
    assert.match(row!.phone, /415/);
  });

  it("splits a single full name when lastName is empty", () => {
    const row = normalizeCustomerImportRow({
      companyName: "",
      customerType: "residential",
      firstName: "Sam Patel",
      lastName: "",
      phone: "",
      email: "",
      line1: "",
      city: "",
      state: "",
      zip: "",
    });
    assert.ok(row);
    assert.equal(row!.firstName, "Sam");
    assert.equal(row!.lastName, "Patel");
    assert.equal(row!.customerType, "residential");
  });

  it("rejects empty rows", () => {
    assert.equal(
      normalizeCustomerImportRow({
        companyName: "",
        customerType: "residential",
        firstName: "",
        lastName: "",
        phone: "1",
        email: "",
        line1: "",
        city: "",
        state: "",
        zip: "",
      }),
      null,
    );
  });

  it("parses customers array JSON", () => {
    const rows = parseCustomerImportJson({
      customers: [
        {
          companyName: "Acme",
          customerType: "commercial",
          firstName: "",
          lastName: "",
          phone: "",
          email: "",
          line1: "",
          city: "",
          state: "",
          zip: "",
        },
        {
          companyName: "",
          customerType: "residential",
          firstName: "",
          lastName: "",
          phone: "",
          email: "",
          line1: "",
          city: "",
          state: "",
          zip: "",
        },
      ],
    });
    assert.ok(rows);
    assert.equal(rows!.length, 1);
    assert.equal(rows![0]!.companyName, "Acme");
  });

  it("demo rows include sample commercial and residential", () => {
    const rows = demoCustomerImportRows();
    assert.ok(rows.length >= 2);
    assert.ok(rows.some((r) => r.customerType === "commercial"));
    assert.ok(rows.some((r) => r.customerType === "residential"));
  });
});
