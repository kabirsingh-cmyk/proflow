"use client";

import Link from "next/link";
import { useState } from "react";
import { DispatchModal } from "@/components/schedule/DispatchModal";
import { IntentChooser } from "@/components/schedule/IntentChooser";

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
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={() => setSheet(null)}
        >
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
                href="/intake"
                className="quick-create-item"
                onClick={() => setSheet(null)}
              >
                Intake request
              </Link>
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
              <Link
                href="/quotes/new"
                className="quick-create-item"
                onClick={() => setSheet(null)}
              >
                New Quote
              </Link>
              <Link
                href="/assessments/new"
                className="quick-create-item"
                onClick={() => setSheet(null)}
              >
                New Assessment
              </Link>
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
        <IntentChooser
          onClose={() => setSheet(null)}
          onBack={() => setSheet("menu")}
        />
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
