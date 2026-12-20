import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  assessmentsListRedirect,
  canSeeSalesNav,
  parseSalesLayout,
  parseSalesType,
  quotesListRedirect,
  salesHrefForRole,
  salesTypesForRole,
} from "./sales-page.ts";

describe("sales list redirects", () => {
  it("sends the old quotes list to the Sales quotes list", () => {
    assert.equal(
      quotesListRedirect(),
      "/sales?type=quotes&layout=list",
    );
  });

  it("sends the old assessments list to the Sales assessments list", () => {
    assert.equal(
      assessmentsListRedirect(),
      "/sales?type=assessments&layout=list",
    );
  });

  it("keeps the original query string", () => {
    assert.equal(
      quotesListRedirect("status=sent&q=maple"),
      "/sales?status=sent&q=maple&type=quotes&layout=list",
    );
    assert.equal(
      assessmentsListRedirect({ filter: "waiting", tag: ["a", "b"] }),
      "/sales?filter=waiting&tag=a&tag=b&type=assessments&layout=list",
    );
  });

  it("does not let an old type or layout hide the redirected list", () => {
    assert.equal(
      quotesListRedirect("type=all&layout=board&q=filter"),
      "/sales?type=quotes&layout=list&q=filter",
    );
  });
});

describe("sales types by role", () => {
  it("shows every sales type to owner, admin, and office", () => {
    for (const role of ["owner", "admin", "office"] as const) {
      assert.deepEqual(salesTypesForRole(role), [
        "all",
        "assessments",
        "quotes",
      ]);
      assert.equal(canSeeSalesNav(role), true, role);
      assert.equal(salesHrefForRole(role), "/sales", role);
    }
  });

  it("hides Sales from a field tech", () => {
    assert.deepEqual(salesTypesForRole("tech"), []);
    assert.equal(canSeeSalesNav("tech"), false);
  });

  it("falls back to a type the role can open", () => {
    assert.equal(parseSalesType("quotes", ["assessments"]), "assessments");
    assert.equal(parseSalesType("nope", ["all", "quotes"]), "all");
    assert.equal(parseSalesLayout("board"), "board");
    assert.equal(parseSalesLayout(null), "list");
  });
});
