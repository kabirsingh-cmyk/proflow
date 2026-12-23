const INTERACTIVE_SELECTOR = [
  "a",
  "button",
  "input",
  "select",
  "textarea",
  "label",
  "summary",
  "[role='button']",
  "[role='link']",
  "[role='menuitem']",
  "[contenteditable='true']",
].join(",");

export function isInteractiveRowTarget(
  target: EventTarget | null,
  currentTarget: EventTarget | null,
): boolean {
  if (!(target instanceof Element) || !(currentTarget instanceof Element)) {
    return false;
  }
  const hit = target.closest(INTERACTIVE_SELECTOR);
  return Boolean(hit && hit !== currentTarget && currentTarget.contains(hit));
}

export function isRowActivationKey(key: string): boolean {
  return key === "Enter" || key === " ";
}
