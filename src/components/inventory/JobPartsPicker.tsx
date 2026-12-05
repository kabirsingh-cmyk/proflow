"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import {
  formatMoney,
  getInventorySnapshot,
  getServerInventorySnapshot,
  qtyAt,
  searchItems,
  subscribeInventory,
  truckForMember,
  warehouseLocation,
  type ConsumePartLine,
} from "@/lib/inventory";

export type JobPartsDraft = {
  locationId: string;
  lines: (ConsumePartLine & { key: string })[];
};

type Props = {
  assigneeId: string | null;
  value: JobPartsDraft;
  onChange: (next: JobPartsDraft) => void;
};

export function emptyPartsDraft(locationId = ""): JobPartsDraft {
  return { locationId, lines: [] };
}

export function JobPartsPicker({ assigneeId, value, onChange }: Props) {
  const state = useSyncExternalStore(
    subscribeInventory,
    getInventorySnapshot,
    getServerInventorySnapshot,
  );
  const [query, setQuery] = useState("");

  const truck = truckForMember(state, assigneeId);
  const warehouse = warehouseLocation(state);
  const locationId =
    value.locationId || truck?.id || warehouse?.id || state.locations[0]?.id || "";

  const choices = useMemo(() => {
    const q = query.trim().toLowerCase();
    const active = state.items.filter((i) => i.active);
    if (!q) return active.slice(0, 8);
    return searchItems(state, query).slice(0, 12);
  }, [state, query]);

  function setLocation(nextId: string) {
    onChange({ ...value, locationId: nextId });
  }

  function addItem(itemId: string) {
    if (value.lines.some((l) => l.itemId === itemId)) return;
    onChange({
      locationId,
      lines: [
        ...value.lines,
        {
          key: `${itemId}-${Date.now()}`,
          itemId,
          qty: 1,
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

  return (
    <div className="job-parts-picker">
      <div className="job-parts-head">
        <p className="section-kicker">Parts used</p>
        <p className="field-hint">
          Consume from truck on Complete — shortages need a reason. Lines auto-add
          to the invoice.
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
            .filter((l) => l.active)
            .map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
                {truck?.id === l.id ? " (assignee truck)" : ""}
              </option>
            ))}
        </select>
      </label>

      <label className="field">
        <span className="field-label">Find part on truck / catalog</span>
        <input
          className="field-control"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search SKU or name…"
          autoComplete="off"
        />
      </label>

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
                    {available} ea here · {formatMoney(item.priceCents)}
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
                      On hand here: {available} ea · sell{" "}
                      {item ? formatMoney(item.priceCents) : "—"}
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
