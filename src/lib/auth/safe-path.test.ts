import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { NextRequest } from "next/server";
// Loaded first: the Ask JobsFlow modules import the store in a cycle.
import "@/lib/workspace/store";
import { executeSuggestNavigate } from "@/lib/ai/ask-jobsflow/create-proposal";
import { updateSession } from "@/lib/supabase/proxy";
import { safeInternalPath } from "./safe-path.ts";

const OFF_SITE = [
  "/\\evil.example",
  "\\/evil.example",
  "/\t/evil.example",
  "/\n/evil.example",
  "/\r/evil.example",
  "//evil.example",
  "/.//evil.example",
  "/x/..//evil.example",
  "https://evil.example",
  "javascript:alert(1)",
];

const ON_SITE = [
  "/",
  "/portal",
  "/reset-password",
  "/schedule/abc?tab=x#y",
  "/signup?invite=abc%2B1",
  "/jobs?view=dispatch&date=2026-12-24",
];

describe("safeInternalPath", () => {
  it("falls back for anything that could leave this site", () => {
    for (const value of [...OFF_SITE, "", " /portal", "portal", null, undefined]) {
      assert.equal(safeInternalPath(value), "/", JSON.stringify(value));
    }
    assert.equal(safeInternalPath("//evil.example", "/jobs"), "/jobs");
  });

  it("returns paths on this site unchanged", () => {
    for (const value of ON_SITE) assert.equal(safeInternalPath(value), value);
  });

  it("keeps the Ask JobsFlow error for a bad link", () => {
    for (const path of [...OFF_SITE, ""]) {
      const result = executeSuggestNavigate({ path });
      assert.equal(result.ok, false, JSON.stringify(path));
      assert.equal(result.data.error, "invalid_path");
    }
    assert.equal(executeSuggestNavigate({ path: "/jobs?tab=x" }).href, "/jobs?tab=x");
  });
});

describe("signed-in redirects from the sign-in page", () => {
  const env = { ...process.env };
  const realFetch = globalThis.fetch;
  let factors: object[] = [];

  before(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://proj.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-test-key";
    globalThis.fetch = async () => Response.json({ id: "user-1", factors });
  });
  after(() => {
    process.env = env;
    globalThis.fetch = realFetch;
  });

  async function openLogin(next: string) {
    const part = (value: object) =>
      Buffer.from(JSON.stringify(value)).toString("base64url");
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const session = {
      access_token: `${part({ alg: "HS256", typ: "JWT" })}.${part({ sub: "user-1", exp, aal: "aal1", amr: [] })}.${part({})}`,
      refresh_token: "refresh",
      token_type: "bearer",
      expires_in: 3600,
      expires_at: exp,
      user: { id: "user-1", factors },
    };
    const response = await updateSession(
      new NextRequest(
        `https://www.jobsflow.io/login?next=${encodeURIComponent(next)}`,
        {
          headers: {
            cookie: `sb-proj-auth-token=base64-${part(session)}`,
          },
        },
      ),
    );
    return response.headers.get("location");
  }

  it("stays on this site", async () => {
    factors = [];
    for (const next of OFF_SITE) {
      assert.equal(await openLogin(next), "https://www.jobsflow.io/", JSON.stringify(next));
    }
    assert.equal(
      await openLogin("/schedule/abc?tab=x"),
      "https://www.jobsflow.io/schedule/abc?tab=x",
    );
  });

  it("passes only a safe path on to the two-step page", async () => {
    factors = [{ id: "f1", factor_type: "totp", status: "verified" }];
    assert.equal(await openLogin("/\\evil.example"), "https://www.jobsflow.io/mfa");
    assert.equal(
      await openLogin("/portal"),
      "https://www.jobsflow.io/mfa?next=%2Fportal",
    );
  });
});
