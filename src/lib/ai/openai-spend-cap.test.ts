import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, describe, it } from "node:test";
import {
  OPENAI_MONTHLY_CAP_CENTS,
  OPENAI_SPEND_CAP_ERROR,
  OPENAI_SPEND_CAP_REASON,
  createMemoryOpenAiSpendStore,
  setOpenAiSpendNowForTests,
  setOpenAiSpendStoreForTests,
  utcCalendarMonth,
} from "./openai-spend-cap.ts";
import { costMicrosForUsage } from "./pricing.ts";
import { OPENAI_RATE_LIMIT } from "../rate-limit.ts";
import { runAi } from "./run.ts";
import { runAiTranscribe } from "./transcribe.ts";

const migration = readFileSync(
  new URL(
    "../../../supabase/migrations/20270121010000_openai_org_monthly_spend.sql",
    import.meta.url,
  ),
  "utf8",
);

const originalFetch = globalThis.fetch;
const originalKey = process.env.OPENAI_API_KEY;

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalKey == null) delete process.env.OPENAI_API_KEY;
  else process.env.OPENAI_API_KEY = originalKey;
  setOpenAiSpendStoreForTests(null);
  setOpenAiSpendNowForTests(null);
});

function chatOk(
  usage?: { prompt_tokens: number; completion_tokens: number },
  model = "gpt-4.1-mini",
) {
  return new Response(
    JSON.stringify({
      model,
      choices: [
        {
          message: { role: "assistant", content: "{\"ok\":true}" },
        },
      ],
      usage,
    }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );
}

describe("OpenAI monthly spend migration", () => {
  it("stores integer cents per organization and UTC month", () => {
    assert.match(migration, /create table if not exists public\.openai_org_monthly_spend/);
    assert.match(migration, /spend_cents bigint not null default 0/);
    assert.match(migration, /primary key \(organization_id, period_month\)/);
    assert.match(migration, /record_openai_org_spend_micros/);
    assert.match(migration, /billing_write_insert/);
    assert.match(migration, /Do not apply until Kabir OKs/);
    assert.doesNotMatch(migration, /numeric|real|double precision|float/i);
  });
});

describe("OpenAI monthly spend cap", () => {
  it("keeps the existing per-user request limit", () => {
    assert.equal(OPENAI_RATE_LIMIT.limit, 30);
    assert.equal(OPENAI_RATE_LIMIT.windowMs, 10 * 60 * 1000);
  });

  it("stores and compares the cap in integer cents", () => {
    assert.equal(OPENAI_MONTHLY_CAP_CENTS, 50_000);
    assert.equal(Number.isInteger(OPENAI_MONTHLY_CAP_CENTS), true);
    const micros = costMicrosForUsage({
      model: "gpt-4.1",
      inputTokens: 1_000_000,
      outputTokens: 0,
    });
    assert.equal(Number.isInteger(micros), true);
    assert.equal(micros, 2_000_000);
  });

  it("lets a shop under the cap call OpenAI and records usage cost", async () => {
    process.env.OPENAI_API_KEY = "test-key";
    const store = createMemoryOpenAiSpendStore();
    setOpenAiSpendStoreForTests(store);
    setOpenAiSpendNowForTests(new Date("2026-12-15T12:00:00Z"));
    let calls = 0;
    globalThis.fetch = (async () => {
      calls += 1;
      return chatOk({ prompt_tokens: 1_000_000, completion_tokens: 0 }, "gpt-4.1");
    }) as typeof fetch;

    const result = await runAi({
      feature: "ask_jobsflow",
      promptVersion: "test",
      organizationId: "org-a",
      model: "gpt-4.1",
      messages: [{ role: "user", content: "hello" }],
      requireJson: false,
    });

    assert.equal(result.ok, true);
    assert.equal(calls, 1);
    const snap = store.snapshot("org-a", "2026-12-01");
    assert.equal(Number.isInteger(snap.spendCents), true);
    assert.equal(snap.spendCents, 200);
    assert.equal(snap.remainderMicros, 0);
  });

  it("refuses at the cap and does not call OpenAI", async () => {
    process.env.OPENAI_API_KEY = "test-key";
    const store = createMemoryOpenAiSpendStore();
    await store.addMicros("org-a", "2026-12-01", OPENAI_MONTHLY_CAP_CENTS * 10_000);
    setOpenAiSpendStoreForTests(store);
    setOpenAiSpendNowForTests(new Date("2026-12-15T12:00:00Z"));
    let calls = 0;
    globalThis.fetch = (async () => {
      calls += 1;
      throw new Error("OpenAI should not be called");
    }) as typeof fetch;

    const result = await runAi({
      feature: "ask_jobsflow",
      promptVersion: "test",
      organizationId: "org-a",
      messages: [{ role: "user", content: "hello" }],
      requireJson: false,
    });

    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.reason, OPENAI_SPEND_CAP_REASON);
      assert.equal(result.error, OPENAI_SPEND_CAP_ERROR);
    }
    assert.equal(calls, 0);
    assert.equal(store.snapshot("org-a", "2026-12-01").spendCents, 50_000);
  });

  it("does not count one shop's spend against another shop", async () => {
    process.env.OPENAI_API_KEY = "test-key";
    const store = createMemoryOpenAiSpendStore();
    await store.addMicros("org-a", "2026-12-01", OPENAI_MONTHLY_CAP_CENTS * 10_000);
    setOpenAiSpendStoreForTests(store);
    setOpenAiSpendNowForTests(new Date("2026-12-15T12:00:00Z"));
    let calls = 0;
    globalThis.fetch = (async () => {
      calls += 1;
      return chatOk({ prompt_tokens: 1000, completion_tokens: 100 });
    }) as typeof fetch;

    const blocked = await runAi({
      feature: "quote_gbb",
      promptVersion: "test",
      organizationId: "org-a",
      messages: [{ role: "user", content: "hello" }],
      requireJson: false,
    });
    const allowed = await runAi({
      feature: "quote_gbb",
      promptVersion: "test",
      organizationId: "org-b",
      messages: [{ role: "user", content: "hello" }],
      requireJson: false,
    });

    assert.equal(blocked.ok, false);
    assert.equal(allowed.ok, true);
    assert.equal(calls, 1);
    assert.equal(store.snapshot("org-a", "2026-12-01").spendCents, 50_000);
    assert.equal(store.snapshot("org-b", "2026-12-01").spendCents >= 0, true);
    assert.equal(Number.isInteger(store.snapshot("org-b", "2026-12-01").spendCents), true);
  });

  it("starts a new calendar month at zero", async () => {
    process.env.OPENAI_API_KEY = "test-key";
    const store = createMemoryOpenAiSpendStore();
    await store.addMicros("org-a", "2026-12-01", OPENAI_MONTHLY_CAP_CENTS * 10_000);
    setOpenAiSpendStoreForTests(store);
    setOpenAiSpendNowForTests(new Date("2027-01-01T00:00:00Z"));
    assert.equal(utcCalendarMonth(), "2027-01-01");
    let calls = 0;
    globalThis.fetch = (async () => {
      calls += 1;
      return chatOk({ prompt_tokens: 1000, completion_tokens: 50 });
    }) as typeof fetch;

    const result = await runAi({
      feature: "invoice_chase",
      promptVersion: "test",
      organizationId: "org-a",
      messages: [{ role: "user", content: "hello" }],
      requireJson: false,
    });

    assert.equal(result.ok, true);
    assert.equal(calls, 1);
    assert.equal(store.snapshot("org-a", "2026-12-01").spendCents, 50_000);
    assert.equal(store.snapshot("org-a", "2027-01-01").spendCents < 50_000, true);
  });

  it("records a conservative estimate when chat usage is missing", async () => {
    process.env.OPENAI_API_KEY = "test-key";
    const store = createMemoryOpenAiSpendStore();
    setOpenAiSpendStoreForTests(store);
    setOpenAiSpendNowForTests(new Date("2026-12-15T12:00:00Z"));
    globalThis.fetch = (async () => chatOk()) as typeof fetch;

    const result = await runAi({
      feature: "data_plate",
      promptVersion: "test",
      organizationId: "org-a",
      model: "gpt-4.1-mini",
      imageCount: 1,
      messages: [{ role: "user", content: "read this plate" }],
      requireJson: false,
    });

    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(Number.isInteger(result.costMicros), true);
      assert.equal(result.costMicros > 0, true);
    }
    const snap = store.snapshot("org-a", "2026-12-01");
    assert.equal(Number.isInteger(snap.spendCents), true);
    assert.equal(snap.spendCents + snap.remainderMicros > 0, true);
  });

  it("refuses transcription at the cap without calling OpenAI", async () => {
    process.env.OPENAI_API_KEY = "test-key";
    const store = createMemoryOpenAiSpendStore();
    await store.addMicros("org-a", "2026-12-01", OPENAI_MONTHLY_CAP_CENTS * 10_000);
    setOpenAiSpendStoreForTests(store);
    setOpenAiSpendNowForTests(new Date("2026-12-22T08:00:00Z"));
    let calls = 0;
    globalThis.fetch = (async () => {
      calls += 1;
      throw new Error("OpenAI should not be called");
    }) as typeof fetch;

    const result = await runAiTranscribe({
      organizationId: "org-a",
      file: new Blob(["audio"], { type: "audio/webm" }),
      audioSeconds: 12,
    });

    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.reason, OPENAI_SPEND_CAP_REASON);
    assert.equal(calls, 0);
  });
});
