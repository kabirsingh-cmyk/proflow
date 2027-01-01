import "./invoice-parts-pr-b-window.ts";
import assert from "node:assert/strict";
import { register } from "node:module";
import { after, afterEach, beforeEach, describe, it } from "node:test";
import { Window } from "happy-dom";
import { applyChangeOrderLocally } from "./change-order-local.ts";
import { emptyCustomer, emptySite } from "./customers.ts";
import { consumePartsOnJob } from "./inventory.ts";
import {
  addPartLinesToDraft,
  createOrOpenInvoiceForJob,
  invoiceSubtotalCents,
  invoiceTotalCents,
} from "./invoices.ts";
import { loadUnbilledPartLines } from "./job-parts-billing.ts";
import { createPartsRequest, draftQuoteForRequest } from "./parts-requests.ts";
import {
  emptyPriceBookItem,
  ensurePriceBookHydrated,
  upsertPriceBookItem,
} from "./price-book.ts";
import { deliverQuoteSend } from "./quote-send.ts";
import {
  convertQuoteToJob,
  emptyQuote,
  emptyService,
  getQuotesSnapshot,
  quoteTaxCents,
  quoteTotalCents,
  upsertQuote,
} from "./quotes.ts";
import { emptyJob, getJob, upsertJob } from "./schedule.ts";
import { DEFAULT_SETTINGS } from "./settings.ts";
import {
  getWorkspaceState,
  resetWorkspaceSessionForTests,
  setWorkspaceStateForTests,
} from "./workspace/store.ts";

register(new URL("../../scripts/test-next-hooks.mjs", import.meta.url));
register(new URL("../../scripts/tsx-hooks.mjs", import.meta.url));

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
    "FocusEvent",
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
  scope.__jobsflowTestNavPushes = [];
  scope.__jobsflowTestNav = { pathname: "/", search: "" };
  browser.alert = () => undefined;
  browser.confirm = () => true;
}

const pause = () => new Promise((resolve) => setTimeout(resolve, 40));

async function until(done: () => boolean, message: string) {
  for (let tries = 0; tries < 100; tries += 1) {
    if (done()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail(message);
}

async function render(element: unknown) {
  const { createRoot } = await import("react-dom/client");
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  roots.push(root);
  root.render(element as never);
  await pause();
  const button = (text: string) =>
    [...host.querySelectorAll("button")].find((row) =>
      row.textContent?.includes(text),
    );
  return { host, root, button };
}

async function type(field: Element | null | undefined, value: string) {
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

async function blur(field: Element | null | undefined) {
  assert.ok(field, "field missing");
  (field as HTMLInputElement).focus();
  (field as HTMLInputElement).blur();
  field.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  await pause();
}

function fieldLabelled(host: Element, label: string) {
  return [...host.querySelectorAll("label.field")]
    .find((row) => row.querySelector(".field-label")?.textContent === label)
    ?.querySelector("input, textarea");
}

function unmountAll() {
  for (const root of roots.splice(0)) root.unmount();
  document.body.innerHTML = "";
}

const site = () => ({
  ...emptySite({ isPrimary: true }),
  id: "site-1",
  name: "Main office",
  line1: "1 Main St",
});

function seedOffice() {
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  resetWorkspaceSessionForTests();
  setWorkspaceStateForTests({
    ready: true,
    orgId: null,
    membershipRole: "office",
    jobs: [],
    invoices: [],
    quotes: [],
    requests: [],
    customers: [
      {
        ...emptyCustomer(),
        id: "cus-1",
        companyName: "Chen HVAC",
        email: "li@chen.test",
        laborRateCents: 15000,
        sites: [site()],
      },
    ],
    settings: { ...DEFAULT_SETTINGS, laborRateCents: 15000 },
  });
}

after(() => {
  void browser.happyDOM.close();
  setImmediate(() => process.exit(process.exitCode ?? 0));
});

describe("job and quote prices", () => {
  beforeEach(() => {
    installBrowser();
    seedOffice();
  });

  afterEach(async () => {
    unmountAll();
    await pause();
    resetWorkspaceSessionForTests();
    browser.localStorage.clear();
  });

  it("saves a new flat rate job with no price, or with dollars typed as 250 and 1,250.50", async () => {
    const React = await import("react");
    const { JobWizard } = await import("../components/schedule/JobWizard.tsx");

    async function createFlatJob(price: string | null) {
      const before = new Set(getWorkspaceState().jobs.map((job) => job.id));
      const view = await render(React.createElement(JobWizard));
      view.button("Chen HVAC")!.click();
      await pause();
      view.button("Continue")!.click();
      await pause();
      await type(fieldLabelled(view.host, "Title"), "Filter change");
      view.button("Flat rate")!.click();
      await pause();
      if (price != null) {
        const field =
          fieldLabelled(view.host, "Price ($)") ??
          [...view.host.querySelectorAll("label.field")]
            .find((row) =>
              row.querySelector(".field-label")?.textContent?.startsWith("Price"),
            )
            ?.querySelector("input");
        await type(field, price);
        await blur(field);
      }
      while (view.button("Continue")) {
        view.button("Continue")!.click();
        await pause();
        assert.equal(view.host.querySelector(".form-error"), null);
      }
      if (price == null) {
        assert.match(view.host.textContent ?? "", /No price yet/);
        assert.doesNotMatch(view.host.textContent ?? "", /stub/i);
      }
      view.button("Create job")!.click();
      await until(
        () => getWorkspaceState().jobs.some((job) => !before.has(job.id)),
        "job was not created",
      );
      unmountAll();
      return getWorkspaceState().jobs.find((job) => !before.has(job.id))!;
    }

    const blank = await createFlatJob(null);
    assert.equal(blank.billingType, "flat_rate");
    assert.equal(blank.priceCents, null);

    const typed = await createFlatJob("250");
    assert.equal(typed.priceCents, 25000);

    const grouped = await createFlatJob("1,250.50");
    assert.equal(grouped.priceCents, 125050);
  });

  it("saves quote discounts and keeps a $250 line with a -$20 line at $230 plus tax", async () => {
    const quote = emptyQuote({
      id: "quo-disc",
      customerId: "cus-1",
      siteId: "site-1",
      status: "draft",
      title: "Repair",
      taxRateBps: 875,
      services: [
        emptyService({ id: "svc-work", name: "Repair", quantity: 1, unitCents: 25000 }),
        emptyService({ id: "svc-disc", name: "Discount", quantity: 1, unitCents: 0 }),
      ],
    });
    upsertQuote(quote);

    const React = await import("react");
    const { QuoteDetail } = await import("../components/quotes/QuoteDetail.tsx");
    const view = await render(React.createElement(QuoteDetail, { quoteId: "quo-disc" }));
    await until(
      () => Boolean(view.host.querySelector(".quote-line-unit input")),
      "quote page missing",
    );

    const unitInputs = () =>
      [...view.host.querySelectorAll(".quote-line-unit input")] as HTMLInputElement[];
    const discount = unitInputs()[1];
    await blur(discount);
    await type(discount, "-20");
    await blur(discount);
    assert.equal(
      getQuotesSnapshot().quotes.find((row) => row.id === "quo-disc")?.services[1]
        ?.unitCents,
      -2000,
    );

    discount.focus();
    await type(discount, "-$20.00");
    await blur(discount);
    const saved = getQuotesSnapshot().quotes.find((row) => row.id === "quo-disc")!;
    assert.equal(saved.services[1]?.unitCents, -2000);

    const deposit = fieldLabelled(view.host, "Deposit due ($)");
    (deposit as HTMLInputElement).focus();
    await type(deposit, "-20");
    await blur(deposit);
    assert.ok(
      (getQuotesSnapshot().quotes.find((row) => row.id === "quo-disc")?.depositCents ??
        0) >= 0,
    );

    const expectedSubtotal = 23000;
    const expectedTax = quoteTaxCents(saved);
    const expectedTotal = expectedSubtotal + expectedTax;
    assert.equal(quoteTotalCents(saved), expectedTotal);
    assert.match(view.host.textContent ?? "", /\$230\.00/);

    const customer = getWorkspaceState().customers[0];
    upsertQuote({
      ...saved,
      services: [
        emptyService({ name: "Credit", quantity: 1, unitCents: -5000 }),
      ],
    });
    const refused = await deliverQuoteSend({
      quote: getQuotesSnapshot().quotes.find((row) => row.id === "quo-disc")!,
      customer,
      channel: "email",
    });
    upsertQuote(saved);
    assert.equal(refused.ok, false);
    assert.match(refused.message, /below zero/);

    const change = emptyQuote({
      id: "quo-co-neg",
      kind: "change_order",
      jobId: "job-co",
      customerId: "cus-1",
      siteId: "site-1",
      status: "draft",
      title: "Credit",
      taxRateBps: 0,
      services: [emptyService({ name: "Credit", quantity: 1, unitCents: -2000 })],
    });
    upsertQuote(change);
    const changeSent = await deliverQuoteSend({
      quote: change,
      customer,
      channel: "email",
    });
    assert.doesNotMatch(changeSent.message, /below zero/);

    upsertQuote({ ...saved, status: "sent" });
    scope.__jobsflowTestNav = {
      pathname: "/portal/quotes/quo-disc",
      search: "",
      params: { id: "quo-disc" },
    };
    const { PortalQuoteDetail } = await import(
      "../components/portal/PortalQuoteDetail.tsx"
    );
    const portal = await render(React.createElement(PortalQuoteDetail));
    await until(
      () => (portal.host.textContent ?? "").includes("$230.00") || (portal.host.textContent ?? "").includes("$"),
      "portal quote missing",
    );
    assert.match(portal.host.textContent ?? "", /\$230\.00/);

    const { job } = convertQuoteToJob(
      getQuotesSnapshot().quotes.find((row) => row.id === "quo-disc")!,
    );
    assert.equal(getJob(job.id)?.priceCents, expectedTotal);
    upsertJob({ ...getJob(job.id)!, status: "done" });
    const invoice = await createOrOpenInvoiceForJob(job.id);
    assert.equal(invoice.ok, true);
    assert.equal(invoiceSubtotalCents(invoice.invoice), expectedSubtotal);
    assert.equal(invoiceTotalCents(invoice.invoice), expectedTotal);
  });

  it("bills a $300 fixed price plus a $120 item as $420 and keeps both through edits", async () => {
    await ensurePriceBookHydrated();
    const savedItem = await upsertPriceBookItem({
      ...emptyPriceBookItem(),
      id: "pbi-addon",
      name: "Add-on visit",
      unitCents: 12000,
    });
    assert.equal(savedItem.ok, true);

    upsertJob(
      emptyJob({
        id: "job-fixed",
        title: "Filter change",
        service: "HVAC",
        customerId: "cus-1",
        siteId: "site-1",
        billingType: "flat_rate",
        priceCents: 30000,
        status: "scheduled",
      }),
    );

    const React = await import("react");
    const { JobDetail } = await import("../components/schedule/JobDetail.tsx");
    let view = await render(React.createElement(JobDetail, { jobId: "job-fixed" }));
    await until(() => Boolean(view.button("From book")), "job page missing");
    view.button("From book")!.click();
    await until(
      () => Boolean(view.host.querySelector(".price-book-picker-row")),
      "picker did not open",
    );
    await until(() => {
      const row = [...view.host.querySelectorAll(".price-book-picker-row")].find(
        (item) => item.textContent?.includes("Add-on visit"),
      ) as HTMLButtonElement | undefined;
      return Boolean(row && !row.disabled);
    }, "add-on missing from picker");
    (
      [...view.host.querySelectorAll(".price-book-picker-row")].find((row) =>
        row.textContent?.includes("Add-on visit"),
      ) as HTMLButtonElement
    ).click();
    await until(
      () => (getJob("job-fixed")?.priceBookLines?.length ?? 0) >= 1,
      "item was not added",
    );

    const billed = await createOrOpenInvoiceForJob("job-fixed");
    assert.equal(billed.ok, true);
    assert.equal(invoiceSubtotalCents(billed.invoice), 42000);

    const added = getJob("job-fixed")!.priceBookLines!.find(
      (line) => line.priceBookItemId === "pbi-addon" || line.unitCents === 12000,
    );
    assert.ok(added);
    view.host
      .querySelector(`button[aria-label="Remove ${added!.name}"]`)
      ?.dispatchEvent(new Event("click", { bubbles: true }));
    (
      [...view.host.querySelectorAll("button")].find(
        (row) => row.getAttribute("aria-label") === `Remove ${added!.name}`,
      ) as HTMLButtonElement
    ).click();
    await until(
      () =>
        !(getJob("job-fixed")?.priceBookLines ?? []).some(
          (line) => line.id === added!.id,
        ),
      "item was not removed",
    );
    assert.equal(getJob("job-fixed")?.priceCents, 30000);

    view.button("Time & materials")!.click();
    await pause();
    view.button("Flat rate")!.click();
    await pause();
    view.button("From book")!.click();
    await until(
      () => Boolean(view.host.querySelector(".price-book-picker-row")),
      "picker did not reopen",
    );
    await until(() => {
      const row = [...view.host.querySelectorAll(".price-book-picker-row")].find(
        (item) => item.textContent?.includes("Add-on visit"),
      ) as HTMLButtonElement | undefined;
      return Boolean(row && !row.disabled);
    }, "add-on missing after billing switch");
    (
      [...view.host.querySelectorAll(".price-book-picker-row")].find((row) =>
        row.textContent?.includes("Add-on visit"),
      ) as HTMLButtonElement
    ).click();
    await until(
      () =>
        (getJob("job-fixed")?.priceBookLines ?? []).some(
          (line) => line.unitCents === 12000,
        ),
      "item was not added again",
    );
    view.button("Time & materials")!.click();
    await pause();
    view.button("Flat rate")!.click();
    await pause();
    unmountAll();
    const switched = await createOrOpenInvoiceForJob("job-fixed");
    assert.equal(invoiceSubtotalCents(switched.invoice), 42000);

    upsertJob(
      emptyJob({
        id: "job-co",
        title: "Filter change",
        service: "HVAC",
        customerId: "cus-1",
        siteId: "site-1",
        billingType: "flat_rate",
        priceCents: 30000,
        status: "scheduled",
      }),
    );
    const change = emptyQuote({
      id: "co-1",
      kind: "change_order",
      jobId: "job-co",
      customerId: "cus-1",
      siteId: "site-1",
      status: "accepted",
      changeOrderNumber: 1,
      taxRateBps: 0,
      services: [emptyService({ name: "Extra belt", quantity: 1, unitCents: 5000 })],
    });
    upsertQuote(change);
    applyChangeOrderLocally(change);
    assert.equal(getJob("job-co")?.priceCents, 35000);
    view = await render(React.createElement(JobDetail, { jobId: "job-co" }));
    await until(() => Boolean(view.button("From book")), "change order job missing");
    view.button("From book")!.click();
    await until(
      () => Boolean(view.host.querySelector(".price-book-picker-row")),
      "picker did not open for change order job",
    );
    await until(() => {
      const row = [...view.host.querySelectorAll(".price-book-picker-row")].find(
        (item) => item.textContent?.includes("Add-on visit"),
      ) as HTMLButtonElement | undefined;
      return Boolean(row && !row.disabled);
    }, "add-on missing for change order job");
    (
      [...view.host.querySelectorAll(".price-book-picker-row")].find((row) =>
        row.textContent?.includes("Add-on visit"),
      ) as HTMLButtonElement
    ).click();
    await until(
      () =>
        (getJob("job-co")?.priceBookLines ?? []).some((line) => line.unitCents === 12000),
      "item was not added to change order job",
    );
    unmountAll();
    const withChange = await createOrOpenInvoiceForJob("job-co");
    assert.equal(invoiceSubtotalCents(withChange.invoice), 47000);

    const quoted = emptyQuote({
      id: "quo-job",
      customerId: "cus-1",
      siteId: "site-1",
      status: "accepted",
      title: "Quoted work",
      taxRateBps: 0,
      services: [
        emptyService({ name: "Quoted work", quantity: 1, unitCents: 30000 }),
      ],
    });
    upsertQuote(quoted);
    const { job } = convertQuoteToJob(quoted);
    upsertJob({ ...getJob(job.id)!, status: "done" });
    const fromQuote = await createOrOpenInvoiceForJob(job.id);
    assert.equal(invoiceSubtotalCents(fromQuote.invoice), 30000);
    assert.equal(fromQuote.invoice.lineItems.filter((line) => line.unitCents === 30000).length, 1);
  });

  it("uses the source quote tax rate on a parts quote", async () => {
    const quote = emptyQuote({
      id: "quo-tax",
      customerId: "cus-1",
      siteId: "site-1",
      status: "accepted",
      title: "Quoted work",
      taxRateBps: 650,
      services: [
        emptyService({ name: "Quoted work", quantity: 1, unitCents: 20000 }),
      ],
    });
    upsertQuote(quote);
    const { job } = convertQuoteToJob(quote);
    const request = createPartsRequest({
      jobId: job.id,
      problemNotes: "Bad capacitor",
      lines: [{ itemId: "item-capacitor", freeTextName: "", qty: 1 }],
    });
    assert.ok(request.ok, request.ok ? "" : request.reason);
    const quoted = draftQuoteForRequest(request.request!.id);
    assert.ok(quoted.ok, quoted.ok ? "" : quoted.reason);
    const parts = getQuotesSnapshot().quotes.find(
      (row) => row.id === quoted.request?.quoteId,
    );
    assert.ok(parts);
    assert.equal(parts!.taxRateBps, 650);
  });

  it("leaves parts off a new flat rate invoice and still bills them on time and materials", async () => {
    upsertJob(
      emptyJob({
        id: "job-flat-parts",
        title: "Capacitor",
        service: "HVAC",
        customerId: "cus-1",
        siteId: "site-1",
        billingType: "flat_rate",
        priceCents: 30000,
        status: "done",
        priceBookLines: [
          {
            id: "pbl-typed",
            priceBookItemId: "",
            name: "Replace capacitor (parts and labor)",
            description: "",
            quantity: 1,
            unitCents: 30000,
            itemType: "labor",
          },
        ],
      }),
    );
    const used = consumePartsOnJob({
      jobId: "job-flat-parts",
      locationId: "loc-wh",
      lines: [{ itemId: "item-capacitor", qty: 1 }],
    });
    assert.equal(used.ok, true);

    const flat = await createOrOpenInvoiceForJob("job-flat-parts");
    assert.equal(flat.ok, true);
    assert.equal(invoiceSubtotalCents(flat.invoice), 30000);
    assert.equal(
      flat.invoice.lineItems.some((line) => line.inventoryMovementId),
      false,
    );

    const React = await import("react");
    const { UnbilledPartsNotice } = await import(
      "../components/invoices/UnbilledPartsNotice.tsx"
    );
    const notice = await render(
      React.createElement(UnbilledPartsNotice, {
        invoice: flat.invoice,
        onFlash: () => undefined,
      }),
    );
    await until(
      () => Boolean(notice.button("Add part")),
      "notice missing on the new draft",
    );
    notice.button("Add part")!.click();
    await until(
      () =>
        getWorkspaceState().invoices
          .find((row) => row.id === flat.invoice.id)
          ?.lineItems.some((line) => line.inventoryMovementId) === true,
      "part was not added",
    );
    const afterAdd = getWorkspaceState().invoices.find(
      (row) => row.id === flat.invoice.id,
    )!;
    const partCount = afterAdd.lineItems.filter(
      (line) => line.inventoryMovementId,
    ).length;
    const lines = await loadUnbilledPartLines("job-flat-parts");
    await addPartLinesToDraft(afterAdd, lines);
    const again = getWorkspaceState().invoices.find(
      (row) => row.id === flat.invoice.id,
    )!;
    assert.equal(
      again.lineItems.filter((line) => line.inventoryMovementId).length,
      partCount,
    );
    unmountAll();

    upsertJob(
      emptyJob({
        id: "job-flat-notice",
        title: "Capacitor",
        service: "HVAC",
        customerId: "cus-1",
        siteId: "site-1",
        billingType: "flat_rate",
        priceCents: 30000,
        status: "done",
      }),
    );
    assert.equal(
      consumePartsOnJob({
        jobId: "job-flat-notice",
        locationId: "loc-wh",
        lines: [{ itemId: "item-capacitor", qty: 1 }],
      }).ok,
      true,
    );
    const jobPage = await render(
      React.createElement(UnbilledPartsNotice, {
        jobId: "job-flat-notice",
        onFlash: () => undefined,
      }),
    );
    await until(
      () => /part used on this job/.test(jobPage.host.textContent ?? ""),
      "job notice missing",
    );
    assert.doesNotMatch(
      jobPage.host.textContent ?? "",
      /Create the invoice to add/,
    );
    unmountAll();

    upsertJob(
      emptyJob({
        id: "job-tm-parts",
        title: "Capacitor",
        service: "HVAC",
        customerId: "cus-1",
        siteId: "site-1",
        billingType: "time_and_materials",
        status: "done",
        onSiteAccumulatedMs: 0,
      }),
    );
    assert.equal(
      consumePartsOnJob({
        jobId: "job-tm-parts",
        locationId: "loc-wh",
        lines: [{ itemId: "item-capacitor", qty: 1 }],
      }).ok,
      true,
    );
    const tm = await createOrOpenInvoiceForJob("job-tm-parts");
    assert.equal(tm.ok, true);
    assert.equal(
      tm.invoice.lineItems.some((line) => line.inventoryMovementId),
      true,
    );
  });
});
