import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, describe, it } from "node:test";
import {
  OPENAI_MONTHLY_CAP_CENTS,
  OPENAI_SPEND_CAP_ERROR,
  OPENAI_SPEND_CAP_REASON,
  createMemoryOpenAiSpendStore,
  recordOpenAiSpendMicros,
  setOpenAiSpendNowForTests,
  setOpenAiSpendStoreForTests,
  utcCalendarMonth,
} from "./openai-spend-cap.ts";
import { costMicrosForUsage, priceForModel } from "./pricing.ts";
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

  it("charges more than $0 when transcription usage is tokens only", async () => {
    process.env.OPENAI_API_KEY = "test-key";
    const store = createMemoryOpenAiSpendStore();
    setOpenAiSpendStoreForTests(store);
    setOpenAiSpendNowForTests(new Date("2026-12-22T08:00:00Z"));
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          text: "replaced the capacitor",
          model: "gpt-transcribe",
          usage: { input_tokens: 80, output_tokens: 12 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      )) as typeof fetch;

    const result = await runAiTranscribe({
      organizationId: "org-a",
      file: new Blob(["audio"], { type: "audio/webm" }),
    });

    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.audioSeconds, 180);
      assert.equal(result.costMicros > 0, true);
    }
    const snap = store.snapshot("org-a", "2026-12-01");
    assert.equal(snap.spendCents + snap.remainderMicros > 0, true);
  });

  it("uses the 180-second estimate when the client sends 0 seconds", async () => {
    process.env.OPENAI_API_KEY = "test-key";
    const store = createMemoryOpenAiSpendStore();
    setOpenAiSpendStoreForTests(store);
    setOpenAiSpendNowForTests(new Date("2026-12-22T08:00:00Z"));
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          text: "replaced the capacitor",
          model: "gpt-transcribe",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      )) as typeof fetch;

    const result = await runAiTranscribe({
      organizationId: "org-a",
      file: new Blob(["audio"], { type: "audio/webm" }),
      audioSeconds: 0,
    });

    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.audioSeconds, 180);
      assert.equal(
        result.costMicros,
        costMicrosForUsage({ model: "gpt-transcribe", audioSeconds: 180 }),
      );
      assert.equal(result.costMicros > 0, true);
    }
  });

  it("retries a failed spend write once and logs the missing cost", async () => {
    process.env.OPENAI_API_KEY = "test-key";
    const memory = createMemoryOpenAiSpendStore();
    let writes = 0;
    setOpenAiSpendStoreForTests({
      read: (organizationId, periodMonth) =>
        memory.read(organizationId, periodMonth),
      async addMicros() {
        writes += 1;
        throw new Error("spend_write_rpc_error");
      },
    });
    setOpenAiSpendNowForTests(new Date("2026-12-22T08:00:00Z"));
    globalThis.fetch = (async () =>
      chatOk({ prompt_tokens: 1000, completion_tokens: 10 }, "gpt-4.1")) as typeof fetch;

    const logs: unknown[][] = [];
    const originalError = console.error;
    console.error = (...args: unknown[]) => {
      logs.push(args);
    };
    try {
      const result = await runAi({
        feature: "ask_jobsflow",
        promptVersion: "test",
        organizationId: "org-a",
        model: "gpt-4.1",
        messages: [{ role: "user", content: "hello" }],
        requireJson: false,
      });
      assert.equal(result.ok, true);
      if (result.ok) assert.equal(result.costMicros > 0, true);
    } finally {
      console.error = originalError;
    }

    assert.equal(writes, 2);
    const logged = logs.find(
      (args) => args[0] === "[openai_spend] record failed",
    );
    assert.ok(logged);
    const detail = logged?.[1] as {
      organizationId?: string;
      periodMonth?: string;
      costMicros?: number;
    };
    assert.equal(detail.organizationId, "org-a");
    assert.equal(detail.periodMonth, "2026-12-01");
    assert.equal(typeof detail.costMicros, "number");
    assert.equal((detail.costMicros ?? 0) > 0, true);
  });

  it("does not retry a spend write after a timeout", async () => {
    let writes = 0;
    setOpenAiSpendStoreForTests({
      async read() {
        return { spendCents: 0, remainderMicros: 0 };
      },
      async addMicros() {
        writes += 1;
        throw new Error("timeout");
      },
    });
    const logs: unknown[][] = [];
    const originalError = console.error;
    console.error = (...args: unknown[]) => {
      logs.push(args);
    };
    try {
      await recordOpenAiSpendMicros({
        organizationId: "org-a",
        periodMonth: "2026-12-01",
        costMicros: 2500,
      });
    } finally {
      console.error = originalError;
    }
    assert.equal(writes, 1);
    const logged = logs.find(
      (args) => args[0] === "[openai_spend] record failed",
    );
    assert.ok(logged);
    const detail = logged?.[1] as {
      organizationId?: string;
      periodMonth?: string;
      costMicros?: number;
    };
    assert.equal(detail.organizationId, "org-a");
    assert.equal(detail.periodMonth, "2026-12-01");
    assert.equal(detail.costMicros, 2500);
  });

  it("keeps Ask proposals when the monthly cap is hit mid-run", async () => {
    process.env.OPENAI_API_KEY = "test-key";
    const store = createMemoryOpenAiSpendStore();
    await store.addMicros("org-a", "2026-12-01", 49_999 * 10_000);
    setOpenAiSpendStoreForTests(store);
    setOpenAiSpendNowForTests(new Date("2026-12-22T08:00:00Z"));
    let calls = 0;
    globalThis.fetch = (async () => {
      calls += 1;
      if (calls > 1) throw new Error("OpenAI should not be called after the cap");
      return new Response(
        JSON.stringify({
          model: "gpt-4.1-mini",
          choices: [
            {
              message: {
                role: "assistant",
                content: null,
                tool_calls: [
                  {
                    id: "call_1",
                    type: "function",
                    function: {
                      name: "create_proposal",
                      arguments: JSON.stringify({
                        type: "invoice.ready_propose",
                        entityId: "job-1",
                        reason: "Completed visit has no invoice",
                      }),
                    },
                  },
                ],
              },
            },
          ],
          usage: { prompt_tokens: 1_000_000, completion_tokens: 0 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }) as typeof fetch;

    await import("../workspace/store.ts");
    const { runAskJobsFlow } = await import("./ask-jobsflow/run.ts");
    const result = await runAskJobsFlow({
      sb: askProposalClient() as never,
      organizationId: "org-a",
      userId: "user-1",
      canPropose: true,
      messages: [{ role: "user", content: "Invoice the finished visit" }],
    });

    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.proposals.length, 1);
      assert.equal(result.proposals[0]?.type, "invoice.ready_propose");
      assert.match(result.answer, /monthly AI limit was reached/);
    }
    assert.equal(calls, 1);
    assert.equal(store.snapshot("org-a", "2026-12-01").spendCents >= 50_000, true);
  });

  it("prices gpt-6-luna from its list rate instead of the fallback", () => {
    const luna = priceForModel("gpt-6-luna");
    assert.equal(luna.inputPer1M, 0.1);
    assert.equal(luna.outputPer1M, 0.5);
    assert.equal(luna.maxOutputTokens, 128_000);
    const short = costMicrosForUsage({
      model: "gpt-6-luna",
      inputTokens: 100_000,
      outputTokens: 100_000,
    });
    const fallback = costMicrosForUsage({
      model: "unknown-model",
      inputTokens: 100_000,
      outputTokens: 100_000,
    });
    assert.equal(short, 60_000);
    assert.notEqual(short, fallback);
    const long = costMicrosForUsage({
      model: "gpt-6-luna",
      inputTokens: 272_001,
      outputTokens: 100_000,
    });
    assert.equal(
      long,
      Math.ceil((272_001 * 200_000) / 1_000_000) +
        Math.ceil((100_000 * 750_000) / 1_000_000),
    );
    assert.equal(long > short, true);
  });
});

function askProposalClient() {
  const completedAt = new Date(Date.now() - 3 * 3_600_000).toISOString();
  const job = {
    id: "job-1",
    title: "Capacitor swap",
    service: "Repair",
    customer_id: "cust-1",
    date: "2026-12-20",
    completed_at: completedAt,
    price_cents: 25000,
  };
  return {
    from(table: string) {
      const api: Record<string, unknown> = {};
      const chain = () => api;
      api.select = chain;
      api.eq = chain;
      api.is = chain;
      api.gte = chain;
      api.in = chain;
      api.neq = chain;
      api.limit = chain;
      api.maybeSingle = async () => ({ data: null, error: null });
      api.insert = async () => ({ error: null, data: null });
      api.then = (
        resolve: (value: { data: unknown; error: null }) => unknown,
        reject?: (reason: unknown) => unknown,
      ) => {
        let data: unknown[] = [];
        if (table === "jobs") data = [job];
        if (table === "customers") {
          data = [
            {
              id: "cust-1",
              company_name: "Acme HVAC",
              first_name: null,
              last_name: null,
            },
          ];
        }
        return Promise.resolve({ data, error: null }).then(resolve, reject);
      };
      return api;
    },
  };
}
