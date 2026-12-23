"use client";

import { useEffect, useId, useRef, useState } from "react";

export function StatusFilterDropdown<T extends string>({
  options,
  selected,
  onChange,
  label = "Status",
}: {
  options: { value: T; label: string }[];
  selected: T[];
  onChange: (next: T[]) => void;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const selectedSet = new Set(selected);
  const selectedLabels = options
    .filter((option) => selectedSet.has(option.value))
    .map((option) => option.label);
  const summary =
    selectedLabels.length === 0
      ? "All statuses"
      : selectedLabels.length <= 2
        ? selectedLabels.join(", ")
        : `${selectedLabels.length} selected`;

  useEffect(() => {
    if (!open) return;
    function onPointer(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function toggle(value: T) {
    onChange(
      selectedSet.has(value)
        ? selected.filter((item) => item !== value)
        : [...selected, value],
    );
  }

  return (
    <div className="status-filter-dropdown" ref={rootRef}>
      <span className="field-label">{label}</span>
      <button
        type="button"
        className={`field-control status-filter-trigger${selected.length > 0 ? " is-selected" : ""}`}
        aria-expanded={open}
        aria-controls={listId}
        aria-haspopup="listbox"
        aria-label={`${label}: ${summary}`}
        onClick={() => setOpen((current) => !current)}
      >
        <span className="status-filter-summary">{summary}</span>
        <span className="status-filter-caret" aria-hidden="true">
          ▾
        </span>
      </button>
      {open ? (
        <div
          id={listId}
          className="status-filter-menu"
          role="listbox"
          aria-multiselectable="true"
          aria-label={label}
        >
          {options.map((option) => {
            const checked = selectedSet.has(option.value);
            return (
              <label
                key={option.value}
                className={`status-filter-option${checked ? " is-selected" : ""}`}
                role="option"
                aria-selected={checked}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggle(option.value)}
                />
                {option.label}
              </label>
            );
          })}
          {selected.length > 0 ? (
            <button
              type="button"
              className="text-link status-filter-clear"
              onClick={() => onChange([])}
            >
              Clear
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
