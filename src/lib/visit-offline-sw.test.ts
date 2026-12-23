import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const source = readFileSync(
  new URL("../../public/visit-offline-sw.js", import.meta.url),
  "utf8",
);

function loadVisitShell() {
  const match = source.match(/function isVisitShell\(url\) \{[\s\S]*?\n\}/);
  assert.ok(match);
  return new Function(`${match[0]}; return isVisitShell;`)() as (url: {
    pathname: string;
  }) => boolean;
}

describe("visit offline shell paths", () => {
  it("caches job visits and old schedule visit links", () => {
    assert.match(source, /jobsflow-visit-offline-v4/);
    assert.doesNotMatch(source, /jobsflow-visit-offline-v3/);
    const isVisitShell = loadVisitShell();
    assert.equal(isVisitShell({ pathname: "/jobs/job-ortiz-broadway" }), true);
    assert.equal(isVisitShell({ pathname: "/jobs/job-ortiz-broadway/" }), true);
    assert.equal(isVisitShell({ pathname: "/schedule/job-ortiz-broadway" }), true);
    assert.equal(isVisitShell({ pathname: "/jobs" }), false);
    assert.equal(isVisitShell({ pathname: "/jobs/new" }), false);
    assert.equal(
      isVisitShell({ pathname: "/jobs/job-ortiz-broadway/edit" }),
      false,
    );
  });
});
