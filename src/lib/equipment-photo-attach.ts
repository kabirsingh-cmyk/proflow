/**
 * #37 — equipment row saved, plate photo attach failed.
 * Shared shape so the dialog can recover the persisted id without importing
 * the full equipment store (keeps a tiny node:test feasible).
 */

export type EquipmentPhotoAttachFailure = {
  name: "EquipmentPhotoAttachError";
  message: string;
  equipment: { id: string };
};

export function isEquipmentPhotoAttachFailure(
  err: unknown,
): err is EquipmentPhotoAttachFailure {
  if (!err || typeof err !== "object") return false;
  const row = err as {
    name?: unknown;
    equipment?: { id?: unknown };
  };
  return (
    row.name === "EquipmentPhotoAttachError" &&
    typeof row.equipment?.id === "string" &&
    row.equipment.id.length > 0
  );
}

/** Id to put on the draft so Save retries the same unit (#37). */
export function persistedEquipmentIdFromPhotoAttachFailure(
  err: unknown,
): string | null {
  return isEquipmentPhotoAttachFailure(err) ? err.equipment.id : null;
}

export function equipmentPhotoAttachFailureMessage(
  equipmentId: string,
  cause?: unknown,
): string {
  void equipmentId;
  const detail =
    cause instanceof Error && cause.message.trim()
      ? cause.message.trim()
      : "Could not attach plate photo";
  return `Unit saved, but the plate photo did not upload (${detail}). Try Save again.`;
}
