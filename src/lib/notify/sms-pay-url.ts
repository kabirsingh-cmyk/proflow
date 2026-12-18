/**
 * Pay links in customer texts. Only https URLs on intuit.com or a subdomain
 * of intuit.com are included. Any other host is dropped.
 */

export function intuitSmsPayUrl(raw: string | null | undefined): string | undefined {
  const value = raw?.trim();
  if (!value) return undefined;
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
