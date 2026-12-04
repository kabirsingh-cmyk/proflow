/** Prefer forwarded host on Vercel so auth redirects stay on the public URL. */
export function getRequestOrigin(request: Request): string {
  const url = new URL(request.url);
  const forwardedHost = request.headers.get("x-forwarded-host");
  if (!forwardedHost) return url.origin;

  const host = forwardedHost.split(",")[0]?.trim();
  if (!host) return url.origin;

  const protoHeader = request.headers.get("x-forwarded-proto");
  const proto = (protoHeader?.split(",")[0]?.trim() || "https").replace(
    /:$/,
    "",
  );
  return `${proto}://${host}`;
}
