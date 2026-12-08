"use client";

import { useId, useState, type KeyboardEvent } from "react";
import {
  findItemByCode,
  type InventoryItem,
  type InventoryState,
} from "@/lib/inventory";
import { BarcodeCameraModal } from "@/components/inventory/BarcodeCameraModal";

type Props = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** Called when USB Enter or camera yields a unique barcode/SKU/supplier SKU hit. */
  onResolved?: (item: InventoryItem, code: string) => void;
  state: InventoryState;
  placeholder?: string;
  hint?: string;
  autoFocus?: boolean;
  className?: string;
};

export function SkuScanField({
  label,
  value,
  onChange,
  onResolved,
  state,
  placeholder = "SKU, barcode, or name…",
  hint,
  autoFocus,
  className,
}: Props) {
  const inputId = useId();
  const [cameraOpen, setCameraOpen] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  function resolveCode(code: string) {
    const trimmed = code.trim();
    onChange(trimmed);
    if (!trimmed) {
      setStatus(null);
      return;
    }
    const hit = findItemByCode(state, trimmed);
    if (hit) {
      setStatus(`Matched ${hit.sku} — ${hit.name}`);
      onResolved?.(hit, trimmed);
      return;
    }
    setStatus("No exact barcode/SKU match — refine search below.");
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Enter") return;
    event.preventDefault();
    resolveCode(event.currentTarget.value);
  }

  return (
    <>
      <div className={`field inventory-sku-scan${className ? ` ${className}` : ""}`}>
        <span className="field-label" id={`${inputId}-label`}>
          {label}
        </span>
        <div className="inventory-sku-scan-row">
          <input
            id={inputId}
            className="field-control"
            value={value}
            onChange={(e) => {
              setStatus(null);
              onChange(e.target.value);
            }}
            onKeyDown={onKeyDown}
            placeholder={placeholder}
            autoComplete="off"
            autoFocus={autoFocus}
            aria-labelledby={`${inputId}-label`}
            aria-describedby={
              status || hint ? `${inputId}-hint` : undefined
            }
          />
          <button
            type="button"
            className="btn btn-ghost inventory-scan-btn"
            onClick={() => setCameraOpen(true)}
            aria-label="Scan barcode with camera"
            title="Scan with camera"
          >
            Scan
          </button>
        </div>
        {status || hint ? (
          <p
            id={`${inputId}-hint`}
            className={`field-hint${status?.startsWith("Matched") ? " inventory-scan-ok" : ""}${status?.startsWith("No exact") ? " inventory-scan-miss" : ""}`}
          >
            {status || hint}
          </p>
        ) : null}
      </div>

      {cameraOpen ? (
        <BarcodeCameraModal
          onClose={() => setCameraOpen(false)}
          onDetected={(code) => {
            setCameraOpen(false);
            resolveCode(code);
          }}
        />
      ) : null}
    </>
  );
}
