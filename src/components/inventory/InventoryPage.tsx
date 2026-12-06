"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useCan } from "@/components/auth/RoleGate";
import {
  ensureInventoryHydrated,
  fulfillTransfer,
  formatMoney,
  getInventorySnapshot,
  getServerInventorySnapshot,
  lowStockItems,
  movementLabel,
  receiveStock,
  requestTransfer,
  searchItems,
  startCount,
  subscribeInventory,
  totalQty,
  cancelTransfer,
  type InventoryItem,
  type InventoryLocation,
} from "@/lib/inventory";
import { InventoryCountPanel } from "@/components/inventory/InventoryCountPanel";
import { InventoryMoveSheet } from "@/components/inventory/InventoryMoveSheet";

type TabId = "catalog" | "locations" | "transfers" | "ledger";

export function InventoryPage() {
  const state = useSyncExternalStore(
    subscribeInventory,
    getInventorySnapshot,
    getServerInventorySnapshot,
  );
  const hydrated = useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  );
  const [tab, setTab] = useState<TabId>("catalog");
  const [query, setQuery] = useState("");
  const [locationFilter, setLocationFilter] = useState<string>("all");
  const [toast, setToast] = useState<string | null>(null);
  const [receiveOpen, setReceiveOpen] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const [countLocationId, setCountLocationId] = useState<string | null>(null);
  const [shortageReason, setShortageReason] = useState("");
  const canWarehouse = useCan("action.inventoryWarehouse");

  useEffect(() => {
    void ensureInventoryHydrated();
  }, []);

  function flash(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(null), 2800);
  }

  const low = useMemo(() => lowStockItems(state), [state]);
  const items = useMemo(
    () => searchItems(state, query),
    [state, query],
  );

  const openTransfers = state.transfers.filter((t) => t.status === "requested");
  const warehouse = state.locations.find((l) => l.locationType === "warehouse");

  const locationRows = useMemo(() => {
    return state.locations
      .filter((l) => l.active)
      .map((loc) => {
        const lines = state.balances.filter(
          (b) => b.locationId === loc.id && b.qty !== 0,
        );
        const skus = lines.length;
        const units = lines.reduce((sum, b) => sum + b.qty, 0);
        return { loc, skus, units };
      });
  }, [state]);

  const ledger = useMemo(() => {
    let rows = state.movements;
    if (locationFilter !== "all") {
      rows = rows.filter(
        (m) =>
          m.fromLocationId === locationFilter ||
          m.toLocationId === locationFilter,
      );
    }
    if (query.trim()) {
      const q = query.trim().toLowerCase();
      rows = rows.filter((m) => {
        const item = state.items.find((i) => i.id === m.itemId);
        return (
          item?.sku.toLowerCase().includes(q) ||
          item?.name.toLowerCase().includes(q) ||
          m.note.toLowerCase().includes(q) ||
          m.actorName.toLowerCase().includes(q)
        );
      });
    }
    return rows.slice(0, 80);
  }, [state, locationFilter, query]);

  function locName(id: string | null): string {
    if (!id) return "—";
    return state.locations.find((l) => l.id === id)?.name ?? id;
  }

  function itemById(id: string): InventoryItem | undefined {
    return state.items.find((i) => i.id === id);
  }

  return (
    <div className={`profile-page settings-page inventory-page${hydrated ? " is-ready" : ""}`}>
      <section className="hero-band">
        <div>
          <p className="section-kicker">Parts network</p>
          <h1 className="page-title">Inventory</h1>
          <p className="page-lede">
            Warehouse + truck balances with a full movement ledger — receive,
            transfer, count, and burn parts onto jobs.
          </p>
        </div>
        <div className="hero-actions">
          {canWarehouse ? (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setReceiveOpen(true)}
            >
              Receive stock
            </button>
          ) : null}
          <button
            type="button"
            className={canWarehouse ? "btn btn-ghost" : "btn btn-primary"}
            onClick={() => setTransferOpen(true)}
          >
            Request transfer
          </button>
        </div>
      </section>

      <section
        className="summary-grid summary-grid-dense inventory-summary"
        aria-label="Inventory summary"
      >
        <div className="panel settings-panel">
          <p className="field-label">SKUs</p>
          <p className="summary-value">
            {state.items.filter((i) => i.active).length}
          </p>
        </div>
        <div className="panel settings-panel">
          <p className="field-label">Locations</p>
          <p className="summary-value">
            {state.locations.filter((l) => l.active).length}
          </p>
        </div>
        <div className="panel settings-panel">
          <p className="field-label">Open transfers</p>
          <p className="summary-value">{openTransfers.length}</p>
        </div>
        <div className={`panel settings-panel${low.length ? " inventory-warn-panel" : ""}`}>
          <p className="field-label">Low stock</p>
          <p className="summary-value">{low.length}</p>
        </div>
      </section>

      {low.length ? (
        <section className="panel inventory-low-band" aria-label="Low stock">
          <p className="section-kicker">Reorder signal</p>
          <div className="inventory-chip-row">
            {low.slice(0, 8).map((item) => (
              <Link
                key={item.id}
                href={`/inventory/${item.id}`}
                className="inventory-chip is-warn"
              >
                <span className="inventory-chip-sku">{item.sku}</span>
                <span>
                  {totalQty(state, item.id)} / {item.reorderAt} ea
                </span>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      <div className="settings-tabs inventory-tabs" role="tablist">
        {(
          [
            ["catalog", "Catalog"],
            ["locations", "Locations"],
            ["transfers", `Transfers${openTransfers.length ? ` (${openTransfers.length})` : ""}`],
            ["ledger", "Ledger"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={`settings-tab${tab === id ? " is-active" : ""}`}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {(tab === "catalog" || tab === "ledger") && (
        <div className="inventory-toolbar">
          <label className="field inventory-search">
            <span className="field-label">Search SKU or name</span>
            <input
              className="field-control"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="e.g. thermostat, HVAC-FLT…"
              autoComplete="off"
            />
          </label>
          {tab === "ledger" ? (
            <label className="field">
              <span className="field-label">Location</span>
              <select
                className="field-control"
                value={locationFilter}
                onChange={(e) => setLocationFilter(e.target.value)}
              >
                <option value="all">All locations</option>
                {state.locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </div>
      )}

      {tab === "catalog" ? (
        <section className="panel inventory-table-panel">
          <div className="inventory-table-wrap">
            <table className="inventory-table">
              <thead>
                <tr>
                  <th>SKU</th>
                  <th>Name</th>
                  <th>Category</th>
                  <th>On hand</th>
                  <th>Reorder</th>
                  <th>Sell</th>
                  <th>Cost</th>
                </tr>
              </thead>
              <tbody>
                {items.map((row) => {
                  const onHand = totalQty(state, row.id);
                  const lowRow = row.reorderAt > 0 && onHand <= row.reorderAt;
                  return (
                    <tr key={row.id} className={lowRow ? "is-warn-row" : undefined}>
                      <td>
                        <Link href={`/inventory/${row.id}`} className="inventory-sku-link">
                          {row.sku}
                        </Link>
                      </td>
                      <td>
                        <Link href={`/inventory/${row.id}`}>{row.name}</Link>
                      </td>
                      <td>{row.category || "—"}</td>
                      <td>
                        <strong>{onHand}</strong> ea
                      </td>
                      <td>{row.reorderAt || "—"}</td>
                      <td>{formatMoney(row.priceCents)}</td>
                      <td>{formatMoney(row.costCents)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {!items.length ? (
            <p className="empty-hint">No parts match that search.</p>
          ) : null}
        </section>
      ) : null}

      {tab === "locations" ? (
        <div className="inventory-location-grid">
          {locationRows.map(({ loc, skus, units }) => (
            <LocationCard
              key={loc.id}
              loc={loc}
              skus={skus}
              units={units}
              stateBalances={state.balances}
              items={state.items}
              onCount={
                canWarehouse
                  ? () => {
                      const result = startCount({ locationId: loc.id });
                      if (!result.ok) {
                        flash(result.reason);
                        return;
                      }
                      const draft = result.state.counts.find(
                        (c) => c.locationId === loc.id && c.status === "draft",
                      );
                      setCountLocationId(draft?.id ?? null);
                      flash(`Cycle count started for ${loc.name}`);
                    }
                  : undefined
              }
            />
          ))}
        </div>
      ) : null}

      {tab === "transfers" ? (
        <section className="panel inventory-table-panel">
          <header className="panel-head">
            <div>
              <p className="section-kicker">Workflow</p>
              <h2 className="panel-title">Transfer queue</h2>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-tiny"
              onClick={() => setTransferOpen(true)}
            >
              New request
            </button>
          </header>
          {!state.transfers.length ? (
            <p className="empty-hint">
              No transfers yet — request warehouse → truck stock from here.
            </p>
          ) : (
            <ul className="inventory-transfer-list">
              {state.transfers.map((xfer) => (
                <li key={xfer.id} className="inventory-transfer-card">
                  <div className="inventory-transfer-top">
                    <span className={`status-pill status-${xfer.status}`}>
                      {xfer.status}
                    </span>
                    <span className="field-hint">
                      {locName(xfer.fromLocationId)} → {locName(xfer.toLocationId)}
                    </span>
                  </div>
                  <ul className="inventory-transfer-lines">
                    {xfer.lines.map((line) => {
                      const it = itemById(line.itemId);
                      return (
                        <li key={`${xfer.id}-${line.itemId}`}>
                          <strong>{it?.sku ?? line.itemId}</strong> · {line.qty} ea
                          {" — "}
                          {it?.name}
                        </li>
                      );
                    })}
                  </ul>
                  {xfer.note ? <p className="field-hint">{xfer.note}</p> : null}
                  <p className="field-hint">
                    Requested by {xfer.requestedByName}
                    {xfer.fulfilledAt
                      ? ` · fulfilled by ${xfer.fulfilledByName}`
                      : ""}
                  </p>
                  {xfer.status === "requested" && canWarehouse ? (
                    <div className="inventory-transfer-actions">
                      <label className="field inventory-inline-field">
                        <span className="field-label">Shortage reason (if needed)</span>
                        <input
                          className="field-control"
                          value={shortageReason}
                          onChange={(e) => setShortageReason(e.target.value)}
                          placeholder="Required only if from-location is short"
                        />
                      </label>
                      <button
                        type="button"
                        className="btn btn-primary btn-tiny"
                        onClick={() => {
                          const result = fulfillTransfer(xfer.id, {
                            shortageReason: shortageReason || undefined,
                          });
                          if (!result.ok) {
                            flash(result.reason);
                            return;
                          }
                          setShortageReason("");
                          flash("Transfer fulfilled — ledger updated");
                        }}
                      >
                        Fulfill
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-tiny"
                        onClick={() => {
                          const result = cancelTransfer(xfer.id);
                          flash(result.ok ? "Transfer cancelled" : result.reason);
                        }}
                      >
                        Cancel
                      </button>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      {tab === "ledger" ? (
        <section className="panel inventory-table-panel">
          <div className="inventory-table-wrap">
            <table className="inventory-table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Type</th>
                  <th>SKU</th>
                  <th>Qty</th>
                  <th>From</th>
                  <th>To</th>
                  <th>Who / why</th>
                </tr>
              </thead>
              <tbody>
                {ledger.map((m) => {
                  const it = itemById(m.itemId);
                  return (
                    <tr key={m.id}>
                      <td className="inventory-mono">
                        {new Date(m.createdAt).toLocaleString("en-US", {
                          month: "short",
                          day: "numeric",
                          hour: "numeric",
                          minute: "2-digit",
                        })}
                      </td>
                      <td>{movementLabel(m.movementType)}</td>
                      <td>
                        <Link href={`/inventory/${m.itemId}`} className="inventory-sku-link">
                          {it?.sku ?? m.itemId}
                        </Link>
                      </td>
                      <td>{m.qty} ea</td>
                      <td>{locName(m.fromLocationId)}</td>
                      <td>{locName(m.toLocationId)}</td>
                      <td>
                        <span>{m.actorName}</span>
                        {m.note ? <span className="field-hint"> — {m.note}</span> : null}
                        {m.shortageReason ? (
                          <span className="inventory-shortage-flag">
                            {" "}
                            Override: {m.shortageReason}
                          </span>
                        ) : null}
                        {m.jobId && !m.note.includes(m.jobId) ? (
                          <span className="field-hint">
                            {" "}
                            ·{" "}
                            <Link href={`/schedule/${m.jobId}`}>job</Link>
                          </span>
                        ) : m.jobId ? (
                          <span className="field-hint">
                            {" "}
                            ·{" "}
                            <Link href={`/schedule/${m.jobId}`}>open job</Link>
                          </span>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {!ledger.length ? (
            <p className="empty-hint">No movements match.</p>
          ) : null}
        </section>
      ) : null}

      {receiveOpen && warehouse ? (
        <InventoryMoveSheet
          mode="receive"
          locations={state.locations}
          items={state.items}
          defaultToId={warehouse.id}
          onClose={() => setReceiveOpen(false)}
          onSubmit={({ itemId, locationId, qty, note }) => {
            const result = receiveStock({
              itemId,
              toLocationId: locationId,
              qty,
              note,
            });
            if (!result.ok) {
              flash(result.reason);
              return;
            }
            setReceiveOpen(false);
            flash(`Received ${qty} ea`);
          }}
        />
      ) : null}

      {transferOpen ? (
        <InventoryMoveSheet
          mode="transfer"
          locations={state.locations}
          items={state.items}
          defaultFromId={warehouse?.id}
          defaultToId={
            state.locations.find((l) => l.locationType === "truck")?.id
          }
          onClose={() => setTransferOpen(false)}
          onSubmit={({ itemId, fromLocationId, locationId, qty, note }) => {
            if (!fromLocationId) {
              flash("Pick a from location");
              return;
            }
            const result = requestTransfer({
              fromLocationId,
              toLocationId: locationId,
              lines: [{ itemId, qty }],
              note,
            });
            if (!result.ok) {
              flash(result.reason);
              return;
            }
            setTransferOpen(false);
            setTab("transfers");
            flash("Transfer requested");
          }}
        />
      ) : null}

      {countLocationId ? (
        <InventoryCountPanel
          countId={countLocationId}
          onClose={() => setCountLocationId(null)}
          onPosted={() => {
            setCountLocationId(null);
            flash("Count posted — variances written to ledger");
          }}
        />
      ) : null}

      {toast ? (
        <div className="toast" role="status">
          {toast}
        </div>
      ) : null}
    </div>
  );
}

function LocationCard({
  loc,
  skus,
  units,
  stateBalances,
  items,
  onCount,
}: {
  loc: InventoryLocation;
  skus: number;
  units: number;
  stateBalances: ReturnType<typeof getInventorySnapshot>["balances"];
  items: InventoryItem[];
  onCount?: () => void;
}) {
  const top = stateBalances
    .filter((b) => b.locationId === loc.id && b.qty > 0)
    .sort((a, b) => b.qty - a.qty)
    .slice(0, 5);

  return (
    <article className="panel inventory-location-card">
      <header className="panel-head">
        <div>
          <p className="section-kicker">
            {loc.locationType === "warehouse" ? "Warehouse" : "Truck"}
          </p>
          <h2 className="panel-title">{loc.name}</h2>
        </div>
        {onCount ? (
          <button type="button" className="btn btn-ghost btn-tiny" onClick={onCount}>
            Cycle count
          </button>
        ) : null}
      </header>
      <p className="field-hint">
        {skus} SKUs · {units} units on hand
        {loc.techMemberId ? ` · tech ${loc.techMemberId}` : ""}
      </p>
      <ul className="inventory-location-top">
        {top.map((b) => {
          const it = items.find((i) => i.id === b.itemId);
          return (
            <li key={`${b.locationId}-${b.itemId}`}>
              <Link href={`/inventory/${b.itemId}`}>
                <strong>{it?.sku}</strong> {it?.name}
              </Link>
              <span>{b.qty} ea</span>
            </li>
          );
        })}
        {!top.length ? <li className="field-hint">Empty — transfer stock in.</li> : null}
      </ul>
    </article>
  );
}
