"use client";

import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";
import {
  formatMoney,
  type InventorySupplier,
} from "@/lib/inventory";
import { savePart } from "@/lib/item-catalog";
import {
  getSettingsSnapshot,
  getServerSettingsSnapshot,
  sellFromPartsMarkup,
  subscribeSettings,
} from "@/lib/settings";

type Props = {
  suppliers: InventorySupplier[];
  onClose: () => void;
  onCreated: (itemId: string, sku: string) => void;
};

function moneyToCents(raw: string): number {
  const cleaned = raw.replace(/[^0-9.]/g, "");
  if (!cleaned) return 0;
  const n = Number(cleaned);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100);
}

export function InventoryItemCreateSheet({
  suppliers,
  onClose,
  onCreated,
}: Props) {
  const settings = useSyncExternalStore(
    subscribeSettings,
    getSettingsSnapshot,
    getServerSettingsSnapshot,
  );
  const activeSuppliers = suppliers.filter((s) => s.active);

  const [sku, setSku] = useState("");
  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const [barcode, setBarcode] = useState("");
  const [supplierId, setSupplierId] = useState("");
  const [supplierSku, setSupplierSku] = useState("");
  const [costInput, setCostInput] = useState("");
  const [priceInput, setPriceInput] = useState("");
  const [reorderAt, setReorderAt] = useState("");
  const [priceManual, setPriceManual] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedPartId, setSavedPartId] = useState<string | null>(null);

  const rateCardSuggestion = useMemo(() => {
    const costCents = moneyToCents(costInput);
    return sellFromPartsMarkup(costCents, {
      enabled: settings.partsMarkupEnabled,
      tiers: settings.partsMarkupTiers,
    });
  }, [costInput, settings.partsMarkupEnabled, settings.partsMarkupTiers]);

  function onCostChange(raw: string) {
    setCostInput(raw);
    if (priceManual) return;
    const suggestion = sellFromPartsMarkup(moneyToCents(raw), {
      enabled: settings.partsMarkupEnabled,
      tiers: settings.partsMarkupTiers,
    });
    if (suggestion) {
      setPriceInput((suggestion.priceCents / 100).toFixed(2));
    }
  }

  function applyRateCardSell() {
    if (!rateCardSuggestion) {
      setError(
        settings.partsMarkupEnabled
          ? "No rate-card tier matches this cost"
          : "Rate card is off — enable in Business settings",
      );
      return;
    }
    setPriceManual(false);
    setPriceInput((rateCardSuggestion.priceCents / 100).toFixed(2));
    setError(null);
  }

  async function submit() {
    setSaving(true);
    setError(null);
    const costCents = moneyToCents(costInput);
    const priceCents = moneyToCents(priceInput);
    const reorder = Math.max(0, Math.floor(Number(reorderAt) || 0));
    const result = await savePart({
      ...(savedPartId ? { id: savedPartId } : {}),
      sku: sku.trim(),
      name: name.trim(),
      category: category.trim(),
      barcode: barcode.trim(),
      supplierId: supplierId || null,
      supplierSku: supplierSku.trim(),
      costCents,
      lastCostCents: costCents,
      reorderAt: reorder,
    }, priceCents);
    setSaving(false);
    if (!result.ok) {
      if (result.id) setSavedPartId(result.id);
      setError(result.reason);
      return;
    }
    onCreated(result.item.id, result.item.sku);
  }

  return (
    <div
      className="visit-modal-backdrop"
      role="presentation"
      onClick={onClose}
    >
      <div
        className="visit-complete-modal panel inventory-sheet inventory-item-create-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="inventory-item-create-title"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="visit-complete-head">
          <button
            type="button"
            className="btn btn-ghost btn-tiny"
            onClick={onClose}
          >
            ←
          </button>
          <span>Catalog</span>
        </header>
        <h2 id="inventory-item-create-title" className="visit-complete-title">
          Add inventory item
        </h2>
        <p className="field-hint">
          New SKU for the warehouse catalog. Stock stays at zero until you
          receive or adjust — this does not create a PO.
        </p>

        <div className="form-grid-2 inventory-item-create-grid">
          <label className="field">
            <span className="field-label">SKU</span>
            <input
              className="field-control"
              value={sku}
              onChange={(e) => setSku(e.target.value)}
              placeholder="e.g. FLT-20"
              autoComplete="off"
              autoFocus
            />
          </label>
          <label className="field">
            <span className="field-label">Name</span>
            <input
              className="field-control"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. 20&quot; air filter"
              autoComplete="off"
            />
          </label>
          <label className="field">
            <span className="field-label">Category</span>
            <input
              className="field-control"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="Optional"
              autoComplete="off"
            />
          </label>
          <label className="field">
            <span className="field-label">Barcode</span>
            <input
              className="field-control"
              value={barcode}
              onChange={(e) => setBarcode(e.target.value)}
              placeholder="UPC / EAN / Code128…"
              autoComplete="off"
            />
          </label>
          <label className="field">
            <span className="field-label">Supplier</span>
            <select
              className="field-control"
              value={supplierId}
              onChange={(e) => setSupplierId(e.target.value)}
            >
              <option value="">— None —</option>
              {activeSuppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="field-label">Supplier SKU</span>
            <input
              className="field-control"
              value={supplierSku}
              onChange={(e) => setSupplierSku(e.target.value)}
              autoComplete="off"
            />
          </label>
          <label className="field">
            <span className="field-label">Cost (USD)</span>
            <input
              className="field-control"
              inputMode="decimal"
              value={costInput}
              onChange={(e) => onCostChange(e.target.value)}
              placeholder="0.00"
            />
          </label>
          <label className="field">
            <span className="field-label">Sell (USD)</span>
            <input
              className="field-control"
              inputMode="decimal"
              value={priceInput}
              onChange={(e) => {
                setPriceManual(true);
                setPriceInput(e.target.value);
              }}
              placeholder="0.00"
            />
            {settings.partsMarkupEnabled ? (
              <span className="field-hint">
                {rateCardSuggestion
                  ? priceManual
                    ? `Rate card suggests ${formatMoney(rateCardSuggestion.priceCents)} (+${rateCardSuggestion.tier.markupPercent}%) — `
                    : `From rate card · +${rateCardSuggestion.tier.markupPercent}% · `
                  : "No matching rate-card tier · "}
                <button
                  type="button"
                  className="text-link"
                  onClick={applyRateCardSell}
                >
                  Apply rate card
                </button>
                {" · "}
                <Link href="/profile#parts-markup" className="text-link">
                  Edit card
                </Link>
              </span>
            ) : (
              <span className="field-hint">
                Rate card off —{" "}
                <Link href="/profile#parts-markup" className="text-link">
                  enable in Business settings
                </Link>
              </span>
            )}
          </label>
          <label className="field">
            <span className="field-label">Reorder at (ea)</span>
            <input
              className="field-control"
              inputMode="numeric"
              value={reorderAt}
              onChange={(e) => setReorderAt(e.target.value)}
              placeholder="0"
            />
          </label>
        </div>

        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}

        <div className="hero-actions inventory-item-create-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary visit-cta-main"
            disabled={saving || !sku.trim() || !name.trim()}
            onClick={submit}
          >
            {saving ? "Saving…" : "Create item"}
          </button>
        </div>
      </div>
    </div>
  );
}
