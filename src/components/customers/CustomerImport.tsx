"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChangeEvent, useEffect, useState, useSyncExternalStore, useTransition } from "react";
import {
  SAMPLE_CSV,
  addCustomersBulk,
  csvRowsToCustomers,
  parseCustomerCsv,
  type CsvRow,
} from "@/lib/customers";
import type {
  CustomerImportMode,
  CustomerImportRow,
} from "@/lib/ai/customer-import-types";
import { matchCustomerByContact } from "@/lib/request-intake";
import {
  getServerSettingsSnapshot,
  getSettingsSnapshot,
  subscribeSettings,
} from "@/lib/settings";
import {
  getScreenLoadState,
  getServerScreenLoadState,
  getServerWorkspaceState,
  getWorkspaceState,
  loadScreenData,
  subscribeWorkspace,
} from "@/lib/workspace/store";

function importRowsToCsv(rows: CustomerImportRow[]): CsvRow[] {
  return rows.map((row) => ({
    companyName: row.companyName,
    customerType: row.customerType,
    firstName: row.firstName,
    lastName: row.lastName,
    phone: row.phone,
    email: row.email,
    line1: row.line1,
    city: row.city,
    state: row.state,
    zip: row.zip,
  }));
}

type ExtractApiOk = {
  ok: true;
  rows: CustomerImportRow[];
  mode?: CustomerImportMode;
  ocrMode?: "live" | "demo" | null;
  warning?: string | null;
};

type ExtractApiErr = {
  ok: false;
  error?: string;
  reason?: string;
};

function fileToBase64(file: File): Promise<{ base64: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read file"));
    reader.onload = () => {
      const result = String(reader.result || "");
      const comma = result.indexOf(",");
      const base64 = comma >= 0 ? result.slice(comma + 1) : result;
      resolve({ base64, mimeType: file.type || "application/octet-stream" });
    };
    reader.readAsDataURL(file);
  });
}

function isCsvFile(file: File): boolean {
  const name = file.name.toLowerCase();
  const type = (file.type || "").toLowerCase();
  return type === "text/csv" || name.endsWith(".csv");
}

function duplicateReason(
  row: CsvRow,
  index: number,
  rows: CsvRow[],
  customers: Array<{ id: string; phone: string; email: string; archived: boolean }>,
): "Already a customer" | "Repeated in this file" | null {
  if (matchCustomerByContact(customers, row.phone, row.email)) {
    return "Already a customer";
  }
  const earlier = rows.slice(0, index).map((item, earlierIndex) => ({
    id: String(earlierIndex),
    phone: item.phone,
    email: item.email,
    archived: false,
  }));
  if (matchCustomerByContact(earlier, row.phone, row.email)) {
    return "Repeated in this file";
  }
  return null;
}

export function CustomerImport() {
  const router = useRouter();
  const settings = useSyncExternalStore(
    subscribeSettings,
    getSettingsSnapshot,
    getServerSettingsSnapshot,
  );
  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getServerWorkspaceState,
  );
  const screen = useSyncExternalStore(
    subscribeWorkspace,
    getScreenLoadState,
    getServerScreenLoadState,
  );
  const [rows, setRows] = useState<CsvRow[]>([]);
  const [selected, setSelected] = useState<boolean[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [fileName, setFileName] = useState<string | null>(null);
  const [extractMode, setExtractMode] = useState<CustomerImportMode | null>(
    null,
  );
  const [ocrMode, setOcrMode] = useState<"live" | "demo" | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [extracting, setExtracting] = useState(false);
  const [isPending, startTransition] = useTransition();
  const customersReady =
    workspace.ready &&
    (!workspace.orgId ||
      (screen.status === "ready" && (screen.key ?? "").startsWith("/customers/import")));
  const reasons = customersReady
    ? rows.map((row, index) => duplicateReason(row, index, rows, workspace.customers))
    : [];
  const checked = rows.map((_, index) =>
    selected.length === rows.length ? selected[index] === true : !reasons[index],
  );
  const selectedCount = checked.filter(Boolean).length;

  useEffect(() => {
    if (!workspace.ready) return;
    void loadScreenData("/customers/import");
  }, [workspace.ready, workspace.orgId]);

  function resetMeta() {
    setExtractMode(null);
    setOcrMode(null);
    setWarning(null);
  }

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    event.target.value = "";
    setErrors([]);
    resetMeta();
    setFileName(file.name);

    if (isCsvFile(file)) {
      const text = await file.text();
      const parsed = parseCustomerCsv(text);
      setRows(parsed.rows);
      setSelected([]);
      setErrors(parsed.errors);
      setExtractMode("live");
      return;
    }

    setExtracting(true);
    setRows([]);
    setSelected([]);
    try {
      const { base64, mimeType } = await fileToBase64(file);
      let mime = mimeType;
      if (!mime || mime === "application/octet-stream") {
        if (/\.pdf$/i.test(file.name)) mime = "application/pdf";
        else if (/\.txt$/i.test(file.name)) mime = "text/plain";
        else if (/\.png$/i.test(file.name)) mime = "image/png";
        else if (/\.webp$/i.test(file.name)) mime = "image/webp";
        else if (/\.gif$/i.test(file.name)) mime = "image/gif";
        else mime = "image/jpeg";
      }

      const workspace = getWorkspaceState();
      const res = await fetch("/api/ai/customer-import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          organizationId: workspace.orgId || undefined,
          contentBase64: base64,
          mimeType: mime,
          fileName: file.name,
        }),
      });
      const data = (await res.json()) as ExtractApiOk | ExtractApiErr;
      if (!res.ok || !data.ok) {
        const err = data as ExtractApiErr;
        throw new Error(err.error || err.reason || `Extract failed (${res.status})`);
      }
      const csvRows = importRowsToCsv(data.rows);
      setRows(csvRows);
      setSelected([]);
      setExtractMode(data.mode || "live");
      setOcrMode(data.ocrMode === "live" || data.ocrMode === "demo" ? data.ocrMode : null);
      if (data.warning) setWarning(data.warning);
      if (csvRows.length === 0) {
        setErrors(["No customers found in this file"]);
      }
    } catch (err) {
      setRows([]);
      setSelected([]);
      setErrors([err instanceof Error ? err.message : "Extract failed"]);
    } finally {
      setExtracting(false);
    }
  }

  function loadSample() {
    const parsed = parseCustomerCsv(SAMPLE_CSV);
    setFileName("sample-customers.csv");
    setRows(parsed.rows);
    setSelected([]);
    setErrors(parsed.errors);
    resetMeta();
    setExtractMode("live");
  }

  const isDemoExtract =
    extractMode === "demo" || ocrMode === "demo";

  function importRows() {
    const chosen = rows.filter((_, index) => checked[index]);
    if (chosen.length === 0 || isDemoExtract || !customersReady) return;
    startTransition(() => {
      addCustomersBulk(csvRowsToCustomers(chosen, settings.industries));
      router.push("/customers");
    });
  }

  return (
    <div className="profile-page settings-page is-ready">
      <section className="hero-band">
        <div>
          <p className="section-kicker">
            <Link href="/customers" className="text-link">
              Customers
            </Link>
          </p>
          <h1 className="page-title">Import customers</h1>
        </div>
      </section>

      <section className="panel settings-panel">
        <div className="panel-head">
          <div>
            <h2>Upload CSV, photo, or PDF</h2>
            <p>
              CSV headers: company, type, first_name, last_name, phone, email,
              address, city, state, zip. Photos and PDFs are read with Document
              AI + OpenAI — unreadable files return an error, never sample
              customers.
            </p>
          </div>
        </div>
        <div className="hero-actions">
          <label className="btn btn-primary file-btn">
            {extracting ? "Reading…" : "Choose file"}
            <input
              type="file"
              accept=".csv,text/csv,image/jpeg,image/png,image/webp,image/gif,application/pdf,text/plain,.pdf,.jpg,.jpeg,.png,.webp,.gif,.txt"
              hidden
              disabled={extracting}
              onChange={onFile}
            />
          </label>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={loadSample}
            disabled={extracting}
          >
            Load sample
          </button>
          <a
            className="btn btn-ghost"
            href={`data:text/csv;charset=utf-8,${encodeURIComponent(SAMPLE_CSV)}`}
            download="proflow-customers-sample.csv"
          >
            Download sample
          </a>
        </div>
        {fileName ? <p className="body-copy">File: {fileName}</p> : null}
        {extracting ? (
          <p className="body-copy">Extracting customers from your file…</p>
        ) : null}
        {extractMode || ocrMode ? (
          <p className="body-copy">
            {extractMode === "demo" || ocrMode === "demo" ? (
              <span className="expenses-ocr-chip is-demo">Demo extract</span>
            ) : (
              <span className="expenses-ocr-chip">AI extract</span>
            )}
            {ocrMode === "live"
              ? " · Document AI OCR"
              : ocrMode === "demo"
                ? " · Demo OCR"
                : null}
          </p>
        ) : null}
        {warning ? <p className="body-copy">{warning}</p> : null}
        {errors.length > 0 ? (
          <ul className="error-list">
            {errors.map((error) => (
              <li key={error}>{error}</li>
            ))}
          </ul>
        ) : null}
      </section>

      {rows.length > 0 && !customersReady ? (
        <p className="body-copy">Loading customers…</p>
      ) : null}
      {rows.length > 0 && customersReady ? (
        <section className="panel settings-panel">
          <div className="panel-head panel-head-spread">
            <div>
              <h2>Review {rows.length} rows</h2>
              <p>
                {isDemoExtract
                  ? "Demo extract cannot be confirmed — upload a real CSV, photo, or PDF."
                  : "Imported customers start as Leads with From an import."}
              </p>
            </div>
            <button
              type="button"
              className="btn btn-primary"
              disabled={isPending || extracting || isDemoExtract || selectedCount === 0}
              onClick={importRows}
            >
              {isPending ? "Importing…" : `Import ${selectedCount} customers`}
            </button>
          </div>
          <div className="import-table-wrap">
            <table className="import-table">
              <thead>
                <tr>
                  <th>Import</th>
                  <th>Company</th>
                  <th>Type</th>
                  <th>Contact</th>
                  <th>Phone</th>
                  <th>Email</th>
                  <th>Address</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => (
                  <tr key={`${row.companyName}-${row.firstName}-${row.lastName}-${index}`}>
                    <td>
                      <input
                        type="checkbox"
                        checked={checked[index] === true}
                        onChange={(event) => {
                          const next = [...checked];
                          next[index] = event.target.checked;
                          setSelected(next);
                        }}
                      />
                      {reasons[index] ? ` ${reasons[index]}` : null}
                    </td>
                    <td>{row.companyName || "—"}</td>
                    <td>
                      {row.customerType === "commercial"
                        ? "Commercial"
                        : "Residential"}
                    </td>
                    <td>
                      {[row.firstName, row.lastName].filter(Boolean).join(" ") ||
                        "—"}
                    </td>
                    <td>{row.phone || "—"}</td>
                    <td>{row.email || "—"}</td>
                    <td>
                      {[row.line1, row.city, row.state, row.zip]
                        .filter(Boolean)
                        .join(", ") || "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </div>
  );
}
