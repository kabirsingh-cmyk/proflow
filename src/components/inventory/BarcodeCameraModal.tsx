"use client";

import { useEffect, useRef, useState } from "react";
import { Scanner, type IDetectedBarcode } from "@yudiel/react-qr-scanner";

type Props = {
  onClose: () => void;
  onDetected: (code: string) => void;
};

const FORMATS = [
  "qr_code",
  "code_128",
  "code_39",
  "ean_13",
  "ean_8",
  "upc_a",
  "upc_e",
] as const;

export function BarcodeCameraModal({ onClose, onDetected }: Props) {
  const [error, setError] = useState<string | null>(null);
  const locked = useRef(false);

  useEffect(() => {
    locked.current = false;
  }, []);

  function handleScan(codes: IDetectedBarcode[]) {
    if (locked.current) return;
    const raw = codes[0]?.rawValue?.trim();
    if (!raw) return;
    locked.current = true;
    onDetected(raw);
  }

  return (
    <div
      className="visit-modal-backdrop"
      role="presentation"
      onClick={onClose}
    >
      <div
        className="visit-complete-modal panel inventory-sheet inventory-scan-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Scan barcode"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="visit-complete-head">
          <button
            type="button"
            className="btn btn-ghost btn-tiny"
            onClick={onClose}
          >
            ←
          </button>
          <span>Scan barcode</span>
        </header>
        <h2 className="visit-complete-title">Point at part label</h2>
        <p className="field-hint">
          Camera reads QR / Code128 / EAN / UPC into catalog search. USB wedge
          scanners still work in the search field without this modal.
        </p>

        <div className="inventory-scan-viewport">
          <Scanner
            onScan={handleScan}
            onError={(err) => {
              const message =
                typeof err === "string"
                  ? err
                  : err instanceof Error
                    ? err.message
                    : "Camera unavailable";
              setError(message);
            }}
            constraints={{ facingMode: "environment" }}
            formats={[...FORMATS]}
            components={{ finder: true, torch: true }}
            sound={false}
          />
        </div>

        {error ? (
          <p className="inventory-scan-error" role="alert">
            {error}. Allow camera access, or type / USB-scan the code instead.
          </p>
        ) : null}

        <button type="button" className="btn btn-ghost" onClick={onClose}>
          Cancel
        </button>
      </div>
    </div>
  );
}
