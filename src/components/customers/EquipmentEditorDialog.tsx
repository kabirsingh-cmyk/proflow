"use client";

import { FormEvent, useState } from "react";
import {
  EQUIPMENT_KINDS,
  emptyEquipmentDraft,
  type Equipment,
  type EquipmentKind,
  type UpsertEquipmentInput,
} from "@/lib/equipment";
import { siteTitle, type Site } from "@/lib/customers";

type Props = {
  open: boolean;
  mode: "create" | "edit";
  customerId: string;
  sites: Site[];
  initial?: Equipment | null;
  defaultSiteId?: string | null;
  onClose: () => void;
  onSave: (input: UpsertEquipmentInput) => void;
  onArchive?: () => void;
};

export function EquipmentEditorDialog({
  open,
  mode,
  customerId,
  sites,
  initial,
  defaultSiteId,
  onClose,
  onSave,
  onArchive,
}: Props) {
  // Parent remounts via key when open/id changes — no effect reset needed.
  const [draft, setDraft] = useState<UpsertEquipmentInput>(() =>
    initial
      ? fromEquipment(initial)
      : emptyEquipmentDraft(customerId, defaultSiteId),
  );
  const [capacity, setCapacity] = useState(
    () => initial?.attributes.capacity ?? "",
  );
  const [fuel, setFuel] = useState(() => initial?.attributes.fuel ?? "");
  const [refrigerant, setRefrigerant] = useState(
    () => initial?.attributes.refrigerant ?? "",
  );
  const [voltage, setVoltage] = useState(
    () => initial?.attributes.voltage ?? "",
  );
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  function patch(partial: Partial<UpsertEquipmentInput>) {
    setDraft((current) => ({ ...current, ...partial }));
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const manufacturer = (draft.manufacturer || "").trim();
    const model = (draft.model || "").trim();
    if (!manufacturer && !model) {
      setError("Add a manufacturer or model so crews can tell units apart.");
      return;
    }
    onSave({
      ...draft,
      customerId,
      manufacturer,
      model,
      serial: (draft.serial || "").trim(),
      locationNote: (draft.locationNote || "").trim(),
      manufacturedOn: draft.manufacturedOn || null,
      installedOn: draft.installedOn || null,
      attributes: {
        ...(draft.attributes || {}),
        capacity: capacity.trim() || undefined,
        fuel: fuel.trim() || undefined,
        refrigerant: refrigerant.trim() || undefined,
        voltage: voltage.trim() || undefined,
      },
      source: draft.source || "manual",
    });
  }

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <div
        className="modal-sheet equipment-editor-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="equipment-editor-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-head">
          <div>
            <p className="section-kicker">
              {mode === "create" ? "New equipment" : "Edit equipment"}
            </p>
            <h2 id="equipment-editor-title" className="panel-title">
              {mode === "create" ? "Add equipment" : "Update unit"}
            </h2>
            <p className="field-hint">
              Manual registry for now — plate photo fill lands with AI #2.
            </p>
          </div>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Close
          </button>
        </div>

        <form className="equipment-editor-form" onSubmit={submit}>
          <div className="form-grid equipment-form-grid">
            <label className="field">
              <span className="field-label">Kind</span>
              <select
                className="field-control"
                value={draft.kind || "other"}
                onChange={(event) =>
                  patch({ kind: event.target.value as EquipmentKind })
                }
              >
                {EQUIPMENT_KINDS.map((kind) => (
                  <option key={kind.value} value={kind.value}>
                    {kind.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="field">
              <span className="field-label">Site</span>
              <select
                className="field-control"
                value={draft.siteId || ""}
                onChange={(event) =>
                  patch({
                    siteId: event.target.value ? event.target.value : null,
                  })
                }
              >
                <option value="">Customer-level (no site)</option>
                {sites.map((site) => (
                  <option key={site.id} value={site.id}>
                    {siteTitle(site)}
                  </option>
                ))}
              </select>
            </label>

            <label className="field">
              <span className="field-label">Manufacturer</span>
              <input
                className="field-control"
                value={draft.manufacturer || ""}
                onChange={(event) =>
                  patch({ manufacturer: event.target.value })
                }
                placeholder="Carrier"
              />
            </label>

            <label className="field">
              <span className="field-label">Model</span>
              <input
                className="field-control"
                value={draft.model || ""}
                onChange={(event) => patch({ model: event.target.value })}
                placeholder="50TC-D16"
              />
            </label>

            <label className="field">
              <span className="field-label">Serial</span>
              <input
                className="field-control"
                value={draft.serial || ""}
                onChange={(event) => patch({ serial: event.target.value })}
                placeholder="From the data plate"
              />
            </label>

            <label className="field">
              <span className="field-label">Location note</span>
              <input
                className="field-control"
                value={draft.locationNote || ""}
                onChange={(event) =>
                  patch({ locationNote: event.target.value })
                }
                placeholder="Roof RTU-1, attic, north side…"
              />
            </label>

            <label className="field">
              <span className="field-label">Manufactured on</span>
              <input
                type="date"
                className="field-control"
                value={draft.manufacturedOn || ""}
                onChange={(event) =>
                  patch({
                    manufacturedOn: event.target.value || null,
                  })
                }
              />
            </label>

            <label className="field">
              <span className="field-label">Installed on</span>
              <input
                type="date"
                className="field-control"
                value={draft.installedOn || ""}
                onChange={(event) =>
                  patch({
                    installedOn: event.target.value || null,
                  })
                }
              />
            </label>

            <label className="field">
              <span className="field-label">Capacity</span>
              <input
                className="field-control"
                value={capacity}
                onChange={(event) => setCapacity(event.target.value)}
                placeholder="13 ton / 80k BTU"
              />
            </label>

            <label className="field">
              <span className="field-label">Fuel</span>
              <input
                className="field-control"
                value={fuel}
                onChange={(event) => setFuel(event.target.value)}
                placeholder="Natural gas"
              />
            </label>

            <label className="field">
              <span className="field-label">Refrigerant</span>
              <input
                className="field-control"
                value={refrigerant}
                onChange={(event) => setRefrigerant(event.target.value)}
                placeholder="R-410A"
              />
            </label>

            <label className="field">
              <span className="field-label">Voltage</span>
              <input
                className="field-control"
                value={voltage}
                onChange={(event) => setVoltage(event.target.value)}
                placeholder="208/230V-3"
              />
            </label>
          </div>

          {error ? <p className="form-error">{error}</p> : null}

          <div className="modal-actions">
            {mode === "edit" && onArchive ? (
              <button
                type="button"
                className="btn btn-ghost"
                onClick={onArchive}
              >
                Archive
              </button>
            ) : (
              <span />
            )}
            <div className="hero-actions">
              <button type="button" className="btn btn-ghost" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary">
                {mode === "create" ? "Add equipment" : "Save"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

function fromEquipment(eq: Equipment): UpsertEquipmentInput {
  return {
    id: eq.id,
    customerId: eq.customerId,
    siteId: eq.siteId,
    kind: eq.kind,
    manufacturer: eq.manufacturer,
    model: eq.model,
    serial: eq.serial,
    manufacturedOn: eq.manufacturedOn,
    installedOn: eq.installedOn,
    attributes: eq.attributes,
    locationNote: eq.locationNote,
    source: eq.source,
    sourcePhotoPath: eq.sourcePhotoPath,
    aiRunId: eq.aiRunId,
    verifiedBy: eq.verifiedBy,
    verifiedAt: eq.verifiedAt,
    archived: eq.archived,
  };
}
