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
  moveDefinition,
  reloadCustomFields,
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
  typeLocked,
  saveError,
}: {
  draft: CustomFieldDefinition;
  onChange: (next: CustomFieldDefinition) => void;
  onSave: () => void;
  onCancel: () => void;
  saving: boolean;
  typeLocked: boolean;
  saveError: string | null;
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
            disabled={typeLocked}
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

      {saveError ? (
        <p className="module-sync-error" role="alert">
          {saveError}
        </p>
      ) : null}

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
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    void ensureCustomFieldsHydrated().then(() => reloadCustomFields());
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

  async function onSave() {
    if (!draft || saving) return;
    setSaving(true);
    setSaveError(null);
    const result = await upsertDefinition(draft);
    setSaving(false);
    if (!result.ok) {
      setSaveError(result.reason);
      return;
    }
    setDraft(null);
    flash(`Saved “${result.definition.name}”.`);
  }

  async function onArchive(definition: CustomFieldDefinition) {
    if (saving) return;
    if (
      !window.confirm(
        `Archive “${definition.name}”? Existing values stay on records; the field hides from new edits until restored.`,
      )
    ) {
      return;
    }
    setSaving(true);
    setSaveError(null);
    const result = await archiveDefinition(definition.id);
    setSaving(false);
    if (!result.ok) {
      setSaveError(result.reason);
      return;
    }
    flash("Field archived.");
  }

  async function onRestore(definition: CustomFieldDefinition) {
    if (saving) return;
    setSaving(true);
    setSaveError(null);
    const result = await restoreDefinition(definition.id);
    setSaving(false);
    if (!result.ok) {
      setSaveError(result.reason);
      return;
    }
    flash("Field restored.");
  }

  async function onMove(definition: CustomFieldDefinition, direction: -1 | 1) {
    if (saving) return;
    setSaving(true);
    setSaveError(null);
    const result = await moveDefinition(definition.id, direction);
    setSaving(false);
    if (!result.ok) setSaveError(result.reason);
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
        </div>
        <div className="hero-actions">
          <button
            type="button"
            className="btn btn-primary"
            disabled={saving}
          onClick={() => {
            setSaveError(null);
            setDraft(emptyDefinition());
          }}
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

      {!draft && saveError ? (
        <p className="module-sync-error" role="alert">
          {saveError}
        </p>
      ) : null}

      {draft ? (
        <Editor
          draft={draft}
          onChange={setDraft}
          onSave={() => void onSave()}
          onCancel={() => setDraft(null)}
          saving={saving}
          typeLocked={state.definitions.some((row) => row.id === draft.id)}
          saveError={saveError}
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
            {definitions.map((definition, index) => (
              <div key={definition.id} className="stack-item">
                <div>
                  <p className="link-title">{definition.name}</p>
                  <p className="link-sub">
                    {FIELD_TYPE_LABELS[definition.fieldType]}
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
                        className="btn btn-ghost btn-tiny"
                        disabled={saving || index === 0}
                        onClick={() => void onMove(definition, -1)}
                        aria-label="Move up"
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-tiny"
                        disabled={saving || index === definitions.length - 1}
                        onClick={() => void onMove(definition, 1)}
                        aria-label="Move down"
                      >
                        ↓
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-compact"
                        disabled={saving}
                        onClick={() => {
                          setSaveError(null);
                          setDraft({ ...definition });
                        }}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-compact"
                        disabled={saving}
                        onClick={() => void onArchive(definition)}
                      >
                        Archive
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-ghost btn-compact"
                      disabled={saving}
                      onClick={() => void onRestore(definition)}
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
