/**
 * Bug #38 — unknown-sender org routing.
 * Run: npm test
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { resolveUnknownSenderOrg } from "./resolve-unknown-sender-org.ts";

type CustomerRow = { organization_id: string; email?: string };

function mockSb(opts: {
  customersByDomain?: Record<string, CustomerRow[]>;
  /** If set, fail the test when inbound_reply_tokens is touched. */
  forbidTokenScan?: boolean;
  tokenOrgs?: string[];
}): {
  sb: SupabaseClient;
  queries: { table: string; filter?: string }[];
} {
  const queries: { table: string; filter?: string }[] = [];
  const customersByDomain = opts.customersByDomain ?? {};

  const sb = {
    from(table: string) {
      queries.push({ table });
      if (table === "inbound_reply_tokens") {
        if (opts.forbidTokenScan !== false) {
          assert.fail(
            "inbound_reply_tokens must not be scanned for unknown-sender routing (#38)",
          );
        }
        return {
          select() {
            return {
              limit() {
                return Promise.resolve({
                  data: (opts.tokenOrgs ?? []).map((organization_id) => ({
                    organization_id,
                  })),
                  error: null,
                });
              },
            };
          },
        };
      }
      if (table !== "customers") {
        return {
          select() {
            return {
              ilike() {
                return Promise.resolve({ data: [], error: null });
              },
            };
          },
        };
      }
      return {
        select() {
          return {
            ilike(_col: string, pattern: string) {
              queries[queries.length - 1]!.filter = pattern;
              const domain = pattern.replace(/^%@/, "");
              const data = customersByDomain[domain] ?? [];
              return Promise.resolve({ data, error: null });
            },
          };
        },
      };
    },
  };

  return { sb: sb as unknown as SupabaseClient, queries };
}

describe("resolveUnknownSenderOrg (#38)", () => {
  it("does not route public-domain spam to the sole org that has reply tokens", async () => {
    const { sb, queries } = mockSb({
      customersByDomain: {},
      forbidTokenScan: true,
      // Would previously steal into Edwards when this was the only token org.
      tokenOrgs: ["org-edwards-only"],
    });

    const result = await resolveUnknownSenderOrg(
      sb,
      "viagra-deals@gmail.com",
    );

    assert.equal(result, null);
    assert.ok(
      !queries.some((q) => q.table === "inbound_reply_tokens"),
      "must not query inbound_reply_tokens",
    );
  });

  it("does not fall back to sole token org when work-domain has no customer hits", async () => {
    const { sb, queries } = mockSb({
      customersByDomain: {
        "totally-unknown-vendor.example": [],
      },
      forbidTokenScan: true,
      tokenOrgs: ["org-edwards-only"],
    });

    const result = await resolveUnknownSenderOrg(
      sb,
      "sales@totally-unknown-vendor.example",
    );

    assert.equal(result, null);
    assert.ok(
      queries.some(
        (q) =>
          q.table === "customers" &&
          q.filter === "%@totally-unknown-vendor.example",
      ),
    );
    assert.ok(!queries.some((q) => q.table === "inbound_reply_tokens"));
  });

  it("does not guess when work-domain matches multiple orgs", async () => {
    const { sb } = mockSb({
      customersByDomain: {
        "acme-hvac.com": [
          { organization_id: "org-a", email: "bob@acme-hvac.com" },
          { organization_id: "org-b", email: "carol@acme-hvac.com" },
        ],
      },
    });

    const result = await resolveUnknownSenderOrg(
      sb,
      "unknown.person@acme-hvac.com",
    );

    assert.equal(result, null);
  });

  it("routes via unique work-domain match", async () => {
    const { sb, queries } = mockSb({
      customersByDomain: {
        "paulsenmedical.com": [
          { organization_id: "org-edwards", email: "ap@paulsenmedical.com" },
          {
            organization_id: "org-edwards",
            email: "billing@paulsenmedical.com",
          },
        ],
      },
    });

    const result = await resolveUnknownSenderOrg(
      sb,
      "new.contact@paulsenmedical.com",
    );

    assert.deepEqual(result, {
      organizationId: "org-edwards",
      reason: "unknown_sender",
    });
    assert.ok(
      queries.some(
        (q) => q.table === "customers" && q.filter === "%@paulsenmedical.com",
      ),
    );
    assert.ok(!queries.some((q) => q.table === "inbound_reply_tokens"));
  });

  it("ignores public email domains even if customers share them", async () => {
    const { sb } = mockSb({
      customersByDomain: {
        "gmail.com": [
          { organization_id: "org-edwards", email: "customer@gmail.com" },
        ],
      },
    });

    const result = await resolveUnknownSenderOrg(sb, "spam@gmail.com");
    assert.equal(result, null);
  });
});
