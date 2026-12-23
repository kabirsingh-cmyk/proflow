"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  useMemo,
  useState,
  useSyncExternalStore,
  type DragEvent,
} from "react";
import { ClickableRow } from "@/components/ClickableRow";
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
  formatMoney,
  getQuotesSnapshot,
  getServerQuotesSnapshot,
  subscribeQuotes,
} from "@/lib/quotes";
import {
  buildPipelineCards,
  cardsByColumn,
  columnAcceptsCard,
  columnsForFilter,
  movePipelineCard,
  pipelineBoardSummary,
  type PipelineBoardFilter,
  type PipelineCard,
  type PipelineColumnDef,
  type PipelineColumnId,
} from "@/lib/sales-pipeline";

const FILTERS: { value: PipelineBoardFilter; label: string }[] = [
  { value: "all", label: "Full pipeline" },
  { value: "assessments", label: "Assessments" },
  { value: "quotes", label: "Quotes" },
];

function boardFromSearch(raw: string | null): PipelineBoardFilter {
  if (raw === "assessments" || raw === "quotes" || raw === "all") return raw;
  return "all";
}

export function SalesPipelineBoard({
  embedded = false,
  filter: filterProp,
}: {
  embedded?: boolean;
  filter?: PipelineBoardFilter;
} = {}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const boardParam = searchParams.get("type") ?? searchParams.get("board");
  const assessmentState = useSyncExternalStore(
    subscribeAssessments,
    getAssessmentsSnapshot,
    getServerAssessmentsSnapshot,
  );
  const quoteState = useSyncExternalStore(
    subscribeQuotes,
    getQuotesSnapshot,
    getServerQuotesSnapshot,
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

  const [filterState, setFilter] = useState<PipelineBoardFilter>(() =>
    filterProp ?? boardFromSearch(boardParam),
  );
  const filter = filterProp ?? filterState;
  const [query, setQuery] = useState("");
  const [dragging, setDragging] = useState<PipelineCard | null>(null);
  const [dropColumnId, setDropColumnId] = useState<PipelineColumnId | null>(
    null,
  );
  const [toast, setToast] = useState<string | null>(null);
  const [syncedBoardParam, setSyncedBoardParam] = useState(boardParam);

  if (boardParam !== syncedBoardParam) {
    setSyncedBoardParam(boardParam);
    setFilter(boardFromSearch(boardParam));
  }

  function selectFilter(next: PipelineBoardFilter) {
    setFilter(next);
    const params = new URLSearchParams(searchParams.toString());
    if (next === "all") {
      params.delete("board");
      params.delete("type");
    } else {
      params.set("type", next);
      params.delete("board");
    }
    const qs = params.toString();
    router.replace(qs ? `/sales?${qs}` : "/sales", { scroll: false });
  }

  const columns = useMemo(() => columnsForFilter(filter), [filter]);

  const cards = useMemo(() => {
    const all = buildPipelineCards({
      assessments: assessmentState.assessments,
      quotes: quoteState.quotes,
      customers: customerState.customers,
      filter,
    });
    const q = query.trim().toLowerCase();
    if (!q) return all;
    return all.filter((card) =>
      [card.title, card.subtitle, card.meta, card.statusLabel, card.amountLabel]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(q),
    );
  }, [
    assessmentState.assessments,
    quoteState.quotes,
    customerState.customers,
    filter,
    query,
  ]);

  const grouped = useMemo(
    () => cardsByColumn(cards, columns),
    [cards, columns],
  );

  const summary = useMemo(
    () =>
      pipelineBoardSummary(
        assessmentState.assessments,
        quoteState.quotes,
      ),
    [assessmentState.assessments, quoteState.quotes],
  );

  function flash(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(null), 2200);
  }

  function onDragStart(event: DragEvent<HTMLElement>, card: PipelineCard) {
    event.dataTransfer.setData(
      "text/proflow-pipeline",
      JSON.stringify({ id: card.id, kind: card.kind }),
    );
    event.dataTransfer.setData("text/plain", card.id);
    event.dataTransfer.effectAllowed = "move";
    setDragging(card);
  }

  function onDragEnd() {
    setDragging(null);
    setDropColumnId(null);
  }

  function onDragOverColumn(
    event: DragEvent<HTMLElement>,
    column: PipelineColumnDef,
  ) {
    if (!dragging) return;
    if (!columnAcceptsCard(column, dragging)) {
      event.dataTransfer.dropEffect = "none";
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    if (dropColumnId !== column.id) setDropColumnId(column.id);
  }

  function onDropColumn(
    event: DragEvent<HTMLElement>,
    column: PipelineColumnDef,
  ) {
    event.preventDefault();
    const card = dragging;
    setDragging(null);
    setDropColumnId(null);
    if (!card) return;
    const result = movePipelineCard({
      card,
      toColumnId: column.id,
      assessments: assessmentState.assessments,
      quotes: quoteState.quotes,
    });
    flash(result.toast);
  }

  return (
    <div
      className={`profile-page settings-page sales-pipeline-page${hydrated ? " is-ready" : ""}`}
    >
      {embedded ? null : (
      <section className="hero-band sales-pipeline-hero">
        <div>
          <h1 className="page-title">Pipeline board</h1>
        </div>
        <div className="hero-actions">
          <Link href="/assessments/new" className="btn btn-ghost">
            New assessment
          </Link>
          <Link href="/quotes/new" className="btn btn-primary">
            New quote
          </Link>
        </div>
      </section>
      )}

      <section
        className="summary-grid summary-grid-dense sales-pipeline-summary"
        aria-label="Pipeline snapshot"
      >
        <div className="panel settings-panel">
          <p className="field-label">Open assessments</p>
          <p className="summary-value">{summary.openAssessments}</p>
        </div>
        <div className="panel settings-panel">
          <p className="field-label">Open quotes</p>
          <p className="summary-value">{summary.openQuotes}</p>
        </div>
        <div className="panel settings-panel">
          <p className="field-label">Open value</p>
          <p className="summary-value">
            {formatMoney(summary.openQuoteCents)}
          </p>
        </div>
        <div className="panel settings-panel">
          <p className="field-label">Won $</p>
          <p className="summary-value">{formatMoney(summary.wonCents)}</p>
        </div>
      </section>

      <div className="customers-toolbar panel settings-panel sales-pipeline-toolbar">
        <label className="field search-field">
          <span className="field-label">Search</span>
          <input
            className="field-control"
            value={query}
            placeholder="Customer, site, quote #…"
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        {embedded ? null : (
        <div className="field">
          <span className="field-label">Board</span>
          <div className="chip-row" role="group" aria-label="Pipeline filter">
            {FILTERS.map((option) => (
              <button
                key={option.value}
                type="button"
                className={`chip${filter === option.value ? " is-selected" : ""}`}
                onClick={() => selectFilter(option.value)}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
        )}
        <p className="sales-pipeline-hint">
          Drag cards between columns · open a card for the full record
        </p>
      </div>

      <div
        className={`sales-kanban${dragging ? " is-dnd-active" : ""}`}
        role="region"
        aria-label="Quotes board"
      >
        {columns.map((column) => {
          const columnCards = grouped[column.id] ?? [];
          const isTarget =
            dropColumnId === column.id &&
            dragging != null &&
            columnAcceptsCard(column, dragging);
          const rejects =
            dragging != null && !columnAcceptsCard(column, dragging);

          return (
            <section
              key={column.id}
              className={`sales-kanban-column tone-${column.tone}${isTarget ? " is-drop-target" : ""}${rejects ? " is-drop-reject" : ""}`}
              onDragOver={(event) => onDragOverColumn(event, column)}
              onDragLeave={() => {
                if (dropColumnId === column.id) setDropColumnId(null);
              }}
              onDrop={(event) => onDropColumn(event, column)}
              aria-label={`${column.label}, ${columnCards.length} cards`}
            >
              <header className="sales-kanban-column-head">
                <div>
                  <h2 className="sales-kanban-column-title">{column.label}</h2>
                  <p className="sales-kanban-column-hint">{column.hint}</p>
                </div>
                <span className="sales-kanban-count">{columnCards.length}</span>
              </header>

              <div className="sales-kanban-stack">
                {columnCards.length === 0 ? (
                  <p className="sales-kanban-empty">Drop here</p>
                ) : (
                  columnCards.map((card) => (
                    <ClickableRow
                      as="article"
                      key={`${card.kind}-${card.id}`}
                      href={card.href}
                      className={`sales-kanban-card kind-${card.kind}${dragging?.id === card.id && dragging.kind === card.kind ? " is-dragging" : ""}`}
                      draggable
                      onDragStart={(event) => onDragStart(event, card)}
                      onDragEnd={onDragEnd}
                    >
                      <div className="sales-kanban-card-top">
                        <span className={`sales-kanban-kind kind-${card.kind}`}>
                          {card.kind === "assessment" ? "Assessment" : "Quote"}
                        </span>
                        {card.amountLabel ? (
                          <span className="sales-kanban-amount">
                            {card.amountLabel}
                          </span>
                        ) : null}
                      </div>
                      <Link href={card.href} className="sales-kanban-card-link">
                        <strong className="sales-kanban-card-title">
                          {card.title}
                        </strong>
                        <p className="sales-kanban-card-sub">{card.subtitle}</p>
                        <p className="sales-kanban-card-meta">{card.meta}</p>
                      </Link>
                    </ClickableRow>
                  ))
                )}
              </div>
            </section>
          );
        })}
      </div>

      {toast ? (
        <div className="sales-pipeline-toast" role="status" aria-live="polite">
          {toast}
        </div>
      ) : null}
    </div>
  );
}
