import "./invoice-parts-pr-b-window.ts";
import assert from "node:assert/strict";
import { register } from "node:module";
import { after, afterEach, beforeEach, describe, it } from "node:test";
import { Window } from "happy-dom";
import { applyChangeOrderLocally } from "./change-order-local.ts";
import { emptyCustomer, emptySite } from "./customers.ts";
import { buildDuplicatedJob } from "./duplicate-job.ts";
import {
  createOrOpenInvoiceForJob,
  invoiceSubtotalCents,
  upsertInvoice,
} from "./invoices.ts";
import {
  emptyPriceBookItem,
  ensurePriceBookHydrated,
  upsertPriceBookItem,
} from "./price-book.ts";
import {
  convertQuoteToJob,
  emptyQuote,
  emptyService,
  upsertQuote,
} from "./quotes.ts";
import {
  completeVisit,
  emptyJob,
  getJob,
  scheduleReturnVisitOnJob,
  todayIsoDate,
  upsertJob,
} from "./schedule.ts";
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
  return { host, button };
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

function seedOffice(laborRateCents = 15000) {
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
        laborRateCents,
        sites: [site()],
      },
    ],
    settings: { ...DEFAULT_SETTINGS, laborRateCents },
  });
}

async function stockItems() {
  await ensurePriceBookHydrated();
  for (const item of [
    { id: "pbi-120", name: "Add-on visit", unitCents: 12000 },
    { id: "pbi-18", name: "Filter", unitCents: 1800 },
    { id: "pbi-250", name: "Coil clean", unitCents: 25000 },
  ]) {
    const saved = await upsertPriceBookItem({
      ...emptyPriceBookItem(),
      ...item,
    });
    assert.equal(saved.ok, true);
  }
}

function flatJob(id: string, priceCents: number | null) {
  upsertJob(
    emptyJob({
      id,
      title: "Filter change",
      service: "HVAC",
      customerId: "cus-1",
      siteId: "site-1",
      billingType: "flat_rate",
      priceCents,
      status: "scheduled",
    }),
  );
}

async function openJob(jobId: string) {
  const React = await import("react");
  const { JobDetail } = await import("../components/schedule/JobDetail.tsx");
  const view = await render(React.createElement(JobDetail, { jobId }));
  await until(() => Boolean(view.button("From book")), "job page missing");
  return view;
}

async function addItem(
  view: Awaited<ReturnType<typeof openJob>>,
  name: string,
) {
  view.button("From book")!.click();
  await until(
    () => Boolean(view.host.querySelector(".price-book-picker-row")),
    "picker did not open",
  );
  await until(() => {
    const row = [...view.host.querySelectorAll(".price-book-picker-row")].find(
      (item) => item.textContent?.includes(name),
    ) as HTMLButtonElement | undefined;
    return Boolean(row && !row.disabled);
  }, `${name} missing from picker`);
  (
    [...view.host.querySelectorAll(".price-book-picker-row")].find((row) =>
      row.textContent?.includes(name),
    ) as HTMLButtonElement
  ).click();
  await until(
    () =>
      [...view.host.querySelectorAll(".price-book-job-lines li")].some((row) =>
        row.textContent?.includes(name),
      ),
    `${name} was not added`,
  );
}

async function removeItem(
  view: Awaited<ReturnType<typeof openJob>>,
  name: string,
) {
  const button = [...view.host.querySelectorAll("button")].find(
    (row) => row.getAttribute("aria-label") === `Remove ${name}`,
  ) as HTMLButtonElement | undefined;
  assert.ok(button, `remove ${name} missing`);
  button.click();
  await until(
    () =>
      ![...view.host.querySelectorAll(".price-book-job-lines li")].some((row) =>
        row.textContent?.includes(name),
      ),
    `${name} was not removed`,
  );
}

after(() => {
  void browser.happyDOM.close();
  setImmediate(() => process.exit(process.exitCode ?? 0));
});

describe("fixed price lines", () => {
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

  it("bills only the new item on a later visit after the fixed price was sent", async () => {
    await stockItems();
    flatJob("job-return", 30000);
    completeVisit("job-return");
    const first = await createOrOpenInvoiceForJob("job-return");
    assert.equal(first.ok, true);
    upsertInvoice({ ...first.invoice, status: "sent" });
    assert.equal(
      scheduleReturnVisitOnJob({
        jobId: "job-return",
        date: todayIsoDate(),
        startTime: "13:00",
      }).ok,
      true,
    );
    const view = await openJob("job-return");
    await addItem(view, "Filter");
    unmountAll();
    completeVisit("job-return");
    const second = await createOrOpenInvoiceForJob("job-return");
    assert.equal(second.ok, true);
    assert.notEqual(second.invoice.id, first.invoice.id);
    assert.equal(invoiceSubtotalCents(second.invoice), 1800);

    flatJob("job-open", 30000);
    completeVisit("job-open");
    assert.equal(
      scheduleReturnVisitOnJob({
        jobId: "job-open",
        date: todayIsoDate(),
        startTime: "13:00",
      }).ok,
      true,
    );
    const open = await openJob("job-open");
    await addItem(open, "Filter");
    unmountAll();
    completeVisit("job-open");
    const both = await createOrOpenInvoiceForJob("job-open");
    assert.equal(both.ok, true);
    assert.equal(
      getWorkspaceState().invoices.filter((row) => row.jobId === "job-open")
        .length,
      1,
    );
    assert.equal(invoiceSubtotalCents(both.invoice), 31800);
  });

  it("clears the price when the last item is removed", async () => {
    await stockItems();
    flatJob("job-blank", null);
    let view = await openJob("job-blank");
    await addItem(view, "Add-on visit");
    await removeItem(view, "Add-on visit");
    assert.equal(getJob("job-blank")?.priceCents ?? null, null);
    unmountAll();

    flatJob("job-both", 30000);
    view = await openJob("job-both");
    await addItem(view, "Add-on visit");
    const names = (getJob("job-both")?.priceBookLines ?? []).map(
      (line) => line.name,
    );
    for (const name of names) await removeItem(view, name);
    assert.equal(getJob("job-both")?.priceBookLines?.length ?? 0, 0);
    assert.equal(getJob("job-both")?.priceCents ?? null, null);
  });

  it("keeps a typed price and an item through a time and materials switch", async () => {
    seedOffice(12500);
    await stockItems();
    flatJob("job-switch", 30000);
    let view = await openJob("job-switch");
    await addItem(view, "Add-on visit");
    view.button("Time & materials")!.click();
    await pause();
    unmountAll();
    upsertJob({
      ...getJob("job-switch")!,
      status: "done",
      onSiteAccumulatedMs: 60 * 60 * 1000,
    });
    const timed = await createOrOpenInvoiceForJob("job-switch");
    assert.equal(timed.ok, true);
    assert.equal(invoiceSubtotalCents(timed.invoice), 24500);

    seedOffice(12500);
    await stockItems();
    flatJob("job-back", 30000);
    view = await openJob("job-back");
    await addItem(view, "Add-on visit");
    view.button("Time & materials")!.click();
    await pause();
    view.button("Flat rate")!.click();
    await pause();
    unmountAll();
    const flat = await createOrOpenInvoiceForJob("job-back");
    assert.equal(invoiceSubtotalCents(flat.invoice), 42000);
  });

  it("restores the typed price after the item is removed on time and materials", async () => {
    await stockItems();
    flatJob("job-drop", 30000);
    const view = await openJob("job-drop");
    await addItem(view, "Add-on visit");
    view.button("Time & materials")!.click();
    await pause();
    await removeItem(view, "Add-on visit");
    view.button("Flat rate")!.click();
    await pause();
    assert.equal(getJob("job-drop")?.priceCents, 30000);
    unmountAll();
    const billed = await createOrOpenInvoiceForJob("job-drop");
    assert.equal(invoiceSubtotalCents(billed.invoice), 30000);
  });

  it("keeps only the replacement item after a billing switch", async () => {
    await stockItems();
    flatJob("job-swap", null);
    const view = await openJob("job-swap");
    await addItem(view, "Add-on visit");
    view.button("Time & materials")!.click();
    await pause();
    await removeItem(view, "Add-on visit");
    await addItem(view, "Filter");
    view.button("Flat rate")!.click();
    await pause();
    unmountAll();
    const billed = await createOrOpenInvoiceForJob("job-swap");
    assert.equal(invoiceSubtotalCents(billed.invoice), 1800);
  });

  it("adds a typed time and materials price when the job becomes flat rate", async () => {
    await stockItems();
    upsertJob(
      emptyJob({
        id: "job-tm",
        title: "Filter change",
        service: "HVAC",
        customerId: "cus-1",
        siteId: "site-1",
        billingType: "time_and_materials",
        priceCents: 10000,
        status: "scheduled",
      }),
    );
    const view = await openJob("job-tm");
    await addItem(view, "Add-on visit");
    view.button("Flat rate")!.click();
    await pause();
    unmountAll();
    const billed = await createOrOpenInvoiceForJob("job-tm");
    assert.equal(invoiceSubtotalCents(billed.invoice), 22000);
  });

  it("keeps an approved change order out of the fixed price", async () => {
    await stockItems();
    flatJob("job-co", 30000);
    const change = emptyQuote({
      id: "co-200",
      kind: "change_order",
      jobId: "job-co",
      customerId: "cus-1",
      siteId: "site-1",
      status: "accepted",
      changeOrderNumber: 1,
      taxRateBps: 0,
      services: [
        emptyService({ name: "Extra work", quantity: 1, unitCents: 20000 }),
      ],
    });
    upsertQuote(change);
    applyChangeOrderLocally(change);
    const view = await openJob("job-co");
    await addItem(view, "Filter");
    unmountAll();
    const billed = await createOrOpenInvoiceForJob("job-co");
    assert.equal(invoiceSubtotalCents(billed.invoice), 51800);
  });

  it("drops a removed quote line from the job price and the invoice", async () => {
    const quote = emptyQuote({
      id: "quo-lines",
      customerId: "cus-1",
      siteId: "site-1",
      status: "accepted",
      title: "Quoted work",
      taxRateBps: 875,
      services: [
        emptyService({ name: "Quoted labor", quantity: 1, unitCents: 12000 }),
        emptyService({ name: "Quoted part", quantity: 1, unitCents: 25000 }),
      ],
    });
    upsertQuote(quote);
    const { job } = convertQuoteToJob(quote);
    upsertJob({ ...getJob(job.id)!, status: "scheduled" });
    const view = await openJob(job.id);
    const before = getJob(job.id)?.priceBookLines?.length ?? 0;
    await removeItem(view, "Quoted labor");
    assert.equal(getJob(job.id)?.priceCents, 25000);
    assert.match(view.host.textContent ?? "", /\$250\.00/);
    view.button("Time & materials")!.click();
    await pause();
    view.button("Flat rate")!.click();
    await pause();
    assert.equal(getJob(job.id)?.priceBookLines?.length, before - 1);
    unmountAll();
    const billed = await createOrOpenInvoiceForJob(job.id);
    assert.equal(invoiceSubtotalCents(billed.invoice), 25000);
  });

  it("keeps the fixed price line when a job is copied", async () => {
    await stockItems();
    flatJob("job-src", 30000);
    const view = await openJob("job-src");
    await addItem(view, "Add-on visit");
    unmountAll();
    const source = getJob("job-src")!;
    const copy = buildDuplicatedJob(source, {
      date: todayIsoDate(),
      newId: "job-copy",
    });
    assert.ok(copy);
    upsertJob(emptyJob({ ...copy, status: "scheduled" }));
    const copied = await openJob("job-copy");
    copied.button("Time & materials")!.click();
    await pause();
    copied.button("Flat rate")!.click();
    await pause();
    unmountAll();
    const billed = await createOrOpenInvoiceForJob("job-copy");
    assert.equal(invoiceSubtotalCents(billed.invoice), 42000);
  });

  it("saves a typed price and book items together on a new job", async () => {
    await stockItems();
    const React = await import("react");
    const { JobWizard } = await import("../components/schedule/JobWizard.tsx");

    async function create(steps: Array<"price-300" | "price-350" | "price-100" | "item" | "flat" | "tm">) {
      const before = new Set(getWorkspaceState().jobs.map((job) => job.id));
      const view = await render(React.createElement(JobWizard));
      view.button("Chen HVAC")!.click();
      await pause();
      view.button("Continue")!.click();
      await pause();
      await type(fieldLabelled(view.host, "Title"), "Filter change");
      for (const step of steps) {
        if (step === "flat") view.button("Flat rate")!.click();
        if (step === "tm") view.button("Time & materials")!.click();
        if (step === "item") {
          view.button("From book")!.click();
          await until(
            () => Boolean(view.host.querySelector(".price-book-picker-row")),
            "picker did not open",
          );
          (
            [...view.host.querySelectorAll(".price-book-picker-row")].find(
              (row) => row.textContent?.includes("Add-on visit"),
            ) as HTMLButtonElement
          ).click();
          await pause();
        }
        if (step.startsWith("price-")) {
          const field = fieldLabelled(view.host, "Price ($)");
          await type(field, step.slice("price-".length));
          await blur(field);
        }
        await pause();
      }
      while (view.button("Continue")) {
        view.button("Continue")!.click();
        await pause();
      }
      const confirm = view.host.textContent ?? "";
      view.button("Create job")!.click();
      await until(
        () => getWorkspaceState().jobs.some((job) => !before.has(job.id)),
        "job was not created",
      );
      unmountAll();
      return {
        job: getWorkspaceState().jobs.find((job) => !before.has(job.id))!,
        confirm,
      };
    }

    const priceFirst = await create(["flat", "price-300", "item"]);
    assert.equal(priceFirst.job.priceCents, 42000);
    assert.equal(priceFirst.job.priceBookLines.length, 2);
    assert.match(priceFirst.confirm, /\$420\.00/);

    const itemFirst = await create(["flat", "item", "price-300"]);
    assert.equal(itemFirst.job.priceCents, 42000);
    assert.equal(itemFirst.job.priceBookLines.length, 2);

    const changed = await create(["flat", "price-300", "item", "price-350"]);
    assert.equal(changed.job.priceCents, 47000);

    const timed = await create(["tm", "price-100", "item", "flat"]);
    assert.equal(timed.job.priceCents, 22000);

    const plain = await create(["flat", "price-300"]);
    assert.equal(plain.job.priceCents, 30000);
    assert.equal(plain.job.priceBookLines.length, 0);
  });

  it("keeps a typed price that matches a picked item", async () => {
    await stockItems();
    const React = await import("react");
    const { JobWizard } = await import("../components/schedule/JobWizard.tsx");
    const before = new Set(getWorkspaceState().jobs.map((job) => job.id));
    const view = await render(React.createElement(JobWizard));
    view.button("Chen HVAC")!.click();
    await pause();
    view.button("Continue")!.click();
    await pause();
    await type(fieldLabelled(view.host, "Title"), "Filter change");
    view.button("Flat rate")!.click();
    await pause();
    const field = fieldLabelled(view.host, "Price ($)");
    await type(field, "120");
    await blur(field);
    view.button("From book")!.click();
    await until(
      () => Boolean(view.host.querySelector(".price-book-picker-row")),
      "picker did not open",
    );
    (
      [...view.host.querySelectorAll(".price-book-picker-row")].find((row) =>
        row.textContent?.includes("Add-on visit"),
      ) as HTMLButtonElement
    ).click();
    await pause();
    while (view.button("Continue")) {
      view.button("Continue")!.click();
      await pause();
    }
    const confirm = view.host.textContent ?? "";
    assert.match(confirm, /\$240\.00/);
    view.button("Create job")!.click();
    await until(
      () => getWorkspaceState().jobs.some((job) => !before.has(job.id)),
      "job was not created",
    );
    const job = getWorkspaceState().jobs.find((row) => !before.has(row.id))!;
    assert.equal(job.priceCents, 24000);
    assert.equal(job.priceBookLines.length, 2);
    assert.equal(job.priceBookLines[0]?.id, "price");
    unmountAll();
  });

  it("shows the saved book line total on confirm", async () => {
    await stockItems();
    const React = await import("react");
    const { JobWizard } = await import("../components/schedule/JobWizard.tsx");

    async function reachConfirm(
      billing: "tm" | "flat",
    ): Promise<{ confirm: string; create: () => Promise<string> }> {
      const before = new Set(getWorkspaceState().jobs.map((job) => job.id));
      const view = await render(React.createElement(JobWizard));
      view.button("Chen HVAC")!.click();
      await pause();
      view.button("Continue")!.click();
      await pause();
      await type(fieldLabelled(view.host, "Title"), "Filter change");
      if (billing === "flat") view.button("Flat rate")!.click();
      else view.button("Time & materials")!.click();
      await pause();
      const field = fieldLabelled(view.host, "Price ($)");
      await type(field, "300");
      await blur(field);
      view.button("From book")!.click();
      await until(
        () => Boolean(view.host.querySelector(".price-book-picker-row")),
        "picker did not open",
      );
      (
        [...view.host.querySelectorAll(".price-book-picker-row")].find((row) =>
          row.textContent?.includes("Add-on visit"),
        ) as HTMLButtonElement
      ).click();
      await pause();
      while (view.button("Continue")) {
        view.button("Continue")!.click();
        await pause();
      }
      const confirm = view.host.textContent ?? "";
      return {
        confirm,
        create: async () => {
          view.button("Create job")!.click();
          await until(
            () => getWorkspaceState().jobs.some((job) => !before.has(job.id)),
            "job was not created",
          );
          unmountAll();
          return getWorkspaceState().jobs.find((job) => !before.has(job.id))!.id;
        },
      };
    }

    const timed = await reachConfirm("tm");
    assert.match(timed.confirm, /1 book line \(\$120\.00\)/);
    const timedId = await timed.create();
    const timedJob = getJob(timedId)!;
    assert.equal(timedJob.priceCents, 30000);
    assert.equal(timedJob.priceBookLines.length, 1);

    const flat = await reachConfirm("flat");
    assert.match(flat.confirm, /2 book lines \(\$420\.00\)/);
    await flat.create();
  });
});
