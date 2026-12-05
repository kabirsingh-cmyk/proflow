"use client";

import { FormEvent, useEffect, useState } from "react";
import { AddressAutocomplete } from "@/components/places/AddressAutocomplete";
import {
  SITE_KINDS,
  emptySite,
  siteAddress,
  siteTitle,
  type Site,
  type SiteKind,
} from "@/lib/customers";
import type { ResolvedAddress } from "@/lib/google/places";

type Props = {
  open: boolean;
  mode: "create" | "edit";
  initial?: Site | null;
  /** Defaults applied when creating (e.g. first site → primary+billing). */
  createDefaults?: Partial<Pick<Site, "isPrimary" | "isBilling" | "kind">>;
  onClose: () => void;
  onSave: (site: Site) => void;
  onDelete?: () => void;
};

export function SiteEditorDialog({
  open,
  mode,
  initial,
  createDefaults,
  onClose,
  onSave,
  onDelete,
}: Props) {
  const [draft, setDraft] = useState<Site>(
    () => initial ?? emptySite(createDefaults),
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setDraft(initial ?? emptySite(createDefaults));
    setError(null);
    // Reset only when the dialog opens or the edited site changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initial?.id]);

  if (!open) return null;

  function patch(partial: Partial<Site>) {
    setDraft((current) => ({ ...current, ...partial }));
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!draft.line1.trim() && !draft.city.trim()) {
      setError("Add at least a street or city so crews can find the site.");
      return;
    }
    onSave({
      ...draft,
      name: draft.name.trim() || siteKindLabelFallback(draft.kind),
      line1: draft.line1.trim(),
      line2: draft.line2.trim(),
      city: draft.city.trim(),
      state: draft.state.trim(),
      zip: draft.zip.trim(),
      country: draft.country.trim() || "US",
      accessNotes: draft.accessNotes.trim(),
      note: draft.note.trim(),
    });
  }

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={onClose}
    >
      <div
        className="modal-sheet site-editor-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="site-editor-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-head">
          <div>
            <p className="section-kicker">
              {mode === "create" ? "New site" : "Edit site"}
            </p>
            <h2 id="site-editor-title" className="panel-title">
              {mode === "create"
                ? "Add site"
                : siteTitle(draft)}
            </h2>
            <p className="field-hint site-editor-sub">
              {mode === "edit" ? siteAddress(draft) : "Denser than ProBase — typed kind, roles, and access in one sheet."}
            </p>
          </div>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Close
          </button>
        </div>

        <form className="modal-form site-editor-form" onSubmit={submit}>
          {error ? <p className="form-error">{error}</p> : null}

          <div className="field-grid-2 site-editor-top">
            <label className="field">
              <span className="field-label">Nickname</span>
              <input
                className="field-control"
                value={draft.name}
                placeholder="Primary Residence · HQ · Unit B"
                onChange={(event) => patch({ name: event.target.value })}
                autoFocus
              />
              <span className="field-hint">
                Helps you tell this customer&apos;s sites apart.
              </span>
            </label>
            <div className="field">
              <span className="field-label">Type</span>
              <div className="chip-row site-kind-row">
                {SITE_KINDS.map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    className={`chip${draft.kind === item.value ? " is-selected" : ""}`}
                    onClick={() => patch({ kind: item.value })}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <AddressAutocomplete
            label="Address line 1"
            value={draft.line1}
            required
            placeholder="Start typing a street address…"
            onChange={(line1) =>
              patch({
                line1,
                lat: null,
                lng: null,
                placeId: null,
              })
            }
            onResolved={(place: ResolvedAddress) =>
              patch({
                line1: place.line1 || place.formattedAddress,
                line2: place.line2 || draft.line2,
                city: place.city || draft.city,
                state: place.state || draft.state,
                zip: place.zip || draft.zip,
                country: place.country || draft.country || "US",
                lat: place.lat,
                lng: place.lng,
                placeId: place.placeId,
              })
            }
          />
          <label className="field">
            <span className="field-label">Address line 2</span>
            <input
              className="field-control"
              value={draft.line2}
              placeholder="Suite, unit, dock…"
              onChange={(event) => patch({ line2: event.target.value })}
            />
          </label>

          <div className="field-grid-4">
            <label className="field">
              <span className="field-label">City</span>
              <input
                className="field-control"
                value={draft.city}
                onChange={(event) => patch({ city: event.target.value })}
              />
            </label>
            <label className="field">
              <span className="field-label">State</span>
              <input
                className="field-control"
                value={draft.state}
                onChange={(event) => patch({ state: event.target.value })}
              />
            </label>
            <label className="field">
              <span className="field-label">ZIP</span>
              <input
                className="field-control"
                value={draft.zip}
                onChange={(event) => patch({ zip: event.target.value })}
              />
            </label>
            <label className="field">
              <span className="field-label">Country</span>
              <input
                className="field-control"
                value={draft.country}
                onChange={(event) => patch({ country: event.target.value })}
              />
            </label>
          </div>
          {draft.lat != null && draft.lng != null ? (
            <p className="field-hint">
              Mapped · {draft.lat.toFixed(4)}, {draft.lng.toFixed(4)}
            </p>
          ) : null}

          <div className="site-role-row">
            <label className="check-row">
              <input
                type="checkbox"
                checked={draft.isPrimary}
                onChange={(event) => patch({ isPrimary: event.target.checked })}
              />
              <span>
                <strong>Primary site</strong>
                <span className="field-hint">Default in Visit / Schedule pickers</span>
              </span>
            </label>
            <label className="check-row">
              <input
                type="checkbox"
                checked={draft.isBilling}
                onChange={(event) => patch({ isBilling: event.target.checked })}
              />
              <span>
                <strong>Billing address</strong>
                <span className="field-hint">Used on invoices for this customer</span>
              </span>
            </label>
          </div>

          <div className="site-access-block">
            <p className="field-label">Access details</p>
            <div className="site-access-toggles">
              <div className="toggle-row site-toggle">
                <div>
                  <p className="toggle-label">Locked gate</p>
                  <p className="toggle-desc">Crews need a code or escort</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={draft.lockedGate}
                  className={`toggle${draft.lockedGate ? " is-on" : ""}`}
                  onClick={() => patch({ lockedGate: !draft.lockedGate })}
                >
                  <span className="toggle-knob">
                    {draft.lockedGate ? "✓" : "✕"}
                  </span>
                </button>
              </div>
              <div className="toggle-row site-toggle">
                <div>
                  <p className="toggle-label">Dog on site</p>
                  <p className="toggle-desc">Flag before arrival</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={draft.dogOnSite}
                  className={`toggle${draft.dogOnSite ? " is-on" : ""}`}
                  onClick={() => patch({ dogOnSite: !draft.dogOnSite })}
                >
                  <span className="toggle-knob">
                    {draft.dogOnSite ? "✓" : "✕"}
                  </span>
                </button>
              </div>
            </div>
            <label className="field">
              <span className="field-label">Access &amp; hazards</span>
              <textarea
                className="field-control field-textarea"
                rows={2}
                value={draft.accessNotes}
                placeholder="Gate codes, dock hours, PPE, who to check in with…"
                onChange={(event) => patch({ accessNotes: event.target.value })}
              />
            </label>
            <label className="field">
              <span className="field-label">Note about this site</span>
              <textarea
                className="field-control field-textarea"
                rows={2}
                value={draft.note}
                placeholder="Optional — scoped to this site"
                onChange={(event) => patch({ note: event.target.value })}
              />
            </label>
          </div>

          <div className="hero-actions site-editor-actions">
            {mode === "edit" && onDelete ? (
              <button
                type="button"
                className="btn btn-ghost danger-link"
                onClick={onDelete}
              >
                Remove site
              </button>
            ) : (
              <span />
            )}
            <div className="hero-actions">
              <button type="button" className="btn btn-ghost" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary">
                {mode === "create" ? "Add site" : "Save site"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

function siteKindLabelFallback(kind: SiteKind): string {
  return SITE_KINDS.find((item) => item.value === kind)?.label ?? "Site";
}
