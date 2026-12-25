import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  PHOTO_LINK_TTL_MS,
  parseCustomerPhotos,
  photoLinkIsOpen,
  siteAddressLine,
  tokensMatch,
} from "./assessment-photo-link.ts";

describe("assessment photo link", () => {
  it("opens only for a waiting assessment with the matching token", () => {
    assert.equal(
      photoLinkIsOpen({
        status: "waiting_on_customer",
        photoLinkToken: "lnk-real-token",
        token: "lnk-real-token",
        createdAt: new Date().toISOString(),
      }),
      true,
    );
    assert.equal(
      photoLinkIsOpen({
        status: "waiting_on_customer",
        photoLinkToken: "lnk-real-token",
        token: "lnk-other",
      }),
      false,
    );
    assert.equal(
      photoLinkIsOpen({
        status: "completed",
        photoLinkToken: "lnk-real-token",
        token: "lnk-real-token",
      }),
      false,
    );
  });

  it("keeps an open request usable for 30 days and then expires the token", () => {
    const createdAt = "2026-12-02T20:00:00.000Z";
    const createdMs = Date.parse(createdAt);
    assert.equal(
      photoLinkIsOpen({
        status: "waiting_on_customer",
        photoLinkToken: "lnk-real-token",
        token: "lnk-real-token",
        createdAt,
        nowMs: createdMs + PHOTO_LINK_TTL_MS - 1,
      }),
      true,
    );
    assert.equal(
      photoLinkIsOpen({
        status: "waiting_on_customer",
        photoLinkToken: "lnk-real-token",
        token: "lnk-real-token",
        createdAt,
        nowMs: createdMs + PHOTO_LINK_TTL_MS,
      }),
      false,
    );
  });

  it("rejects tokens of different length without throwing", () => {
    assert.equal(tokensMatch("abc", "abcd"), false);
    assert.equal(tokensMatch("", "abc"), false);
  });

  it("keeps stored customer photos and drops incomplete rows", () => {
    const photos = parseCustomerPhotos([
      {
        id: "pho-1",
        label: "roof.jpg",
        createdAt: "2026-12-19T00:00:00.000Z",
        path: "org/assessments/asm/pho-1.jpg",
      },
      { label: "missing-id" },
    ]);
    assert.equal(photos.length, 1);
    assert.equal(photos[0]?.id, "pho-1");
  });

  it("builds a site address without staff notes", () => {
    assert.equal(
      siteAddressLine({
        line1: "10 Main St",
        city: "Oakland",
        state: "CA",
        zip: "94607",
      }),
      "10 Main St, Oakland, CA, 94607",
    );
    assert.equal(siteAddressLine(null), null);
  });
});
