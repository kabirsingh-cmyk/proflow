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
  subscribePriceBook,
  upsertPriceBookItem,
  type PriceBookItem,
  type PriceBookItemType,
} from "@/lib/price-book";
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
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Keep local draft in sync when the catalog item loads or route changes.
  if (isNew && draftSourceId !== "new") {
    setDraft(emptyPriceBookItem());
    setDraftSourceId("new");
  } else if (
    !isNew &&
    existing &&
    draftSourceId !== existing.id + ":" + existing.updatedAt
  ) {
    setDraft({ ...existing });
    setDraftSourceId(existing.id + ":" + existing.updatedAt);
  }

  useEffect(() => {
    void ensurePriceBookHydrated();
    void ensureInventoryHydrated();
  }, [workspace.ready, workspace.orgId]);

  function flash(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(null), 2400);
  }

  function save() {
    const result = upsertPriceBookItem(draft);
    if (!result.ok) {
      setError(result.reason);
      return;
    }
    setError(null);
    setDraft({ ...result.item });
    setDraftSourceId(result.item.id + ":" + result.item.updatedAt);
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
          <button type="button" className="btn btn-primary" onClick={save}>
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
              value={moneyInputValue(draft.unitCents)}
              onChange={(event) =>
                setDraft((prev) => ({
                  ...prev,
                  unitCents: parseMoneyInput(event.target.value),
                }))
              }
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

        <label className="field">
          <span className="field-label">Inventory cost link (optional)</span>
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
            <option value="">No link — margin drift needs a SKU or receipt match</option>
            {inventoryOptions.map((row) => (
              <option key={row.id} value={row.id}>
                {row.sku} — {row.name}
              </option>
            ))}
          </select>
          <span className="field-hint">
            Links this book price to inventory last cost for Exception desk
            margin-drift proposals.
          </span>
        </label>

        {error ? <p className="form-error">{error}</p> : null}

        <div className="panel-actions" style={{ marginTop: "1rem" }}>
          <button type="button" className="btn btn-primary" onClick={save}>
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
