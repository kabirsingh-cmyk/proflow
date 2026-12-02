"use client";

import Link from "next/link";
import { useState } from "react";
import { DispatchModal } from "@/components/schedule/DispatchModal";

type Sheet = "menu" | "intent" | "dispatch" | null;

export function QuickCreate() {
  const [sheet, setSheet] = useState<Sheet>(null);

  return (
    <>
      <button
        type="button"
        className="quick-create-fab"
        aria-label="Quick create"
        onClick={() => setSheet("menu")}
      >
        +
      </button>

      {sheet === "menu" ? (
        <div className="modal-backdrop" role="presentation" onClick={() => setSheet(null)}>
          <div
            className="modal-sheet quick-create-sheet"
            role="dialog"
            aria-label="Quick create"
            onClick={(event) => event.stopPropagation()}
          >
            <header className="modal-head">
              <h2 className="panel-title">Quick create</h2>
              <button
                type="button"
                className="btn btn-ghost btn-tiny"
                onClick={() => setSheet(null)}
              >
                Close
              </button>
            </header>
            <div className="quick-create-list">
              <Link
                href="/customers/new"
                className="quick-create-item"
                onClick={() => setSheet(null)}
              >
                New Customer
              </Link>
              <button
                type="button"
                className="quick-create-item"
                onClick={() => setSheet("intent")}
              >
                New Job
              </button>
              <button type="button" className="quick-create-item is-disabled" disabled>
                New Quote <span className="soon">Soon</span>
              </button>
              <button type="button" className="quick-create-item is-disabled" disabled>
                New Assessment <span className="soon">Soon</span>
              </button>
              <button
                type="button"
                className="quick-create-item"
                onClick={() => setSheet("dispatch")}
              >
                Dispatch
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {sheet === "intent" ? (
        <div className="modal-backdrop" role="presentation" onClick={() => setSheet(null)}>
          <div
            className="modal-sheet"
            role="dialog"
            aria-labelledby="intent-title"
            onClick={(event) => event.stopPropagation()}
          >
            <header className="modal-head">
              <div>
                <p className="section-kicker">New Job</p>
                <h2 id="intent-title" className="panel-title">
                  What would you like to do?
                </h2>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-tiny"
                onClick={() => setSheet(null)}
              >
                Close
              </button>
            </header>
            <div className="intent-list">
              <Link
                href="/schedule/new"
                className="intent-card"
                onClick={() => setSheet(null)}
              >
                <strong>Schedule a Job</strong>
                <span>Priced work on the calendar — customer, site, duration, crew.</span>
              </Link>
              <button type="button" className="intent-card is-disabled" disabled>
                <strong>Visit the Property First</strong>
                <span>Assessment flow — soon.</span>
              </button>
              <button type="button" className="intent-card is-disabled" disabled>
                <strong>Send a Quote</strong>
                <span>Quote flow — soon.</span>
              </button>
            </div>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setSheet("menu")}
            >
              Back
            </button>
          </div>
        </div>
      ) : null}

      {sheet === "dispatch" ? (
        <DispatchModal
          onClose={() => setSheet(null)}
          onNewJob={() => setSheet("intent")}
        />
      ) : null}
    </>
  );
}
