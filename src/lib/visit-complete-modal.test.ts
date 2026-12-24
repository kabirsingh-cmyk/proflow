import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
const jobDetail = readFileSync(
  new URL("../components/schedule/JobDetail.tsx", import.meta.url),
  "utf8",
);

describe("complete visit sheet", () => {
  it("keeps the complete visit dialog opaque on the visit page", () => {
    assert.match(jobDetail, /className="visit-complete-modal panel"/);
    assert.match(css, /\.visit-page \.panel,[\s\S]*background: transparent/);
    assert.match(
      css,
      /\.visit-page \.visit-complete-modal\.panel \{[\s\S]*background: var\(--surface\)/,
    );
    assert.match(
      css,
      /\.visit-page \.visit-complete-modal\.panel \{[\s\S]*padding: 1rem 1\.1rem 1\.2rem/,
    );
    assert.match(css, /\.visit-complete-modal \{[\s\S]*background: var\(--bg\)/);
  });
});
