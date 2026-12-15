"use client";

import { FormEvent, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { recordAiOutcome } from "@/lib/ai/outcome-client";
import type { DataPlateProposal } from "@/lib/ai/data-plate-types";
import {
  EQUIPMENT_KINDS,
  emptyEquipmentDraft,
  persistedEquipmentIdFromPhotoAttachFailure,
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
  /**
   * May be async; plate confirms must reject if remote/DB persist fails.
   * Pass `plateFile` so the parent can persist the row before uploading (#36).
   */
  onSave: (
    input: UpsertEquipmentInput,
    extras?: { plateFile?: File | null },
  ) => void | Promise<void>;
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

const PLATE_ACCEPT = "image/jpeg,image/png,image/webp,image/gif";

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
  /** Held until Confirm — uploaded only after DB persist succeeds (#36). */
  const pendingPlateFileRef = useRef<File | null>(null);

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
  const [saveBusy, setSaveBusy] = useState(false);
  const [plateHint, setPlateHint] = useState<string | null>(null);
  const [platePreview, setPlatePreview] = useState<string | null>(null);
  const [proposed, setProposed] = useState<DataPlateProposal | null>(null);
  const [suggestedMfg, setSuggestedMfg] = useState<string | null>(null);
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

  function plateReadingWasEdited(final: {
    manufacturer: string;
    model: string;
    serial: string;
    kind: string;
    manufacturedOn: string | null;
    attributes: UpsertEquipmentInput["attributes"];
  }): boolean {
    if (!proposed) return false;
    return (
      proposed.manufacturer !== final.manufacturer ||
      proposed.model !== final.model ||
      proposed.serial !== (final.serial || "") ||
      (proposed.manufacturedOn || null) !== (final.manufacturedOn || null) ||
      (proposed.attributes.capacity || "") !==
        (final.attributes?.capacity || "") ||
      (proposed.attributes.fuel || "") !== (final.attributes?.fuel || "") ||
      (proposed.attributes.refrigerant || "") !==
        (final.attributes?.refrigerant || "") ||
      (proposed.attributes.voltage || "") !==
        (final.attributes?.voltage || "") ||
      proposed.kind !== (final.kind || "other")
    );
  }

  /** Log accepted/edited once when the plate reading was used for a saved unit. */
  function logPlateAcceptedOrEdited(final: {
    manufacturer: string;
    model: string;
    serial: string;
    kind: string;
    manufacturedOn: string | null;
    attributes: UpsertEquipmentInput["attributes"];
  }) {
    if (!fromPlate || !plateAiRunId || !proposed || savedPlateRef.current) {
      return;
    }
    savedPlateRef.current = true;
    recordAiOutcome({
      aiRunId: plateAiRunId,
      outcome: plateReadingWasEdited(final) ? "edited" : "accepted",
      reasonCode: "data_plate_save",
      original: proposed,
      final,
    });
  }

  function handleClose() {
    // Only discarded when the reading was never persisted. If the unit row
    // already saved (photo-attach fail path), outcome was logged as
    // accepted/edited in submit (#41).
    if (proposed && plateAiRunId && !savedPlateRef.current) {
      recordAiOutcome({
        aiRunId: plateAiRunId,
        outcome: "discarded",
        reasonCode: "data_plate_close",
        original: proposed,
      });
    }
    pendingPlateFileRef.current = null;
    onClose();
  }

  async function runPlateRead(file: File) {
    if (!workspace.orgId) {
      setError("Sign in to a workspace to read a data plate");
      return;
    }
    const mime = (file.type || "").toLowerCase();
    if (
      mime === "image/heic" ||
      mime === "image/heif" ||
      /\.heic$/i.test(file.name) ||
      /\.heif$/i.test(file.name)
    ) {
      setError(
        "HEIC/HEIF is not supported. Take or export a JPEG, PNG, WebP, or GIF.",
      );
      return;
    }

    setPlateBusy(true);
    setError(null);
    setPlateHint(null);
    setSuggestedMfg(null);
    pendingPlateFileRef.current = file;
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
        throw new Error(err.error || err.reason || `Plate read failed (${res.status})`);
      }
      setPlateAiRunId(data.aiRunId);
      setProposed(data.proposal);
      setFromPlate(true);
      // Photo path only after Confirm upload — clear propose-time path.
      setPlatePhotoPath(null);
      setCapacity(data.proposal.attributes.capacity ?? "");
      setFuel(data.proposal.attributes.fuel ?? "");
      setRefrigerant(data.proposal.attributes.refrigerant ?? "");
      setVoltage(data.proposal.attributes.voltage ?? "");
      // Do not auto-fill manufacture date — model flag can invent dates (#22).
      const mfgSuggestion = data.proposal.manufacturedOn;
      setSuggestedMfg(mfgSuggestion);
      setDraft((current) => ({
        ...current,
        kind: data.proposal.kind,
        manufacturer: data.proposal.manufacturer,
        model: data.proposal.model,
        serial: data.proposal.serial,
        manufacturedOn: current.manufacturedOn ?? null,
        locationNote:
          data.proposal.locationNote || current.locationNote || "",
        attributes: {
          ...(current.attributes || {}),
          ...data.proposal.attributes,
        },
        source: "plate_photo",
        sourcePhotoPath: null,
        aiRunId: data.aiRunId,
      }));
      const mfgHint = mfgSuggestion
        ? ` Suggested manufacture date ${mfgSuggestion} — only Apply if you see it printed (never from serial).`
        : " Manufacture date stays blank unless you type what is printed.";
      setPlateHint(
        (data.proposal.notes
          ? `Proposed from plate — ${data.proposal.notes}. Edit anything wrong before saving.`
          : "Proposed from plate — edit anything wrong before saving.") + mfgHint,
      );
    } catch (err) {
      pendingPlateFileRef.current = null;
      setError(err instanceof Error ? err.message : "Plate read failed");
    } finally {
      setPlateBusy(false);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const manufacturer = (draft.manufacturer || "").trim();
    const model = (draft.model || "").trim();
    if (!manufacturer && !model) {
      setError("Add a manufacturer or model so crews can tell units apart.");
      return;
    }

    setSaveBusy(true);
    setError(null);

    const pendingPlateFile = fromPlate ? pendingPlateFileRef.current : null;

    try {
      const verifiedBy =
        fromPlate
          ? workspace.userEmail || workspace.userId || "verified"
          : draft.verifiedBy ?? null;
      const verifiedAt = fromPlate ? new Date().toISOString() : draft.verifiedAt ?? null;

      // No new upload here — parent persists first, then attaches plate (#36).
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

      // Await parent persist — plate path must succeed on Postgres before
      // accepted/edited (#10). Local-only upsert must not log outcomes.
      await Promise.resolve(
        onSave(finalInput, {
          plateFile: pendingPlateFile,
        }),
      );
      pendingPlateFileRef.current = null;

      logPlateAcceptedOrEdited({
        manufacturer,
        model,
        serial: finalInput.serial || "",
        kind: finalInput.kind || "other",
        manufacturedOn: finalInput.manufacturedOn ?? null,
        attributes: finalInput.attributes,
      });
    } catch (err) {
      // Pending plate file kept so user can retry without re-snapping.
      // Photo is only uploaded after persist, so no storage orphan here (#36).
      // If the unit row already saved but photo attach failed, keep its id on
      // the draft so Save retries the same unit instead of duplicating (#37).
      // The plate reading was used — log accepted/edited now so Close does
      // not record discarded (#41).
      const savedId = persistedEquipmentIdFromPhotoAttachFailure(err);
      if (savedId) {
        patch({ id: savedId });
        logPlateAcceptedOrEdited({
          manufacturer,
          model,
          serial: (draft.serial || "").trim(),
          kind: draft.kind || "other",
          manufacturedOn: draft.manufacturedOn ?? null,
          attributes: {
            ...(draft.attributes || {}),
            capacity: capacity.trim() || undefined,
            fuel: fuel.trim() || undefined,
            refrigerant: refrigerant.trim() || undefined,
            voltage: voltage.trim() || undefined,
          },
        });
      }
      // Full remote/DB fail (no saved row): Close can still log discarded.
      setError(err instanceof Error ? err.message : "Could not save equipment");
    } finally {
      setSaveBusy(false);
    }
  }

  const busy = plateBusy || saveBusy;

  // Portal to body: parent `.panel` uses animation/backdrop-filter which
  // creates a containing block and traps position:fixed (Save clipped).
  return createPortal(
    <div
      className="modal-backdrop equipment-editor-backdrop"
      role="presentation"
      onClick={() => {
        if (!busy) handleClose();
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
            disabled={busy}
          >
            Close
          </button>
        </div>

        <div className="equipment-plate-block">
          <input
            ref={fileRef}
            type="file"
            accept={PLATE_ACCEPT}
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
              disabled={busy}
              onClick={() => fileRef.current?.click()}
            >
              {plateBusy ? "Reading plate…" : "Read data plate"}
            </button>
            {fromPlate ? (
              <span className="status-pill">From plate photo</span>
            ) : (
              <span className="field-hint">JPG / PNG / WebP / GIF</span>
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

        <form className="equipment-editor-form" onSubmit={(e) => void submit(e)}>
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
                Only when printed on the plate — AI never fills this from serial.
              </span>
              {suggestedMfg && draft.manufacturedOn !== suggestedMfg ? (
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={busy}
                  onClick={() => {
                    patch({ manufacturedOn: suggestedMfg });
                    setSuggestedMfg(null);
                  }}
                >
                  Apply suggested {suggestedMfg}
                </button>
              ) : null}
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
                disabled={busy}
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
                disabled={busy}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={busy}
              >
                {saveBusy
                  ? "Saving…"
                  : fromPlate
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
