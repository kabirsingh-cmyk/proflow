import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  getStripeAppUrl,
  stripeConnectRefreshUrl,
  stripeConnectReturnUrl,
} from "./urls.ts";

describe("stripe Connect return URLs", () => {
  const keys = [
    "NEXT_PUBLIC_APP_URL",
    "NEXT_PUBLIC_SITE_URL",
    "NEXT_PUBLIC_VERCEL_ENV",
    "VERCEL_ENV",
    "VERCEL_URL",
  ] as const;
  const original = Object.fromEntries(
    keys.map((key) => [key, process.env[key]]),
  ) as Record<(typeof keys)[number], string | undefined>;

  afterEach(() => {
    for (const key of keys) {
      const value = original[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it("builds return and refresh URLs on the Payments tab", () => {
    const appUrl = "https://www.jobsflow.io";
    assert.equal(
      stripeConnectReturnUrl(appUrl),
      "https://www.jobsflow.io/profile?stripe=connected#payments",
    );
    assert.equal(
      stripeConnectRefreshUrl(appUrl),
      "https://www.jobsflow.io/profile?stripe=refresh#payments",
    );
  });

  it("prefers NEXT_PUBLIC_APP_URL", () => {
    process.env.NEXT_PUBLIC_APP_URL = "https://preview.example.test/";
    process.env.NEXT_PUBLIC_SITE_URL = "https://www.jobsflow.io";
    assert.equal(getStripeAppUrl("https://other.example.test"), "https://preview.example.test");
  });

  it("uses the existing NEXT_PUBLIC_SITE_URL when APP_URL is unset", () => {
    delete process.env.NEXT_PUBLIC_APP_URL;
    process.env.NEXT_PUBLIC_SITE_URL = "https://www.jobsflow.io";
    delete process.env.VERCEL_ENV;
    delete process.env.NEXT_PUBLIC_VERCEL_ENV;
    assert.equal(getStripeAppUrl(), "https://www.jobsflow.io");
  });

  it("keeps Preview deploys on their own host", () => {
    delete process.env.NEXT_PUBLIC_APP_URL;
    process.env.NEXT_PUBLIC_SITE_URL = "https://www.jobsflow.io";
    process.env.VERCEL_ENV = "preview";
    assert.equal(
      getStripeAppUrl("https://proflow-git-feat.vercel.app"),
      "https://proflow-git-feat.vercel.app",
    );
  });

  it("falls back to https://www.jobsflow.io when unset", () => {
    delete process.env.NEXT_PUBLIC_APP_URL;
    delete process.env.NEXT_PUBLIC_SITE_URL;
    delete process.env.VERCEL_ENV;
    delete process.env.NEXT_PUBLIC_VERCEL_ENV;
    delete process.env.VERCEL_URL;
    assert.equal(getStripeAppUrl(), "https://www.jobsflow.io");
  });
});
