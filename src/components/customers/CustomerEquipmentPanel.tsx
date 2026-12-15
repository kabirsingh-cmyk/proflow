"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { EquipmentEditorDialog } from "@/components/customers/EquipmentEditorDialog";
import { siteTitle, type Site } from "@/lib/customers";
import {
  archiveEquipment,
  ensureEquipmentHydrated,
  equipmentDisplayLabel,
  equipmentForCustomer,
  equipmentKindLabel,
  equipmentSummaryLine,
  getEquipmentSnapshot,
  getEquipmentSyncError,
  getServerEquipmentSnapshot,
  subscribeEquipment,
  upsertEquipment,
  upsertEquipmentAndPersist,
  type Equipment,
  type UpsertEquipmentInput,
} from "@/lib/equipment";
import { getWorkspaceState } from "@/lib/workspace/store";

type Props = {
  customerId: string;
  sites: Site[];
  onToast?: (message: string) => void;
};

export function CustomerEquipmentPanel({
  customerId,
  sites,
  onToast,
}: Props) {
  const state = useSyncExternalStore(
    subscribeEquipment,
    getEquipmentSnapshot,
    getServerEquipmentSnapshot,
  );
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  useEffect(() => {
    void ensureEquipmentHydrated();
  }, []);

  const rows = useMemo(() => {
    void state;
    return equipmentForCustomer(customerId);
  }, [customerId, state]);

  const editing =
    editingId == null
      ? null
      : (rows.find((row) => row.id === editingId) ?? null);

  const siteById = useMemo(() => {
    const map = new Map<string, Site>();
    for (const site of sites) map.set(site.id, site);
    return map;
  }, [sites]);

  const syncError = getEquipmentSyncError();

  function openCreate() {
    setEditingId(null);
    setEditorOpen(true);
  }

  function openEdit(id: string) {
    setEditingId(id);
    setEditorOpen(true);
  }

  async function handleSave(
    input: UpsertEquipmentInput,
    extras?: { plateFile?: File | null },
  ) {
    // Data-plate confirm must wait for Postgres before ai_outcomes (#10).
    // Plate file uploads only after the row persists (#36).
    // After photo-attach fail (#37), draft already has the saved id — retry
    // is an update even though the panel still has editingId null (#41).
    const existedBefore =
      Boolean(input.id) &&
      getEquipmentSnapshot().equipment.some((row) => row.id === input.id);
    const saved =
      input.source === "plate_photo"
        ? await upsertEquipmentAndPersist(input, {
            plateFile: extras?.plateFile ?? null,
            organizationId: getWorkspaceState().orgId,
          })
        : upsertEquipment(input);
    setEditorOpen(false);
    setEditingId(null);
    onToast?.(
      editing || existedBefore
        ? "Equipment updated"
        : `Added ${equipmentDisplayLabel(saved)}`,
    );
  }

  function handleArchive() {
    if (!editingId) return;
    archiveEquipment(editingId);
    setEditorOpen(false);
    setEditingId(null);
    onToast?.("Equipment archived");
  }

  return (
    <section className="panel settings-panel customer-equipment-panel">
      <div className="panel-head panel-head-spread">
        <div>
          <h2>
            Equipment{" "}
            <span className="count-pill">{rows.length}</span>
          </h2>
          <p>
            Units at this customer&apos;s sites — snap a data plate to propose
            fields, then confirm.
          </p>
        </div>
        <button type="button" className="btn btn-primary" onClick={openCreate}>
          + Add equipment
        </button>
      </div>

      {syncError ? (
        <p className="field-hint form-error">{syncError}</p>
      ) : null}

      {rows.length === 0 ? (
        <p className="body-copy">
          No equipment yet — add a furnace, condenser, or other unit tied to a
          site.
        </p>
      ) : (
        <div className="stack-list equipment-stack">
          {rows.map((eq) => (
            <EquipmentRow
              key={eq.id}
              equipment={eq}
              siteLabel={
                eq.siteId
                  ? siteById.get(eq.siteId)
                    ? siteTitle(siteById.get(eq.siteId)!)
                    : "Site"
                  : "Customer-level"
              }
              onEdit={() => openEdit(eq.id)}
            />
          ))}
        </div>
      )}

      {editorOpen ? (
        <EquipmentEditorDialog
          key={editing?.id ?? "new-equipment"}
          open
          mode={editing ? "edit" : "create"}
          customerId={customerId}
          sites={sites}
          initial={editing}
          defaultSiteId={sites.find((site) => site.isPrimary)?.id ?? null}
          onClose={() => {
            setEditorOpen(false);
            setEditingId(null);
          }}
          onSave={handleSave}
          onArchive={editing ? handleArchive : undefined}
        />
      ) : null}
    </section>
  );
}

function EquipmentRow({
  equipment,
  siteLabel,
  onEdit,
}: {
  equipment: Equipment;
  siteLabel: string;
  onEdit: () => void;
}) {
  return (
    <div className="stack-item equipment-card">
      <div className="equipment-card-main">
        <div className="site-card-title-row">
          <p className="link-title">{equipmentDisplayLabel(equipment)}</p>
          <span className="status-pill">{equipmentKindLabel(equipment.kind)}</span>
        </div>
        <p className="link-sub">
          {siteLabel}
          {equipment.locationNote ? ` · ${equipment.locationNote}` : ""}
        </p>
        <p className="link-sub equipment-meta">
          {equipmentSummaryLine(equipment)}
          {equipment.verifiedAt ? " · verified" : ""}
        </p>
      </div>
      <div className="site-card-actions">
        <button type="button" className="btn btn-ghost" onClick={onEdit}>
          Edit
        </button>
      </div>
    </div>
  );
}
