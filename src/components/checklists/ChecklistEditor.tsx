"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import {
  createChecklistItemId,
  emptyTemplate,
  emptyTemplateItem,
  ensureChecklistsHydrated,
  getChecklistsSnapshot,
  getChecklistsSyncError,
  getServerChecklistsSnapshot,
  getTemplate,
  isChecklistsHydratedForOrg,
  ITEM_TYPE_LABELS,
  reloadChecklists,
  subscribeChecklists,
  upsertTemplate,
  type ChecklistItemType,
  type ChecklistTemplate,
  type ChecklistTemplateItem,
} from "@/lib/checklists";
import { CatalogLoadStatus } from "@/components/workspace/CatalogLoadStatus";
import { WorkspaceBootStatus } from "@/components/workspace/WorkspaceBootStatus";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import {
  getServerWorkspaceState,
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";

type Props = {
  templateId?: string;
};

const TYPES: ChecklistItemType[] = ["checkbox", "number", "short_text"];

export function ChecklistEditor({ templateId }: Props) {
  const router = useRouter();
  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getServerWorkspaceState,
  );
  const state = useSyncExternalStore(
    subscribeChecklists,
    getChecklistsSnapshot,
    getServerChecklistsSnapshot,
  );
  const hydrated = useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  );
  const isNew = !templateId || templateId === "new";
  const needsOrgCatalog = Boolean(workspace.orgId) && isSupabaseConfigured();
  const catalogRead =
    workspace.ready &&
    (!needsOrgCatalog ||
      (workspace.orgId != null && isChecklistsHydratedForOrg(workspace.orgId)));
  const catalogSyncError =
    workspace.ready && needsOrgCatalog && !catalogRead
      ? getChecklistsSyncError()
      : null;
  const existing =
    !isNew && catalogRead ? getTemplate(state, templateId) : undefined;
  const catalogReady = catalogRead;

  const [draft, setDraft] = useState<ChecklistTemplate>(() =>
    isNew ? emptyTemplate() : emptyTemplate(),
  );
  const [toast, setToast] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [loaded, setLoaded] = useState(isNew);
  const [loadedTemplateId, setLoadedTemplateId] = useState(templateId ?? "new");

  useEffect(() => {
    void ensureChecklistsHydrated().then(() => {
      if (!loaded) void reloadChecklists();
    });
  }, [workspace.ready, workspace.orgId, loaded]);

  const editorKey = isNew ? "new" : (templateId ?? "new");
  if (editorKey !== loadedTemplateId) {
    setLoadedTemplateId(editorKey);
    if (isNew) {
      setDraft(emptyTemplate());
      setLoaded(true);
    } else {
      setLoaded(false);
    }
  } else if (!isNew && hydrated && catalogReady && !loaded) {
    const found = getTemplate(state, templateId);
    if (found) {
      setDraft({
        ...found,
        items: found.items.map((item) => ({ ...item })),
      });
      setLoaded(true);
    }
  }

  function flash(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(null), 2400);
  }

  function updateItem(itemId: string, patch: Partial<ChecklistTemplateItem>) {
    setDraft((prev) => ({
      ...prev,
      items: prev.items.map((item) =>
        item.id === itemId ? { ...item, ...patch } : item,
      ),
    }));
  }

  function addItem(type: ChecklistItemType) {
    setDraft((prev) => ({
      ...prev,
      items: [
        ...prev.items,
        { ...emptyTemplateItem(type), id: createChecklistItemId() },
      ],
    }));
  }

  function removeItem(itemId: string) {
    setDraft((prev) => ({
      ...prev,
      items: prev.items.filter((item) => item.id !== itemId),
    }));
  }

  function moveItem(itemId: string, direction: -1 | 1) {
    setDraft((prev) => {
      const index = prev.items.findIndex((item) => item.id === itemId);
      if (index < 0) return prev;
      const nextIndex = index + direction;
      if (nextIndex < 0 || nextIndex >= prev.items.length) return prev;
      const items = prev.items.slice();
      const [row] = items.splice(index, 1);
      items.splice(nextIndex, 0, row!);
      return { ...prev, items };
    });
  }

  async function onSave() {
    if (saving) return;
    setSaving(true);
    setSaveError(null);
    const result = await upsertTemplate(draft);
    setSaving(false);
    if (!result.ok) {
      setSaveError(result.reason);
      return;
    }
    flash("Checklist saved.");
    router.push(`/checklists/${result.template.id}`);
  }

  if (!isNew && !workspace.ready) {
    return (
      <div className="profile-page settings-page checklists-page">
        <section className="panel settings-panel">
          <WorkspaceBootStatus loadingLabel="Loading template…" />
        </section>
      </div>
    );
  }

  if (!isNew && (!catalogReady || (Boolean(existing) && !loaded))) {
    return (
      <div className="profile-page settings-page checklists-page">
        <section className="panel settings-panel">
          <CatalogLoadStatus
            loadingLabel="Loading template…"
            error={catalogSyncError}
          />
        </section>
      </div>
    );
  }

  if (!isNew && catalogReady && !existing) {
    return (
      <div className="profile-page settings-page checklists-page">
        <header className="page-hero">
          <div>
            <h1 className="page-title">Template not found</h1>
            <p className="page-lede">It may have been archived or removed.</p>
          </div>
          <Link href="/checklists" className="btn btn-ghost">
            ← Library
          </Link>
        </header>
      </div>
    );
  }

  return (
    <div className="profile-page settings-page checklists-page">
      <header className="page-hero">
        <div>
          <h1 className="page-title">
            {isNew ? "New template" : draft.name || "Edit template"}
          </h1>
        </div>
        <div className="hero-actions">
          <Link href="/checklists" className="btn btn-ghost">
            ← Library
          </Link>
          <button
            type="button"
            className="btn btn-primary"
            disabled={saving}
            onClick={() => void onSave()}
          >
            Save
          </button>
        </div>
      </header>
      {saveError ? (
        <p className="module-sync-error" role="alert">
          {saveError}
        </p>
      ) : null}

      <section className="panel settings-panel checklist-editor-panel">
        <label className="field">
          <span className="field-label">Name</span>
          <input
            className="field-control"
            value={draft.name}
            onChange={(event) =>
              setDraft((prev) => ({ ...prev, name: event.target.value }))
            }
            placeholder="e.g. Visit safety closeout"
            autoComplete="off"
          />
        </label>
        <label className="field">
          <span className="field-label">Description</span>
          <textarea
            className="field-control"
            rows={2}
            value={draft.description}
            onChange={(event) =>
              setDraft((prev) => ({
                ...prev,
                description: event.target.value,
              }))
            }
            placeholder="Optional — when crews should use this"
          />
        </label>
        {draft.isSeed ? (
          <p className="field-hint">
            Example starter — edit freely; it’s your shop’s copy now.
          </p>
        ) : null}
      </section>

      <section className="panel settings-panel checklist-editor-panel">
        <header className="panel-head panel-head-spread">
          <div>
            <h2 className="panel-title">
              {draft.items.length} question
              {draft.items.length === 1 ? "" : "s"}
            </h2>
          </div>
          <div className="panel-actions checklist-add-types">
            {TYPES.map((type) => (
              <button
                key={type}
                type="button"
                className="btn btn-ghost btn-tiny"
                onClick={() => addItem(type)}
              >
                + {ITEM_TYPE_LABELS[type]}
              </button>
            ))}
          </div>
        </header>

        {draft.items.length === 0 ? (
          <p className="field-hint">Add at least one item.</p>
        ) : (
          <ul className="checklist-editor-items">
            {draft.items.map((item, index) => (
              <li key={item.id} className="checklist-editor-item">
                <div className="checklist-editor-item-top">
                  <span className="checklist-editor-index">{index + 1}</span>
                  <select
                    className="field-control checklist-type-select"
                    value={item.type}
                    onChange={(event) =>
                      updateItem(item.id, {
                        type: event.target.value as ChecklistItemType,
                      })
                    }
                    aria-label="Item type"
                  >
                    {TYPES.map((type) => (
                      <option key={type} value={type}>
                        {ITEM_TYPE_LABELS[type]}
                      </option>
                    ))}
                  </select>
                  <label className="checklist-required">
                    <input
                      type="checkbox"
                      checked={item.required}
                      onChange={(event) =>
                        updateItem(item.id, { required: event.target.checked })
                      }
                    />
                    Required
                  </label>
                  <div className="checklist-editor-move">
                    <button
                      type="button"
                      className="btn btn-ghost btn-tiny"
                      disabled={index === 0}
                      onClick={() => moveItem(item.id, -1)}
                      aria-label="Move up"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-tiny"
                      disabled={index === draft.items.length - 1}
                      onClick={() => moveItem(item.id, 1)}
                      aria-label="Move down"
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-tiny"
                      onClick={() => removeItem(item.id)}
                    >
                      Remove
                    </button>
                  </div>
                </div>
                <label className="field">
                  <span className="field-label">Label</span>
                  <input
                    className="field-control"
                    value={item.label}
                    onChange={(event) =>
                      updateItem(item.id, { label: event.target.value })
                    }
                    placeholder="What should the tech answer?"
                    autoComplete="off"
                  />
                </label>
                {item.type === "number" ? (
                  <label className="field">
                    <span className="field-label">Unit (optional)</span>
                    <input
                      className="field-control"
                      value={item.unit}
                      onChange={(event) =>
                        updateItem(item.id, { unit: event.target.value })
                      }
                      placeholder="°F, ppm, ea…"
                      autoComplete="off"
                    />
                  </label>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      {toast ? <div className="toast">{toast}</div> : null}
    </div>
  );
}
