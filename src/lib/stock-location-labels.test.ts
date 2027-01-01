import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const SCREEN_FILES = [
  "../components/inventory/InventoryPage.tsx",
  "../components/inventory/InventoryItemDetail.tsx",
  "../components/inventory/InventoryMoveSheet.tsx",
  "../components/inventory/InventoryCountPanel.tsx",
  "../components/inventory/JobPartsPicker.tsx",
  "../components/schedule/JobDetail.tsx",
  "../components/parts/PartsRequestPanel.tsx",
  "../components/parts/PartsShopQueue.tsx",
  "../components/inventory/InventorySuggestionsPanel.tsx",
  "../components/backoffice/ExceptionDesk.tsx",
];

const MESSAGE_FILES = [
  "./inventory.ts",
  "./inventory-suggestions.ts",
  "./parts-requests.ts",
];

function withoutComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function userFacingHits(source: string): string[] {
  const hits: string[] = [];
  for (const raw of withoutComments(source).split("\n")) {
    let line = raw;
    line = line.replace(/locationType\s*===\s*["']truck["']/g, " ");
    line = line.replace(/location_type\s*===\s*["']truck["']/g, " ");
    line = line.replace(/\b(?:const|let|var)\s+(?:truck|van)\b/gi, " ");
    line = line.replace(/[A-Za-z0-9_]*(?:[Tt]ruck|[Vv]an)[A-Za-z0-9_]*/g, (id) =>
      /^(truck|van)$/i.test(id) ? id : " ",
    );
    line = line.replace(/\$\{\s*(?:truck|van)\s*\}/gi, " ");
    line = line.replace(/\b(?:truck|van)\s*\??\.\s*[A-Za-z_]/gi, " ");
    line = line.replace(/!\s*(?:truck|van)\b/gi, " ");
    line = line.replace(/\b(?:truck|van)\s*\?/gi, " ");
    line = line.replace(/(?:&&|\|\||\(|,|=)\s*(?:truck|van)\b/gi, " ");
    line = line.replace(/\b(?:truck|van)\s*(?:&&|\|\||,|;)/gi, " ");
    if (/\b(?:truck|van)\b/i.test(line)) hits.push(raw.trim());
  }
  return hits;
}

describe("stock location labels", () => {
  it("shows the person's name on stock screens instead of truck or van", () => {
    const found: string[] = [];
    for (const file of SCREEN_FILES) {
      const source = readFileSync(new URL(file, import.meta.url), "utf8");
      const hits = userFacingHits(source);
      if (hits.length) found.push(`${file}: ${hits.join(" | ")}`);
    }
    for (const file of MESSAGE_FILES) {
      const source = readFileSync(new URL(file, import.meta.url), "utf8");
      const hits = userFacingHits(source).filter((line) => /reason\s*:/.test(line));
      if (hits.length) found.push(`${file}: ${hits.join(" | ")}`);
    }
    assert.deepEqual(found, []);
  });
});
