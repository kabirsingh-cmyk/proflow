"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import { useCan } from "@/components/auth/RoleGate";
import {
  getInventorySnapshot,
  getServerInventorySnapshot,
  qtyAt,
  searchItems,
  stockLocationLabel,
  subscribeInventory,
  truckForPartsUse,
  warehouseLocation,
  type ConsumePartLine,
} from "@/lib/inventory";
import {
  getPriceBookSnapshot,
  getServerPriceBookSnapshot,
  partPriceLabel,
  subscribePriceBook,
} from "@/lib/price-book";
import { suggestPartsForJob } from "@/lib/inventory-suggestions";
import { SkuScanField } from "@/components/inventory/SkuScanField";

export type JobPartsDraft = {
  locationId: string;
  lines: (ConsumePartLine & { key: string })[];
};

type Props = {
  assigneeId: string | null;
  value: JobPartsDraft;
  onChange: (next: JobPartsDraft) => void;
  /** Soft part suggestions from job text — optional accept only. */
  jobTitle?: string;
  jobService?: string;
  jobNotes?: string;
  jobInternalNotes?: string;
};

export function emptyPartsDraft(locationId = ""): JobPartsDraft {
  return { locationId, lines: [] };
}

export function JobPartsPicker({
  assigneeId,
  value,
  onChange,
  jobTitle,
  jobService,
  jobNotes,
  jobInternalNotes,
}: Props) {
  const canSeePrices = useCan("nav.priceBook");
  const canUseAllStock = useCan("action.inventoryWarehouse");
  const state = useSyncExternalStore(
    subscribeInventory,
    getInventorySnapshot,
    getServerInventorySnapshot,
  );
  const book = useSyncExternalStore(
    subscribePriceBook,
    getPriceBookSnapshot,
    getServerPriceBookSnapshot,
  );
  const [query, setQuery] = useState("");
  const [dismissed, setDismissed] = useState<Set<string>>(() => new Set());

  const truck = truckForPartsUse(state, assigneeId);
  const warehouse = warehouseLocation(state);
  const locationId = canUseAllStock
    ? value.locationId || truck?.id || warehouse?.id || state.locations[0]?.id || ""
    : truck?.id || "";

  const q = query.trim();
  const choices = !q
    ? state.items.filter((i) => i.active).slice(0, 8)
    : searchItems(state, query).slice(0, 12);

  const suggestions = useMemo(
    () =>
      suggestPartsForJob(state, {
        title: jobTitle,
        service: jobService,
        notes: jobNotes,
        internalNotes: jobInternalNotes,
        limit: 5,
      }),
    [state, jobTitle, jobService, jobNotes, jobInternalNotes],
  );

  const visibleSuggestions = suggestions.filter(
    (s) =>
      !dismissed.has(s.id) && !value.lines.some((l) => l.itemId === s.itemId),
  );

  function setLocation(nextId: string) {
    onChange({ ...value, locationId: nextId });
  }

  function addItem(itemId: string, qty = 1) {
    if (value.lines.some((l) => l.itemId === itemId)) return;
    onChange({
      locationId,
      lines: [
        ...value.lines,
        {
          key: itemId,
          itemId,
          qty,
          shortageReason: "",
        },
      ],
    });
    setQuery("");
  }

  function updateLine(
    key: string,
    patch: Partial<ConsumePartLine>,
  ) {
    onChange({
      locationId,
      lines: value.lines.map((line) =>
        line.key === key ? { ...line, ...patch } : line,
      ),
    });
  }

  function removeLine(key: string) {
    onChange({
      locationId,
      lines: value.lines.filter((line) => line.key !== key),
    });
  }

  if (!canUseAllStock && !truck) {
    return (
      <div className="job-parts-picker">
        <p className="section-kicker">Parts used</p>
        <p className="field-hint">
          You don&apos;t have a truck in Inventory yet, so you can&apos;t record
          parts here. Go back and add what you used as a charge. The office sets
          the price.
        </p>
      </div>
    );
  }

  return (
    <div className="job-parts-picker">
      <div className="job-parts-head">
        <p className="section-kicker">Parts used</p>
        <p className="field-hint">
          Consume from stock on Complete — shortages need a reason. Parts are added
          when the job is invoiced.
        </p>
      </div>

      <label className="field">
        <span className="field-label">Pull from location</span>
        <select
          className="field-control"
          value={locationId}
          onChange={(e) => setLocation(e.target.value)}
        >
          {state.locations
            .filter((l) => l.active && (canUseAllStock || l.id === truck?.id))
            .map((l) => (
              <option key={l.id} value={l.id}>
                {stockLocationLabel(l)}
                {truck?.id === l.id ? (canUseAllStock ? " (assignee)" : " (yours)") : ""}
              </option>
            ))}
        </select>
      </label>

      {visibleSuggestions.length ? (
        <div className="job-parts-suggest" aria-label="Part suggestions">
          <p className="field-hint">
            Suggested from this visit&apos;s title and notes — Accept adds a
            draft line only.
          </p>
          <ul className="job-parts-suggest-list">
            {visibleSuggestions.map((s) => (
              <li key={s.id} className="job-parts-suggest-row">
                <div>
                  <strong>{s.sku}</strong> {s.itemName}
                  <p className="field-hint">{s.reason}</p>
                </div>
                <div className="job-parts-suggest-actions">
                  <button
                    type="button"
                    className="btn btn-primary btn-tiny"
                    onClick={() => addItem(s.itemId, s.qty)}
                  >
                    Accept
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-tiny"
                    onClick={() =>
                      setDismissed((prev) => new Set(prev).add(s.id))
                    }
                  >
                    Dismiss
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <SkuScanField
        label="Find part on truck / catalog"
        value={query}
        onChange={setQuery}
        state={state}
        placeholder="Scan barcode or search SKU…"
        hint="USB wedge Enter selects the part. Camera Scan works offline OSS."
        onResolved={(hit) => addItem(hit.id)}
      />

      {query.trim() || !value.lines.length ? (
        <ul className="job-parts-search-results">
          {choices.map((item) => {
            const available = locationId
              ? qtyAt(state, locationId, item.id)
              : 0;
            return (
              <li key={item.id}>
                <button
                  type="button"
                  className="job-parts-search-hit"
                  onClick={() => addItem(item.id)}
                >
                  <span>
                    <strong>{item.sku}</strong> {item.name}
                  </span>
                  <span className="field-hint">
                    {available} ea here
                    {canSeePrices
                      ? ` · ${partPriceLabel(book.items, item.id)}`
                      : ""}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}

      {value.lines.length ? (
        <ul className="job-parts-lines">
          {value.lines.map((line) => {
            const item = state.items.find((i) => i.id === line.itemId);
            const available = locationId
              ? qtyAt(state, locationId, line.itemId)
              : 0;
            const short = available < line.qty;
            return (
              <li key={line.key} className="job-parts-line">
                <div className="job-parts-line-top">
                  <div>
                    <strong>{item?.sku}</strong> {item?.name}
                    <p className="field-hint">
                      On hand here: {available} ea
                      {canSeePrices
                        ? ` · sell ${item ? partPriceLabel(book.items, item.id) : "—"}`
                        : ""}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="btn btn-ghost btn-tiny"
                    onClick={() => removeLine(line.key)}
                  >
                    Remove
                  </button>
                </div>
                <div className="job-parts-line-controls">
                  <label className="field">
                    <span className="field-label">Qty</span>
                    <input
                      className="field-control"
                      type="number"
                      min={1}
                      step={1}
                      value={line.qty}
                      onChange={(e) =>
                        updateLine(line.key, {
                          qty: Math.max(1, Number(e.target.value) || 1),
                        })
                      }
                    />
                  </label>
                  {short ? (
                    <label className="field">
                      <span className="field-label">Shortage reason (required)</span>
                      <input
                        className="field-control"
                        value={line.shortageReason || ""}
                        onChange={(e) =>
                          updateLine(line.key, {
                            shortageReason: e.target.value,
                          })
                        }
                        placeholder="Customer-supplied / warehouse will restock…"
                      />
                    </label>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="field-hint">No parts selected — optional on complete.</p>
      )}
    </div>
  );
}
