"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  adjustStock,
  ensureInventoryHydrated,
  formatMoney,
  getInventorySnapshot,
  getServerInventorySnapshot,
  movementLabel,
  qtyAt,
  receiveStock,
  subscribeInventory,
  totalQty,
  warehouseLocation,
} from "@/lib/inventory";
import { InventoryMoveSheet } from "@/components/inventory/InventoryMoveSheet";

type Props = { itemId: string };

export function InventoryItemDetail({ itemId }: Props) {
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
  const [sheet, setSheet] = useState<"receive" | "adjust" | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    void ensureInventoryHydrated();
  }, []);

  const item = state.items.find((i) => i.id === itemId);
  const balances = useMemo(
    () =>
      state.locations
        .filter((l) => l.active)
        .map((loc) => ({
          loc,
          qty: qtyAt(state, loc.id, itemId),
        }))
        .filter((row) => row.qty !== 0 || row.loc.locationType === "warehouse"),
    [state, itemId],
  );
  const history = useMemo(
    () => state.movements.filter((m) => m.itemId === itemId).slice(0, 40),
    [state.movements, itemId],
  );

  function flash(msg: string) {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2600);
  }

  function locName(id: string | null) {
    if (!id) return "—";
    return state.locations.find((l) => l.id === id)?.name ?? id;
  }

  if (!item) {
    return (
      <div className="profile-page">
        <p className="empty-hint">Part not found.</p>
        <Link href="/inventory" className="btn btn-ghost">
          ← Inventory
        </Link>
      </div>
    );
  }

  const onHand = totalQty(state, item.id);
  const low = item.reorderAt > 0 && onHand <= item.reorderAt;
  const wh = warehouseLocation(state);

  return (
    <div
      className={`profile-page settings-page inventory-page${hydrated ? " is-ready" : ""}`}
    >
      <section className="hero-band">
        <div>
          <p className="section-kicker">
            <Link href="/inventory">Inventory</Link> · {item.category || "Part"}
          </p>
          <h1 className="page-title">{item.name}</h1>
          <p className="page-lede">
            <span className="inventory-sku-badge">{item.sku}</span>
            {" · "}
            {onHand} ea across network
            {low ? " · below reorder" : ""}
            {item.supplierSku ? ` · supplier ${item.supplierSku}` : ""}
          </p>
        </div>
        <div className="hero-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setSheet("receive")}
          >
            Receive
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => setSheet("adjust")}
          >
            Adjust
          </button>
        </div>
      </section>

      <section
        className="summary-grid summary-grid-dense inventory-summary"
        aria-label="Item summary"
      >
        <div className={`panel settings-panel${low ? " inventory-warn-panel" : ""}`}>
          <p className="field-label">On hand</p>
          <p className="summary-value">{onHand}</p>
        </div>
        <div className="panel settings-panel">
          <p className="field-label">Reorder at</p>
          <p className="summary-value">{item.reorderAt || "—"}</p>
        </div>
        <div className="panel settings-panel">
          <p className="field-label">Sell</p>
          <p className="summary-value">{formatMoney(item.priceCents)}</p>
        </div>
        <div className="panel settings-panel">
          <p className="field-label">Cost</p>
          <p className="summary-value">{formatMoney(item.costCents)}</p>
        </div>
      </section>

      <div className="inventory-detail-grid">
        <section className="panel">
          <header className="panel-head">
            <div>
              <p className="section-kicker">Balances</p>
              <h2 className="panel-title">By location</h2>
            </div>
          </header>
          <ul className="inventory-balance-list">
            {balances.map(({ loc, qty }) => (
              <li key={loc.id}>
                <div>
                  <strong>{loc.name}</strong>
                  <p className="field-hint">
                    {loc.locationType}
                    {loc.techMemberId ? ` · ${loc.techMemberId}` : ""}
                  </p>
                </div>
                <span className={qty <= 0 ? "is-warn-text" : undefined}>
                  {qty} ea
                </span>
              </li>
            ))}
          </ul>
        </section>

        <section className="panel">
          <header className="panel-head">
            <div>
              <p className="section-kicker">Ledger</p>
              <h2 className="panel-title">Movement history</h2>
            </div>
          </header>
          {!history.length ? (
            <p className="empty-hint">No movements yet for this SKU.</p>
          ) : (
            <ul className="inventory-history-list">
              {history.map((m) => (
                <li key={m.id}>
                  <div className="inventory-history-main">
                    <strong>{movementLabel(m.movementType)}</strong>
                    <span>{m.qty} ea</span>
                  </div>
                  <p className="field-hint">
                    {locName(m.fromLocationId)} → {locName(m.toLocationId)} ·{" "}
                    {m.actorName}
                    {m.note ? ` — ${m.note}` : ""}
                    {m.shortageReason
                      ? ` · override: ${m.shortageReason}`
                      : ""}
                    {m.jobId ? (
                      <>
                        {" · "}
                        <Link href={`/schedule/${m.jobId}`}>open job</Link>
                      </>
                    ) : null}
                  </p>
                  <p className="inventory-mono field-hint">
                    {new Date(m.createdAt).toLocaleString()}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {sheet === "receive" && wh ? (
        <InventoryMoveSheet
          mode="receive"
          locations={state.locations}
          items={state.items}
          lockedItemId={item.id}
          defaultToId={wh.id}
          onClose={() => setSheet(null)}
          onSubmit={({ itemId: id, locationId, qty, note }) => {
            const result = receiveStock({
              itemId: id,
              toLocationId: locationId,
              qty,
              note,
            });
            if (!result.ok) {
              flash(result.reason);
              return;
            }
            setSheet(null);
            flash(`Received ${qty} ea`);
          }}
        />
      ) : null}

      {sheet === "adjust" ? (
        <InventoryMoveSheet
          mode="adjust"
          locations={state.locations}
          items={state.items}
          lockedItemId={item.id}
          defaultToId={wh?.id}
          onClose={() => setSheet(null)}
          onSubmit={({ itemId: id, locationId, note, delta, shortageReason }) => {
            if (!delta) {
              flash("Delta required");
              return;
            }
            const result = adjustStock({
              itemId: id,
              locationId,
              delta,
              note,
              shortageReason,
            });
            if (!result.ok) {
              flash(result.reason);
              return;
            }
            setSheet(null);
            flash("Adjustment posted");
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
