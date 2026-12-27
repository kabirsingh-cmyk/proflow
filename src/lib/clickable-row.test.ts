import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, describe, it } from "node:test";
import { Window } from "happy-dom";
import {
  isInteractiveRowTarget,
  isRowActivationKey,
} from "./clickable-row.ts";

const listFiles = [
  "../components/schedule/JobsList.tsx",
  "../components/customers/CustomersList.tsx",
  "../components/invoices/InvoicesList.tsx",
  "../components/sales/SalesList.tsx",
  "../components/requests/RequestsPage.tsx",
  "../components/payments/PaymentsPage.tsx",
  "../components/schedule/JobsBoardList.tsx",
  "../components/inventory/InventoryPage.tsx",
  "../components/price-book/PriceBookPage.tsx",
  "../components/checklists/ChecklistsPage.tsx",
  "../components/activity/ActivityPage.tsx",
  "../components/god/TenantDirectory.tsx",
  "../components/invoices/InvoicePayments.tsx",
  "../components/timesheets/JobMarginsPanel.tsx",
  "../components/invoices/BatchInvoicesPage.tsx",
  "../components/sales/SalesPipelineBoard.tsx",
];

let browserWindow: Window | null = null;

function installDom() {
  browserWindow = new Window({ url: "http://localhost/" });
  const scope = globalThis as typeof globalThis & Record<string, unknown>;
  scope.window = browserWindow;
  scope.document = browserWindow.document;
  scope.Element = browserWindow.Element;
  scope.HTMLElement = browserWindow.HTMLElement;
  return browserWindow.document;
}

afterEach(() => {
  browserWindow = null;
});

describe("clickable list rows", () => {
  it("treats Enter and Space as row activation keys", () => {
    assert.equal(isRowActivationKey("Enter"), true);
    assert.equal(isRowActivationKey(" "), true);
    assert.equal(isRowActivationKey("Tab"), false);
  });

  it("ignores clicks that land on a nested control", () => {
    const document = installDom();
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    const link = document.createElement("a");
    const button = document.createElement("button");
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    const plain = document.createElement("span");
    cell.append(link, button, checkbox, plain);
    row.append(cell);
    document.body.append(row);

    assert.equal(isInteractiveRowTarget(plain, row), false);
    assert.equal(isInteractiveRowTarget(cell, row), false);
    assert.equal(isInteractiveRowTarget(link, row), true);
    assert.equal(isInteractiveRowTarget(button, row), true);
    assert.equal(isInteractiveRowTarget(checkbox, row), true);
  });

  it("wires the shared row opener into the record lists", () => {
    for (const file of listFiles) {
      const source = readFileSync(new URL(file, import.meta.url), "utf8");
      assert.match(source, /ClickableRow/, file);
    }
    const jobs = readFileSync(
      new URL("../components/schedule/JobsList.tsx", import.meta.url),
      "utf8",
    );
    assert.match(jobs, /href=\{`\/jobs\/\$\{job\.id\}`\}/);
    assert.match(jobs, /\/customers\/\$\{job\.customerId\}/);
    const invoices = readFileSync(
      new URL("../components/invoices/InvoicesList.tsx", import.meta.url),
      "utf8",
    );
    assert.match(invoices, /type="checkbox"/);
    const requests = readFileSync(
      new URL("../components/requests/RequestsPage.tsx", import.meta.url),
      "utf8",
    );
    assert.match(requests, /`\/requests\/\$\{request\.id\}`/);
    assert.match(requests, /\/customers\/\$\{customer\.id\}/);
    const timesheets = readFileSync(
      new URL("../components/timesheets/TimesheetsPage.tsx", import.meta.url),
      "utf8",
    );
    assert.match(timesheets, /href=\{`\/jobs\/\$\{entry\.jobId\}`\}/);
    const payments = readFileSync(
      new URL("../components/payments/PaymentsPage.tsx", import.meta.url),
      "utf8",
    );
    assert.match(payments, /href=\{`\/payments\/\$\{row\.id\}`\}/);
    assert.match(payments, /\/invoices\/\$\{row\.invoiceId\}/);
    const expenses = readFileSync(
      new URL("../components/expenses/ExpensesPage.tsx", import.meta.url),
      "utf8",
    );
    assert.doesNotMatch(expenses, /ClickableRow/);
  });
});
