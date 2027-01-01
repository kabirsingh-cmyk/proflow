"use client";

import Link from "next/link";
import {
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type FocusEvent,
  type KeyboardEvent,
} from "react";
import { useCan } from "@/components/auth/RoleGate";
import {
  activeDefinitions,
  coerceCustomFieldValue,
  customFieldValuesOf,
  ensureCustomFieldsHydrated,
  getCustomFieldsSnapshot,
  getServerCustomFieldsSnapshot,
  setCustomFieldValue,
  subscribeCustomFields,
  type CustomFieldAppliesTo,
  type CustomFieldDefinition,
  type CustomFieldValues,
} from "@/lib/custom-fields";

type Props = {
  appliesTo: CustomFieldAppliesTo;
  values: CustomFieldValues | undefined | null;
  onChange: (next: CustomFieldValues) => void;
  readOnly?: boolean;
  /** Compact heading for dense visit panels. */
  dense?: boolean;
};

/** Text/number: local draft while typing; persist on blur (or Enter). */
function DeferredTextControl({
  type,
  value,
  readOnly,
  onCommit,
}: {
  type: "text" | "number";
  value: string | number | boolean | null | undefined;
  readOnly: boolean;
  onCommit: (raw: string) => void;
}) {
  const committed =
    typeof value === "string" || typeof value === "number" ? String(value) : "";
  /** null = show committed; string = editing draft. */
  const [draft, setDraft] = useState<string | null>(null);
  const display = draft !== null ? draft : committed;

  function commit(raw: string) {
    setDraft(null);
    if (raw === committed) return;
    onCommit(raw);
  }

  function onBlur(event: FocusEvent<HTMLInputElement>) {
    commit(event.target.value);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Enter") return;
    event.preventDefault();
    (event.target as HTMLInputElement).blur();
  }

  return (
    <input
      type={type}
      className="field-control"
      disabled={readOnly}
      value={display}
      onFocus={() => setDraft(committed)}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={onBlur}
      onKeyDown={onKeyDown}
    />
  );
}

function FieldControl({
  definition,
  value,
  readOnly,
  onChange,
}: {
  definition: CustomFieldDefinition;
  value: string | number | boolean | null | undefined;
  readOnly: boolean;
  onChange: (raw: unknown) => void;
}) {
  if (definition.fieldType === "boolean") {
    return (
      <select
        className="field-control"
        disabled={readOnly}
        value={value === true ? "true" : value === false ? "false" : ""}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">—</option>
        <option value="true">Yes</option>
        <option value="false">No</option>
      </select>
    );
  }

  if (definition.fieldType === "select") {
    return (
      <select
        className="field-control"
        disabled={readOnly}
        value={typeof value === "string" ? value : ""}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">—</option>
        {definition.options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
        {typeof value === "string" &&
        value &&
        !definition.options.includes(value) ? (
          <option value={value}>{value}</option>
        ) : null}
      </select>
    );
  }

  if (definition.fieldType === "number") {
    return (
      <DeferredTextControl
        type="number"
        value={value}
        readOnly={readOnly}
        onCommit={onChange}
      />
    );
  }

  if (definition.fieldType === "date") {
    return (
      <input
        type="date"
        className="field-control"
        disabled={readOnly}
        value={typeof value === "string" ? value : ""}
        onChange={(event) => onChange(event.target.value)}
      />
    );
  }

  return (
    <DeferredTextControl
      type="text"
      value={value}
      readOnly={readOnly}
      onCommit={onChange}
    />
  );
}

export function EntityCustomFieldsPanel({
  appliesTo,
  values,
  onChange,
  readOnly = false,
  dense = false,
}: Props) {
  const canManage = useCan("settings.business");
  const state = useSyncExternalStore(
    subscribeCustomFields,
    getCustomFieldsSnapshot,
    getServerCustomFieldsSnapshot,
  );

  useEffect(() => {
    void ensureCustomFieldsHydrated();
  }, []);

  const definitions = useMemo(
    () => activeDefinitions(state, appliesTo),
    [state, appliesTo],
  );
  const bag = customFieldValuesOf({ customFieldValues: values ?? undefined });

  function patch(definition: CustomFieldDefinition, raw: unknown) {
    const coerced = coerceCustomFieldValue(definition.fieldType, raw);
    onChange(setCustomFieldValue(bag, definition.id, coerced));
  }

  if (definitions.length === 0) {
    return (
      <section
        className={`panel settings-panel${dense ? " visit-dense-panel" : ""}`}
      >
        <header className="panel-head panel-head-spread">
          <div>
            <h2 className={dense ? "panel-title" : undefined}>Custom fields</h2>
            <p className="field-hint">
              No fields for {appliesTo === "customer" ? "customers" : appliesTo === "job" ? "jobs" : "quotes"} yet.
              {!readOnly && canManage ? (
                <>
                  {" "}
                  <Link href="/custom-fields" className="text-link">
                    Define fields
                  </Link>
                </>
              ) : null}
            </p>
          </div>
        </header>
      </section>
    );
  }

  return (
    <section
      className={`panel settings-panel${dense ? " visit-dense-panel" : ""}`}
    >
      <header className="panel-head panel-head-spread">
        <div>
          <h2 className={dense ? "panel-title" : undefined}>
            {dense ? `${definitions.length} field${definitions.length === 1 ? "" : "s"}` : "Custom fields"}
          </h2>
          {!dense ? (
            <p className="field-hint">Shop-defined extras for this {appliesTo}.</p>
          ) : null}
        </div>
        {!readOnly && canManage ? (
          <Link href="/custom-fields" className="text-link">
            Manage
          </Link>
        ) : null}
      </header>

      <div className="stack-list custom-fields-entity-list">
        {definitions.map((definition) => (
          <label key={definition.id} className="field">
            <span className="field-label">{definition.name}</span>
            <FieldControl
              definition={definition}
              value={bag[definition.id]}
              readOnly={readOnly}
              onChange={(raw) => patch(definition, raw)}
            />
          </label>
        ))}
      </div>
    </section>
  );
}
