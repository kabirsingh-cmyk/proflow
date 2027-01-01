"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import {
  ensureInventoryHydrated,
  getInventorySnapshot,
  getServerInventorySnapshot,
  subscribeInventory,
} from "@/lib/inventory";
import {
  emptyPriceBookItem,
  ensurePriceBookHydrated,
  getPriceBookItem,
  getPriceBookSnapshot,
  getPriceBookSyncError,
  getServerPriceBookSnapshot,
  isPriceBookHydratedForOrg,
  ITEM_TYPE_LABELS,
  reloadPriceBook,
  subscribePriceBook,
  type PriceBookItem,
  type PriceBookItemPatch,
  type PriceBookItemType,
} from "@/lib/price-book";
import { saveBookItem } from "@/lib/item-catalog";
import {
  bookItemCostCents,
  bookItemSku,
  marginPercent,
  markupPercent,
  priceFromMarkup,
} from "@/lib/item-pricing";
import { moneyInputValue, parseMoneyInput } from "@/lib/invoices";
import { CatalogLoadStatus } from "@/components/workspace/CatalogLoadStatus";
import { WorkspaceBootStatus } from "@/components/workspace/WorkspaceBootStatus";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import {
  getServerWorkspaceState,
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";

type Props = {
  itemId?: string;
};

const TYPES: PriceBookItemType[] = ["labor", "material", "other"];

export function PriceBookEditor({ itemId }: Props) {
  const router = useRouter();
  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getServerWorkspaceState,
  );
  const state = useSyncExternalStore(
    subscribePriceBook,
    getPriceBookSnapshot,
    getServerPriceBookSnapshot,
  );
  const inventory = useSyncExternalStore(
    subscribeInventory,
    getInventorySnapshot,
    getServerInventorySnapshot,
  );
  const isNew = !itemId || itemId === "new";

  const needsOrgCatalog = Boolean(workspace.orgId) && isSupabaseConfigured();
  const catalogReady =
    workspace.ready &&
    (!needsOrgCatalog ||
      (workspace.orgId != null && isPriceBookHydratedForOrg(workspace.orgId)));
  const catalogSyncError =
    workspace.ready && needsOrgCatalog && !catalogReady
      ? getPriceBookSyncError()
      : null;
  const existing = useMemo(
    () =>
      !isNew && catalogReady ? getPriceBookItem(state, itemId) : undefined,
    [isNew, catalogReady, state, itemId],
  );

  const inventoryOptions = useMemo(
    () =>
      inventory.items
        .filter((row) => row.active !== false)
        .slice()
        .sort((a, b) => a.sku.localeCompare(b.sku) || a.name.localeCompare(b.name)),
    [inventory.items],
  );

  const [draft, setDraft] = useState<PriceBookItem>(() => emptyPriceBookItem());
  const [draftSourceId, setDraftSourceId] = useState<string | null>(null);
  const [openedItem, setOpenedItem] = useState<PriceBookItem | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // What is being typed, until the field loses focus.
  const [typing, setTyping] = useState<{
    field: "price" | "cost" | "markup";
    text: string;
  } | null>(null);

  const linkedPart = inventory.items.find(
    (row) => row.id === draft.inventoryItemId,
  );
  const costCents = bookItemCostCents(draft, linkedPart);
  const margin = marginPercent(draft.unitCents, costCents);
  const markup = markupPercent(draft.unitCents, costCents);

  // Keep local draft in sync when the catalog item loads or route changes.
  // A reload updates only the fields this person has not changed.
  if (isNew && draftSourceId !== "new") {
    const blank = emptyPriceBookItem();
    setDraft(blank);
    setDraftSourceId("new");
    setOpenedItem(blank);
  } else if (!isNew && existing) {
    const source = existing.id + ":" + existing.updatedAt;
    if (!openedItem || openedItem.id !== existing.id) {
      setDraft({ ...existing });
      setDraftSourceId(source);
      setOpenedItem({ ...existing });
    } else if (draftSourceId !== source) {
      const next = { ...draft };
      const nextOpened = { ...openedItem };
      (Object.keys(existing) as Array<keyof PriceBookItem>).forEach((key) => {
        if (draft[key] === openedItem[key]) {
          next[key] = existing[key] as never;
          nextOpened[key] = existing[key] as never;
        }
      });
      setDraft(next);
      setDraftSourceId(source);
      setOpenedItem(nextOpened);
    }
  }

  useEffect(() => {
    void ensurePriceBookHydrated().then(() => reloadPriceBook());
    void ensureInventoryHydrated();
  }, [workspace.ready, workspace.orgId]);

  function flash(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(null), 2400);
  }

  async function save() {
    setSaving(true);
    const opened = openedItem;
    let payload: PriceBookItem | PriceBookItemPatch = draft;
    if (!isNew && opened) {
      const patch: PriceBookItemPatch = { id: draft.id };
      if (draft.name !== opened.name) patch.name = draft.name;
      if (draft.description !== opened.description) patch.description = draft.description;
      if (draft.category !== opened.category) patch.category = draft.category;
      if (draft.unitCents !== opened.unitCents) patch.unitCents = draft.unitCents;
      if (draft.itemType !== opened.itemType) patch.itemType = draft.itemType;
      if (draft.sku !== opened.sku) patch.sku = draft.sku;
      if (draft.costCents !== opened.costCents) patch.costCents = draft.costCents;
      if (draft.inventoryItemId !== opened.inventoryItemId) {
        patch.inventoryItemId = draft.inventoryItemId;
      }
      payload = patch;
    }
    const result = await saveBookItem(payload);
    setSaving(false);
    if (!result.ok) {
      setError(result.reason);
      return;
    }
    setError(null);
    setDraft({ ...result.item });
    setDraftSourceId(result.item.id + ":" + result.item.updatedAt);
    setOpenedItem({ ...result.item });
    flash("Saved.");
    if (isNew) {
      router.replace(`/price-book/${result.item.id}`);
    }
  }

  if (!isNew && !workspace.ready) {
    return (
      <div className="profile-page settings-page">
        <WorkspaceBootStatus loadingLabel="Loading item…" />
      </div>
    );
  }

  if (!isNew && !catalogReady) {
    return (
      <div className="profile-page settings-page">
        <CatalogLoadStatus
          loadingLabel="Loading item…"
          error={catalogSyncError}
        />
      </div>
    );
  }

  if (!isNew && !existing) {
    return (
      <div className="profile-page settings-page">
        <p className="field-hint">Item not found.</p>
        <Link href="/price-book" className="text-link">
          Back to price book
        </Link>
      </div>
    );
  }

  return (
    <div className="profile-page settings-page price-book-editor-page">
      {toast ? <div className="toast">{toast}</div> : null}

      <header className="page-hero">
        <div>
          <p className="section-kicker">
            <Link href="/price-book" className="text-link">
              Price book
            </Link>
          </p>
          <h1 className="page-title">{isNew ? "New item" : "Edit item"}</h1>
        </div>
        <div className="hero-actions">
          <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void save()}>
            Save
          </button>
        </div>
      </header>

      <section className="panel settings-panel checklist-editor-panel">
        <div className="form-grid-2">
          <label className="field">
            <span className="field-label">Name</span>
            <input
              className="field-control"
              value={draft.name}
              placeholder="e.g. Diagnostic visit"
              onChange={(event) =>
                setDraft((prev) => ({ ...prev, name: event.target.value }))
              }
            />
          </label>
          <label className="field">
            <span className="field-label">Category (optional)</span>
            <input
              className="field-control"
              value={draft.category}
              placeholder="e.g. Service calls"
              onChange={(event) =>
                setDraft((prev) => ({ ...prev, category: event.target.value }))
              }
            />
          </label>
        </div>

        <label className="field">
          <span className="field-label">Description</span>
          <textarea
            className="field-control"
            rows={3}
            value={draft.description}
            placeholder="Scope / inclusions for the fixed price"
            onChange={(event) =>
              setDraft((prev) => ({
                ...prev,
                description: event.target.value,
              }))
            }
          />
        </label>

        <div className="form-grid-2">
          <label className="field">
            <span className="field-label">Unit price ($)</span>
            <input
              className="field-control"
              inputMode="decimal"
              value={
                typing?.field === "price"
                  ? typing.text
                  : moneyInputValue(draft.unitCents)
              }
              onChange={(event) => {
                const text = event.target.value;
                setTyping({ field: "price", text });
                setDraft((prev) => ({
                  ...prev,
                  unitCents: parseMoneyInput(text),
                }));
              }}
              onBlur={() => setTyping(null)}
            />
          </label>
          <label className="field">
            <span className="field-label">Type</span>
            <select
              className="field-control"
              value={draft.itemType}
              onChange={(event) =>
                setDraft((prev) => ({
                  ...prev,
                  itemType: event.target.value as PriceBookItemType,
                }))
              }
            >
              {TYPES.map((type) => (
                <option key={type} value={type}>
                  {ITEM_TYPE_LABELS[type]}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="form-grid-2">
          <label className="field">
            <span className="field-label">SKU (optional)</span>
            <input
              className="field-control"
              value={bookItemSku(draft, linkedPart)}
              readOnly={Boolean(draft.inventoryItemId)}
              onChange={(event) =>
                setDraft((prev) => ({ ...prev, sku: event.target.value }))
              }
            />
          </label>
          <label className="field">
            <span className="field-label">Cost ($, optional)</span>
            <input
              className="field-control"
              inputMode="decimal"
              value={
                typing?.field === "cost"
                  ? typing.text
                  : moneyInputValue(costCents ?? 0)
              }
              readOnly={Boolean(draft.inventoryItemId)}
              onChange={(event) => {
                const text = event.target.value;
                setTyping({ field: "cost", text });
                setDraft((prev) => ({
                  ...prev,
                  costCents: text.trim() ? parseMoneyInput(text) : null,
                }));
              }}
              onBlur={() => setTyping(null)}
            />
          </label>
        </div>
        {draft.inventoryItemId ? (
          <p className="field-hint">
            SKU and cost come from the stock part.{" "}
            <Link
              href={`/inventory/${draft.inventoryItemId}`}
              className="text-link"
            >
              Open part
            </Link>
          </p>
        ) : null}

        <div className="form-grid-2">
          <label className="field">
            <span className="field-label">Markup (%)</span>
            <input
              className="field-control"
              inputMode="decimal"
              disabled={!costCents}
              placeholder={costCents ? "" : "Add a cost first"}
              value={
                typing?.field === "markup"
                  ? typing.text
                  : markup == null
                    ? ""
                    : String(markup)
              }
              onChange={(event) => {
                const text = event.target.value;
                setTyping({ field: "markup", text });
                const percent = Number.parseFloat(text);
                if (!costCents || !Number.isFinite(percent)) return;
                setDraft((prev) => ({
                  ...prev,
                  unitCents: priceFromMarkup(costCents, percent),
                }));
              }}
              onBlur={() => setTyping(null)}
            />
            <span className="field-hint">Sets the price from the cost.</span>
          </label>
          <div className="field">
            <span className="field-label">Margin</span>
            <p className="field-value">{margin == null ? "—" : `${margin}%`}</p>
          </div>
        </div>

        <label className="field">
          <span className="field-label">Stock part (optional)</span>
          <select
            className="field-control"
            value={draft.inventoryItemId ?? ""}
            onChange={(event) =>
              setDraft((prev) => ({
                ...prev,
                inventoryItemId: event.target.value || null,
              }))
            }
          >
            <option value="">Not a stock part</option>
            {inventoryOptions.map((row) => (
              <option key={row.id} value={row.id}>
                {row.sku} — {row.name}
              </option>
            ))}
          </select>
          <span className="field-hint">
            This price is the part&apos;s selling price everywhere.
          </span>
        </label>

        {error ? <p className="form-error">{error}</p> : null}

        <div className="panel-actions" style={{ marginTop: "1rem" }}>
          <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void save()}>
            Save item
          </button>
          <Link href="/price-book" className="btn btn-ghost">
            Cancel
          </Link>
        </div>
      </section>
    </div>
  );
}
