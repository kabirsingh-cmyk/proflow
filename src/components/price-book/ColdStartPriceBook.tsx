"use client";

import Link from "next/link";
import {
  useMemo,
  useState,
  useSyncExternalStore,
  useTransition,
  type FormEvent,
} from "react";
import {
  PRICE_BOOK_ESTIMATE_DISCLAIMER,
  isAbsurdDraftEstimate,
  type PriceBookDraftLine,
  type PriceBookDraftMode,
} from "@/lib/ai/price-book-draft";
import { recordAiOutcome } from "@/lib/ai/outcome-client";
import { INDUSTRIES } from "@/lib/industries";
import {
  ensurePriceBookHydrated,
  formatPriceBookMoney,
  invalidatePriceBookHydration,
  ITEM_TYPE_LABELS,
  type PriceBookItemType,
} from "@/lib/price-book";
import {
  getServerSettingsSnapshot,
  getSettingsSnapshot,
  subscribeSettings,
} from "@/lib/settings";
import {
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";

type EditableDraft = {
  draftKey: string;
  name: string;
  description: string;
  category: string;
  itemType: PriceBookItemType;
  unitDollars: string;
  why: string;
  selected: boolean;
  original: PriceBookDraftLine;
};

function dollarsFromCents(cents: number): string {
  return (Math.max(0, cents) / 100).toFixed(2);
}

function centsFromDollars(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const n = Number.parseFloat(trimmed.replace(/[^0-9.]/g, ""));
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 100);
}

function toEditable(lines: PriceBookDraftLine[]): EditableDraft[] {
  return lines.map((line) => ({
    draftKey: line.draftKey,
    name: line.name,
    description: line.description,
    category: line.category,
    itemType: line.itemType,
    unitDollars: dollarsFromCents(line.suggestedUnitCents),
    why: line.why,
    // Never pre-tick — owner must opt in (absurd estimates stay unchecked).
    selected: false,
    original: { ...line },
  }));
}

function lineLooksAbsurd(
  line: EditableDraft,
  laborRateCents: number | null,
): boolean {
  const cents = centsFromDollars(line.unitDollars);
  if (cents == null) return true;
  return isAbsurdDraftEstimate(cents, line.itemType, laborRateCents);
}

type DecideResponse = {
  ok?: boolean;
  error?: string;
  accepted?: number;
  edited?: number;
  discarded?: number;
  skippedDup?: number;
  doneDraftKeys?: string[];
  itemIds?: string[];
};

/**
 * #7 Cold-start price book — propose → confirm on the Price book page.
 */
export function ColdStartPriceBook({
  onAccepted,
}: {
  onAccepted?: () => void;
}) {
  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getWorkspaceState,
  );
  const settings = useSyncExternalStore(
    subscribeSettings,
    getSettingsSnapshot,
    getServerSettingsSnapshot,
  );
  const [open, setOpen] = useState(false);
  const [tradesText, setTradesText] = useState(
    settings.industries?.length ? settings.industries.join(", ") : "HVAC",
  );
  const [serviceArea, setServiceArea] = useState(
    settings.businessAddress?.trim() || "",
  );
  const [laborDollars, setLaborDollars] = useState(
    settings.laborRateCents != null
      ? String(settings.laborRateCents / 100)
      : "",
  );
  const [pastedSheet, setPastedSheet] = useState("");
  const [mode, setMode] = useState<PriceBookDraftMode>("suggest");
  const [drafts, setDrafts] = useState<EditableDraft[]>([]);
  const [aiRunId, setAiRunId] = useState<string | null>(null);
  const [disclaimer, setDisclaimer] = useState(PRICE_BOOK_ESTIMATE_DISCLAIMER);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const laborRateCents = useMemo(() => {
    const n = Number.parseFloat(laborDollars);
    if (!Number.isFinite(n) || n <= 0) return null;
    return Math.round(n * 100);
  }, [laborDollars]);

  const selectedCount = drafts.filter((d) => d.selected).length;

  function updateDraft(draftKey: string, patch: Partial<EditableDraft>) {
    setDrafts((rows) =>
      rows.map((row) => (row.draftKey === draftKey ? { ...row, ...patch } : row)),
    );
  }

  /** #18: abandon an open draft without accept/discard still needs ai_outcomes. */
  function discardOpenDraft(reasonCode: "closed" | "start_over") {
    const priorRunId = aiRunId;
    const lineCount = drafts.length;
    if (priorRunId && lineCount > 0) {
      recordAiOutcome({
        aiRunId: priorRunId,
        outcome: "discarded",
        reasonCode,
        original: { lines: lineCount },
        final: null,
      });
    }
    setDrafts([]);
    setAiRunId(null);
  }

  function onDraft(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setInfo(null);
    if (!workspace.orgId) {
      setError("Sign in to a workspace to draft a price book");
      return;
    }
    if (laborRateCents == null) {
      setError("Set a labor rate (or enter one here) before drafting");
      return;
    }
    const trades = tradesText
      .split(/[,;\n]+/)
      .map((t) => t.trim())
      .filter(Boolean);
    if (!trades.length) {
      setError("Enter at least one trade");
      return;
    }

    startTransition(() => {
      // Bug #18: re-draft without accept/discard left the prior run with no
      // ai_outcomes. Mark the previous run discarded before replacing.
      const priorRunId = aiRunId;
      if (priorRunId) {
        recordAiOutcome({
          aiRunId: priorRunId,
          outcome: "discarded",
          reasonCode: "re_draft",
          original: { lines: drafts.length },
          final: null,
        });
      }

      void fetch("/api/ai/price-book-draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          organizationId: workspace.orgId,
          trades,
          serviceArea,
          laborRateCents,
          pastedSheet: pastedSheet.trim() || undefined,
          mode,
          supersedeAiRunId: priorRunId || undefined,
        }),
      })
        .then(async (res) => {
          const json = (await res.json().catch(() => null)) as {
            ok?: boolean;
            error?: string;
            lines?: PriceBookDraftLine[];
            aiRunId?: string | null;
            estimateDisclaimer?: string;
          } | null;
          if (!res.ok || !json?.ok || !json.lines?.length) {
            setError(json?.error || "Could not draft price book");
            return;
          }
          setDrafts(toEditable(json.lines));
          setAiRunId(json.aiRunId ?? null);
          setDisclaimer(
            json.estimateDisclaimer || PRICE_BOOK_ESTIMATE_DISCLAIMER,
          );
          setInfo(
            `Draft ready — ${json.lines.length} estimated lines. Tick the ones to keep, then accept.`,
          );
        })
        .catch(() => setError("Could not draft price book"));
    });
  }

  function decide(action: "accept" | "discard", onlySelected: boolean) {
    setError(null);
    setInfo(null);
    if (!workspace.orgId) {
      setError("Sign in to a workspace");
      return;
    }
    const target = drafts.filter((d) => (onlySelected ? d.selected : true));
    if (!target.length) {
      setError(
        action === "accept"
          ? "Select at least one line to accept"
          : "No lines to discard",
      );
      return;
    }

    if (action === "accept") {
      const blank = target.filter((line) => centsFromDollars(line.unitDollars) == null);
      if (blank.length) {
        setError(
          `Fix blank/$0 prices on ${blank.length} selected line${
            blank.length === 1 ? "" : "s"
          } before accepting`,
        );
        return;
      }
    }

    const payloadLines = target.map((line) => ({
      draftKey: line.draftKey,
      name: line.name,
      description: line.description,
      category: line.category,
      itemType: line.itemType,
      unitCents: centsFromDollars(line.unitDollars) ?? 0,
      original: {
        name: line.original.name,
        description: line.original.description,
        category: line.original.category,
        itemType: line.original.itemType,
        suggestedUnitCents: line.original.suggestedUnitCents,
        why: line.original.why,
      },
    }));

    startTransition(() => {
      void fetch("/api/ai/price-book-draft/decide", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          organizationId: workspace.orgId,
          aiRunId,
          action,
          lines: payloadLines,
        }),
      })
        .then(async (res) => {
          const json = (await res.json().catch(() => null)) as DecideResponse | null;
          const doneKeys = new Set(
            Array.isArray(json?.doneDraftKeys) ? json.doneDraftKeys : [],
          );
          // Partial insert: drop what already landed so retry won't duplicate.
          if (doneKeys.size) {
            setDrafts((rows) => rows.filter((row) => !doneKeys.has(row.draftKey)));
          }
          if (!res.ok || !json?.ok) {
            setError(
              json?.error ||
                (doneKeys.size
                  ? `Saved ${doneKeys.size} line${doneKeys.size === 1 ? "" : "s"}, then failed — remaining lines kept for retry`
                  : "Could not save decisions"),
            );
            if (doneKeys.size && action === "accept") {
              invalidatePriceBookHydration();
              void ensurePriceBookHydrated().then(() => onAccepted?.());
            }
            return;
          }
          if (!doneKeys.size) {
            const keys = new Set(target.map((t) => t.draftKey));
            setDrafts((rows) => rows.filter((row) => !keys.has(row.draftKey)));
          }
          if (action === "accept") {
            const n =
              (json.accepted ?? 0) +
              (json.edited ?? 0) +
              (json.skippedDup ?? 0);
            setInfo(
              `Saved ${n} line${n === 1 ? "" : "s"} to your price book` +
                (json.edited ? ` (${json.edited} edited before accept)` : "") +
                (json.skippedDup
                  ? ` (${json.skippedDup} already saved — skipped)`
                  : ""),
            );
            invalidatePriceBookHydration();
            void ensurePriceBookHydrated().then(() => onAccepted?.());
          } else {
            setInfo(
              `Discarded ${json.discarded ?? target.length} draft line${
                (json.discarded ?? target.length) === 1 ? "" : "s"
              }`,
            );
          }
        })
        .catch(() => setError("Could not save decisions"));
    });
  }

  if (!open) {
    return (
      <div className="cold-start-price-book cold-start-price-book-collapsed">
        <div className="cold-start-price-book-intro">
          <p className="section-kicker">AI · propose → confirm</p>
          <h2 className="cold-start-price-book-title">Build my price book</h2>
          <p className="field-hint">
            Draft a starter catalog from your trade, labor rate, and an optional
            pasted price sheet. Nothing saves until you accept each line.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-primary"
          disabled={!workspace.orgId}
          onClick={() => setOpen(true)}
        >
          Build my price book
        </button>
      </div>
    );
  }

  return (
    <section className="panel settings-panel cold-start-price-book">
      <header className="cold-start-price-book-head">
        <div>
          <p className="section-kicker">AI · propose → confirm</p>
          <h2 className="cold-start-price-book-title">Build my price book</h2>
          <p className="field-hint cold-start-estimate-banner" role="note">
            {disclaimer}
          </p>
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-tiny"
          onClick={() => {
            discardOpenDraft("closed");
            setOpen(false);
          }}
        >
          Close
        </button>
      </header>

      {error ? (
        <p className="module-sync-error" role="alert">
          {error}
        </p>
      ) : null}
      {info ? (
        <p className="field-hint" role="status">
          {info}
        </p>
      ) : null}

      {!drafts.length ? (
        <form className="cold-start-price-book-form" onSubmit={onDraft}>
          <label className="field">
            <span className="field-label">Trade(s)</span>
            <input
              className="field-control"
              value={tradesText}
              onChange={(e) => setTradesText(e.target.value)}
              placeholder="e.g. HVAC, Plumbing"
              list="cold-start-trades"
              required
            />
            <datalist id="cold-start-trades">
              {INDUSTRIES.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
          </label>
          <label className="field">
            <span className="field-label">Service area</span>
            <input
              className="field-control"
              value={serviceArea}
              onChange={(e) => setServiceArea(e.target.value)}
              placeholder="City / metro (optional)"
            />
          </label>
          <label className="field">
            <span className="field-label">Labor rate ($/hr)</span>
            <input
              className="field-control"
              type="number"
              min={1}
              step={0.01}
              value={laborDollars}
              onChange={(e) => setLaborDollars(e.target.value)}
              required
            />
            {settings.laborRateCents == null ? (
              <span className="field-hint">
                Also set this in{" "}
                <Link href="/profile">Business settings</Link> for T&amp;M
                invoices.
              </span>
            ) : null}
          </label>
          <fieldset className="cold-start-mode-fieldset">
            <legend className="field-label">Draft mode</legend>
            <label className="cold-start-mode-option">
              <input
                type="radio"
                name="cold-start-mode"
                checked={mode === "suggest"}
                onChange={() => setMode("suggest")}
              />
              Suggest catalog (trade knowledge + labor rate)
            </label>
            <label className="cold-start-mode-option">
              <input
                type="radio"
                name="cold-start-mode"
                checked={mode === "sheet_only"}
                onChange={() => setMode("sheet_only")}
              />
              Use my sheet only (no invented services)
            </label>
          </fieldset>
          <label className="field">
            <span className="field-label">
              Paste price sheet or service list (optional)
            </span>
            <textarea
              className="field-control cold-start-sheet"
              rows={6}
              value={pastedSheet}
              onChange={(e) => setPastedSheet(e.target.value)}
              placeholder={
                "Diagnostic visit — $95\nStandard service call — $185\n…"
              }
            />
          </label>
          <div className="cold-start-actions">
            <button
              type="submit"
              className="btn btn-primary"
              disabled={pending || !workspace.orgId}
            >
              {pending ? "Drafting…" : "Draft catalog"}
            </button>
          </div>
        </form>
      ) : (
        <div className="cold-start-draft-panel">
          <div className="cold-start-actions">
            <button
              type="button"
              className="btn btn-primary"
              disabled={pending || selectedCount === 0}
              onClick={() => decide("accept", true)}
            >
              {pending ? "Saving…" : `Accept selected (${selectedCount})`}
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={pending}
              onClick={() => {
                setDrafts((rows) =>
                  rows.map((row) => ({
                    ...row,
                    // Skip blank/$0 and absurd estimates — owner must tick those.
                    selected: !lineLooksAbsurd(row, laborRateCents),
                  })),
                );
              }}
            >
              Select reasonable
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={pending || selectedCount === 0}
              onClick={() => decide("discard", true)}
            >
              Discard selected
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={pending}
              onClick={() => discardOpenDraft("start_over")}
            >
              Start over
            </button>
          </div>

          <ul className="cold-start-draft-list">
            {drafts.map((line) => (
              <li key={line.draftKey} className="cold-start-draft-row">
                <label className="cold-start-draft-check">
                  <input
                    type="checkbox"
                    checked={line.selected}
                    onChange={(e) =>
                      updateDraft(line.draftKey, {
                        selected: e.target.checked,
                      })
                    }
                  />
                  <span className="sr-only">Select {line.name}</span>
                </label>
                <div className="cold-start-draft-fields">
                  <input
                    className="field-control"
                    value={line.name}
                    onChange={(e) =>
                      updateDraft(line.draftKey, { name: e.target.value })
                    }
                    aria-label="Name"
                  />
                  <input
                    className="field-control"
                    value={line.category}
                    onChange={(e) =>
                      updateDraft(line.draftKey, { category: e.target.value })
                    }
                    placeholder="Category"
                    aria-label="Category"
                  />
                  <textarea
                    className="field-control"
                    rows={2}
                    value={line.description}
                    onChange={(e) =>
                      updateDraft(line.draftKey, {
                        description: e.target.value,
                      })
                    }
                    aria-label="Description"
                  />
                  <div className="cold-start-draft-meta">
                    <select
                      className="field-control"
                      value={line.itemType}
                      onChange={(e) =>
                        updateDraft(line.draftKey, {
                          itemType: e.target.value as PriceBookItemType,
                        })
                      }
                      aria-label="Item type"
                    >
                      {(
                        Object.keys(ITEM_TYPE_LABELS) as PriceBookItemType[]
                      ).map((key) => (
                        <option key={key} value={key}>
                          {ITEM_TYPE_LABELS[key]}
                        </option>
                      ))}
                    </select>
                    <label className="cold-start-price-field">
                      <span className="field-label">Est. unit $</span>
                      <input
                        className="field-control"
                        type="number"
                        min={0}
                        step={0.01}
                        value={line.unitDollars}
                        onChange={(e) =>
                          updateDraft(line.draftKey, {
                            unitDollars: e.target.value,
                          })
                        }
                      />
                    </label>
                    <span className="cold-start-estimate-chip">
                      Est.{" "}
                      {formatPriceBookMoney(line.original.suggestedUnitCents)}{" "}
                      original
                    </span>
                    {lineLooksAbsurd(line, laborRateCents) ? (
                      <span
                        className="cold-start-estimate-chip is-warn"
                        title="Blank, $0, or far above shop labor rate — review before accepting"
                      >
                        Needs review
                      </span>
                    ) : null}
                  </div>
                  {line.why ? (
                    <p className="field-hint cold-start-why">Why: {line.why}</p>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
