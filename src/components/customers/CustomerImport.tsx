"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChangeEvent, useState, useSyncExternalStore, useTransition } from "react";
import {
  SAMPLE_CSV,
  addCustomersBulk,
  csvRowsToCustomers,
  parseCustomerCsv,
  type CsvRow,
} from "@/lib/customers";
import {
  getServerSettingsSnapshot,
  getSettingsSnapshot,
  subscribeSettings,
} from "@/lib/settings";

export function CustomerImport() {
  const router = useRouter();
  const settings = useSyncExternalStore(
    subscribeSettings,
    getSettingsSnapshot,
    getServerSettingsSnapshot,
  );
  const [rows, setRows] = useState<CsvRow[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [fileName, setFileName] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const parsed = parseCustomerCsv(text);
    setFileName(file.name);
    setRows(parsed.rows);
    setErrors(parsed.errors);
    event.target.value = "";
  }

  function loadSample() {
    const parsed = parseCustomerCsv(SAMPLE_CSV);
    setFileName("sample-customers.csv");
    setRows(parsed.rows);
    setErrors(parsed.errors);
  }

  function importRows() {
    if (rows.length === 0) return;
    startTransition(() => {
      addCustomersBulk(csvRowsToCustomers(rows, settings.industries));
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
          <p className="page-lede">
            Upload a CSV with company, type, contact, and address columns. Tags
            auto-fill from type plus your business industries.
          </p>
        </div>
      </section>

      <section className="panel settings-panel">
        <div className="panel-head">
          <div>
            <h2>Upload CSV</h2>
            <p>
              Expected headers: company, type, first_name, last_name, phone,
              email, address, city, state, zip.
            </p>
          </div>
        </div>
        <div className="hero-actions">
          <label className="btn btn-primary file-btn">
            Choose CSV
            <input type="file" accept=".csv,text/csv" hidden onChange={onFile} />
          </label>
          <button type="button" className="btn btn-ghost" onClick={loadSample}>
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
        {errors.length > 0 ? (
          <ul className="error-list">
            {errors.map((error) => (
              <li key={error}>{error}</li>
            ))}
          </ul>
        ) : null}
      </section>

      {rows.length > 0 ? (
        <section className="panel settings-panel">
          <div className="panel-head panel-head-spread">
            <div>
              <h2>Review {rows.length} rows</h2>
              <p>Imported customers start as Leads with From an import.</p>
            </div>
            <button
              type="button"
              className="btn btn-primary"
              disabled={isPending}
              onClick={importRows}
            >
              {isPending ? "Importing…" : "Confirm import"}
            </button>
          </div>
          <div className="import-table-wrap">
            <table className="import-table">
              <thead>
                <tr>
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
