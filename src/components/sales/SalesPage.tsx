"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { SalesList, salesListSummary } from "@/components/sales/SalesList";
import { SalesPipelineBoard } from "@/components/sales/SalesPipelineBoard";
import {
  getAssessmentsSnapshot,
  getServerAssessmentsSnapshot,
  subscribeAssessments,
} from "@/lib/assessments";
import {
  getCustomersSnapshot,
  getServerCustomersSnapshot,
  subscribeCustomers,
} from "@/lib/customers";
import {
  getQuotesSnapshot,
  getServerQuotesSnapshot,
  subscribeQuotes,
} from "@/lib/quotes";
import {
  canSeeSalesNav,
  parseSalesLayout,
  parseSalesType,
  salesTypesForRole,
  type SalesLayout,
  type SalesType,
} from "@/lib/sales-page";
import { getWorkspaceState, subscribeWorkspace } from "@/lib/workspace/store";

const TYPE_LABELS: Record<SalesType, string> = {
  all: "All",
  assessments: "Assessments",
  quotes: "Quotes",
};

export function SalesPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getWorkspaceState,
  );
  const quoteState = useSyncExternalStore(
    subscribeQuotes,
    getQuotesSnapshot,
    getServerQuotesSnapshot,
  );
  const assessmentState = useSyncExternalStore(
    subscribeAssessments,
    getAssessmentsSnapshot,
    getServerAssessmentsSnapshot,
  );
  const customerState = useSyncExternalStore(
    subscribeCustomers,
    getCustomersSnapshot,
    getServerCustomersSnapshot,
  );
  const hydrated = useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  );

  const role = workspace.membershipRole;
  const allowedTypes = salesTypesForRole(role);
  const layoutParam = searchParams.get("layout");
  const legacyBoard = searchParams.get("board");
  const layout: SalesLayout =
    layoutParam == null && legacyBoard ? "board" : parseSalesLayout(layoutParam);
  const requestedType =
    searchParams.get("type") ??
    (legacyBoard === "assessments" || legacyBoard === "quotes"
      ? legacyBoard
      : null);
  const type = parseSalesType(requestedType, allowedTypes);

  useEffect(() => {
    if (!canSeeSalesNav(role) || allowedTypes.length === 0) return;
    const params = new URLSearchParams(searchParams.toString());
    let changed = false;
    if (params.get("type") !== type) {
      params.set("type", type);
      changed = true;
    }
    if (layoutParam == null && !legacyBoard && params.get("layout") !== layout) {
      params.set("layout", layout);
      changed = true;
    }
    if (!changed) return;
    router.replace(`/sales?${params.toString()}`, { scroll: false });
  }, [
    allowedTypes.length,
    layout,
    layoutParam,
    legacyBoard,
    role,
    router,
    searchParams,
    type,
  ]);

  function writeParams(next: { layout?: SalesLayout; type?: SalesType }) {
    const params = new URLSearchParams(searchParams.toString());
    params.set("layout", next.layout ?? layout);
    params.set("type", next.type ?? type);
    params.delete("board");
    router.replace(`/sales?${params.toString()}`, { scroll: false });
  }

  const summary = useMemo(
    () =>
      salesListSummary({
        type,
        quotes: quoteState.quotes,
        assessments: assessmentState.assessments,
      }),
    [assessmentState.assessments, quoteState.quotes, type],
  );

  if (!canSeeSalesNav(role)) return null;

  return (
    <div
      className={`profile-page settings-page ledger-list sales-page${hydrated ? " is-ready" : ""}`}
    >
      <section className="hero-band">
        <div>
          <h1 className="page-title">Quotes</h1>
          <p className="page-summary">{summary}</p>
        </div>
        <div className="hero-actions">
          {allowedTypes.includes("assessments") ? (
            <Link href="/assessments/new" className="btn btn-ghost">
              New assessment
            </Link>
          ) : null}
          {allowedTypes.includes("quotes") ? (
            <Link href="/quotes/new" className="btn btn-primary">
              New quote
            </Link>
          ) : null}
        </div>
      </section>

      <div className="sales-page-controls">
        <div className="chip-row" role="group" aria-label="Quotes layout">
          {(
            [
              ["list", "List"],
              ["board", "Board"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              className={`chip${layout === value ? " is-selected" : ""}`}
              onClick={() => writeParams({ layout: value })}
            >
              {label}
            </button>
          ))}
        </div>
        {allowedTypes.length > 1 ? (
          <div className="chip-row" role="group" aria-label="Quotes type">
            {allowedTypes.map((value) => (
              <button
                key={value}
                type="button"
                className={`chip${type === value ? " is-selected" : ""}`}
                onClick={() => writeParams({ type: value })}
              >
                {TYPE_LABELS[value]}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {layout === "board" ? (
        <SalesPipelineBoard
          embedded
          filter={type === "all" ? "all" : type}
        />
      ) : (
        <SalesList
          type={type}
          quotes={quoteState.quotes}
          assessments={assessmentState.assessments}
          customers={customerState.customers}
        />
      )}
    </div>
  );
}
