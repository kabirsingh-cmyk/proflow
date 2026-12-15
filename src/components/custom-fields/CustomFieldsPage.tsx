"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { AccessDenied } from "@/components/auth/AccessDenied";
import { useCan, useMembershipRole } from "@/components/auth/RoleGate";
import {
  APPLIES_TO_LABELS,
  activeDefinitions,
  archiveDefinition,
  emptyDefinition,
  ensureCustomFieldsHydrated,
  FIELD_TYPE_LABELS,
  getCustomFieldsSnapshot,
  getCustomFieldsSyncError,
  getServerCustomFieldsSnapshot,
  restoreDefinition,
  subscribeCustomFields,
  upsertDefinition,
  type CustomFieldAppliesTo,
  type CustomFieldDefinition,
  type CustomFieldType,
} from "@/lib/custom-fields";

const APPLIES_OPTIONS: CustomFieldAppliesTo[] = ["customer", "job", "quote"];
const TYPE_OPTIONS: CustomFieldType[] = [
  "text",
  "number",
  "boolean",
  "date",
  "select",
];

function Editor({
  draft,
  onChange,
  onSave,
  onCancel,
  saving,
}: {
  draft: CustomFieldDefinition;
  onChange: (next: CustomFieldDefinition) => void;
  onSave: () => void;
  onCancel: () => void;
  saving: boolean;
}) {
  function toggleApplies(target: CustomFieldAppliesTo) {
    const has = draft.appliesTo.includes(target);
    onChange({
      ...draft,
      appliesTo: has
        ? draft.appliesTo.filter((item) => item !== target)
        : [...draft.appliesTo, target],
    });
  }

  return (
    <section className="panel settings-panel">
      <header className="panel-head">
        <h2 className="panel-title">
          {draft.name.trim() ? draft.name : "New field"}
        </h2>
      </header>
      <div className="form-grid">
        <label className="field">
          <span className="field-label">Name</span>
          <input
            className="field-control"
            value={draft.name}
            onChange={(event) =>
              onChange({ ...draft, name: event.target.value })
            }
            placeholder="e.g. Account number"
            autoFocus
          />
        </label>
        <label className="field">
          <span className="field-label">Type</span>
          <select
            className="field-control"
            value={draft.fieldType}
            onChange={(event) => {
              const fieldType = event.target.value as CustomFieldType;
              onChange({
                ...draft,
                fieldType,
                options:
                  fieldType === "select"
                    ? draft.options.length
                      ? draft.options
                      : ["Option 1"]
                    : [],
              });
            }}
          >
            {TYPE_OPTIONS.map((type) => (
              <option key={type} value={type}>
                {FIELD_TYPE_LABELS[type]}
              </option>
            ))}
          </select>
        </label>
      </div>

      <fieldset className="field" style={{ border: 0, padding: 0, margin: "1rem 0" }}>
        <legend className="field-label">Applies to</legend>
        <div className="chip-row">
          {APPLIES_OPTIONS.map((target) => {
            const selected = draft.appliesTo.includes(target);
            return (
              <button
                key={target}
                type="button"
                className={`chip${selected ? " is-selected" : ""}`}
                onClick={() => toggleApplies(target)}
              >
                {APPLIES_TO_LABELS[target]}
              </button>
            );
          })}
        </div>
      </fieldset>

      {draft.fieldType === "select" ? (
        <label className="field">
          <span className="field-label">Dropdown options (one per line)</span>
          <textarea
            className="field-control"
            rows={4}
            value={draft.options.join("\n")}
            onChange={(event) =>
              onChange({
                ...draft,
                options: event.target.value.split("\n"),
              })
            }
          />
        </label>
      ) : null}

      <label className="toggle-row" style={{ marginTop: "0.75rem" }}>
        <input
          type="checkbox"
          checked={draft.required}
          onChange={(event) =>
            onChange({ ...draft, required: event.target.checked })
          }
        />
        <span>Required</span>
      </label>

      <div className="hero-actions" style={{ marginTop: "1rem" }}>
        <button
          type="button"
          className="btn btn-primary"
          disabled={saving}
          onClick={onSave}
        >
          Save field
        </button>
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </section>
  );
}

export function CustomFieldsPage() {
  const canManage = useCan("settings.business");
  const role = useMembershipRole();
  const state = useSyncExternalStore(
    subscribeCustomFields,
    getCustomFieldsSnapshot,
    getServerCustomFieldsSnapshot,
  );
  const hydrated = useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  );
  const [showArchived, setShowArchived] = useState(false);
  const [draft, setDraft] = useState<CustomFieldDefinition | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void ensureCustomFieldsHydrated();
  }, []);

  const syncError = hydrated ? getCustomFieldsSyncError() : null;

  const definitions = useMemo(() => {
    if (showArchived) {
      return state.definitions
        .filter((d) => d.archived)
        .sort((a, b) => a.name.localeCompare(b.name));
    }
    return activeDefinitions(state);
  }, [state, showArchived]);

  function flash(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(null), 2600);
  }

  if (!canManage) {
    return <AccessDenied capability="settings.business" role={role} />;
  }

  function onSave() {
    if (!draft) return;
    setSaving(true);
    const result = upsertDefinition(draft);
    setSaving(false);
    if (!result.ok) {
      flash(result.reason);
      return;
    }
    setDraft(null);
    flash(`Saved “${result.definition.name}”.`);
  }

  function onArchive(definition: CustomFieldDefinition) {
    if (
      !window.confirm(
        `Archive “${definition.name}”? Existing values stay on records; the field hides from new edits until restored.`,
      )
    ) {
      return;
    }
    archiveDefinition(definition.id);
    flash("Field archived.");
  }

  function onRestore(definition: CustomFieldDefinition) {
    restoreDefinition(definition.id);
    flash("Field restored.");
  }

  return (
    <div className="profile-page settings-page custom-fields-page">
      {toast ? <div className="toast">{toast}</div> : null}

      <header className="page-hero">
        <div>
          <p className="section-kicker">
            <Link href="/profile#custom-fields" className="text-link">
              Business
            </Link>
          </p>
          <h1 className="page-title">Custom fields</h1>
          <p className="page-lede">
            Shop-defined extras on customers, jobs, and quotes — office builds
            them here; values live on each record.
          </p>
        </div>
        <div className="hero-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setDraft(emptyDefinition())}
          >
            New field
          </button>
        </div>
      </header>

      {syncError ? (
        <p className="module-sync-error" role="status">
          Sync issue: {syncError}
        </p>
      ) : null}

      {draft ? (
        <Editor
          draft={draft}
          onChange={setDraft}
          onSave={onSave}
          onCancel={() => setDraft(null)}
          saving={saving}
        />
      ) : null}

      <section className="panel settings-panel">
        <div className="panel-head panel-head-spread">
          <div>
            <h2 className="panel-title">
              {showArchived ? "Archived fields" : "Active fields"}
            </h2>
            <p className="field-hint">
              {definitions.length} field
              {definitions.length === 1 ? "" : "s"}
            </p>
          </div>
          <button
            type="button"
            className="text-link"
            onClick={() => setShowArchived((value) => !value)}
          >
            {showArchived ? "Show active" : "Show archived"}
          </button>
        </div>

        {definitions.length === 0 ? (
          <p className="body-copy">
            {showArchived
              ? "No archived fields."
              : "No custom fields yet — add one for account numbers, PO numbers, gate codes, and the like."}
          </p>
        ) : (
          <div className="stack-list">
            {definitions.map((definition) => (
              <div key={definition.id} className="stack-item">
                <div>
                  <p className="link-title">{definition.name}</p>
                  <p className="link-sub">
                    {FIELD_TYPE_LABELS[definition.fieldType]}
                    {definition.required ? " · Required" : ""}
                    {" · "}
                    {definition.appliesTo
                      .map((item) => APPLIES_TO_LABELS[item])
                      .join(", ")}
                  </p>
                </div>
                <div className="stack-actions">
                  {!definition.archived ? (
                    <>
                      <button
                        type="button"
                        className="btn btn-ghost btn-compact"
                        onClick={() => setDraft({ ...definition })}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-compact"
                        onClick={() => onArchive(definition)}
                      >
                        Archive
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-ghost btn-compact"
                      onClick={() => onRestore(definition)}
                    >
                      Restore
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
