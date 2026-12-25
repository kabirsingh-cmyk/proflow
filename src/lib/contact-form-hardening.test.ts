import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { afterEach, describe, it } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  CONTACT_FORM_SLUG_TAKEN,
  contactFormSlugSaveError,
  contactFormSlugTaken,
  findContactFormOrg,
  parseContactFormBody,
  submitContactFormRequest,
} from "./contact-form-server.ts";
import {
  photoLinkIsOpen,
  photoPathBelongsToAssessment,
  photosSafeToSign,
} from "./assessment-photo-link.ts";
import {
  OPENAI_MONTHLY_CAP_CENTS,
  OPENAI_TRIAL_CAP_CENTS,
  assertOpenAiSpendAllowed,
  createMemoryOpenAiSpendStore,
  openAiRouteFailure,
  setOpenAiSpendBillingForTests,
  setOpenAiSpendNowForTests,
  setOpenAiSpendStoreForTests,
} from "./ai/openai-spend-cap.ts";
import {
  consumeSharedRateLimit,
  createMemorySharedRateLimitStore,
  resetSharedRateLimitForTests,
  setSharedRateLimitStoreForTests,
} from "./shared-rate-limit.ts";
import {
  GOOGLE_DAILY_RATE_LIMIT,
  GOOGLE_RATE_LIMIT,
} from "./rate-limit.ts";
import { resetWorkspaceSessionForTests } from "./workspace/store.ts";

const migrationsDir = new URL("../../supabase/migrations/", import.meta.url);

function latestHardeningMigration(): string {
  const names = readdirSync(migrationsDir)
    .filter((name) => name.endsWith(".sql"))
    .sort();
  const match = names.find((name) =>
    readFileSync(new URL(name, migrationsDir), "utf8").includes(
      "normalized_contact_form_slug",
    ),
  );
  assert.ok(match, "expected a migration that adds normalized_contact_form_slug");
  return readFileSync(new URL(match, migrationsDir), "utf8");
}

afterEach(() => {
  setOpenAiSpendStoreForTests(null);
  setOpenAiSpendNowForTests(null);
  setOpenAiSpendBillingForTests(null);
  setSharedRateLimitStoreForTests(null);
  resetSharedRateLimitForTests();
  resetWorkspaceSessionForTests();
});

describe("contact form hardening", () => {
  it("blocks a second org from enabling the same slug with different case or spaces", async () => {
    const migration = latestHardeningMigration();
    assert.match(migration, /normalized_contact_form_slug/);
    assert.match(migration, /lower\(btrim\(/);
    assert.match(migration, /unique index/i);
    assert.match(migration, /contactFormEnabled/);
    assert.match(migration, /duplicate/i);

    const orgs = [
      {
        id: "org-a",
        settings: {
          contactFormEnabled: true,
          contactFormSlug: "edwards-hvac",
        },
      },
      {
        id: "org-b",
        settings: {
          contactFormEnabled: false,
          contactFormSlug: "other-shop",
        },
      },
    ];
    const taken = orgs.some((row) => {
      if (row.id === "org-b") return false;
      const slug = String(row.settings.contactFormSlug ?? "")
        .trim()
        .toLowerCase();
      return row.settings.contactFormEnabled && slug === "edwards-hvac";
    });
    assert.equal(taken, true);

    const uniqueError = contactFormSlugSaveError({
      code: "23505",
      message:
        'duplicate key value violates unique constraint "organizations_contact_form_slug_uidx"',
    });
    assert.equal(uniqueError, CONTACT_FORM_SLUG_TAKEN);

    const store = readFileSync(
      new URL("./workspace/store.ts", import.meta.url),
      "utf8",
    );
    const businessTab = readFileSync(
      new URL("../components/settings/BusinessTab.tsx", import.meta.url),
      "utf8",
    );
    assert.match(store, /contactFormSlugSaveError/);
    assert.match(store, /saveNotice: slugError/);
    assert.match(businessTab, /CONTACT_FORM_SLUG_TAKEN/);
    assert.match(businessTab, /shownSlugError/);
  });

  it("matches a form only when the database index would count it", async () => {
    const shop = {
      id: "org-a",
      name: "Shop",
      settings: { contactFormEnabled: true, contactFormSlug: " Edwards-HVAC " },
    };
    const others = [
      { contactFormEnabled: 1, contactFormSlug: "edwards-hvac" },
      { contactFormEnabled: "yes", contactFormSlug: "edwards-hvac" },
      { contactFormEnabled: true, contactFormSlug: "edwards-hvac\t" },
      { contactFormEnabled: true, contactFormSlug: "edwards-hvac\u00a0" },
      { contactFormEnabled: true, contactFormSlug: 123 },
      { contactFormEnabled: true, contactFormSlug: null },
      { contactFormEnabled: true },
      null,
    ].map((settings, index) => ({ id: `org-${index}`, name: "Other", settings }));
    const sb = {
      from: () => ({
        select: async () => ({ data: [shop, ...others], error: null }),
      }),
    } as unknown as SupabaseClient;

    assert.equal((await findContactFormOrg(sb, "edwards-hvac"))?.id, "org-a");
    assert.equal(await findContactFormOrg(sb, "jobsflow"), null);
    assert.equal(await contactFormSlugTaken(sb, "edwards-hvac", "org-new"), true);
    assert.equal(await contactFormSlugTaken(sb, "edwards-hvac", "org-a"), false);
  });

  it("keeps a saved request when the lead count fails", async (t) => {
    const logged = t.mock.method(console, "error", () => {});
    const writes: string[] = [];
    const sb = {
      from(table: string) {
        const query = {
          select: () => query,
          eq: () => query,
          insert: async () => {
            writes.push(table);
            return { error: null };
          },
          then(resolve: (value: { data: unknown; error: null }) => void) {
            resolve({
              data:
                table === "customers"
                  ? [{ id: "cus-1", first_name: "Maya", last_name: "Chen", phone: "4155550188" }]
                  : [],
              error: null,
            });
          },
        };
        return query;
      },
      rpc: async () => ({ data: null, error: new Error("count failed") }),
    } as unknown as SupabaseClient;

    const saved = await submitContactFormRequest(
      sb,
      { id: "org-1", name: "Shop", settings: {} as never },
      {
        name: "Maya Chen",
        company: "",
        phone: "4155550188",
        email: "",
        address: "",
        title: "Noise",
        details: "RTU rattle",
        availability: "Morning",
      },
    );
    assert.ok(saved.requestId);
    assert.deepEqual(writes, ["requests"]);
    assert.equal(logged.mock.callCount(), 1);
  });

  it("keeps a settings change made during a form submit", async () => {
    const orgSettings = {
      businessName: "Old name",
      contactFormEnabled: true,
      contactFormSlug: "edwards-hvac",
      contactFormLeadsReceived: 3,
    };
    const db = {
      settings: { ...orgSettings },
    };
    const writes: string[] = [];
    const sb = {
      from(table: string) {
        const query = {
          select() {
            return query;
          },
          eq() {
            return query;
          },
          update(payload: { settings?: Record<string, unknown> }) {
            writes.push(`update:${table}`);
            if (table === "organizations" && payload.settings) {
              db.settings = { ...db.settings, ...payload.settings };
            }
            return query;
          },
          upsert() {
            writes.push(`upsert:${table}`);
            return Promise.resolve({ error: null });
          },
          insert() {
            writes.push(`insert:${table}`);
            return Promise.resolve({ error: null });
          },
          then(resolve: (value: { data: unknown; error: null }) => void) {
            if (table === "customers") {
              db.settings = { ...db.settings, businessName: "Saved during submit" };
            }
            const data =
              table === "customers"
                ? [
                    {
                      id: "cus-keep",
                      organization_id: "org-1",
                      company_name: "",
                      customer_type: "residential",
                      first_name: "Maya",
                      last_name: "Chen",
                      phone: "4155550188",
                      email: "",
                      tags: [],
                      archived: false,
                    },
                  ]
                : [];
            resolve({ data, error: null });
          },
        };
        return query;
      },
      async rpc(fn: string, args?: { p_org?: string }) {
        writes.push(`rpc:${fn}`);
        if (fn === "increment_contact_form_leads") {
          db.settings = {
            ...db.settings,
            contactFormLeadsReceived:
              Number(db.settings.contactFormLeadsReceived || 0) + 1,
          };
          return { data: db.settings.contactFormLeadsReceived, error: null };
        }
        return { data: null, error: { message: `missing ${fn} ${args?.p_org}` } };
      },
    } as unknown as SupabaseClient;

    await submitContactFormRequest(
      sb,
      {
        id: "org-1",
        name: "Shop",
        settings: orgSettings as never,
      },
      {
        name: "Maya Chen",
        company: "",
        phone: "4155550188",
        email: "",
        address: "",
        title: "Noise",
        details: "RTU rattle",
        availability: "Morning",
      },
    );

    assert.equal(db.settings.businessName, "Saved during submit");
    assert.equal(db.settings.contactFormLeadsReceived, 4);
    assert.equal(writes.includes("update:organizations"), false);
    assert.equal(writes.includes("rpc:increment_contact_form_leads"), true);
  });

  it("returns a 400 that names an oversized field", () => {
    const tooLongName = parseContactFormBody({
      name: "A".repeat(201),
      phone: "4155550188",
      details: "Need service",
    });
    assert.equal("error" in tooLongName, true);
    if ("error" in tooLongName) {
      assert.match(tooLongName.error, /name/i);
    }

    const tooLongPhone = parseContactFormBody({
      name: "Maya",
      phone: "1".repeat(41),
      details: "Need service",
    });
    assert.equal("error" in tooLongPhone, true);
    if ("error" in tooLongPhone) {
      assert.match(tooLongPhone.error, /phone/i);
    }

    const tooLongDetails = parseContactFormBody({
      name: "Maya",
      email: "maya@example.com",
      details: "D".repeat(5001),
    });
    assert.equal("error" in tooLongDetails, true);
    if ("error" in tooLongDetails) {
      assert.match(tooLongDetails.error, /details/i);
    }

    const route = readFileSync(
      new URL("../app/api/f/[slug]/route.ts", import.meta.url),
      "utf8",
    );
    assert.match(route, /status: 400|json\(400/);
  });

  it("does not sign a photo path from another org", () => {
    assert.equal(
      photoPathBelongsToAssessment(
        "org-a/assessments/asm-1/pho-1.jpg",
        "org-a",
        "asm-1",
      ),
      true,
    );
    assert.equal(
      photoPathBelongsToAssessment(
        "org-b/assessments/asm-1/pho-1.jpg",
        "org-a",
        "asm-1",
      ),
      false,
    );
    const safe = photosSafeToSign(
      [
        {
          id: "pho-ok",
          label: "ok.jpg",
          createdAt: "2026-12-19T00:00:00.000Z",
          path: "org-a/assessments/asm-1/pho-ok.jpg",
        },
        {
          id: "pho-other",
          label: "other.jpg",
          createdAt: "2026-12-19T00:00:00.000Z",
          path: "org-b/assessments/asm-1/pho-other.jpg",
        },
      ],
      "org-a",
      "asm-1",
    );
    assert.deepEqual(
      safe.map((photo) => photo.id),
      ["pho-ok"],
    );

    const route = readFileSync(
      new URL("../app/api/assessments/[id]/photo-link/route.ts", import.meta.url),
      "utf8",
    );
    assert.match(route, /photoPathBelongsToAssessment|photosSafeToSign/);
    assert.match(route, /consumeSharedRateLimit|consume_rate_limit/);
  });

  it("treats a missing created date as closed", () => {
    assert.equal(
      photoLinkIsOpen({
        status: "waiting_on_customer",
        photoLinkToken: "lnk-real-token",
        token: "lnk-real-token",
      }),
      false,
    );
    assert.equal(
      photoLinkIsOpen({
        status: "waiting_on_customer",
        photoLinkToken: "lnk-real-token",
        token: "lnk-real-token",
        createdAt: "not-a-date",
      }),
      false,
    );
    const createdAt = "2026-12-02T20:00:00.000Z";
    const createdMs = Date.parse(createdAt);
    assert.equal(
      photoLinkIsOpen({
        status: "waiting_on_customer",
        photoLinkToken: "lnk-real-token",
        token: "lnk-real-token",
        createdAt,
        nowMs: createdMs + 29 * 24 * 60 * 60 * 1000,
      }),
      true,
    );
  });

  it("blocks a trial org at $25 and lets a paying org continue", async () => {
    assert.equal(OPENAI_TRIAL_CAP_CENTS, 2500);
    assert.equal(OPENAI_MONTHLY_CAP_CENTS, 50_000);
    const store = createMemoryOpenAiSpendStore();
    await store.addMicros("org-trial", "2026-12-01", 2500 * 10_000);
    await store.addMicros("org-paid", "2026-12-01", 2500 * 10_000);
    setOpenAiSpendStoreForTests(store);
    setOpenAiSpendNowForTests(new Date("2026-12-15T12:00:00Z"));
    setOpenAiSpendBillingForTests(async (organizationId) => ({
      stripeSubscriptionId:
        organizationId === "org-paid" ? "sub_live" : null,
    }));

    const trial = await assertOpenAiSpendAllowed("org-trial");
    assert.equal(trial.ok, false);
    if (!trial.ok) {
      assert.match(trial.error, /\$25 /);
      const shown = openAiRouteFailure(trial.reason, "fallback");
      assert.equal(shown.status, 402);
      assert.equal(shown.error, trial.error);
    }

    const paid = await assertOpenAiSpendAllowed("org-paid");
    assert.equal(paid.ok, true);
  });

  it("lets two limiter instances share one count", async () => {
    const store = createMemorySharedRateLimitStore();
    const first = await consumeSharedRateLimit({
      key: "google:user-1",
      limit: 2,
      windowMs: 60_000,
      store,
    });
    const second = await consumeSharedRateLimit({
      key: "google:user-1",
      limit: 2,
      windowMs: 60_000,
      store,
    });
    const third = await consumeSharedRateLimit({
      key: "google:user-1",
      limit: 2,
      windowMs: 60_000,
      store,
    });
    assert.equal(first.ok, true);
    assert.equal(second.ok, true);
    assert.equal(third.ok, false);

    const api = readFileSync(
      new URL("./api-rate-limit.ts", import.meta.url),
      "utf8",
    );
    const form = readFileSync(
      new URL("../app/api/f/[slug]/route.ts", import.meta.url),
      "utf8",
    );
    assert.match(api, /consume_rate_limit/);
    assert.match(api, /createAdminClient/);
    assert.match(form, /consume_rate_limit|consumeSharedRateLimit/);
    assert.equal(GOOGLE_RATE_LIMIT.limit, 180);
    assert.equal(GOOGLE_RATE_LIMIT.windowMs, 10 * 60 * 1000);
    assert.equal(GOOGLE_DAILY_RATE_LIMIT.limit, 1000);
    assert.equal(GOOGLE_DAILY_RATE_LIMIT.windowMs, 24 * 60 * 60 * 1000);
  });
});
