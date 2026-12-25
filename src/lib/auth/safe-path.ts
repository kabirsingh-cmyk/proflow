/**
 * Return `value` only if it is a path on this site, else `fallback`.
 * URL parsing reads a backslash as a slash and drops tabs and newlines, so a
 * leading "/" alone does not prove a path stays here.
 */
export function safeInternalPath(
  value: string | null | undefined,
  fallback = "/",
): string {
  if (
    typeof value !== "string" ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    /[\\\u0000-\u001f\u007f]/.test(value)
  ) {
    return fallback;
  }
  const base = "https://internal.invalid";
  try {
    return new URL(value, base).origin === base ? value : fallback;
  } catch {
    return fallback;
  }
}
