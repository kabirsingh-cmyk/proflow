import "./invoice-parts-pr-b-window.ts";
import assert from "node:assert/strict";
import { register } from "node:module";
import { after, afterEach, beforeEach, describe, it } from "node:test";
import type { Window } from "happy-dom";
import { emptyCustomer, emptySite } from "./customers.ts";
import { emptyJob } from "./schedule.ts";
import { DEFAULT_SETTINGS, type WorkspaceSettings } from "./settings.ts";
import { emptyCrew, emptyMember } from "./team.ts";
import { crewToRow, memberToRow } from "./workspace/mappers.ts";
import {
  getWorkspaceState,
  resetWorkspace,
  setWorkspaceClientForTests,
  setWorkspaceStateForTests,
  workspaceWritesSettled,
} from "./workspace/store.ts";

register(new URL("../../scripts/test-next-hooks.mjs", import.meta.url));
register(new URL("../../scripts/tsx-hooks.mjs", import.meta.url));

after(() => {
  setImmediate(() => process.exit(process.exitCode ?? 0));
});

const browser = (
  globalThis as unknown as {
    window: Window & { happyDOM: { close: () => Promise<void> } };
  }
).window;
const scope = globalThis as typeof globalThis & Record<string, unknown>;
const roots: Array<{ unmount: () => void }> = [];

function installBrowser() {
  for (const key of [
    "Event",
    "CustomEvent",
    "HTMLElement",
    "HTMLInputElement",
    "HTMLTextAreaElement",
    "HTMLSelectElement",
    "Node",
  ] as const) {
    scope[key] = browser[key];
  }
  scope.self = browser;
  scope.requestAnimationFrame = (run: FrameRequestCallback) =>
    setTimeout(() => run(Date.now()), 0);
  scope.cancelAnimationFrame = (id: number) => clearTimeout(id);
  browser.alert = () => undefined;
  browser.confirm = () => true;
  scope.fetch = async () =>
    new Response(
      JSON.stringify({
        ok: true,
        pastDue: false,
        readOnly: false,
        configured: false,
        connected: false,
        status: "not_connected",
        testMode: false,
        requirementsDue: [],
      }),
      {
        status: 200,
        headers: { "content-type": "application/json" },
      },
    );
}

const pause = () => new Promise((resolve) => setTimeout(resolve, 40));

async function until(done: () => boolean, message: string) {
  for (let tries = 0; tries < 80; tries += 1) {
    if (done()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail(message);
}

function shopSettings(patch: Partial<WorkspaceSettings> = {}): WorkspaceSettings {
  return {
    ...DEFAULT_SETTINGS,
    ownerName: "Only The Owner",
    ownerEmail: "owner@shop.test",
    ownerPhone: "(415) 555-0100",
    businessName: "North Shop",
    businessEmail: "hello@shop.test",
    lateFeeEnabled: true,
    lateFeePercent: 8,
    lateFeeGraceDays: 3,
    requireRatingBeforePay: true,
    tipMode: "suggested",
    overdueAt: "21:00",
    driveTimeBuffer: "25",
    autoOptimizeRoutes: true,
    mapsApp: "apple",
    smsNotifications: true,
    venmoEnabled: true,
    venmoUsername: "north-shop",
    cashAppEnabled: true,
    cashAppTag: "NorthShop",
    paypalEnabled: true,
    paypalHandle: "northshop",
    showUpcomingVisitsOnCustomerPages: true,
    quoteFeePackLines: [
      {
        id: "qfp-travel",
        name: "Travel Charge",
        description: "",
        quantity: 1,
        unitCents: 2500,
        itemType: "other",
        priceBookItemId: null,
      },
    ],
    updatedAt: "2026-12-01T12:00:00.000Z",
    ...patch,
  };
}

function seedShop(options?: {
  role?: "owner" | "admin" | "office" | "tech";
  email?: string;
  settings?: Partial<WorkspaceSettings>;
  jobs?: ReturnType<typeof emptyJob>[];
  customers?: ReturnType<typeof emptyCustomer>[];
}) {
  resetWorkspace();
  setWorkspaceStateForTests({
    ready: true,
    loading: false,
    orgId: "org-shop",
    orgName: "North Shop",
    userId: "user-1",
    userEmail: options?.email ?? "owner@shop.test",
    membershipRole: options?.role ?? "owner",
    settings: shopSettings(options?.settings),
    customers: options?.customers ?? [],
    jobs: options?.jobs ?? [],
  });
}

async function openSettings(hash: string) {
  browser.location.hash = hash;
  window.dispatchEvent(new Event("hashchange"));
  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { SettingsPage } = await import("../components/settings/SettingsPage.tsx");
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  roots.push(root);
  root.render(React.createElement(SettingsPage));
  await pause();
  await pause();
  return host;
}

function fieldByLabel(host: Element, label: string) {
  return [...host.querySelectorAll("label.field")]
    .find((row) => row.querySelector(".field-label")?.textContent === label)
    ?.querySelector("input, textarea") as
    | HTMLInputElement
    | HTMLTextAreaElement
    | undefined;
}

async function setValue(
  field: HTMLInputElement | HTMLTextAreaElement | undefined,
  value: string,
) {
  assert.ok(field, "field missing");
  const proto =
    field.tagName === "TEXTAREA"
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(field, value);
  field.dispatchEvent(new Event("input", { bubbles: true }));
  field.dispatchEvent(new Event("change", { bubbles: true }));
  await pause();
}

async function typeKeys(field: HTMLInputElement | undefined, text: string) {
  assert.ok(field, "number field missing");
  await setValue(field, "");
  for (const key of text) {
    await setValue(field, `${field.value}${key}`);
  }
}

function cardButton(host: Element, cardId: string, label: string) {
  const card = host.querySelector(`#${cardId}`);
  assert.ok(card, `${cardId} missing`);
  const button = [...card.querySelectorAll("button")].find((item) =>
    item.textContent?.includes(label),
  );
  assert.ok(button, `${label} missing in ${cardId}`);
  return button;
}

describe("settings page", () => {
  const previousUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const previousKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  beforeEach(() => {
    installBrowser();
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    seedShop();
  });

  afterEach(() => {
    while (roots.length) roots.pop()?.unmount();
    document.body.replaceChildren();
    resetWorkspace();
    if (previousUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = previousKey;
  });

  it("keeps typing in one field after another field is saved", async () => {
    const host = await openSettings("business");
    const name = fieldByLabel(host, "Business name");
    await setValue(name, "Typed Shop Name");
    const terms = fieldByLabel(host, "Terms");
    await setValue(terms, "Updated quote terms");
    cardButton(host, "quote-terms", "Save").click();
    await until(
      () => getWorkspaceState().settings.quoteTerms === "Updated quote terms",
      "quote terms did not save",
    );
    await pause();
    const shown = fieldByLabel(host, "Business name");
    assert.equal(shown?.value, "Typed Shop Name");
  });

  it("shows the save confirmation", async () => {
    const host = await openSettings("business");
    await setValue(fieldByLabel(host, "Business name"), "Saved Shop");
    cardButton(host, "business-profile", "Save").click();
    await until(
      () => (host.textContent ?? "").includes("Business profile saved"),
      "save confirmation missing",
    );
  });

  it("saves 12.5 and 75 typed one key at a time", async () => {
    const host = await openSettings("business");
    const minCost = host.querySelector(
      'input[aria-label="Tier 1 min cost"]',
    ) as HTMLInputElement | null;
    const markup = host.querySelector(
      'input[aria-label="Tier 1 markup percent"]',
    ) as HTMLInputElement | null;
    await typeKeys(minCost ?? undefined, "12.5");
    await typeKeys(markup ?? undefined, "75");
    cardButton(host, "parts-markup", "Save").click();
    await until(() => {
      const tier = getWorkspaceState().settings.partsMarkupTiers[0];
      return tier?.minCostCents === 1250 && tier.markupPercent === 75;
    }, "parts markup did not save 12.5 and 75");

    const qty = host.querySelector(
      'input[aria-label="Fee pack line 1 quantity"]',
    ) as HTMLInputElement | null;
    const rate = host.querySelector(
      'input[aria-label="Fee pack line 1 rate"]',
    ) as HTMLInputElement | null;
    await typeKeys(qty ?? undefined, "12.5");
    await typeKeys(rate ?? undefined, "75");
    cardButton(host, "quote-fee-pack", "Save").click();
    await until(() => {
      const line = getWorkspaceState().settings.quoteFeePackLines[0];
      return line?.quantity === 12.5 && line.unitCents === 7500;
    }, "fee pack did not save 12.5 and 75");
  });

  it("hides owner details from office staff in My Profile", async () => {
    seedShop({ role: "office", email: "office@shop.test" });
    const host = await openSettings("me");
    const text = host.textContent ?? "";
    assert.equal(text.includes("Only The Owner"), false);
    assert.equal(text.includes("owner@shop.test"), false);
    assert.equal(text.includes("Used to sign in"), false);
    const email = [...host.querySelectorAll("input")].find(
      (item) => (item as HTMLInputElement).value === "owner@shop.test",
    );
    assert.equal(email, undefined);
    const ownEmail = [...host.querySelectorAll("input")].find(
      (item) => (item as HTMLInputElement).value === "office@shop.test",
    ) as HTMLInputElement | undefined;
    assert.ok(ownEmail, "sign-in email missing");
    assert.equal(ownEmail.disabled || ownEmail.readOnly, true);
    const save = [...host.querySelectorAll("button")].find(
      (item) => item.textContent?.trim() === "Save",
    );
    assert.equal(save, undefined);
  });

  it("hides unused controls and keeps their stored values after a save", async () => {
    const host = await openSettings("business");
    const businessText = host.textContent ?? "";
    for (const label of [
      "Charge a late fee automatically",
      "Require service rating before paying",
      "Tips",
      "Mark visits Overdue at",
      "Drive time buffer",
      "Optimize my routes automatically",
    ]) {
      assert.equal(businessText.includes(label), false, label);
    }
    await setValue(fieldByLabel(host, "Business name"), "Saved North Shop");
    cardButton(host, "business-profile", "Save").click();
    await until(
      () => getWorkspaceState().settings.businessName === "Saved North Shop",
      "business name did not save",
    );

    const payments = await openSettings("payments");
    const paymentsText = payments.textContent ?? "";
    assert.match(paymentsText, /Invoice settings/);
    for (const label of [
      "Venmo",
      "Cash App",
      "PayPal",
      "Preview — what your customer sees",
      "Charge a late fee automatically",
      "Require service rating before paying",
      "Tips",
    ]) {
      assert.equal(paymentsText.includes(label), false, label);
    }

    const profile = await openSettings("me");
    const profileText = profile.textContent ?? "";
    assert.equal(profileText.includes("SMS notifications"), false);
    assert.equal(profileText.includes("Google Maps"), false);
    assert.equal(profileText.includes("Apple Maps"), false);

    const settings = getWorkspaceState().settings;
    assert.equal(settings.lateFeeEnabled, true);
    assert.equal(settings.lateFeePercent, 8);
    assert.equal(settings.lateFeeGraceDays, 3);
    assert.equal(settings.requireRatingBeforePay, true);
    assert.equal(settings.tipMode, "suggested");
    assert.equal(settings.overdueAt, "21:00");
    assert.equal(settings.driveTimeBuffer, "25");
    assert.equal(settings.autoOptimizeRoutes, true);
    assert.equal(settings.mapsApp, "apple");
    assert.equal(settings.smsNotifications, true);
    assert.equal(settings.venmoEnabled, true);
    assert.equal(settings.venmoUsername, "north-shop");
    assert.equal(settings.cashAppEnabled, true);
    assert.equal(settings.cashAppTag, "NorthShop");
    assert.equal(settings.paypalEnabled, true);
    assert.equal(settings.paypalHandle, "northshop");
  });

  it("shows upcoming visits on the customer home from the setting", async () => {
    const site = { ...emptySite({ isPrimary: true }), id: "site-1", line1: "1 Main St" };
    const customer = {
      ...emptyCustomer(),
      id: "cus-1",
      companyName: "Harbor Co",
      authUserId: "user-1",
      sites: [site],
    };
    const job = emptyJob({
      id: "job-upcoming",
      title: "Spring tune-up",
      customerId: "cus-1",
      siteId: "site-1",
      date: "2099-04-02",
      startTime: "09:00",
      status: "scheduled",
    });

    seedShop({
      customers: [customer],
      jobs: [job],
      settings: { showUpcomingVisitsOnCustomerPages: true },
    });
    scope.__jobsflowTestNav = { pathname: "/portal", search: "as=cus-1" };
    const React = await import("react");
    const { createRoot } = await import("react-dom/client");
    const { PortalHome } = await import("../components/portal/PortalHome.tsx");
    const onHost = document.createElement("div");
    document.body.appendChild(onHost);
    const onRoot = createRoot(onHost);
    roots.push(onRoot);
    onRoot.render(React.createElement(PortalHome));
    await pause();
    await pause();
    assert.match(onHost.textContent ?? "", /Spring tune-up/);

    seedShop({
      customers: [customer],
      jobs: [job],
      settings: { showUpcomingVisitsOnCustomerPages: false },
    });
    const offHost = document.createElement("div");
    document.body.appendChild(offHost);
    const offRoot = createRoot(offHost);
    roots.push(offRoot);
    offRoot.render(React.createElement(PortalHome));
    await pause();
    await pause();
    assert.equal((offHost.textContent ?? "").includes("Spring tune-up"), false);
  });

  it("shows the real name when a crew delete or invite revoke fails", async () => {
    const north = {
      ...emptyCrew(),
      id: "crew-north",
      name: "North Route",
      memberIds: ["mem-jordan"],
      version: 1,
    };
    const bay = {
      ...emptyCrew(),
      id: "crew-bay",
      name: "Bay Route",
      memberIds: [],
      version: 1,
    };
    const jordan = {
      ...emptyMember({
        id: "mem-jordan",
        fullName: "Jordan Hale",
        email: "jordan@shop.test",
        crewIds: ["crew-north"],
        status: "active",
      }),
      version: 1,
    };
    const pending = {
      ...emptyMember({
        id: "mem-pending",
        fullName: "Pat Pending",
        email: "pat@shop.test",
        status: "pending",
        invitedAt: "2026-12-20T00:00:00.000Z",
      }),
      version: 1,
    };

    type Row = Record<string, unknown>;
    const tables: Record<string, Row[]> = {
      team_members: [jordan, pending].map((member) => ({
        ...memberToRow(member, "org-shop"),
        version: 1,
      })),
      crews: [north, bay].map((crew) => ({
        ...crewToRow(crew, "org-shop"),
        version: 1,
      })),
    };

    function from(table: string) {
      const filters: Array<[string, string]> = [];
      let action: "select" | "delete" | "update" | "insert" = "select";
      const builder: Record<string, unknown> = {};
      builder.select = () => builder;
      builder.eq = (column: string, value: string | number) => {
        filters.push([column, String(value)]);
        return builder;
      };
      builder.in = () => builder;
      builder.order = () => builder;
      builder.limit = () => builder;
      builder.delete = () => {
        action = "delete";
        return builder;
      };
      builder.update = () => {
        action = "update";
        return builder;
      };
      builder.insert = () => {
        action = "insert";
        return builder;
      };
      const execute = () => {
        const rows = tables[table] ?? (tables[table] = []);
        const found = rows.filter((row) =>
          filters.every(([column, value]) => String(row[column] ?? "") === value),
        );
        if (action === "select") return { data: found, error: null };
        if (action === "delete") {
          return { data: null, error: { message: "Could not delete" } };
        }
        return { data: found, error: null };
      };
      builder.maybeSingle = async () => {
        const result = execute();
        const data = Array.isArray(result.data) ? result.data[0] ?? null : result.data;
        return { data, error: result.error };
      };
      builder.then = (
        resolve: (value: { data: unknown; error: unknown }) => unknown,
        reject?: (reason: unknown) => unknown,
      ) => Promise.resolve(execute()).then(resolve, reject);
      return builder;
    }

    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-test-key";
    resetWorkspace();
    setWorkspaceClientForTests({
      from,
      rpc: async () => ({ data: null, error: null }),
      channel: () => {
        const channel = { on: () => channel, subscribe: () => channel };
        return channel;
      },
      removeChannel: async () => undefined,
    } as never);
    setWorkspaceStateForTests({
      ready: true,
      loading: false,
      orgId: "org-shop",
      userId: "user-1",
      membershipRole: "owner",
      members: [jordan, pending],
      crews: [north, bay],
      settings: shopSettings(),
    });

    const team = await import("./team.ts");
    team.deleteCrew("crew-north", "crew-bay");
    await workspaceWritesSettled();
    const crewLabels = getWorkspaceState().failedSaveLabels.join(" ");
    assert.match(crewLabels, /North Route/);
    assert.equal(crewLabels.includes("this crew"), false);

    resetWorkspace();
    setWorkspaceClientForTests({
      from,
      rpc: async () => ({ data: null, error: null }),
      channel: () => {
        const channel = { on: () => channel, subscribe: () => channel };
        return channel;
      },
      removeChannel: async () => undefined,
    } as never);
    setWorkspaceStateForTests({
      ready: true,
      loading: false,
      orgId: "org-shop",
      userId: "user-1",
      membershipRole: "owner",
      members: [jordan, pending],
      crews: [north, bay],
      settings: shopSettings(),
    });
    const revoked = await team.revokeInvite("mem-pending");
    assert.equal(revoked.error, null);
    await workspaceWritesSettled();
    const memberLabels = getWorkspaceState().failedSaveLabels.join(" ");
    assert.match(memberLabels, /Pat Pending/);
    assert.equal(memberLabels.includes("this person"), false);
  });

  it("saves 35% typed one key at a time as 35", async () => {
    const host = await openSettings("business");
    const markup = host.querySelector(
      'input[aria-label="Tier 1 markup percent"]',
    ) as HTMLInputElement | null;
    await typeKeys(markup ?? undefined, "35%");
    cardButton(host, "parts-markup", "Save").click();
    await until(() => {
      const tier = getWorkspaceState().settings.partsMarkupTiers[0];
      return tier?.markupPercent === 35;
    }, "parts markup did not save 35");
  });

  it("does not save a blank or non-number markup", async () => {
    const host = await openSettings("business");
    const before = getWorkspaceState().settings.partsMarkupTiers[0]?.markupPercent;
    const markup = host.querySelector(
      'input[aria-label="Tier 1 markup percent"]',
    ) as HTMLInputElement | null;
    await typeKeys(markup ?? undefined, "abc");
    cardButton(host, "parts-markup", "Save").click();
    await until(
      () =>
        (host.textContent ?? "").includes(
          "Tier 1 markup must be a number, like 35",
        ),
      "abc markup message missing",
    );
    assert.equal(
      getWorkspaceState().settings.partsMarkupTiers[0]?.markupPercent,
      before,
    );
    assert.equal(
      (
        host.querySelector(
          'input[aria-label="Tier 1 markup percent"]',
        ) as HTMLInputElement | null
      )?.value,
      "abc",
    );

    await setValue(
      host.querySelector(
        'input[aria-label="Tier 1 markup percent"]',
      ) as HTMLInputElement,
      "",
    );
    cardButton(host, "parts-markup", "Save").click();
    await until(
      () =>
        (host.textContent ?? "").includes(
          "Tier 1 markup must be a number, like 35",
        ),
      "blank markup message missing",
    );
    assert.equal(
      getWorkspaceState().settings.partsMarkupTiers[0]?.markupPercent,
      before,
    );
    assert.equal(
      (
        host.querySelector(
          'input[aria-label="Tier 1 markup percent"]',
        ) as HTMLInputElement | null
      )?.value,
      "",
    );
  });

  it("keeps a typed business phone when another device changes the address", async () => {
    seedShop({
      settings: {
        businessAddress: "1 Old St",
        businessPhone: "(510) 555-0100",
      },
    });
    const host = await openSettings("business");
    await setValue(fieldByLabel(host, "Phone"), "(510) 555-0199");
    setWorkspaceStateForTests({
      settings: {
        ...getWorkspaceState().settings,
        businessAddress: "9 New St",
        updatedAt: "2026-12-30T18:00:00.000Z",
      },
    });
    await pause();
    await pause();
    assert.equal(fieldByLabel(host, "Business address")?.value, "9 New St");
    assert.equal(fieldByLabel(host, "Phone")?.value, "(510) 555-0199");
    cardButton(host, "business-profile", "Save").click();
    await until(
      () => getWorkspaceState().settings.businessPhone === "(510) 555-0199",
      "typed phone did not save",
    );
    assert.equal(getWorkspaceState().settings.businessAddress, "9 New St");
  });

  it("keeps a typed payments invoice field when another device changes terms", async () => {
    seedShop({
      settings: { paymentTerms: "net_7", nextInvoiceNumber: 321 },
    });
    const host = await openSettings("payments");
    await setValue(fieldByLabel(host, "Next invoice number"), "450");
    setWorkspaceStateForTests({
      settings: {
        ...getWorkspaceState().settings,
        paymentTerms: "net_30",
        updatedAt: "2026-12-30T18:00:00.000Z",
      },
    });
    await pause();
    await pause();
    const terms = host.querySelector("#invoice-settings-payments select") as
      | HTMLSelectElement
      | null;
    assert.equal(terms?.value, "net_30");
    assert.equal(fieldByLabel(host, "Next invoice number")?.value, "450");
    cardButton(host, "invoice-settings-payments", "Save").click();
    await until(
      () => getWorkspaceState().settings.nextInvoiceNumber === 450,
      "typed invoice number did not save",
    );
    assert.equal(getWorkspaceState().settings.paymentTerms, "net_30");
  });

  it("keeps a typed owner phone when another device changes the owner name", async () => {
    seedShop({
      settings: { ownerName: "Only The Owner", ownerPhone: "(415) 555-0100" },
    });
    const host = await openSettings("me");
    await setValue(fieldByLabel(host, "Phone"), "(415) 555-0199");
    setWorkspaceStateForTests({
      settings: {
        ...getWorkspaceState().settings,
        ownerName: "Remote Owner",
        updatedAt: "2026-12-30T18:00:00.000Z",
      },
    });
    await pause();
    await pause();
    assert.equal(fieldByLabel(host, "Name")?.value, "Remote Owner");
    assert.equal(fieldByLabel(host, "Phone")?.value, "(415) 555-0199");
    cardButton(host, "profile-information", "Save").click();
    await until(
      () => getWorkspaceState().settings.ownerPhone === "(415) 555-0199",
      "typed owner phone did not save",
    );
    assert.equal(getWorkspaceState().settings.ownerName, "Remote Owner");
  });
});
