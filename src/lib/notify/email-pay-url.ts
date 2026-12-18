/**
 * Pay links in customer emails. Only https URLs on intuit.com or a subdomain
 * of intuit.com are included. Any other host is dropped.
 */

export function intuitEmailPayUrl(
  raw: string | null | undefined,
): string | undefined {
  const value = raw?.trim();
  if (!value || value.length > 2000) return undefined;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return undefined;
  }
  if (url.protocol !== "https:") return undefined;
  const host = url.hostname.toLowerCase();
  if (host === "intuit.com" || host.endsWith(".intuit.com")) return value;
  return undefined;
}
