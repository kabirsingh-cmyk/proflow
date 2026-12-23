/** True when a dialog or sheet should close for this keyboard event. */
export function isDialogEscapeKey(event: { key: string }): boolean {
  return event.key === "Escape";
}
