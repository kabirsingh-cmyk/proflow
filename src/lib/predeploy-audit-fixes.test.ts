import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";
import { capAskMessages, ASK_MAX_MESSAGES } from "./ai/ask-limits.ts";
import {
  APP_LOCAL_STORAGE_PREFIXES,
  appLocalStorageKeys,
  clearAppLocalStorage,
  isAppLocalStorageKey,
} from "./auth/clear-app-storage.ts";
import { isDialogEscapeKey } from "./dialog-escape.ts";
import { markdownToHtml } from "./help/markdown.ts";
import {
  invoiceTaxTotalCents,
  liveCollectibleTaxCentsIgnoringStoredTax,
} from "./invoice-tax-total.ts";
import { invoiceTotalCents } from "./invoices.ts";
import {
  DEFAULT_JSON_BODY_MAX_BYTES,
  JsonBodyError,
  isJsonBodyTooLarge,
  readJsonBody,
  readJsonBodyOrEmpty,
  readRequestTextCapped,
} from "./json-body.ts";
import { consumeRateLimit, resetRateLimitForTests, STRIPE_RATE_LIMIT } from "./rate-limit.ts";
import { SECURITY_HEADERS } from "./security-headers.ts";
import {
  PORTAL_CHECKOUT_GENERIC_ERROR,
  portalCheckoutFailureLog,
} from "./stripe/portal-checkout-error.ts";
import {
  assertRequiredSupabaseEnv,
  isLocalDemoEnabled,
  shouldSkipAuthForMissingSupabase,
} from "./supabase/env.ts";
import { quickBooksCallbackErrorCode } from "./quickbooks/oauth-error.ts";

const root = new URL("../../", import.meta.url);

function readRepo(rel: string): string {
  return readFileSync(new URL(rel, root), "utf8");
}

function walk(dir: string, acc: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, acc);
    else acc.push(path);
  }
  return acc;
}

describe("UX-01 dialog escape", () => {
  it("treats Escape as the close key", () => {
    assert.equal(isDialogEscapeKey({ key: "Escape" }), true);
    assert.equal(isDialogEscapeKey({ key: "Enter" }), false);
  });

  it("wires Escape close on the named dialogs", () => {
    const quote = readRepo("src/components/quotes/QuoteApproveDialog.tsx");
    const stop = readRepo("src/components/schedule/AddStopSheet.tsx");
    assert.match(quote, /isDialogEscapeKey/);
    assert.match(quote, /onClose\(\)/);
    assert.match(stop, /isDialogEscapeKey/);
    assert.match(stop, /onClose\(\)/);
  });
});

describe("SEC-15 Stripe Connect throttle", () => {
  it("limits each user separately", () => {
    resetRateLimitForTests();
    const now = 2_000_000;
    for (let i = 0; i < STRIPE_RATE_LIMIT.limit; i += 1) {
      assert.equal(
        consumeRateLimit({
          key: "stripe:user-a",
          limit: STRIPE_RATE_LIMIT.limit,
          windowMs: STRIPE_RATE_LIMIT.windowMs,
          now,
        }).ok,
        true,
      );
    }
    assert.equal(
      consumeRateLimit({
        key: "stripe:user-a",
        limit: STRIPE_RATE_LIMIT.limit,
        windowMs: STRIPE_RATE_LIMIT.windowMs,
        now,
      }).ok,
      false,
    );
    assert.equal(
      consumeRateLimit({
        key: "stripe:user-b",
        limit: STRIPE_RATE_LIMIT.limit,
        windowMs: STRIPE_RATE_LIMIT.windowMs,
        now,
      }).ok,
      true,
    );
  });

  it("throttles Connect routes and leaves the webhook alone", () => {
    for (const rel of [
      "src/app/api/integrations/stripe/connect/route.ts",
      "src/app/api/integrations/stripe/callback/route.ts",
      "src/app/api/integrations/stripe/disconnect/route.ts",
      "src/app/api/integrations/stripe/refresh/route.ts",
      "src/app/api/integrations/stripe/status/route.ts",
    ]) {
      assert.match(readRepo(rel), /enforceStripeRateLimit/);
    }
    assert.equal(
      readRepo("src/app/api/integrations/stripe/webhook/route.ts").includes(
        "enforceStripeRateLimit",
      ),
      false,
    );
    assert.match(
      readRepo("src/lib/stripe/connection.ts"),
      /current_user_is_office_or_above/,
    );
  });
});

describe("SEC-04 security headers", () => {
  it("sets the required headers and skips CSP", () => {
    const keys = SECURITY_HEADERS.map((header) => header.key);
    assert.deepEqual(keys, [
      "X-Content-Type-Options",
      "Referrer-Policy",
      "X-Frame-Options",
      "Permissions-Policy",
    ]);
    assert.equal(
      SECURITY_HEADERS.find((header) => header.key === "X-Content-Type-Options")
        ?.value,
      "nosniff",
    );
    assert.match(
      SECURITY_HEADERS.find((header) => header.key === "Permissions-Policy")
        ?.value ?? "",
      /geolocation=\(self\)/,
    );
    assert.equal(keys.includes("Content-Security-Policy"), false);
    assert.match(readRepo("next.config.ts"), /SECURITY_HEADERS/);
  });
});

describe("QA-02 error pages", () => {
  it("adds app error and global error UI without a monitoring vendor", () => {
    const errorPage = readRepo("src/app/error.tsx");
    const globalError = readRepo("src/app/global-error.tsx");
    assert.match(errorPage, /"use client"/);
    assert.match(errorPage, /retry/);
    assert.match(globalError, /<html/);
    assert.match(globalError, /<body/);
    assert.equal(/sentry/i.test(errorPage + globalError), false);
  });
});

describe("QA-07 sign-out storage", () => {
  it("clears notify log, portal customer id, and other app keys", () => {
    const store = new Map<string, string>([
      ["proflow.notify.sent.v1", "[]"],
      ["proflow.portal.customerId", "cust_1"],
      ["jobsflow.visit-offline.scope.v2", "scope"],
      ["unrelated", "keep"],
    ]);
    const storage = {
      get length() {
        return store.size;
      },
      key(index: number) {
        return [...store.keys()][index] ?? null;
      },
      removeItem(key: string) {
        store.delete(key);
      },
    };
    const removed = clearAppLocalStorage(storage);
    assert.equal(removed.includes("proflow.notify.sent.v1"), true);
    assert.equal(removed.includes("proflow.portal.customerId"), true);
    assert.equal(store.has("unrelated"), true);
    assert.equal(store.has("proflow.portal.customerId"), false);
    assert.equal(isAppLocalStorageKey("proflow.notify.sent.v1"), true);
    assert.deepEqual(appLocalStorageKeys(["proflow.a", "other"]), ["proflow.a"]);
    assert.equal(APP_LOCAL_STORAGE_PREFIXES.includes("proflow."), true);
  });

  it("clears storage from the sign-out route and client log-out paths", () => {
    assert.match(readRepo("src/app/auth/signout/route.ts"), /clearAppLocalStorageScript/);
    assert.match(readRepo("src/components/AppShell.tsx"), /clearAppLocalStorage/);
    assert.match(readRepo("src/components/portal/PortalShell.tsx"), /clearAppLocalStorage/);
  });
});

describe("TEST-06 and QA-06 Supabase env", () => {
  const keys = [
    "NEXT_PUBLIC_SUPABASE_URL",
    "NEXT_PUBLIC_SUPABASE_ANON_KEY",
    "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
    "JOBSFLOW_LOCAL_DEMO",
    "NODE_ENV",
    "VERCEL_ENV",
  ] as const;
  const saved: Record<string, string | undefined> = {};
  for (const key of keys) saved[key] = process.env[key];

  afterEach(() => {
    for (const key of keys) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  });

  it("does not skip login redirect when Supabase env is missing", () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    delete process.env.JOBSFLOW_LOCAL_DEMO;
    process.env.NODE_ENV = "development";
    delete process.env.VERCEL_ENV;
    assert.equal(shouldSkipAuthForMissingSupabase(), false);
    assert.match(readRepo("src/lib/supabase/proxy.ts"), /shouldSkipAuthForMissingSupabase/);
    assert.match(readRepo("src/lib/supabase/proxy.ts"), /pathname = "\/login"|pathname = '\/login'|redirectUrl.pathname = "\/login"/);
  });

  it("keeps the local demo only behind JOBSFLOW_LOCAL_DEMO", () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    process.env.NODE_ENV = "development";
    process.env.JOBSFLOW_LOCAL_DEMO = "1";
    assert.equal(isLocalDemoEnabled(), true);
    assert.equal(shouldSkipAuthForMissingSupabase(), true);
    process.env.NODE_ENV = "production";
    assert.equal(isLocalDemoEnabled(), false);
  });

  it("fails loudly in production without printing secret values", () => {
    process.env.NODE_ENV = "production";
    delete process.env.VERCEL_ENV;
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    delete process.env.JOBSFLOW_LOCAL_DEMO;
    assert.throws(
      () => assertRequiredSupabaseEnv(),
      (error: unknown) => {
        assert.equal(error instanceof Error, true);
        const message = error instanceof Error ? error.message : "";
        assert.match(message, /NEXT_PUBLIC_SUPABASE_ANON_KEY/);
        assert.equal(message.includes("https://example.supabase.co"), false);
        return true;
      },
    );
  });
});

describe("TEST-04 Ask and JSON caps", () => {
  it("keeps only the most recent Ask messages", () => {
    const messages = Array.from({ length: ASK_MAX_MESSAGES + 5 }, (_, index) => ({
      role: index % 2 === 0 ? ("user" as const) : ("assistant" as const),
      content: `m${index}`,
    }));
    const capped = capAskMessages(messages);
    assert.equal(capped.length, ASK_MAX_MESSAGES);
    assert.equal(capped[0]?.content, "m5");
    assert.equal(capped.at(-1)?.content, `m${ASK_MAX_MESSAGES + 4}`);
  });

  it("rejects an oversized JSON body", async () => {
    const body = "x".repeat(DEFAULT_JSON_BODY_MAX_BYTES + 10);
    const request = new Request("http://localhost/api", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    });
    await assert.rejects(
      () => readJsonBody(request),
      (error: unknown) => isJsonBodyTooLarge(error),
    );
  });

  it("parses a small JSON body and treats empty as empty", async () => {
    const request = new Request("http://localhost/api", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ orgId: "abc" }),
    });
    assert.deepEqual(await readJsonBody(request), { orgId: "abc" });
    const empty = new Request("http://localhost/api", { method: "POST" });
    assert.deepEqual(await readJsonBodyOrEmpty(empty), {});
  });

  it("caps raw text reads used by JSON webhook parsers", async () => {
    const request = new Request("http://localhost/hook", {
      method: "POST",
      body: "123456",
    });
    await assert.rejects(
      () => readRequestTextCapped(request, 4),
      (error: unknown) => error instanceof JsonBodyError && error.status === 413,
    );
  });

  it("routes no longer call request.json directly", () => {
    const apiRoot = new URL("../../src/app/api", import.meta.url).pathname;
    const leftovers = walk(apiRoot).filter(
      (path) =>
        path.endsWith(".ts") && readFileSync(path, "utf8").includes("request.json("),
    );
    assert.deepEqual(leftovers, []);
  });

  it("caps Ask message count in the route and the model runner", () => {
    assert.match(readRepo("src/app/api/ai/ask/route.ts"), /capAskMessages/);
    assert.match(readRepo("src/lib/ai/ask-jobsflow/run.ts"), /capAskMessages/);
    assert.match(readRepo("src/app/api/ai/ask/route.ts"), /ASK_JSON_BODY_MAX_BYTES/);
  });
});

describe("SEC-09 help markdown", () => {
  it("does not emit raw HTML or img onerror", () => {
    const html = markdownToHtml(
      'Hello <img src=x onerror="alert(1)"> [bad](javascript:alert(1))',
    );
    assert.equal(/<img\b/i.test(html), false);
    assert.equal(/<img[^>]*onerror/i.test(html), false);
    assert.match(html, /&lt;img src=x onerror=/);
    assert.equal(html.includes("javascript:"), false);
    assert.match(html, /Hello/);
  });

  it("still renders markdown, help images, and callouts", () => {
    const html = markdownToHtml(
      "# Title\n\n> [!NOTE]\n> Keep going\n\n![Visit](https://example.com/a.png?fit=max&auto=format)\n",
    );
    assert.match(html, /<h1/);
    assert.match(html, /help-callout/);
    assert.equal(html.includes('<p><div class="help-callout'), false);
    assert.match(html, /Keep going/);
    assert.match(html, /<img src="https:\/\/example.com\/a.png\?fit=max&amp;auto=format"/);
  });

  it("renders 23 callouts once each, in order, without leftover tokens", () => {
    const kinds = ["NOTE", "TIP", "WARNING", "IMPORTANT", "CAUTION"] as const;
    const markdown = Array.from({ length: 23 }, (_, index) => {
      const kind = kinds[index % kinds.length];
      return `> [!${kind}]\n> Callout ${index} costs $5 and $$.`;
    }).join("\n\n");
    const html = markdownToHtml(markdown);
    const rendered = [...html.matchAll(/help-callout help-callout-([a-z]+)/g)].map(
      (match) => match[1],
    );
    assert.equal(rendered.length, 23);
    assert.deepEqual(
      rendered,
      Array.from({ length: 23 }, (_, index) => kinds[index % kinds.length].toLowerCase()),
    );
    for (let index = 0; index < 23; index += 1) {
      assert.equal(html.split(`Callout ${index} costs $5 and $$.`).length - 1, 1);
    }
    assert.equal(html.includes("HELP_CALLOUT_SLOT_"), false);
    assert.equal(html.includes('<p><div class="help-callout'), false);
  });

  it("keeps an ordered list start of 2", () => {
    const html = markdownToHtml("2. Continue after the figure\n3. Next step\n");
    assert.match(html, /<ol start="2">/);
  });

  it("renders every help article with its source callouts in order", () => {
    const helpRoot = new URL("../../content/help", import.meta.url);
    const files = walk(helpRoot.pathname).filter((path) => path.endsWith(".md"));
    assert.equal(files.length > 0, true);
    for (const path of files) {
      const markdown = readFileSync(path, "utf8");
      const source = [
        ...markdown.matchAll(/^>\s*\[!(NOTE|TIP|WARNING|IMPORTANT|CAUTION)\]\s*$/gim),
      ].map((match) => match[1].toLowerCase());
      const html = markdownToHtml(markdown);
      const rendered = [...html.matchAll(/help-callout help-callout-([a-z]+)/g)].map(
        (match) => match[1],
      );
      assert.deepEqual(rendered, source, path);
      assert.equal(html.includes("HELP_CALLOUT_SLOT_"), false, path);
      assert.equal(html.includes('<p><div class="help-callout'), false, path);
    }
  });
});

describe("SEC-17 QuickBooks callback error", () => {
  it("maps unknown error query values to a fixed code", () => {
    assert.equal(quickBooksCallbackErrorCode("access_denied"), "access_denied");
    assert.equal(
      quickBooksCallbackErrorCode("<script>alert(1)</script>"),
      "oauth_denied",
    );
    const source = readRepo("src/app/api/integrations/quickbooks/callback/route.ts");
    assert.match(source, /quickBooksCallbackErrorCode/);
    assert.equal(source.includes('back(request, "error", error)'), false);
    assert.match(source, /console\.error\("\[quickbooks callback\]", message\)/);
    assert.match(source, /token_exchange_failed/);
    assert.equal(source.includes("request.url"), true);
    assert.equal(/console\.error\([^)]*request/.test(source), false);
    assert.equal(/console\.error\([^)]*\bcode\b/.test(source), false);
  });
});

describe("AI outcome JSON bound", () => {
  it("returns null from boundedJson when stringify throws", () => {
    const source = readRepo("src/app/api/ai/outcome/route.ts");
    const start = source.indexOf("function boundedJson");
    const end = source.indexOf("export async function POST");
    const bounded = source.slice(start, end);
    assert.match(bounded, /catch \{\s*return null;\s*\}/);
    assert.equal(bounded.includes("isJsonBodyTooLarge"), false);
    assert.equal(bounded.includes("NextResponse"), false);
  });
});

describe("BUG-07 portal checkout error", () => {
  it("returns a generic customer message and logs the Stripe text", () => {
    assert.equal(
      PORTAL_CHECKOUT_GENERIC_ERROR,
      "Could not start card payment. Try again.",
    );
    assert.equal(
      portalCheckoutFailureLog(new Error("No such customer: cus_secret")),
      "No such customer: cus_secret",
    );
    const source = readRepo("src/app/api/portal/invoices/[id]/checkout/route.ts");
    assert.match(source, /PORTAL_CHECKOUT_GENERIC_ERROR/);
    assert.equal(source.includes("err.message"), false);
  });
});

describe("MAINT-02 invoice tax cents", () => {
  it("uses stored tax cents instead of the rate, in integer cents", () => {
    const invoice = {
      lineItems: [
        {
          id: "l1",
          description: "Labor",
          quantity: 1,
          unitCents: 21625,
        },
      ],
      taxRateBps: 800,
      taxCents: 1050,
    };
    assert.equal(invoiceTotalCents(invoice), 22675);
    assert.equal(
      invoiceTaxTotalCents({
        subtotalCents: 21625,
        taxRateBps: 800,
        taxCents: 1050,
      }),
      22675,
    );
    assert.notEqual(
      liveCollectibleTaxCentsIgnoringStoredTax({
        subtotalCents: 21625,
        taxRateBps: 800,
      }),
      22675,
    );
  });

  it("makes collectible cents use the three-argument tax total", () => {
    const migration = readRepo(
      "supabase/migrations/20270120010000_invoice_collectible_tax_cents.sql",
    );
    assert.match(migration, /p_invoice.tax_cents/);
    assert.match(
      migration,
      /invoice_total_cents\(\s*p_invoice.line_items,\s*p_invoice.tax_rate_bps,\s*p_invoice.tax_cents/,
    );
    assert.match(migration, /Do not apply/);
  });
});
