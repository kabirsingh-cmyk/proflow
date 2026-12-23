"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  useEffectEvent,
} from "react";
import type {
  AddressSuggestion,
  ResolvedAddress,
} from "@/lib/google/places";

type Props = {
  value: string;
  onChange: (value: string) => void;
  onResolved?: (place: ResolvedAddress) => void;
  label?: string;
  placeholder?: string;
  hint?: string;
  required?: boolean;
  disabled?: boolean;
  className?: string;
  inputClassName?: string;
  id?: string;
};

export function AddressAutocomplete({
  value,
  onChange,
  onResolved,
  label = "Address",
  placeholder = "Start typing an address…",
  hint,
  required,
  disabled,
  className,
  inputClassName = "field-control",
  id,
}: Props) {
  const autoId = useId();
  const inputId = id || `address-${autoId}`;
  const listId = `${inputId}-list`;
  const rootRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [suggestions, setSuggestions] = useState<AddressSuggestion[]>([]);
  const [mode, setMode] = useState<"places" | "demo" | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(-1);
  const skipFetchRef = useRef(false);

  const fetchSuggestions = useEffectEvent(async (query: string) => {
    if (skipFetchRef.current) {
      skipFetchRef.current = false;
      return;
    }
    if (query.trim().length < 2) {
      setSuggestions([]);
      setOpen(false);
      setWarning(null);
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/google/places/autocomplete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ input: query }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        suggestions?: AddressSuggestion[];
        mode?: "places" | "demo";
        warning?: string;
      };
      if (!res.ok || !json.ok) {
        setSuggestions([]);
        setOpen(false);
        return;
      }
      setSuggestions(json.suggestions ?? []);
      setMode(json.mode ?? null);
      setWarning(json.warning ?? null);
      setOpen((json.suggestions ?? []).length > 0);
      setActiveIndex(-1);
    } catch {
      setSuggestions([]);
      setOpen(false);
    } finally {
      setLoading(false);
    }
  });

  useEffect(() => {
    const handle = window.setTimeout(() => {
      void fetchSuggestions(value);
    }, 220);
    return () => window.clearTimeout(handle);
  }, [value]);

  useEffect(() => {
    function onDoc(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  async function pickSuggestion(suggestion: AddressSuggestion) {
    skipFetchRef.current = true;
    onChange(suggestion.description);
    setOpen(false);
    setSuggestions([]);
    if (!onResolved) return;

    setResolving(true);
    try {
      const res = await fetch("/api/google/places/details", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ placeId: suggestion.placeId }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        place?: ResolvedAddress;
      };
      if (res.ok && json.ok && json.place) {
        // Parent onResolved owns the final address + coords. Do not call
        // onChange afterward — parents often clear lat/lng on every keystroke.
        onResolved(json.place);
      }
    } finally {
      setResolving(false);
    }
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (!open || !suggestions.length) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((i) => Math.min(suggestions.length - 1, i + 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((i) => Math.max(0, i - 1));
    } else if (event.key === "Enter" && activeIndex >= 0) {
      event.preventDefault();
      void pickSuggestion(suggestions[activeIndex]!);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    }
  }

  return (
    <div
      className={`field address-autocomplete${className ? ` ${className}` : ""}`}
      ref={rootRef}
    >
      {label ? (
        <label className="field-label" htmlFor={inputId}>
          {label}
        </label>
      ) : null}
      <div className="address-autocomplete-control">
        <input
          id={inputId}
          className={inputClassName}
          value={value}
          placeholder={placeholder}
          required={required}
          disabled={disabled || resolving}
          autoComplete="off"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={
            activeIndex >= 0 ? `${listId}-opt-${activeIndex}` : undefined
          }
          onChange={(event) => onChange(event.target.value)}
          onFocus={() => {
            if (suggestions.length) setOpen(true);
          }}
          onKeyDown={onKeyDown}
        />
        {loading || resolving ? (
          <span className="address-autocomplete-status" aria-live="polite">
            {resolving ? "Pinning…" : "Searching…"}
          </span>
        ) : null}
      </div>
      {hint || warning || mode === "demo" ? (
        <p className="field-hint">
          {hint
            ? hint
            : mode === "demo"
              ? "Demo addresses available without a Places key — pick one or type freely."
              : null}
          {warning && mode === "places" ? ` ${warning}` : null}
        </p>
      ) : null}
      {open && suggestions.length > 0 ? (
        <ul
          id={listId}
          className="address-autocomplete-list"
          role="listbox"
        >
          {suggestions.map((suggestion, index) => (
            <li key={suggestion.placeId} role="presentation">
              <button
                type="button"
                id={`${listId}-opt-${index}`}
                role="option"
                aria-selected={index === activeIndex}
                className={`address-autocomplete-option${index === activeIndex ? " is-active" : ""}`}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => void pickSuggestion(suggestion)}
              >
                <span className="address-autocomplete-primary">
                  {suggestion.primaryText}
                </span>
                {suggestion.secondaryText ? (
                  <span className="address-autocomplete-secondary">
                    {suggestion.secondaryText}
                  </span>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
