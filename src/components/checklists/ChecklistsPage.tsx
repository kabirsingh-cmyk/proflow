"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  activeTemplates,
  archiveTemplate,
  duplicateTemplate,
  ensureChecklistsHydrated,
  getChecklistsSnapshot,
  getChecklistsSyncError,
  getServerChecklistsSnapshot,
  ITEM_TYPE_LABELS,
  reloadChecklists,
  restoreTemplate,
  subscribeChecklists,
  type ChecklistTemplate,
} from "@/lib/checklists";
import { ClickableRow } from "@/components/ClickableRow";

export function ChecklistsPage() {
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
  const [query, setQuery] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    void ensureChecklistsHydrated().then(() => reloadChecklists());
  }, []);

  const syncError = hydrated ? getChecklistsSyncError() : null;

  function flash(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(null), 2600);
  }

  const templates = useMemo(() => {
    const base = showArchived
      ? state.templates.filter((t) => t.archived)
      : activeTemplates(state);
    const q = query.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q),
    );
  }, [state, query, showArchived]);

  async function onDuplicate(template: ChecklistTemplate) {
    if (savingId) return;
    setSavingId(template.id);
    setActionError(null);
    const copy = await duplicateTemplate(template.id);
    setSavingId(null);
    if (!copy.ok) {
      setActionError(copy.reason);
      return;
    }
    flash(`Duplicated as “${copy.template.name}”.`);
  }

  async function onArchive(template: ChecklistTemplate) {
    if (savingId) return;
    if (
      !window.confirm(
        `Archive “${template.name}”? It stays off new attaches until restored.`,
      )
    ) {
      return;
    }
    setSavingId(template.id);
    setActionError(null);
    const result = await archiveTemplate(template.id);
    setSavingId(null);
    if (!result.ok) {
      setActionError(result.reason);
      return;
    }
    flash("Template archived.");
  }

  async function onRestore(template: ChecklistTemplate) {
    if (savingId) return;
    setSavingId(template.id);
    setActionError(null);
    const result = await restoreTemplate(template.id);
    setSavingId(null);
    if (!result.ok) {
      setActionError(result.reason);
      return;
    }
    flash("Template restored.");
  }

  return (
    <div className="profile-page settings-page checklists-page">
      <header className="page-hero">
        <div>
          <h1 className="page-title">Checklists</h1>
        </div>
        <div className="hero-actions">
          <Link href="/checklists/new" className="btn btn-primary">
            New template
          </Link>
        </div>
      </header>

      {syncError ? (
        <p className="module-sync-error" role="status">
          Sync failed — Postgres is source of truth: {syncError}
        </p>
      ) : null}
      {actionError ? (
        <p className="module-sync-error" role="alert">
          {actionError}
        </p>
      ) : null}

      <section className="panel settings-panel">
        <div className="checklists-toolbar">
          <input
            className="field-control checklists-search"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search templates…"
            aria-label="Search templates"
          />
          <div className="settings-tabs inventory-tabs checklists-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              className={`settings-tab${!showArchived ? " is-active" : ""}`}
              aria-selected={!showArchived}
              onClick={() => setShowArchived(false)}
            >
              Active
            </button>
            <button
              type="button"
              role="tab"
              className={`settings-tab${showArchived ? " is-active" : ""}`}
              aria-selected={showArchived}
              onClick={() => setShowArchived(true)}
            >
              Archived
            </button>
          </div>
        </div>

        {!hydrated ? (
          <p className="field-hint">Loading templates…</p>
        ) : templates.length === 0 ? (
          <div className="checklists-empty">
            <p className="panel-title">No templates here</p>
            <p className="field-hint">
              {showArchived
                ? "Nothing archived yet."
                : "Create a template for any trade — starters ship as examples."}
            </p>
            {!showArchived ? (
              <Link href="/checklists/new" className="btn btn-primary">
                New template
              </Link>
            ) : null}
          </div>
        ) : (
          <ul className="checklists-library">
            {templates.map((template) => (
              <ClickableRow
                as="li"
                key={template.id}
                href={`/checklists/${template.id}`}
                className="checklists-library-card"
              >
                <div className="checklists-library-main">
                  <div className="checklists-library-top">
                    <Link
                      href={`/checklists/${template.id}`}
                      className="checklists-library-name"
                    >
                      {template.name}
                    </Link>
                    {template.isSeed ? (
                      <span className="checklists-seed-chip">Example</span>
                    ) : null}
                  </div>
                  {template.description ? (
                    <p className="field-hint">{template.description}</p>
                  ) : null}
                  <p className="checklists-item-meta">
                    {template.items.length} item
                    {template.items.length === 1 ? "" : "s"}
                    {" · "}
                    {[
                      ...new Set(
                        template.items.map((i) => ITEM_TYPE_LABELS[i.type]),
                      ),
                    ].join(" · ")}
                  </p>
                </div>
                <div className="checklists-library-actions">
                  <Link
                    href={`/checklists/${template.id}`}
                    className="btn btn-ghost btn-tiny"
                  >
                    {template.archived ? "View" : "Edit"}
                  </Link>
                  {!template.archived ? (
                    <>
                      <button
                        type="button"
                        className="btn btn-ghost btn-tiny"
                        disabled={savingId === template.id}
                        onClick={() => void onDuplicate(template)}
                      >
                        Duplicate
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-tiny"
                        disabled={savingId === template.id}
                        onClick={() => void onArchive(template)}
                      >
                        Archive
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-ghost btn-tiny"
                      disabled={savingId === template.id}
                      onClick={() => void onRestore(template)}
                    >
                      Restore
                    </button>
                  )}
                </div>
              </ClickableRow>
            ))}
          </ul>
        )}
      </section>

      {toast ? <div className="toast">{toast}</div> : null}
    </div>
  );
}
