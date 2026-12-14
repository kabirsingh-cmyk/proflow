"use client";

import { FormEvent, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { recordAiOutcome } from "@/lib/ai/outcome-client";
import type { DataPlateProposal } from "@/lib/ai/data-plate-types";
import {
  EQUIPMENT_KINDS,
  emptyEquipmentDraft,
  type Equipment,
  type EquipmentKind,
  type UpsertEquipmentInput,
} from "@/lib/equipment";
import { siteTitle, type Site } from "@/lib/customers";
import {
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";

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

type PlateApiOk = {
  ok: true;
  proposal: DataPlateProposal;
  aiRunId: string | null;
  model?: string;
  sourcePhotoPath: string | null;
};

type PlateApiErr = {
  ok: false;
  error?: string;
  reason?: string;
  aiRunId?: string | null;
  sourcePhotoPath?: string | null;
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
  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getWorkspaceState,
  );
  const fileRef = useRef<HTMLInputElement | null>(null);
  const savedPlateRef = useRef(false);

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
  const [plateBusy, setPlateBusy] = useState(false);
  const [plateHint, setPlateHint] = useState<string | null>(null);
  const [platePreview, setPlatePreview] = useState<string | null>(null);
  const [proposed, setProposed] = useState<DataPlateProposal | null>(null);
  const [plateAiRunId, setPlateAiRunId] = useState<string | null>(
    () => initial?.aiRunId ?? null,
  );
  const [platePhotoPath, setPlatePhotoPath] = useState<string | null>(
    () => initial?.sourcePhotoPath ?? null,
  );
  const [fromPlate, setFromPlate] = useState(
    () => initial?.source === "plate_photo",
  );

  if (!open) return null;

  function patch(partial: Partial<UpsertEquipmentInput>) {
    setDraft((current) => ({ ...current, ...partial }));
  }

  function handleClose() {
    if (proposed && plateAiRunId && !savedPlateRef.current) {
      recordAiOutcome({
        aiRunId: plateAiRunId,
        outcome: "discarded",
        reasonCode: "data_plate_close",
        original: proposed,
      });
    }
    onClose();
  }

  async function runPlateRead(file: File) {
    if (!workspace.orgId) {
      setError("Sign in to a workspace to read a data plate");
      return;
    }
    setPlateBusy(true);
    setError(null);
    setPlateHint(null);
    if (platePreview) URL.revokeObjectURL(platePreview);
    setPlatePreview(URL.createObjectURL(file));

    try {
      const form = new FormData();
      form.set("organizationId", workspace.orgId);
      form.set("customerId", customerId);
      if (draft.id || initial?.id) {
        form.set("equipmentId", (draft.id || initial?.id)!);
      }
      form.set("photo", file);

      const res = await fetch("/api/ai/data-plate", {
        method: "POST",
        body: form,
      });
      const data = (await res.json()) as PlateApiOk | PlateApiErr;
      if (!res.ok || !data.ok) {
        const err = data as PlateApiErr;
        if (err.aiRunId) setPlateAiRunId(err.aiRunId);
        if (err.sourcePhotoPath) setPlatePhotoPath(err.sourcePhotoPath);
        throw new Error(err.error || err.reason || `Plate read failed (${res.status})`);
      }
      setPlateAiRunId(data.aiRunId);
      setProposed(data.proposal);
      setFromPlate(true);
      setPlatePhotoPath(data.sourcePhotoPath);
      setCapacity(data.proposal.attributes.capacity ?? "");
      setFuel(data.proposal.attributes.fuel ?? "");
      setRefrigerant(data.proposal.attributes.refrigerant ?? "");
      setVoltage(data.proposal.attributes.voltage ?? "");
      setDraft((current) => ({
        ...current,
        kind: data.proposal.kind,
        manufacturer: data.proposal.manufacturer,
        model: data.proposal.model,
        serial: data.proposal.serial,
        manufacturedOn: data.proposal.manufacturedOn,
        locationNote:
          data.proposal.locationNote || current.locationNote || "",
        attributes: {
          ...(current.attributes || {}),
          ...data.proposal.attributes,
        },
        source: "plate_photo",
        sourcePhotoPath: data.sourcePhotoPath,
        aiRunId: data.aiRunId,
      }));
      setPlateHint(
        data.proposal.notes
          ? `Proposed from plate — ${data.proposal.notes}. Edit anything wrong before saving.`
          : "Proposed from plate — edit anything wrong before saving. Manufacture date is only filled when printed (never from serial).",
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Plate read failed");
    } finally {
      setPlateBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const manufacturer = (draft.manufacturer || "").trim();
    const model = (draft.model || "").trim();
    if (!manufacturer && !model) {
      setError("Add a manufacturer or model so crews can tell units apart.");
      return;
    }

    const verifiedBy =
      fromPlate
        ? workspace.userEmail || workspace.userId || "verified"
        : draft.verifiedBy ?? null;
    const verifiedAt = fromPlate ? new Date().toISOString() : draft.verifiedAt ?? null;

    const finalInput: UpsertEquipmentInput = {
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
      source: fromPlate ? "plate_photo" : draft.source || "manual",
      sourcePhotoPath: fromPlate
        ? platePhotoPath
        : draft.sourcePhotoPath ?? null,
      aiRunId: fromPlate ? plateAiRunId : draft.aiRunId ?? null,
      verifiedBy,
      verifiedAt,
    };

    if (fromPlate && plateAiRunId && proposed) {
      const edited =
        proposed.manufacturer !== manufacturer ||
        proposed.model !== model ||
        proposed.serial !== (finalInput.serial || "") ||
        (proposed.manufacturedOn || null) !== (finalInput.manufacturedOn || null) ||
        (proposed.attributes.capacity || "") !== (capacity.trim() || "") ||
        (proposed.attributes.fuel || "") !== (fuel.trim() || "") ||
        (proposed.attributes.refrigerant || "") !== (refrigerant.trim() || "") ||
        (proposed.attributes.voltage || "") !== (voltage.trim() || "") ||
        proposed.kind !== (finalInput.kind || "other");
      savedPlateRef.current = true;
      recordAiOutcome({
        aiRunId: plateAiRunId,
        outcome: edited ? "edited" : "accepted",
        reasonCode: "data_plate_save",
        original: proposed,
        final: {
          manufacturer: finalInput.manufacturer,
          model: finalInput.model,
          serial: finalInput.serial,
          kind: finalInput.kind,
          manufacturedOn: finalInput.manufacturedOn,
          attributes: finalInput.attributes,
        },
      });
    }

    onSave(finalInput);
  }

  // Portal to body: parent `.panel` uses animation/backdrop-filter which
  // creates a containing block and traps position:fixed (Save clipped).
  return createPortal(
    <div
      className="modal-backdrop equipment-editor-backdrop"
      role="presentation"
      onClick={() => {
        if (!plateBusy) handleClose();
      }}
    >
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
              Snap the data plate to propose make / model / serial — confirm
              before save.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={handleClose}
            disabled={plateBusy}
          >
            Close
          </button>
        </div>

        <div className="equipment-plate-block">
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
            capture="environment"
            className="sr-only"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void runPlateRead(file);
              event.target.value = "";
            }}
          />
          <div className="equipment-plate-actions">
            <button
              type="button"
              className="btn btn-primary"
              disabled={plateBusy}
              onClick={() => fileRef.current?.click()}
            >
              {plateBusy ? "Reading plate…" : "Read data plate"}
            </button>
            {fromPlate ? (
              <span className="status-pill">From plate photo</span>
            ) : (
              <span className="field-hint">JPG / PNG / WebP</span>
            )}
          </div>
          {platePreview ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={platePreview}
              alt="Data plate preview"
              className="equipment-plate-preview"
            />
          ) : null}
          {plateHint ? <p className="field-hint">{plateHint}</p> : null}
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
              <span className="field-hint">
                Only when printed on the plate — AI never guesses from serial.
              </span>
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
                disabled={plateBusy}
              >
                Archive
              </button>
            ) : (
              <span />
            )}
            <div className="hero-actions">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={handleClose}
                disabled={plateBusy}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={plateBusy}
              >
                {fromPlate
                  ? mode === "create"
                    ? "Confirm & add"
                    : "Confirm & save"
                  : mode === "create"
                    ? "Add equipment"
                    : "Save"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>,
    document.body,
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
